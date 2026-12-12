import test from "node:test";
import assert from "node:assert/strict";
import { purchaseLines, vendorOptions, vendorProductHistory } from "./vendorHistory.js";

const S = "s1";
const products = [
  { id: "p1", code: "F-1", name: "Filter", unit: "Pcs", unitPrices: [{ unit: "Box", factor: 10 }] },
  { id: "p2", code: "B-2", name: "Brake Pad", unit: "Pcs" },
];
const line = (productId, qty, unitCost, extra = {}) => {
  const p = products.find((x) => x.id === productId);
  return { productId, code: p.code, name: p.name, qty, unit: "Pcs", unitCost, lineTotal: qty * unitCost, taxAmt: 0, discountAmt: 0, ...extra };
};
const bill = (id, no, date, vendorId, vendorName, items, extra = {}) => ({ id, shopId: S, status: "confirmed", invoiceNo: no, supplierInvoiceNo: `S-${no}`, invoiceDate: date, vendorId, vendorName, items, ...extra });
const purchaseInvoices = [
  bill("a", "PI-1", "2026-11-01", "v1", "Gulf Parts", [line("p1", 10, 8), line("p2", 2, 40)]),
  // a Box of 10 at 70 with 5% VAT on top: 7.00 a piece landed
  bill("b", "PI-2", "2026-11-10", "v1", "Gulf Parts", [line("p1", 1, 70, { unit: "Box", unitFactor: 10, lineTotal: 73.5, taxAmt: 3.5 })]),
  // 9 each less 4 off the line: 2 pieces for 14 -> 7.00
  bill("c", "PI-3", "2026-11-12", "v2", "Star Trading", [line("p1", 2, 9, { lineTotal: 14, discountAmt: 4 })]),
  bill("d", "PI-D", "2026-11-13", "v1", "Gulf Parts", [line("p1", 5, 1)], { status: "draft" }),
  bill("x", "PI-X", "2026-11-13", "v1", "Gulf Parts", [line("p1", 5, 1)], { status: "cancelled" }),
  bill("del", "PI-DEL", "2026-11-13", "v1", "Gulf Parts", [line("p1", 5, 1)], { isDeleted: true }),
  bill("bt", "PI-BT", "2026-11-13", "v1", "Gulf Parts", [line("p1", 5, 1)], { internalTransfer: true }),
  bill("bt2", "PI-BT2", "2026-11-13", "v1", "Gulf Parts", [line("p1", 5, 1)], { sourceType: "branch_transfer" }),
  bill("ob", "OB-1", "2026-11-01", "v1", "Gulf Parts", [], { source: "openingBalance" }),
  bill("o", "PI-O", "2026-11-13", "v1", "Gulf Parts", [line("p1", 5, 1)], { shopId: "s2" }),
  bill("walk", "PI-W", "2026-11-14", null, "Cash Seller", [line("p2", 1, 30)]),
];
const data = { purchaseInvoices, products };

test("one supplier: its live lines, newest first, landing cost per base unit, last and weighted average per product", () => {
  const h = vendorProductHistory(data, { shopId: S, vendorKey: "id:v1" });
  assert.deepEqual(h.rows.map((r) => r.billNo), ["PI-2", "PI-1", "PI-1"]);
  assert.deepEqual(h.totals, { lines: 3, bills: 2, net: 230 });
  const box = h.rows.find((r) => r.billNo === "PI-2");
  assert.deepEqual([box.qty, box.unit, box.baseQty, box.rate, box.net, box.landing, box.supplierBillNo], [1, "Box", 10, 70, 70, 7, "S-PI-2"]);
  const f = h.summary.find((s) => s.productId === "p1");
  // 10 at 8 then 10 at 7 -> average 7.50, last 7.00 (PI-2, rate 70 a Box)
  assert.deepEqual([f.qty, f.lastLanding, f.avgLanding, f.lastBill, f.lastRate, f.lastUnit, f.lines], [20, 7, 7.5, "PI-2", 70, "Box", 2]);
  assert.equal(h.rows.find((r) => r.billNo === "PI-1" && r.productId === "p1").avgLanding, 7.5);
});

test("one product across suppliers: one summary row per supplier, discount taken off the landing cost", () => {
  const h = vendorProductHistory(data, { shopId: S, product: "p1" });
  assert.deepEqual(h.rows.map((r) => r.billNo), ["PI-3", "PI-2", "PI-1"]);
  assert.deepEqual(h.summary.map((s) => [s.vendor, s.avgLanding, s.lastLanding]), [["Star Trading", 7, 7], ["Gulf Parts", 7.5, 7]]);
  const disc = h.rows.find((r) => r.billNo === "PI-3");
  assert.deepEqual([disc.rate, disc.discount, disc.net, disc.landing], [9, 4, 14, 7]);
  assert.deepEqual(vendorProductHistory(data, { shopId: S, product: "brake" }).rows.map((r) => r.billNo), ["PI-W", "PI-1"]);
});

test("period, supplier and product together, nothing picked, empty data", () => {
  assert.deepEqual(vendorProductHistory(data, { shopId: S, vendorKey: "id:v1", product: "filter", from: "2026-11-10", to: "2026-11-10" }).rows.map((r) => r.billNo), ["PI-2"]);
  assert.deepEqual(vendorProductHistory(data, { shopId: S }).rows, []);
  assert.deepEqual(vendorProductHistory({}, { shopId: S, vendorKey: "id:v1" }).totals, { lines: 0, bills: 0, net: 0 });
});

test("vendorOptions: one entry per supplier id, cash sellers by name, live bills of the shop only", () => {
  assert.deepEqual(vendorOptions(purchaseInvoices, S).map((o) => [o.key, o.name, o.bills]), [["n:cash seller", "Cash Seller", 1], ["id:v1", "Gulf Parts", 2], ["id:v2", "Star Trading", 1]]);
  assert.deepEqual(vendorOptions([], S), []);
});

test("purchase lines: product group filter from the product master", () => {
  const grouped = products.map((p) => (p.id === "p2" ? { ...p, productGroup: "Chassis" } : p));
  const rows = purchaseLines({ purchaseInvoices, products: grouped }, { shopId: S, productGroup: "Chassis" });
  assert.deepEqual(rows.map((r) => [r.billNo, r.code]).sort(), [["PI-1", "B-2"], ["PI-W", "B-2"]]);
  assert.equal(purchaseLines({ purchaseInvoices, products: grouped }, { shopId: S, productGroup: "Body" }).length, 0);
});
