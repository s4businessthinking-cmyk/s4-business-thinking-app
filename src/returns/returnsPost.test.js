import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build } from "esbuild";

// returnsPost.js is a browser module, so it is bundled with the app's own esbuild. Only the local store
// (offlineRepository) and the shop serial (appShared.jsx, which needs Firebase) are swapped for in-memory
// versions; returnsPost.js and returnsRefundVoucher.js run as shipped.
const STUBS = {
  offlineRepository: `
    const db = () => globalThis.__store;
    const col = (c) => { if (!db().has(c)) db().set(c, new Map()); return db().get(c); };
    const clone = (d) => JSON.parse(JSON.stringify(d));
    export async function offlineGetById(c, id) { const d = col(c).get(id); return d ? { data: clone(d) } : null; }
    export async function offlineCreate(c, data) {
      if (globalThis.__failCreate === c) throw new Error("create failed: " + c);
      const id = data.id || c + "-" + (col(c).size + 1);
      const rec = clone({ ...data, id });
      // an earlier build's store wrote a return's refundMode in capitals
      if (globalThis.__capsRefundMode && rec.refundMode) rec.refundMode = rec.refundMode.toUpperCase();
      col(c).set(id, rec);
      return { documentId: id, data: clone(rec) };
    }
    export async function offlinePatch(c, id, patch) {
      const rec = clone({ ...(col(c).get(id) || {}), ...patch, id });
      col(c).set(id, rec);
      return { data: clone(rec) };
    }
    export async function offlineRemove(c, id) { col(c).delete(id); return { ok: true }; }
  `,
  appShared: `
    export async function reserveShopSerial() { globalThis.__serial = (globalThis.__serial || 0) + 1; return globalThis.__serial; }
    export function deviceSerialTag() { return "XX"; }
  `,
};
const here = fileURLToPath(new URL(".", import.meta.url));
const outDir = mkdtempSync(join(tmpdir(), "s4-returns-post-"));
const outFile = join(outDir, "bundle.mjs");
await build({
  stdin: {
    contents: 'export * from "./returnsPost.js"; export { applyPartyReturnCreditToInvoice } from "./returnsCreditSettle.js"; export { buildGlobalLedger, balances } from "../ledger/globalLedger.js"; export { partyReturnCredit } from "./returnsDomain.js";',
    resolveDir: here, loader: "js",
  },
  bundle: true, format: "esm", platform: "node", outfile: outFile, logLevel: "silent",
  plugins: [{
    name: "stub-store",
    setup(b) {
      b.onResolve({ filter: /offline\/offlineRepository$|shared\/appShared\.jsx$/ }, (a) => ({
        path: a.path.includes("appShared") ? "appShared" : "offlineRepository", namespace: "stub",
      }));
      b.onLoad({ filter: /.*/, namespace: "stub" }, (a) => ({ contents: STUBS[a.path], loader: "js" }));
    },
  }],
});
const { applyPartyReturnCreditToInvoice, balances, buildGlobalLedger, buildReturnCore, convertRefundToAdvance, lineValue, partyReturnCredit, payReturnAdvance, refundConvertBlock, returnDraftItems, reverseReturnEffects, saveReturn } = await import(pathToFileURL(outFile).href);
test.after(() => rmSync(outDir, { recursive: true, force: true }));

const NOW = "2026-12-03T10:00:00.000Z";
const user = { uid: "u1" };
const profile = { personName: "Owner" };

// Bill lines total 500 but the bill is 475: the 5% bill discount is spread over the returned lines.
const si = {
  id: "si1", shopId: "S1", invoiceNo: "SI-1", invoiceDate: "2026-12-01", status: "partial",
  customerId: "c1", customerName: "Star", customerMobile: "050",
  grandTotal: 475, amountPaid: 400, balanceDue: 75,
  items: [
    { productId: "p1", name: "Filter", code: "F1", qty: 4, unit: "Pcs", lineTotal: 400, vatAmt: 20 },
    { productId: "p2", name: "Oil", code: "O1", qty: 2, unit: "Ltr", unitFactor: 1, lineTotal: 100, vatAmt: 6, serialNo: "SN9" },
  ],
};
const pickedOf = (inv, qtyByLine, vatKey) => Object.entries(qtyByLine).map(([idx, qty]) => {
  const i = Number(idx);
  return { it: inv.items[i], idx: i, qty, ...lineValue(inv, i, qty, vatKey) };
});
const totalsOf = (picked) => ({
  total: Math.round(picked.reduce((t, l) => t + l.amount, 0) * 100) / 100,
  totalVat: Math.round(picked.reduce((t, l) => t + l.vat, 0) * 100) / 100,
});

test("sales return payload is the same as the ReturnsTab save built it", () => {
  const picked = pickedOf(si, { 0: 1, 1: 1 }, "vatAmt");
  const { total, totalVat } = totalsOf(picked);
  const core = buildReturnCore({
    kind: "sales", shopId: "S1", returnNo: "SR-0001", returnDate: "2026-12-03", bill: si,
    items: returnDraftItems(picked, {}), valueNote: null, total, totalVat,
    settlement: { appliedToInvoice: 75, refundAmount: 67.5, appliedAllocations: [{ invoiceId: "si1", invoiceNo: "SI-1", supplierInvoiceNo: "", amount: 75 }] },
    refundMethod: "cash", reason: " Damaged ", locationFields: {}, nowIso: NOW, uid: "u1",
  });
  assert.deepEqual(core, {
    shopId: "S1", returnNo: "SR-0001", returnDate: "2026-12-03", kind: "sales",
    invoiceId: "si1", invoiceNo: "SI-1", supplierInvoiceNo: "", invoiceDate: "2026-12-01",
    partyId: "c1", partyName: "Star", partyMobile: "050",
    items: [
      { lineIndex: 0, productId: "p1", name: "Filter", code: "F1", brand: "", qty: 1, unit: "Pcs", unitFactor: 1, rate: 95, amount: 95, vatAmt: 4.75 },
      { lineIndex: 1, productId: "p2", name: "Oil", code: "O1", brand: "", qty: 1, unit: "Ltr", unitFactor: 1, rate: 47.5, amount: 47.5, vatAmt: 2.85, serialNo: "SN9" },
    ],
    subtotal: 134.9, totalVat: 7.6, total: 142.5,
    appliedToInvoice: 75, appliedAllocations: [{ invoiceId: "si1", invoiceNo: "SI-1", supplierInvoiceNo: "", amount: 75 }],
    refundAmount: 67.5, refundMethod: "cash",
    reason: "Damaged", status: "confirmed",
    refundVoucherId: null, refundVoucherNo: "", refundVoucherCol: "",
    updatedAt: NOW, updatedBy: "u1",
  });
  assert.equal("refundMode" in core, false);
});

test("purchase return and value note payloads are the same as before", () => {
  const pi = {
    id: "pi1", invoiceNo: "PI-1", supplierInvoiceNo: "V-77", invoiceDate: "2026-11-20", status: "paid",
    vendorId: "v1", vendorName: "Gulf", vendorMobile: "055", purchaseOrderId: "po1", purchaseOrderNo: "PO-1",
    goodsReceiptId: "g1", goodsReceiptNo: "GRN-1", grandTotal: 210, amountPaid: 210,
    items: [{ productId: "p1", name: "Filter", code: "F1", brand: "Bosch", qty: 10, unit: "Pcs", lineTotal: 210, taxAmt: 10, batchNo: "B1" }],
  };
  const picked = pickedOf(pi, { 0: 2 }, "taxAmt");
  const { total, totalVat } = totalsOf(picked);
  const settlement = { appliedToInvoice: 0, refundAmount: 42, appliedAllocations: [] };
  const core = buildReturnCore({
    kind: "purchase", shopId: "S1", returnNo: "PR-0004", returnDate: "2026-12-02", bill: pi,
    items: returnDraftItems(picked, { 0: " S-1 " }), total, totalVat, settlement,
    refundMethod: "bank_transfer", reason: "", locationFields: { locationId: "L2", locationName: "Back" }, nowIso: NOW, uid: "u1",
  });
  assert.deepEqual(core, {
    shopId: "S1", returnNo: "PR-0004", returnDate: "2026-12-02", kind: "purchase",
    invoiceId: "pi1", invoiceNo: "PI-1", supplierInvoiceNo: "V-77", invoiceDate: "2026-11-20",
    partyId: "v1", partyName: "Gulf", partyMobile: "055",
    purchaseOrderId: "po1", purchaseOrderNo: "PO-1", goodsReceiptId: "g1", goodsReceiptNo: "GRN-1",
    items: [{ lineIndex: 0, productId: "p1", name: "Filter", code: "F1", brand: "Bosch", qty: 2, unit: "Pcs", unitFactor: 1, rate: 21, amount: 42, vatAmt: 2, batchNo: "B1", serialNo: "S-1" }],
    subtotal: 40, totalVat: 2, total: 42,
    appliedToInvoice: 0, appliedAllocations: [],
    refundAmount: 42, refundMethod: "bank_transfer",
    reason: "", status: "confirmed",
    refundVoucherId: null, refundVoucherNo: "", refundVoucherCol: "",
    locationId: "L2", locationName: "Back",
    updatedAt: NOW, updatedBy: "u1",
  });

  const note = buildReturnCore({
    kind: "purchase", shopId: "S1", returnNo: "PR-0005", returnDate: "2026-12-02", bill: pi, items: [],
    valueNote: { vatPerc: 5 }, total: 21, totalVat: 1, settlement: { appliedToInvoice: 0, refundAmount: 0, appliedAllocations: [] },
    refundMethod: "cash", reason: "Rate diff", nowIso: NOW, uid: "u1",
  });
  assert.equal(note.noteType, "value");
  assert.equal(note.vatPerc, 5);
  assert.deepEqual(note.items, []);
  assert.equal(note.refundMethod, "");
});

const freshStore = () => {
  globalThis.__store = new Map([["salesInvoices", new Map([["si1", JSON.parse(JSON.stringify(si))]])]]);
  globalThis.__serial = 0;
  globalThis.__failCreate = null;
  globalThis.__capsRefundMode = false;
};
const ctx = { kind: "sales", shopId: "S1", user, profile, isOwner: true, invoices: [si] };
const stored = (c, id) => globalThis.__store.get(c)?.get(id);
const saveArgs = (qty) => {
  const picked = pickedOf(si, { 0: qty }, "vatAmt");
  return { inv: si, returnDate: "2026-12-03", picked, serials: {}, ...totalsOf(picked), refundMethod: "cash", reason: "Damaged", returns: [], nextReturnNo: async () => "SR-0001" };
};

test("save settles the bill due first and refunds the rest with a linked voucher", async () => {
  freshStore();
  // 2 filters = 190: 75 closes the bill due, 115 is refunded in cash.
  const { saved } = await saveReturn(ctx, saveArgs(2));
  assert.equal(saved.appliedToInvoice, 75);
  assert.equal(saved.refundAmount, 115);
  const bill = stored("salesInvoices", "si1");
  assert.deepEqual([bill.amountPaid, bill.balanceDue, bill.status, bill.settleKind], [475, 0, "paid", "return"]);
  const voucher = stored("salesReceipts", saved.refundVoucherId);
  assert.equal(saved.refundVoucherCol, "salesReceipts");
  assert.deepEqual([voucher.isRefund, voucher.returnId, voucher.totalAmount, voucher.method, voucher.allocations.length], [true, saved.id, 115, "cash", 0]);
  assert.equal(stored("salesReturns", saved.id).refundVoucherNo, voucher.receiptNo);

  await reverseReturnEffects(ctx, saved, NOW);
  const back = stored("salesInvoices", "si1");
  assert.deepEqual([back.amountPaid, back.balanceDue, back.status, back.settleKind], [400, 75, "partial", ""]);
  assert.equal(stored("salesReceipts", saved.refundVoucherId).status, "cancelled");
});

test("edit updates the same return in place", async () => {
  freshStore();
  const first = (await saveReturn(ctx, saveArgs(2))).saved;
  const { saved } = await saveReturn(ctx, { ...saveArgs(1), editing: first, returns: [first], nextReturnNo: async () => "SR-NEW" });
  assert.equal(saved.id, first.id);
  assert.equal(saved.returnNo, "SR-0001");
  assert.equal(saved.total, 95);
  assert.equal(stored("salesInvoices", "si1").amountPaid, 475);
  assert.equal(stored("salesReceipts", first.refundVoucherId).status, "cancelled");
  assert.equal(stored("salesReceipts", saved.refundVoucherId).totalAmount, 20);
});

test("a failed refund voucher drops the new return and restores the bill", async () => {
  freshStore();
  globalThis.__failCreate = "salesReceipts";
  await assert.rejects(saveReturn(ctx, saveArgs(2)), /create failed/);
  assert.equal(globalThis.__store.get("salesReturns").size, 0);
  const bill = stored("salesInvoices", "si1");
  assert.deepEqual([bill.amountPaid, bill.status, bill.settleKind], [400, "partial", ""]);
});

test("over-return is refused before anything is written", async () => {
  freshStore();
  await assert.rejects(saveReturn(ctx, saveArgs(5)), (e) => e.code === "INVALID");
  assert.equal(globalThis.__store.has("salesReturns"), false);
  assert.equal(stored("salesInvoices", "si1").amountPaid, 400);
});

test("advance: the refund stays on the customer with no voucher until it is paid out", async () => {
  freshStore();
  const { saved } = await saveReturn(ctx, { ...saveArgs(2), refundMode: "advance" });
  assert.deepEqual([saved.refundAmount, saved.refundMode, saved.refundMethod, saved.refundVoucherId], [115, "advance", "", null]);
  assert.equal(globalThis.__store.has("salesReceipts"), false);
  assert.equal(stored("salesReturns", saved.id).refundMode, "advance");
  assert.equal(stored("salesInvoices", "si1").amountPaid, 475);

  await assert.rejects(payReturnAdvance(ctx, saved, { method: "", payDate: "2026-12-10" }), (e) => e.code === "METHOD");
  const paid = await payReturnAdvance(ctx, saved, { method: "bank_transfer", payDate: "2026-12-10" });
  assert.deepEqual([paid.refundMode, paid.refundMethod, paid.refundPaidDate], ["paid", "bank_transfer", "2026-12-10"]);
  const voucher = stored("salesReceipts", paid.refundVoucherId);
  assert.deepEqual([voucher.isRefund, voucher.returnId, voucher.totalAmount, voucher.method, voucher.receiptDate], [true, saved.id, 115, "bank_transfer", "2026-12-10"]);
  assert.equal(stored("salesReturns", saved.id).refundVoucherNo, voucher.receiptNo);
  await assert.rejects(payReturnAdvance(ctx, paid, { method: "cash", payDate: "2026-12-11" }), (e) => e.code === "NOT_ADVANCE");

  // Cancelling the return afterwards cancels the payout voucher too.
  await reverseReturnEffects(ctx, paid, NOW);
  assert.equal(stored("salesReceipts", paid.refundVoucherId).status, "cancelled");
});

test("editing an advance to paid now creates the voucher and drops the advance mark", async () => {
  freshStore();
  const first = (await saveReturn(ctx, { ...saveArgs(2), refundMode: "advance" })).saved;
  const { saved } = await saveReturn(ctx, { ...saveArgs(2), editing: first, returns: [first] });
  // "paid" is written, not removed, so the cloud copy (a merge of the patch) loses the advance mark too.
  assert.equal(stored("salesReturns", first.id).refundMode, "paid");
  assert.equal(saved.refundMode, "paid");
  assert.equal(stored("salesReceipts", saved.refundVoucherId).totalAmount, 115);
});

test("a supplier advance is used on the next purchase bill without cash", async () => {
  globalThis.__store = new Map();
  const pr = { id: "pr1", status: "confirmed", returnNo: "PR-1", returnDate: "2026-12-01", invoiceId: "pi1", invoiceNo: "PI-1", partyId: "v1", partyName: "Gulf",
    total: 84, appliedToInvoice: 0, appliedAllocations: [], refundAmount: 84, refundMethod: "", refundMode: "advance", refundVoucherId: null };
  globalThis.__store.set("purchaseReturns", new Map([["pr1", pr]]));
  const plan = await applyPartyReturnCreditToInvoice({ returns: [pr], partyId: "v1", partyName: "Gulf", invoiceId: "pi2", invoiceNo: "PI-2", amount: 50, returnCol: "purchaseReturns", user });
  assert.equal(plan.applied, 50);
  const after = stored("purchaseReturns", "pr1");
  assert.deepEqual([after.refundAmount, after.appliedToInvoice, after.refundMode], [34, 50, "advance"]);
  assert.deepEqual(after.appliedAllocations, [{ invoiceId: "pi2", invoiceNo: "PI-2", supplierInvoiceNo: "", amount: 50 }]);
  assert.equal(globalThis.__store.has("purchasePayments"), false);
});

test("applying credit to a bill skips refunds already paid and never cancels their voucher", async () => {
  globalThis.__store = new Map();
  const paidPr = { id: "pr0", status: "confirmed", returnNo: "PR-0", returnDate: "2026-11-01", invoiceId: "pi1", partyId: "v1", partyName: "Gulf",
    total: 100, appliedToInvoice: 0, appliedAllocations: [], refundAmount: 100, refundMethod: "cash", refundVoucherId: "pv0", refundVoucherCol: "purchasePayments" };
  globalThis.__store.set("purchaseReturns", new Map([["pr0", paidPr]]));
  globalThis.__store.set("purchasePayments", new Map([["pv0", { id: "pv0", status: "active", isRefund: true, totalAmount: 100 }]]));
  const plan = await applyPartyReturnCreditToInvoice({ returns: [paidPr], partyId: "v1", partyName: "Gulf", invoiceId: "pi2", invoiceNo: "PI-2", amount: 100, returnCol: "purchaseReturns", user });
  assert.equal(plan.applied, 0);
  assert.equal(stored("purchasePayments", "pv0").status, "active");
  assert.deepEqual([stored("purchaseReturns", "pr0").refundAmount, stored("purchaseReturns", "pr0").refundVoucherId], [100, "pv0"]);
});

test("convert refund to advance: voucher cancelled, ledger cash comes back, the credit stays and becomes usable", async () => {
  freshStore();
  // Fully paid bill, goods returned, refund 190 recorded as paid cash (voucher) - but it was never handed over.
  const bill = stored("salesInvoices", "si1");
  Object.assign(bill, { amountPaid: 475, balanceDue: 0, status: "paid" });
  const { saved } = await saveReturn(ctx, saveArgs(2));
  assert.deepEqual([saved.appliedToInvoice, saved.refundAmount], [0, 190]);
  const ledgerOf = () => {
    const rows = (c) => [...(globalThis.__store.get(c)?.values() || [])];
    const { postings } = buildGlobalLedger({ salesInvoices: rows("salesInvoices"), salesReturns: rows("salesReturns"), receipts: rows("salesReceipts") },
      { shopId: "S1", customers: [{ id: "c1", customerName: "Star" }] });
    return balances(postings);
  };
  const before = ledgerOf();
  assert.equal(before.get("c:c1"), 0);

  const updated = await convertRefundToAdvance(ctx, saved);
  assert.deepEqual([updated.refundMode, updated.refundMethod, updated.refundVoucherId, updated.refundConvertedVoucherNo], ["advance", "", null, saved.refundVoucherNo]);
  assert.equal(stored("salesReceipts", saved.refundVoucherId).status, "cancelled");
  const doc = stored("salesReturns", saved.id);
  assert.deepEqual([doc.refundMode, doc.refundAmount, doc.refundVoucherId], ["advance", 190, null]);

  const after = ledgerOf();
  assert.equal(after.get("a:cash in hand") - before.get("a:cash in hand"), 190); // the refund no longer left the till
  assert.equal(after.get("c:c1"), -190); // the shop still owes the customer 190
  assert.equal(partyReturnCredit([doc], "c1", "Star"), 190);
});

test("convert is blocked only when there is no refund part left", async () => {
  const base = { id: "x", status: "confirmed", returnNo: "SR-9", refundAmount: 50, appliedToInvoice: 0, refundVoucherId: "rv9", refundVoucherCol: "salesReceipts" };
  assert.equal(refundConvertBlock(base), "");
  assert.equal(refundConvertBlock({ ...base, appliedToInvoice: 10 }), "");
  assert.equal(refundConvertBlock({ ...base, refundMode: "advance" }), "ALREADY_ADVANCE");
  assert.equal(refundConvertBlock({ ...base, refundAmount: 0, appliedToInvoice: 50 }), "NO_REFUND");
  assert.equal(refundConvertBlock({ ...base, status: "cancelled" }), "CANCELLED");
  freshStore();
  globalThis.__store.set("salesReceipts", new Map([["rv9", { id: "rv9", status: "active" }]]));
  await assert.rejects(convertRefundToAdvance(ctx, { ...base, refundAmount: 0, appliedToInvoice: 50 }), (e) => e.code === "NO_REFUND");
  assert.equal(stored("salesReceipts", "rv9").status, "active");
});

test("convert on a partly paid bill: only the 115 refund moves, the 75 applied to the bill stays", async () => {
  freshStore();
  // Bill 475, 400 paid (75 due). Return of 2 filters = 190: 75 clears the due, 115 recorded as a cash refund.
  const { saved } = await saveReturn(ctx, saveArgs(2));
  assert.deepEqual([saved.appliedToInvoice, saved.refundAmount], [75, 115]);
  const rows = (c) => [...(globalThis.__store.get(c)?.values() || [])];
  const ledgerOf = () => {
    const { postings } = buildGlobalLedger({ salesInvoices: rows("salesInvoices"), salesReturns: rows("salesReturns"), receipts: rows("salesReceipts") },
      { shopId: "S1", customers: [{ id: "c1", customerName: "Star" }] });
    return { bal: balances(postings), postings };
  };
  const before = ledgerOf();
  const billBefore = { ...stored("salesInvoices", "si1") };
  const allocBefore = JSON.parse(JSON.stringify(stored("salesReturns", saved.id).appliedAllocations));

  const updated = await convertRefundToAdvance(ctx, saved);
  assert.equal(updated.refundMode, "advance");

  const after = ledgerOf();
  assert.equal(after.bal.get("a:cash in hand") - before.bal.get("a:cash in hand"), 115);
  assert.equal(after.bal.get("c:c1") - before.bal.get("c:c1"), -115);
  assert.equal(after.bal.get("a:sales return"), before.bal.get("a:sales return"));
  assert.equal(after.bal.get("a:vat output"), before.bal.get("a:vat output"));

  const doc = stored("salesReturns", saved.id);
  assert.deepEqual([doc.appliedToInvoice, doc.refundAmount, doc.refundMode], [75, 115, "advance"]);
  assert.deepEqual(doc.appliedAllocations, allocBefore);
  const bill = stored("salesInvoices", "si1");
  assert.deepEqual([bill.amountPaid, bill.balanceDue, bill.status, bill.settleKind], [billBefore.amountPaid, billBefore.balanceDue, billBefore.status, billBefore.settleKind]);
  // The bill's settlement by the applied 75 is still not cash, before and after.
  const billCash = (p) => p.postings.filter((x) => x.no === "SI-1" && x.type === "saleReceipt").reduce((t, x) => t + x.dr, 0);
  assert.equal(billCash(after), billCash(before));
  assert.equal(partyReturnCredit([doc], "c1", "Star"), 115);
});

test("advance stored as ADVANCE (an earlier build's capitals) still makes no refund voucher", async () => {
  freshStore();
  globalThis.__capsRefundMode = true;
  const { saved } = await saveReturn(ctx, { ...saveArgs(2), refundMode: "advance" });
  assert.equal(stored("salesReturns", saved.id).refundMode, "ADVANCE");
  assert.deepEqual([saved.refundAmount, saved.refundMethod, saved.refundVoucherId], [115, "", null]);
  assert.equal(globalThis.__store.has("salesReceipts"), false);
  // and a caller passing the capital word gets an advance too
  freshStore();
  const second = (await saveReturn(ctx, { ...saveArgs(2), refundMode: "ADVANCE" })).saved;
  assert.deepEqual([second.refundMode, second.refundVoucherId], ["advance", null]);
  assert.equal(globalThis.__store.has("salesReceipts"), false);
});
