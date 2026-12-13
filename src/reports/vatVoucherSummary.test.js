import test from "node:test";
import assert from "node:assert/strict";
import { vatVoucherSummary, voucherVat201Check } from "./vatVoucherSummary.js";
import { computeVat } from "./taxDomain.js";
import { buildVat201 } from "./vat201.js";

const S = "s1";
const customers = [{ id: "c1", customerName: "Alpha", emirate: "Dubai" }];
const vendors = [{ id: "v1", vendorName: "Gulf", trnNumber: "100000000000011" }, { id: "v2", vendorName: "Cash Supplier" }];
const sale = (id, net, vat) => ({ id, shopId: S, status: "paid", invoiceType: "tax", invoiceNo: id, invoiceDate: "2026-12-02", customerId: "c1", customerName: "Alpha",
  items: [{ productId: "p1", qty: 1, unitPrice: net, vatAmt: vat, lineTotal: net + vat }], totalVat: vat, grandTotal: net + vat });
const bill = (id, vend, net, tax) => ({ id, shopId: S, status: "paid", invoiceNo: id, invoiceDate: "2026-12-01", vendorId: vend, vendorName: vendors.find((v) => v.id === vend).vendorName,
  items: [{ productId: "p1", qty: 1, unitCost: net, taxAmt: tax, lineTotal: net + tax }], totalTax: tax, grandTotal: net + tax });
const ret = (id, invoiceId, partyId, total, vat) => ({ id, shopId: S, status: "confirmed", returnNo: id, returnDate: "2026-12-05", invoiceId, partyId, partyName: "x",
  items: [{ productId: "p1", qty: 1, amount: total, vatAmt: vat }], total, totalVat: vat });

const data = {
  salesInvoices: [sale("SI-1", 100, 5), sale("SI-2", 40, 2), sale("SI-3", 30, 0), { ...sale("SI-D", 99, 4.95), status: "draft" }],
  purchaseInvoices: [bill("PI-1", "v1", 200, 10), bill("PI-2", "v2", 50, 2.5), bill("PI-3", "v1", 20, 0)],
  extras: {
    salesReturns: [ret("SR-1", "SI-1", "c1", 21, 1)],
    purchaseReturns: [ret("PR-1", "PI-1", "v1", 42, 2), ret("PR-2", "PI-2", "v2", 10.5, 0.5)],
  },
  expenses: [{ id: "EX-1", shopId: S, status: "paid", expenseNo: "EX-1", expenseDate: "2026-12-03", paidTo: "Landlord", amount: 1050, vatAmount: 50, supplierTrn: "100000000000029" },
    // salary: no VAT, not a VAT voucher at all
    { id: "EX-2", shopId: S, status: "paid", expenseNo: "EX-2", expenseDate: "2026-12-03", amount: 3000, vatAmount: 0 }],
  accountVouchers: [{ id: "FA-1", shopId: S, status: "posted", source: "fixedAsset", faKind: "buy", voucherNo: "JV-1", voucherDate: "2026-12-04", totalAmount: 2100, vatAmount: 100, supplierTrn: "100000000000037" }],
};
const DEC = { shopId: S, from: "2026-12-01", to: "2026-12-31", customers, vendors, defaultRegion: "Dubai" };
// an import by hand (box 6) and a reverse-charge pair (boxes 3 and 10)
const entries = [{ id: "m1", box: "6", date: "2026-12-07", ref: "BOE-1", amount: 500, vat: 25 },
  { id: "m2", box: "3", date: "2026-12-08", ref: "RC-1", amount: 200, vat: 10, pairId: "p" }, { id: "m3", box: "10", date: "2026-12-08", ref: "RC-1", amount: 200, vat: 10, pairId: "p" }];

test("one row per voucher type with vouchers; returns negative; no-TRN VAT kept apart", () => {
  const vat = computeVat(data, DEC);
  const s = vatVoucherSummary(vat, buildVat201(vat, { customers, shopEmirate: "Dubai", entries }));
  const row = (key) => s.rows.find((r) => r.key === key);
  assert.deepEqual(s.rows.map((r) => r.key), ["salesInvoice", "salesReturn", "purchaseInvoice", "purchaseReturn", "expense", "fixedAsset", "manual:6", "manual:3", "manual:10"]);
  assert.deepEqual([row("salesInvoice").count, row("salesInvoice").taxable, row("salesInvoice").vat, row("salesInvoice").noVat], [3, 140, 7, 30]);
  assert.deepEqual([row("salesReturn").count, row("salesReturn").taxable, row("salesReturn").vat], [1, -20, -1]);
  // PI-1 recoverable, PI-2 no TRN, PI-3 without VAT
  assert.deepEqual([row("purchaseInvoice").count, row("purchaseInvoice").taxable, row("purchaseInvoice").vat, row("purchaseInvoice").noTrnVat, row("purchaseInvoice").noVat], [3, 200, 10, 2.5, 20]);
  assert.deepEqual([row("purchaseReturn").count, row("purchaseReturn").taxable, row("purchaseReturn").vat, row("purchaseReturn").noTrnVat], [2, -40, -2, -0.5]);
  assert.deepEqual([row("expense").count, row("expense").vat, row("fixedAsset").count, row("fixedAsset").taxable, row("fixedAsset").vat], [1, 50, 1, 2000, 100]);
  assert.deepEqual([row("manual:6").side, row("manual:10").side, row("manual:10").vat], ["output", "input", 10]);
});

test("the two sides reconcile with VAT201 boxes 8, 11 and 14, hand entries included", () => {
  const vat = computeVat(data, DEC);
  const ret201 = buildVat201(vat, { customers, shopEmirate: "Dubai", entries });
  const s = vatVoucherSummary(vat, ret201);
  const check = voucherVat201Check(s, vat, ret201);
  assert.equal(check.length, 6);
  check.forEach((c) => assert.equal(c.ok, true, `${c.label}: ${c.summary} vs ${c.box}`));
  // output: bills 7 - 1 = 6, + import 25 + reverse charge 10 = 41; input: 10 - 2 + 50 + 100 + 10 = 168
  assert.deepEqual([s.output.vat, s.input.vat, s.payable], [41, 168, -127]);
  assert.deepEqual([s.output.amount, s.input.amount], [850, 3360]);
  const box = (id) => ret201.boxes.find((b) => b.id === id);
  assert.deepEqual([box("8").amount, box("8").vat, box("11").amount, box("11").vat, box("14").vat], [850, 41, 3360, 168, -127]);
  // box 5 instead of 4 changes nothing in the totals
  assert.ok(voucherVat201Check(s, vat, buildVat201(vat, { customers, shopEmirate: "Dubai", noVatBox: "5", entries })).every((c) => c.ok));
});

test("without a VAT201 the summary checks against the page's output / input VAT", () => {
  const vat = computeVat(data, DEC);
  const s = vatVoucherSummary(vat);
  assert.equal(s.rows.some((r) => r.key.startsWith("manual")), false);
  const check = voucherVat201Check(s, vat);
  assert.deepEqual(check.map((c) => [c.key, c.summary, c.ok]), [["outputVat", 6, true], ["inputVat", 158, true], ["payable", -152, true], ["noTrnVat", 2, true]]);
  assert.deepEqual(vatVoucherSummary(null).rows, []);
  assert.deepEqual(voucherVat201Check(null, null), []);
});
