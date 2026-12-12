import test from "node:test";
import assert from "node:assert/strict";
import { buildPurchaseReturnReport, buildSalesReturnReport, NO_REASON_KEY, VALUE_NOTE_KEY } from "./returnReport.js";

const S = "s1";
const products = [
  { id: "p1", code: "F-100", name: "Oil Filter", brand: "Bosch", category: "Filters", unit: "Pcs", unitPrices: [{ unit: "Box", factor: 10 }] },
  { id: "p2", code: "B-200", name: "Brake Pad", brand: "TRW", category: "Brakes", unit: "Pcs" },
];
const bill = (id, extra) => ({ id, shopId: S, status: "paid", invoiceNo: `SI-${id}`, invoiceDate: "2026-11-01", customerName: "Al Noor", paymentMethod: "cash", salesmanName: "Rafiq", invoiceType: "tax", items: [], ...extra });
const salesInvoices = [bill("1"), bill("2", { customerName: "Star Garage", customerMobile: "0501234567", paymentMethod: "credit", status: "partial", salesmanName: "Karim" }), bill("9", { status: "cancelled" })];
const line = (productId, qty, amount, vatAmt, extra = {}) => ({ productId, qty, amount, vatAmt, unit: "Pcs", code: products.find((p) => p.id === productId)?.code, name: products.find((p) => p.id === productId)?.name, ...extra });
const ret = (id, extra) => ({ id, shopId: S, status: "confirmed", returnNo: id, returnDate: "2026-11-10", invoiceId: "1", invoiceNo: "SI-1", partyId: "c1", partyName: "Al Noor", reason: "Damaged", ...extra });
// R1: 2 filters + 1 pad, total 63 incl. 3 VAT; the lines say 63.20, so the 63 is shared over them by amount
// R2: 1 box of filters (10 pcs) from bill 2 (Star Garage), 21 incl. 1 VAT, reason in other case
// R3: a value note on bill 1, 10.5 incl. 0.5 VAT, no reason
// R4 cancelled, R5 another shop, R6 outside the period
const salesReturns = [
  ret("SR-1", { total: 63, totalVat: 3, items: [line("p1", 2, 42, 2), line("p2", 1, 21.2, 1)] }),
  ret("SR-2", { invoiceId: "2", invoiceNo: "SI-2", partyId: "c2", partyName: "Star Garage", reason: "DAMAGED", returnDate: "2026-11-12", total: 21, totalVat: 1, items: [line("p1", 1, 21, 1, { unit: "Box", unitFactor: 10 })] }),
  ret("SR-3", { reason: "", noteType: "value", total: 10.5, totalVat: 0.5, items: [] }),
  ret("SR-4", { status: "cancelled", total: 999, totalVat: 0, items: [line("p1", 9, 999, 0)] }),
  ret("SR-5", { shopId: "other", total: 999, totalVat: 0, items: [line("p1", 9, 999, 0)] }),
  ret("SR-6", { returnDate: "2026-10-31", total: 999, totalVat: 0, items: [line("p1", 9, 999, 0)] }),
];
const data = { salesInvoices, salesReturns, products };
const F = { shopId: S, from: "2026-11-01", to: "2026-11-30" };

test("totals are the live returns of the period, the figures the P&L takes off sales", () => {
  const r = buildSalesReturnReport(data, F);
  assert.deepEqual(r.totals, { count: 3, valueNotes: 1, qty: 13, net: 90, vat: 4.5, total: 94.5 });
  assert.deepEqual(r.returns.map((x) => [x.no, x.billNo, x.party, x.valueNote, x.qty, x.net, x.vat, x.total]), [
    ["SR-2", "SI-2", "Star Garage", false, 10, 20, 1, 21],
    ["SR-3", "SI-1", "Al Noor", true, 0, 10, 0.5, 10.5],
    ["SR-1", "SI-1", "Al Noor", false, 3, 60, 3, 63],
  ]);
  assert.deepEqual(buildSalesReturnReport({ salesReturns: [] }, F).totals, { count: 0, valueNotes: 0, qty: 0, net: 0, vat: 0, total: 0 });
});

test("by product the return totals are shared by line amount and add up; a value note is its own row", () => {
  const r = buildSalesReturnReport(data, F);
  const rows = r.byProduct.map((x) => [x.key, x.name, x.count, x.qty, x.net, x.vat, x.total]);
  assert.deepEqual(rows, [
    ["p1", "Oil Filter", 2, 12, 59.87, 2.99, 62.87],
    ["p2", "Brake Pad", 1, 1, 20.13, 1.01, 21.13],
    [VALUE_NOTE_KEY, "", 1, 0, 10, 0.5, 10.5],
  ]);
  const sum = (k) => Math.round(r.byProduct.reduce((t, x) => t + x[k], 0) * 100) / 100;
  assert.deepEqual([sum("net"), sum("vat"), sum("total")], [r.totals.net, r.totals.vat, r.totals.total]);
});

test("by customer and by reason (reason ignores case; an empty reason is its own row)", () => {
  const r = buildSalesReturnReport(data, F);
  assert.deepEqual(r.byParty.map((x) => [x.name, x.count, x.total]), [["Al Noor", 2, 73.5], ["Star Garage", 1, 21]]);
  assert.deepEqual(r.byReason.map((x) => [x.key, x.reason, x.count, x.qty, x.total]), [["damaged", "Damaged", 2, 13, 84], [NO_REASON_KEY, "", 1, 0, 10.5]]);
});

test("filters: product lines, customer (name or mobile, on the return or its bill), bill-level filters", () => {
  const pads = buildSalesReturnReport(data, { ...F, item: "brake" });
  assert.deepEqual([pads.lineFilter, pads.totals.count, pads.totals.qty, pads.totals.total], [true, 1, 1, 21.13]);
  assert.deepEqual(buildSalesReturnReport(data, { ...F, brand: "Bosch" }).totals.total, 62.87);
  assert.deepEqual(buildSalesReturnReport(data, { ...F, customer: "0501" }).returns.map((x) => x.no), ["SR-2"]);
  assert.deepEqual(buildSalesReturnReport(data, { ...F, method: "credit" }).returns.map((x) => x.no), ["SR-2"]);
  assert.deepEqual(buildSalesReturnReport(data, { ...F, salesman: "Rafiq" }).returns.map((x) => x.no), ["SR-3", "SR-1"]);
  assert.deepEqual(buildSalesReturnReport(data, { ...F, status: "partial" }).totals.count, 1);
  // a return whose bill is not live (or not found) only counts without a bill-level filter
  const orphan = { ...data, salesReturns: [ret("SR-7", { invoiceId: "9", total: 5, totalVat: 0, items: [line("p2", 1, 5, 0)] })] };
  assert.deepEqual([buildSalesReturnReport(orphan, F).totals.count, buildSalesReturnReport(orphan, { ...F, method: "cash" }).totals.count], [1, 0]);
});

// purchase side: the same report over purchase returns, the supplier filter also matching the supplier's bill no
const pbill = (id, extra) => ({ id, shopId: S, status: "paid", invoiceNo: `PI-${id}`, supplierInvoiceNo: `GULF-${id}`, invoiceDate: "2026-11-01", vendorName: "Gulf Parts", paymentMethod: "cash", createdByName: "Owner", items: [], ...extra });
const pret = (id, extra) => ({ id, shopId: S, status: "confirmed", returnNo: id, returnDate: "2026-11-10", invoiceId: "1", invoiceNo: "PI-1", supplierInvoiceNo: "GULF-1", partyId: "v1", partyName: "Gulf Parts", reason: "Damaged", ...extra });
const pdata = {
  products,
  purchaseInvoices: [pbill("1"), pbill("2", { vendorName: "Star Supply", supplierInvoiceNo: "ST-77", paymentMethod: "credit", status: "partial", createdByName: "Rafiq" })],
  purchaseReturns: [
    pret("PR-1", { total: 31.5, totalVat: 1.5, items: [line("p1", 1, 21, 1), line("p2", 1, 10.5, 0.5)] }),
    pret("PR-2", { invoiceId: "2", invoiceNo: "PI-2", supplierInvoiceNo: "ST-77", partyId: "v2", partyName: "Star Supply", reason: "Short supply", noteType: "value", total: 4.2, totalVat: 0.2, items: [] }),
    pret("PR-3", { status: "cancelled", total: 999, totalVat: 0, items: [line("p1", 9, 999, 0)] }),
  ],
};

test("purchase returns: totals, by product / supplier / reason, supplier bill no and filters", () => {
  const r = buildPurchaseReturnReport(pdata, F);
  assert.deepEqual(r.totals, { count: 2, valueNotes: 1, qty: 2, net: 34, vat: 1.7, total: 35.7 });
  assert.deepEqual(r.returns.map((x) => [x.no, x.billNo, x.supplierBillNo, x.party, x.total]), [["PR-2", "PI-2", "ST-77", "Star Supply", 4.2], ["PR-1", "PI-1", "GULF-1", "Gulf Parts", 31.5]]);
  assert.deepEqual(r.byProduct.map((x) => [x.key, x.qty, x.total]), [["p1", 1, 21], ["p2", 1, 10.5], [VALUE_NOTE_KEY, 0, 4.2]]);
  assert.deepEqual(r.byParty.map((x) => [x.name, x.count, x.total]), [["Gulf Parts", 1, 31.5], ["Star Supply", 1, 4.2]]);
  assert.deepEqual(r.byReason.map((x) => [x.reason, x.total]), [["Damaged", 31.5], ["Short supply", 4.2]]);
  assert.deepEqual(buildPurchaseReturnReport(pdata, { ...F, vendor: "st-77" }).returns.map((x) => x.no), ["PR-2"]);
  assert.deepEqual(buildPurchaseReturnReport(pdata, { ...F, user: "Owner" }).returns.map((x) => x.no), ["PR-1"]);
  assert.deepEqual(buildPurchaseReturnReport(pdata, { ...F, item: "filter" }).totals, { count: 1, valueNotes: 0, qty: 1, net: 20, vat: 1, total: 21 });
});

test("the product group filter keeps only the matching return lines", () => {
  const grouped = products.map((p) => (p.id === "p2" ? { ...p, productGroup: "Chassis" } : p));
  const r = buildSalesReturnReport({ ...data, products: grouped }, { ...F, productGroup: "Chassis" });
  assert.equal(r.lineFilter, true);
  assert.deepEqual(r.returns.map((x) => x.no), ["SR-1"]);
  assert.deepEqual(r.byProduct.map((x) => x.code), ["B-200"]);
});

test("the location filter keeps the returns made against that location's bills", () => {
  const godown = { ...data, salesInvoices: salesInvoices.map((b) => (b.id === "2" ? { ...b, locationId: "g1" } : b)) };
  assert.deepEqual(buildSalesReturnReport(godown, { ...F, location: "g1" }).returns.map((x) => x.no), ["SR-2"]);
  assert.deepEqual(buildSalesReturnReport(godown, { ...F, location: "main" }).returns.map((x) => x.no).sort(), ["SR-1", "SR-3"]);
});

test("the area filter keeps the returns of bills whose customer is in that area", () => {
  const withIds = { ...data, salesInvoices: salesInvoices.map((b) => (b.id === "2" ? { ...b, customerId: "c2" } : b)), customers: [{ id: "c2", city: "Sharjah" }] };
  assert.deepEqual(buildSalesReturnReport(withIds, { ...F, area: "sharjah" }).returns.map((x) => x.no), ["SR-2"]);
});
