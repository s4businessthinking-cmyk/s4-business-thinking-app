import test from "node:test";
import assert from "node:assert/strict";
import { purchaseRateAnalysis } from "./purchaseRates.js";

const S = "s1";
const products = [
  { id: "p1", code: "F-1", name: "Filter", brand: "Bosch", category: "Filters", unit: "Pcs", unitPrices: [{ unit: "Box", factor: 10 }] },
  { id: "p2", code: "B-2", name: "Brake Pad", brand: "TRW", category: "Brakes", unit: "Pcs" },
];
const line = (productId, qty, unitCost, extra = {}) => {
  const p = products.find((x) => x.id === productId);
  return { productId, code: p.code, name: p.name, qty, unit: "Pcs", unitCost, lineTotal: qty * unitCost, taxAmt: 0, discountAmt: 0, ...extra };
};
const bill = (id, no, date, vendorId, vendorName, items, extra = {}) => ({ id, shopId: S, status: "paid", invoiceNo: no, invoiceDate: date, vendorId, vendorName, items, ...extra });
const purchaseInvoices = [
  bill("a", "PI-1", "2026-10-05", "v1", "Gulf", [line("p1", 10, 8), line("p2", 2, 40)]),
  // a Box of 10 at 90 with VAT on top: 9.00 a piece
  bill("b", "PI-2", "2026-10-20", "v2", "Star", [line("p1", 1, 90, { unit: "Box", unitFactor: 10, lineTotal: 94.5, taxAmt: 4.5 })]),
  // 7 each less 4 on 4 pieces: 24 / 4 = 6.00
  bill("c", "PI-3", "2026-11-03", "v2", "Star", [line("p1", 4, 7, { lineTotal: 24, discountAmt: 4 })]),
  bill("d", "PI-4", "2026-11-25", "v1", "Gulf", [line("p1", 6, 8.5)]),
  bill("x", "PI-X", "2026-11-26", "v1", "Gulf", [line("p1", 100, 1)], { status: "cancelled" }),
  bill("t", "PI-T", "2026-11-26", "v1", "Gulf", [line("p1", 100, 1)], { internalTransfer: true }),
  bill("o", "PI-O", "2026-11-26", "v1", "Gulf", [line("p1", 100, 1)], { shopId: "s2" }),
  // a free line (no cost) does not become the lowest rate
  bill("f", "PI-F", "2026-11-27", "v3", "Free Co", [line("p1", 2, 0)]),
];
const data = { purchaseInvoices, products };

test("lowest, highest, last and weighted average landing rate per product, with who and when", () => {
  const { months, rows } = purchaseRateAnalysis(data, { shopId: S });
  assert.deepEqual(months, ["2026-10", "2026-11"]);
  const f = rows.find((r) => r.productId === "p1");
  assert.deepEqual([f.lines, f.suppliers, f.qty], [4, 2, 30]);
  assert.deepEqual(f.min, { rate: 6, vendor: "Star", bill: "PI-3", date: "2026-11-03", invoiceId: "c" });
  assert.deepEqual([f.max.rate, f.max.vendor, f.max.bill], [9, "Star", "PI-2"]);
  assert.deepEqual([f.last.rate, f.last.vendor, f.last.bill], [8.5, "Gulf", "PI-4"]);
  // (80 + 90 + 24 + 51) / 30 = 8.1667
  assert.equal(f.avg, 8.17);
});

test("cheapest supplier by their own weighted average; month trend and change", () => {
  const f = purchaseRateAnalysis(data, { shopId: S }).rows.find((r) => r.productId === "p1");
  // Gulf: (80 + 51) / 16 = 8.19; Star: (90 + 24) / 14 = 8.14
  assert.deepEqual(f.cheapestSupplier, { vendor: "Star", avg: 8.14 });
  // October (80 + 90) / 20 = 8.50; November (24 + 51) / 10 = 7.50; change -11.76%
  assert.deepEqual(f.byMonth, { "2026-10": 8.5, "2026-11": 7.5 });
  assert.equal(f.change, -11.76);
  const pad = purchaseRateAnalysis(data, { shopId: S }).rows.find((r) => r.productId === "p2");
  assert.deepEqual([pad.min.rate, pad.max.rate, pad.avg, pad.change, Object.keys(pad.byMonth)], [40, 40, 40, null, ["2026-10"]]);
});

test("filters: product, brand, category, period; empty data", () => {
  assert.deepEqual(purchaseRateAnalysis(data, { shopId: S, product: "brake" }).rows.map((r) => r.code), ["B-2"]);
  assert.deepEqual(purchaseRateAnalysis(data, { shopId: S, brand: "Bosch" }).rows.map((r) => r.code), ["F-1"]);
  assert.deepEqual(purchaseRateAnalysis(data, { shopId: S, category: "Brakes" }).rows.map((r) => r.code), ["B-2"]);
  const nov = purchaseRateAnalysis(data, { shopId: S, from: "2026-11-01", to: "2026-11-30" });
  assert.deepEqual([nov.months, nov.rows.map((r) => r.code), nov.rows[0].change], [["2026-11"], ["F-1"], null]);
  assert.deepEqual(purchaseRateAnalysis({}, { shopId: S }), { months: [], rows: [] });
});
