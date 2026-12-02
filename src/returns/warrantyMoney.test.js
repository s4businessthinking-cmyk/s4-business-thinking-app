import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build } from "esbuild";

// warrantyMoney.js / returnsPost.js are browser modules, bundled with the app's own esbuild. Only the local store
// (offlineRepository) and the shop serial (appShared.jsx, which needs Firebase) are in-memory; the rest runs as shipped.
const STUBS = {
  offlineRepository: `
    const db = () => globalThis.__store;
    const col = (c) => { if (!db().has(c)) db().set(c, new Map()); return db().get(c); };
    const clone = (d) => JSON.parse(JSON.stringify(d));
    export async function offlineGetById(c, id) { const d = col(c).get(id); return d ? { data: clone(d) } : null; }
    export async function offlineList(c) { return { records: [...col(c).entries()].map(([id, d]) => ({ document_id: id, data: clone(d) })) }; }
    export async function offlineCreate(c, data) {
      const id = data.id || c + "-" + (col(c).size + 1);
      col(c).set(id, clone({ ...data, id }));
      globalThis.__writes.push({ op: "create", c, id, data: clone(data) });
      return { documentId: id, data: clone({ ...data, id }) };
    }
    export async function offlinePatch(c, id, patch) {
      const rec = clone({ ...(col(c).get(id) || {}), ...patch, id });
      col(c).set(id, rec);
      globalThis.__writes.push({ op: "patch", c, id, data: clone(patch) });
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
const outDir = mkdtempSync(join(tmpdir(), "s4-warranty-money-"));
const outFile = join(outDir, "bundle.mjs");
await build({
  stdin: {
    contents: [
      'export * from "./warrantyMoney.js";',
      'export { reverseReturnEffects, saveReturn } from "./returnsPost.js";',
      'export { buildGlobalLedger, balances } from "../ledger/globalLedger.js";',
      'export { computeStockMap } from "../inventory/stockMath.js";',
    ].join("\n"),
    resolveDir: here, loader: "js",
  },
  bundle: true, format: "esm", platform: "node", outfile: outFile, logLevel: "silent", loader: { ".js": "jsx", ".jsx": "jsx" }, jsx: "automatic",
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
const M = await import(pathToFileURL(outFile).href);
test.after(() => rmSync(outDir, { recursive: true, force: true }));

const S = "s1";
const claim = { id: "wc1", claimNo: "WC-1", status: "sent", productId: "bat", productName: "Battery 70Ah", qty: 1, serialNo: "SN-1",
  invoiceId: "si1", invoiceNo: "SI-1", customerId: "c1", customerName: "Star", vendorId: "v1", vendorName: "Gulf" };
const si = { id: "si1", shopId: S, invoiceNo: "SI-1", invoiceDate: "2026-11-01", status: "paid", customerId: "c1", customerName: "Star",
  grandTotal: 315, totalVat: 15, amountPaid: 315, paymentMethod: "cash",
  items: [{ productId: "oil", name: "Oil", qty: 1, lineTotal: 105, vatAmt: 5 }, { productId: "bat", name: "Battery 70Ah", qty: 1, lineTotal: 210, vatAmt: 10 }] };
const pi = (id, date, qty) => ({ id, shopId: S, invoiceNo: id.toUpperCase(), invoiceDate: date, status: "paid", vendorId: "v1", vendorName: "Gulf",
  grandTotal: 168 * qty, totalTax: 8 * qty, amountPaid: 168 * qty, paymentMethod: "cash",
  items: [{ productId: "bat", name: "Battery 70Ah", qty, unitCost: 160, lineTotal: 168 * qty, taxAmt: 8 * qty }] });

test("return lines take the claim's product and qty off its bill at the bill's own price and VAT", () => {
  const res = M.warrantyReturnLines({ kind: "sales", claim, invoice: si });
  assert.deepEqual(res.picked.map((l) => [l.idx, l.qty, l.amount, l.vat]), [[1, 1, 210, 10]]);
  assert.deepEqual([res.total, res.totalVat], [210, 10]);
});

test("no bill, wrong product, nothing left to return or a cancelled bill is refused with a reason", () => {
  assert.equal(M.warrantyReturnLines({ kind: "sales", claim, invoice: null }).error, "NO_BILL");
  assert.equal(M.warrantyReturnLines({ kind: "sales", claim: { ...claim, productId: "x" }, invoice: si }).error, "NO_LINE");
  assert.equal(M.warrantyReturnLines({ kind: "sales", claim, invoice: { ...si, status: "cancelled" } }).error, "BILL_NOT_RETURNABLE");
  const prior = [{ id: "sr0", status: "confirmed", invoiceId: "si1", items: [{ lineIndex: 1, qty: 1 }] }];
  assert.deepEqual(M.warrantyReturnLines({ kind: "sales", claim, invoice: si, returns: prior }), { error: "OVER_QTY", returnable: 0 });
});

test("vendor bill picker: the company's bills that still hold the product, newest first", () => {
  const prior = [{ id: "pr0", status: "confirmed", invoiceId: "pi-old", items: [{ lineIndex: 0, qty: 2 }] }];
  const bills = M.warrantyVendorBills({
    claim, returns: prior,
    invoices: [pi("pi-old", "2026-09-01", 2), pi("pi-mid", "2026-10-01", 1), pi("pi-new", "2026-11-01", 3),
      { ...pi("pi-other", "2026-11-05", 1), vendorId: "v2" }, { ...pi("pi-void", "2026-11-06", 1), status: "cancelled" }],
  });
  assert.deepEqual(bills.map((b) => [b.invoice.id, b.total]), [["pi-new", 168], ["pi-mid", 168]]);
});

const freshStore = () => {
  globalThis.__store = new Map([["salesInvoices", new Map([["si1", JSON.parse(JSON.stringify(si))]])]]);
  globalThis.__writes = [];
  globalThis.__serial = 0;
};
const ctxOf = (kind, invoices) => ({ kind, shopId: S, user: { uid: "u1" }, profile: { personName: "Owner" }, isOwner: true, invoices });

test("customer money back is a Sales Return linked to the claim: credit, VAT reversal and cash refund, no warranty mark", async () => {
  freshStore();
  const lines = M.warrantyReturnLines({ kind: "sales", claim, invoice: si });
  const { saved } = await M.saveReturn(ctxOf("sales", [si]), {
    inv: si, returnDate: "2026-12-03", picked: lines.picked, serials: { 1: claim.serialNo }, total: lines.total, totalVat: lines.totalVat,
    refundMethod: "cash", refundMode: "paid", reason: "Guarantee claim WC-1", extraFields: M.warrantyReturnLink(claim), returns: [],
    nextReturnNo: async () => "SR-0001",
  });
  assert.deepEqual([saved.warrantyClaimId, saved.warrantyClaimNo, saved.total, saved.totalVat, saved.refundAmount], ["wc1", "WC-1", 210, 10, 210]);
  assert.equal(saved.items[0].serialNo, "SN-1");
  assert.equal(M.claimLinkedReturn([saved], claim)?.id, saved.id);

  const rows = (c) => [...(globalThis.__store.get(c)?.values() || [])];
  const { postings } = M.buildGlobalLedger({ salesInvoices: rows("salesInvoices"), salesReturns: rows("salesReturns"), receipts: rows("salesReceipts") },
    { shopId: S, customers: [{ id: "c1", customerName: "Star" }] });
  const b = M.balances(postings);
  assert.equal(b.get("a:sales return"), 200);
  assert.equal(b.get("a:vat output"), -5); // 15 on the sale, 10 back
  assert.equal(b.get("c:c1"), 0); // paid bill, cash refund
  assert.equal(b.get("a:cash in hand"), 315 - 210);
  // Nothing wrote a warranty settle mark or touched amountPaid outside the return's own settlement (bill was paid: none).
  assert.equal(globalThis.__writes.some((w) => w.data.settleKind === "warranty"), false);
  assert.equal(globalThis.__writes.some((w) => w.c === "salesInvoices"), false);
});

test("company takes the unit back and pays: Purchase Return on its bill; with the Sales Return stock nets to zero", async () => {
  freshStore();
  const bill = pi("pi-new", "2026-11-01", 3);
  globalThis.__store.set("purchaseInvoices", new Map([[bill.id, JSON.parse(JSON.stringify(bill))]]));
  const sLines = M.warrantyReturnLines({ kind: "sales", claim, invoice: si });
  const sr = (await M.saveReturn(ctxOf("sales", [si]), {
    inv: si, returnDate: "2026-12-03", picked: sLines.picked, total: sLines.total, totalVat: sLines.totalVat,
    refundMethod: "cash", refundMode: "advance", reason: "Guarantee claim WC-1", extraFields: M.warrantyReturnLink(claim), returns: [],
    nextReturnNo: async () => "SR-0001",
  })).saved;
  const [{ invoice }] = M.warrantyVendorBills({ claim, invoices: [bill], returns: [] });
  const pLines = M.warrantyReturnLines({ kind: "purchase", claim, invoice, returns: [] });
  const pr = (await M.saveReturn(ctxOf("purchase", [bill]), {
    inv: invoice, returnDate: "2026-12-04", picked: pLines.picked, total: pLines.total, totalVat: pLines.totalVat,
    refundMethod: "bank_transfer", refundMode: "paid", reason: "Guarantee claim WC-1", extraFields: M.warrantyReturnLink(claim), returns: [],
    nextReturnNo: async () => "PR-0001",
  })).saved;
  assert.deepEqual([pr.warrantyClaimId, pr.total, pr.totalVat, pr.refundAmount, pr.supplierInvoiceNo], ["wc1", 168, 8, 168, ""]);
  assert.equal(M.claimLinkedReturn([pr], claim)?.id, pr.id);

  const rows = (c) => [...(globalThis.__store.get(c)?.values() || [])];
  const { postings } = M.buildGlobalLedger({
    salesInvoices: rows("salesInvoices"), purchaseInvoices: rows("purchaseInvoices"), salesReturns: rows("salesReturns"),
    purchaseReturns: rows("purchaseReturns"), receipts: rows("salesReceipts"), payments: rows("purchasePayments"),
  }, { shopId: S, customers: [{ id: "c1", customerName: "Star" }], vendors: [{ id: "v1", vendorName: "Gulf" }] });
  const b = M.balances(postings);
  assert.equal(b.get("a:purchase return"), -160);
  assert.equal(b.get("v:v1"), 0); // paid bill, company paid back by bank
  assert.equal(b.get("c:c1"), -210); // customer's money kept as an advance
  assert.equal(b.get("a:vat input"), 24 - 8);

  const products = [{ id: "bat", name: "Battery 70Ah", unit: "Pcs" }, { id: "oil", name: "Oil", unit: "Pcs" }];
  const stock = (extras) => M.computeStockMap(products, [bill], [si], S, [], { salesReturns: [], purchaseReturns: [], stockAdjustments: [], warrantyClaims: [], ...extras }).get("bat");
  assert.equal(stock({}), 2); // bought 3, sold 1
  assert.equal(stock({ salesReturns: [sr] }), 3); // the customer's unit came back
  assert.equal(stock({ salesReturns: [sr], purchaseReturns: [pr] }), 2); // and went to the company: nets to zero
  assert.equal(globalThis.__writes.some((w) => w.data.settleKind === "warranty"), false);
});

test("regression: settling a claim never writes amountPaid itself or settleKind warranty", async () => {
  // Bill with 100 still due: the claim's Sales Return settles that due first (the standard return settlement).
  const due = { ...si, status: "partial", amountPaid: 215, balanceDue: 100 };
  globalThis.__store = new Map([["salesInvoices", new Map([["si1", JSON.parse(JSON.stringify(due))]])]]);
  globalThis.__writes = [];
  const lines = M.warrantyReturnLines({ kind: "sales", claim, invoice: due });
  const { saved } = await M.saveReturn(ctxOf("sales", [due]), {
    inv: due, returnDate: "2026-12-03", picked: lines.picked, total: lines.total, totalVat: lines.totalVat,
    refundMethod: "cash", refundMode: "paid", reason: "Guarantee claim WC-1", extraFields: M.warrantyReturnLink(claim), returns: [],
    nextReturnNo: async () => "SR-0002",
  });
  assert.deepEqual([saved.appliedToInvoice, saved.refundAmount], [100, 110]);
  const billWrites = globalThis.__writes.filter((w) => w.c === "salesInvoices" || w.c === "purchaseInvoices");
  assert.equal(billWrites.length, 1);
  assert.deepEqual([billWrites[0].data.amountPaid, billWrites[0].data.settleKind], [315, "return"]); // 215 + the return's 100, marked as a return
  assert.equal(globalThis.__writes.some((w) => w.data.settleKind === "warranty"), false);

  // The claim screen and money module never touch a bill directly, and the old bill debit/credit writers are gone.
  for (const f of ["WarrantyClaimTab.jsx", "warrantyMoney.js"]) {
    const src = readFileSync(join(here, f), "utf8");
    assert.doesNotMatch(src, /amountPaid\s*:|byWarranty|applyWarranty|offline(Patch|Create)\(\s*"(salesInvoices|purchaseInvoices)"/, f);
  }
  assert.equal(existsSync(join(here, "warrantyCustomerSettleApply.js")), false);
  assert.equal(existsSync(join(here, "warrantyVendorSettleApply.js")), false);
});

test("replacement with no money (Option A): stock in at replaced, out at delivered; no cash, no VAT, no party", () => {
  const bill = pi("pi-new", "2026-11-01", 3);
  const products = [{ id: "bat", name: "Battery 70Ah", unit: "Pcs", averageCost: 160 }, { id: "oil", name: "Oil", unit: "Pcs" }];
  const at = (status) => ({ ...claim, shopId: S, status, replacedDate: "2026-12-05", claimDate: "2026-12-01" });
  const stock = (c) => M.computeStockMap(products, [bill], [si], S, [], { salesReturns: [], purchaseReturns: [], stockAdjustments: [], warrantyClaims: [c] }).get("bat");
  assert.deepEqual(["received", "sent", "replaced", "delivered", "cancelled"].map((st) => stock(at(st))), [2, 2, 3, 2, 2]);

  const accountsTouched = (c) => {
    const { postings } = M.buildGlobalLedger({ salesInvoices: [], purchaseInvoices: [], warrantyClaims: [c] },
      { shopId: S, products, customers: [{ id: "c1", customerName: "Star" }], vendors: [{ id: "v1", vendorName: "Gulf" }] });
    return [...new Set(postings.map((p) => p.key))].sort();
  };
  // While the new unit sits at the shop its value is stock (Purchase / Warranty Replacement Stock) - never cash, VAT or the parties.
  assert.deepEqual(accountsTouched(at("replaced")), ["a:purchase", "a:warranty replacement stock"]);
  assert.deepEqual(accountsTouched(at("delivered")), []);
  assert.deepEqual(accountsTouched(at("sent")), []);
});

test("sales return + company replacement on one claim is blocked unless a purchase return sends the old unit out", () => {
  const sr = { id: "sr1", status: "confirmed", warrantyClaimId: "wc1" };
  const pr = { id: "pr1", status: "confirmed", warrantyClaimId: "wc1" };
  const at = (status) => ({ ...claim, status });
  assert.equal(M.claimStockConflict({ action: "replace", claim: at("sent"), salesReturns: [sr] }), "CUSTOMER_REFUNDED");
  assert.equal(M.claimStockConflict({ action: "replace", claim: at("sent"), salesReturns: [sr], purchaseReturns: [pr] }), "");
  assert.equal(M.claimStockConflict({ action: "replace", claim: at("sent"), salesReturns: [{ ...sr, status: "cancelled" }] }), "");
  assert.equal(M.claimStockConflict({ action: "replace", claim: at("sent") }), "");
  assert.equal(M.claimStockConflict({ action: "salesReturn", claim: at("replaced") }), "ALREADY_REPLACED");
  assert.equal(M.claimStockConflict({ action: "salesReturn", claim: at("delivered") }), "ALREADY_REPLACED");
  assert.equal(M.claimStockConflict({ action: "salesReturn", claim: at("delivered"), purchaseReturns: [pr] }), "");
  assert.equal(M.claimStockConflict({ action: "salesReturn", claim: at("sent") }), "");

  // Why: bought 3, sold 1 = 2 on hand. Customer's unit back (+1) and company's new unit given out at delivery.
  const bill = pi("pi-new", "2026-11-01", 3);
  const products = [{ id: "bat", name: "Battery 70Ah", unit: "Pcs" }, { id: "oil", name: "Oil", unit: "Pcs" }];
  const srDoc = { id: "sr1", shopId: S, status: "confirmed", invoiceId: "si1", warrantyClaimId: "wc1", items: [{ lineIndex: 1, productId: "bat", qty: 1, unit: "Pcs" }] };
  const prDoc = { id: "pr1", shopId: S, status: "confirmed", invoiceId: "pi-new", warrantyClaimId: "wc1", items: [{ lineIndex: 0, productId: "bat", qty: 1, unit: "Pcs" }] };
  const stock = (extras) => M.computeStockMap(products, [bill], [si], S, [], { salesReturns: [], purchaseReturns: [], stockAdjustments: [], warrantyClaims: [], ...extras }).get("bat");
  const delivered = { ...claim, shopId: S, status: "delivered" };
  assert.equal(stock({ salesReturns: [srDoc], warrantyClaims: [delivered] }), 3); // one too high: the blocked case
  assert.equal(stock({ salesReturns: [srDoc], purchaseReturns: [prDoc], warrantyClaims: [delivered] }), 2); // allowed case nets out
});

test("cancelling a claim's return clears the claim link; the money step can be redone with one live link", async () => {
  freshStore();
  globalThis.__store.set("warrantyClaims", new Map([["wc1", { ...claim }]]));
  const ctx = ctxOf("sales", [si]);
  const make = async (no, returns) => {
    const lines = M.warrantyReturnLines({ kind: "sales", claim, invoice: si, returns });
    const { saved } = await M.saveReturn(ctx, {
      inv: si, returnDate: "2026-12-03", picked: lines.picked, total: lines.total, totalVat: lines.totalVat,
      refundMethod: "cash", refundMode: "paid", reason: "Guarantee claim WC-1", extraFields: M.warrantyReturnLink(claim), returns,
      nextReturnNo: async () => no,
    });
    // what WarrantyClaimTab.postClaimReturn stores on the claim
    const c = globalThis.__store.get("warrantyClaims").get("wc1");
    globalThis.__store.get("warrantyClaims").set("wc1", { ...c, salesReturnId: saved.id, salesReturnNo: no });
    return saved;
  };
  const first = await make("SR-0001", []);
  // ReturnsTab.cancelReturn: undo effects, mark cancelled, then free the claim
  await M.reverseReturnEffects(ctx, first, "2026-12-04T00:00:00.000Z");
  const cancelled = { ...first, status: "cancelled" };
  globalThis.__store.get("salesReturns").set(first.id, cancelled);
  const freed = await M.clearClaimReturnLink("sales", cancelled, { user: { uid: "u1" } });
  assert.deepEqual([freed.salesReturnId, freed.salesReturnNo], [null, ""]);
  const stored = globalThis.__store.get("warrantyClaims").get("wc1");
  assert.equal(stored.salesReturnId, null); // written as null, so the cloud copy clears too
  assert.equal(M.claimLinkedReturn([cancelled], claim), null); // money section shows again

  const second = await make("SR-0002", [cancelled]);
  const all = [...globalThis.__store.get("salesReturns").values()];
  assert.deepEqual(all.filter((r) => r.status !== "cancelled" && r.warrantyClaimId === "wc1").map((r) => r.id), [second.id]);
  assert.equal(M.claimLinkedReturn(all, claim).id, second.id);
  assert.equal(globalThis.__store.get("warrantyClaims").get("wc1").salesReturnId, second.id);

  // a stale cancel (claim already points at the new return) leaves the claim alone
  assert.equal(await M.clearClaimReturnLink("sales", cancelled, { user: { uid: "u1" } }), null);
  assert.equal(globalThis.__store.get("warrantyClaims").get("wc1").salesReturnId, second.id);
  assert.equal(await M.clearClaimReturnLink("sales", { id: "x", status: "cancelled" }), null);
});

test("cancelling a claim's purchase return clears purchaseReturnId/No only", async () => {
  globalThis.__store = new Map([["warrantyClaims", new Map([["wc1", { ...claim, salesReturnId: "sr9", salesReturnNo: "SR-9", purchaseReturnId: "pr9", purchaseReturnNo: "PR-9" }]])]]);
  globalThis.__writes = [];
  const c = await M.clearClaimReturnLink("purchase", { id: "pr9", status: "cancelled", warrantyClaimId: "wc1" });
  assert.deepEqual([c.purchaseReturnId, c.purchaseReturnNo, c.salesReturnId, c.salesReturnNo], [null, "", "sr9", "SR-9"]);
});

test("a claim's purchase return cannot be cancelled while the claim is replaced and its sales return is live", async () => {
  const pr = { id: "pr1", returnNo: "PR-1", status: "confirmed", warrantyClaimId: "wc1" };
  const sr = { id: "sr1", returnNo: "SR-1", status: "confirmed", warrantyClaimId: "wc1" };
  const at = (status) => ({ ...claim, status });
  const blocked = { code: "CLAIM_REPLACED", claimNo: "WC-1", salesReturnNo: "SR-1" };
  assert.deepEqual(M.purchaseReturnCancelConflict({ ret: pr, claim: at("replaced"), salesReturns: [sr] }), blocked);
  assert.deepEqual(M.purchaseReturnCancelConflict({ ret: pr, claim: at("delivered"), salesReturns: [sr] }), blocked);
  // allowed: claim not replaced yet, no live sales return, or a purchase return that is not a claim's
  assert.equal(M.purchaseReturnCancelConflict({ ret: pr, claim: at("sent"), salesReturns: [sr] }), null);
  assert.equal(M.purchaseReturnCancelConflict({ ret: pr, claim: at("replaced"), salesReturns: [{ ...sr, status: "cancelled" }] }), null);
  assert.equal(M.purchaseReturnCancelConflict({ ret: pr, claim: at("replaced"), salesReturns: [] }), null);
  assert.equal(M.purchaseReturnCancelConflict({ ret: { ...pr, warrantyClaimId: undefined }, claim: at("replaced"), salesReturns: [sr] }), null);

  // The check ReturnsTab runs before cancelling reads the local store only and writes nothing.
  const bill = pi("pi-new", "2026-11-01", 3);
  const prDoc = { ...pr, shopId: S, invoiceId: "pi-new", total: 168, refundAmount: 168, items: [{ lineIndex: 0, productId: "bat", qty: 1, unit: "Pcs" }] };
  const srDoc = { ...sr, shopId: S, invoiceId: "si1", total: 210, items: [{ lineIndex: 1, productId: "bat", qty: 1, unit: "Pcs" }] };
  const replaced = { ...claim, shopId: S, status: "delivered", salesReturnId: "sr1", salesReturnNo: "SR-1", purchaseReturnId: "pr1", purchaseReturnNo: "PR-1" };
  globalThis.__store = new Map([
    ["warrantyClaims", new Map([["wc1", replaced]])],
    ["salesReturns", new Map([["sr1", srDoc]])],
    ["purchaseReturns", new Map([["pr1", prDoc]])],
  ]);
  globalThis.__writes = [];
  const snapshot = JSON.stringify([...globalThis.__store.entries()].map(([c, m]) => [c, [...m.entries()]]));
  assert.deepEqual(await M.purchaseReturnCancelBlock(prDoc), blocked);
  assert.equal(globalThis.__writes.length, 0);
  assert.equal(JSON.stringify([...globalThis.__store.entries()].map(([c, m]) => [c, [...m.entries()]])), snapshot);
  const products = [{ id: "bat", name: "Battery 70Ah", unit: "Pcs" }, { id: "oil", name: "Oil", unit: "Pcs" }];
  const stock = () => M.computeStockMap(products, [bill], [si], S, [], {
    salesReturns: [...globalThis.__store.get("salesReturns").values()], purchaseReturns: [...globalThis.__store.get("purchaseReturns").values()],
    stockAdjustments: [], warrantyClaims: [...globalThis.__store.get("warrantyClaims").values()],
  }).get("bat");
  assert.equal(stock(), 2); // unchanged, and correct while both returns stand

  // Once the sales return is cancelled, the purchase return may go.
  globalThis.__store.get("salesReturns").set("sr1", { ...srDoc, status: "cancelled" });
  assert.equal(await M.purchaseReturnCancelBlock(prDoc), null);
  globalThis.__store.get("warrantyClaims").set("wc1", { ...replaced, status: "sent" });
  globalThis.__store.get("salesReturns").set("sr1", srDoc);
  assert.equal(await M.purchaseReturnCancelBlock(prDoc), null); // claim not replaced
});

test("cancelling a claim's sales return with its purchase return live: warned, completes, and the purchase return can follow", async () => {
  const pr = { id: "pr1", returnNo: "PR-1", status: "confirmed", warrantyClaimId: "wc1" };
  const sr = { id: "sr1", returnNo: "SR-1", status: "confirmed", warrantyClaimId: "wc1" };
  // the warning appears only for a claim's sales return whose claim still has a live purchase return
  assert.deepEqual(M.salesReturnCancelNotice({ ret: sr, purchaseReturns: [pr] }), { purchaseReturnNo: "PR-1" });
  assert.equal(M.salesReturnCancelNotice({ ret: sr, purchaseReturns: [{ ...pr, status: "cancelled" }] }), null);
  assert.equal(M.salesReturnCancelNotice({ ret: sr, purchaseReturns: [{ ...pr, warrantyClaimId: "wc2" }] }), null);
  assert.equal(M.salesReturnCancelNotice({ ret: sr, purchaseReturns: [] }), null);
  assert.equal(M.salesReturnCancelNotice({ ret: { ...sr, warrantyClaimId: undefined }, purchaseReturns: [pr] }), null);

  // A delivered claim with both returns, built through returnsPost.js as the claim screen does.
  freshStore();
  const bill = pi("pi-new", "2026-11-01", 3);
  globalThis.__store.set("purchaseInvoices", new Map([[bill.id, JSON.parse(JSON.stringify(bill))]]));
  const sLines = M.warrantyReturnLines({ kind: "sales", claim, invoice: si });
  const srDoc = (await M.saveReturn(ctxOf("sales", [si]), {
    inv: si, returnDate: "2026-12-03", picked: sLines.picked, total: sLines.total, totalVat: sLines.totalVat,
    refundMethod: "cash", refundMode: "paid", reason: "Guarantee claim WC-1", extraFields: M.warrantyReturnLink(claim), returns: [],
    nextReturnNo: async () => "SR-1",
  })).saved;
  const pLines = M.warrantyReturnLines({ kind: "purchase", claim, invoice: bill, returns: [] });
  const prDoc = (await M.saveReturn(ctxOf("purchase", [bill]), {
    inv: bill, returnDate: "2026-12-04", picked: pLines.picked, total: pLines.total, totalVat: pLines.totalVat,
    refundMethod: "cash", refundMode: "paid", reason: "Guarantee claim WC-1", extraFields: M.warrantyReturnLink(claim), returns: [],
    nextReturnNo: async () => "PR-1",
  })).saved;
  globalThis.__store.set("warrantyClaims", new Map([["wc1", { ...claim, shopId: S, status: "delivered", salesReturnId: srDoc.id, salesReturnNo: "SR-1", purchaseReturnId: prDoc.id, purchaseReturnNo: "PR-1" }]]));
  const products = [{ id: "bat", name: "Battery 70Ah", unit: "Pcs" }, { id: "oil", name: "Oil", unit: "Pcs" }];
  const vals = (c) => [...(globalThis.__store.get(c)?.values() || [])];
  const stock = () => M.computeStockMap(products, [bill], [si], S, [], {
    salesReturns: vals("salesReturns"), purchaseReturns: vals("purchaseReturns"), stockAdjustments: [], warrantyClaims: vals("warrantyClaims"),
  }).get("bat");
  assert.equal(stock(), 2);
  assert.deepEqual(await M.salesReturnCancelCheck(srDoc), { purchaseReturnNo: "PR-1" });

  // ReturnsTab.cancelReturn for the sales return (the warning does not stop it)
  const cancel = async (kind, ret) => {
    await M.reverseReturnEffects(ctxOf(kind, kind === "sales" ? [si] : [bill]), ret, "2026-12-05T00:00:00.000Z");
    const col = kind === "sales" ? "salesReturns" : "purchaseReturns";
    globalThis.__store.get(col).set(ret.id, { ...ret, status: "cancelled" });
    return M.clearClaimReturnLink(kind, { ...ret, status: "cancelled" });
  };
  await cancel("sales", srDoc);
  assert.equal(globalThis.__store.get("salesReturns").get(srDoc.id).status, "cancelled");
  assert.equal(globalThis.__store.get("warrantyClaims").get("wc1").salesReturnId, null);
  assert.equal(stock(), 1); // one too low, as warned

  // The purchase return is no longer held by the replaced-claim rule, and cancelling it nets stock back.
  assert.equal(await M.purchaseReturnCancelBlock(prDoc), null);
  await cancel("purchase", prDoc);
  assert.equal(globalThis.__store.get("warrantyClaims").get("wc1").purchaseReturnId, null);
  assert.equal(stock(), 2);
  assert.equal(await M.salesReturnCancelCheck(srDoc), null);
});
