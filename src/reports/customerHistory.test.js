import test from "node:test";
import assert from "node:assert/strict";
import { billOfCustomer, customerOptions, customerProductHistory, priceSummary } from "./customerHistory.js";

const S = "s1";
const products = [
  { id: "p1", code: "F-1", name: "Oil Filter", unit: "Pcs", unitPrices: [{ unit: "Box", factor: 10 }] },
  { id: "p2", code: "B-2", name: "Brake Pad", unit: "Pcs" },
];
const line = (productId, qty, unitPrice, extra = {}) => {
  const p = products.find((x) => x.id === productId);
  const lineTotal = extra.lineTotal ?? qty * unitPrice;
  return { productId, code: p?.code, name: p?.name, qty, unit: "Pcs", unitPrice, lineTotal, vatAmt: 0, discountAmt: 0, ...extra };
};
const bill = (id, no, date, items, extra = {}) => ({ id, shopId: S, status: "paid", invoiceNo: no, invoiceDate: date, customerId: "c1", customerName: "Star Garage", items, grandTotal: 0, totalVat: 0, ...extra });
const salesInvoices = [
  bill("a", "SI-1", "2026-11-01", [line("p1", 2, 10), line("p2", 1, 50)]),
  // a Box of 10 for 90 with 5 VAT on top: 90 net, 9.00 a piece
  bill("b", "SI-2", "2026-11-10", [line("p1", 1, 90, { unit: "Box", unitFactor: 10, lineTotal: 94.5, vatAmt: 4.5 })]),
  // 12 each less a 2 discount on the line: net 22 for 2, 11.00 a piece
  bill("c", "SI-3", "2026-11-20", [line("p1", 2, 12, { lineTotal: 22, discountAmt: 2 })]),
  bill("d", "SI-D", "2026-11-21", [line("p1", 5, 1)], { status: "draft" }),
  bill("x", "SI-X", "2026-11-21", [line("p1", 5, 1)], { status: "cancelled" }),
  bill("del", "SI-DEL", "2026-11-21", [line("p1", 5, 1)], { isDeleted: true }),
  bill("q", "QT-1", "2026-11-21", [line("p1", 5, 1)], { status: "confirmed", docKind: "quotation" }),
  bill("dn", "DN-1", "2026-11-21", [line("p1", 5, 1)], { status: "confirmed", invoiceType: "delivery" }),
  bill("ob", "OB-1", "2026-11-01", [], { status: "confirmed", source: "openingBalance" }),
  bill("other", "SI-O", "2026-11-21", [line("p1", 5, 1)], { shopId: "s2" }),
  bill("cust2", "SI-9", "2026-11-21", [line("p1", 5, 1)], { customerId: "c2", customerName: "Other" }),
  // a walk-in bill typed with the same name but no customer id
  bill("walk", "SI-W", "2026-11-05", [line("p2", 1, 40)], { customerId: null, customerName: "star garage " }),
];
const data = { salesInvoices, products };

test("lists only the customer's live bills of this shop, newest first", () => {
  const h = customerProductHistory(data, { shopId: S, customerId: "c1" });
  assert.deepEqual(h.rows.map((r) => r.billNo), ["SI-3", "SI-2", "SI-1", "SI-1"]);
  // 20 + 50 + 90 + 22
  assert.deepEqual(h.totals, { lines: 4, bills: 3, net: 182 });
});

test("rates per base unit: Box of 10, VAT left out, line discount in; last and weighted average per product", () => {
  const h = customerProductHistory(data, { shopId: S, customerId: "c1" });
  const f = h.products.find((p) => p.productId === "p1");
  // 2 x 10 = 20, 90 for 10, 22 for 2 -> 132 for 14 pieces = 9.43; newest is SI-3 at 11.00 a piece
  assert.deepEqual([f.qty, f.net, f.avgBasePrice, f.lastBasePrice, f.lastRate, f.lastBill, f.lastDate, f.lines], [14, 132, 9.43, 11, 12, "SI-3", "2026-11-20", 3]);
  const box = h.rows.find((r) => r.billNo === "SI-2");
  assert.deepEqual([box.qty, box.unit, box.baseQty, box.rate, box.net, box.basePrice], [1, "Box", 10, 90, 90, 9]);
  const disc = h.rows.find((r) => r.billNo === "SI-3");
  assert.deepEqual([disc.discount, disc.net, disc.basePrice, disc.avgBasePrice], [2, 22, 11, 9.43]);
});

test("a customer picked by name only (walk-in) matches bills with that exact name", () => {
  const h = customerProductHistory(data, { shopId: S, customerName: "Star Garage" });
  assert.ok(h.rows.some((r) => r.billNo === "SI-W"));
  assert.equal(billOfCustomer({ customerId: "c1", customerName: "Star Garage" }, { customerId: "c9", customerName: "Star Garage" }), false, "ids decide when both have one");
  assert.equal(billOfCustomer({ customerName: "Star" }, { customerName: "Star Garage" }), false, "no partial name match");
});

test("product filter, period boundaries, no customer, empty data", () => {
  const brake = customerProductHistory(data, { shopId: S, customerId: "c1", product: "brake" });
  assert.deepEqual(brake.rows.map((r) => r.billNo), ["SI-1"]);
  assert.deepEqual(customerProductHistory(data, { shopId: S, customerId: "c1", product: "p2" }).rows.length, 1);
  const nov10 = customerProductHistory(data, { shopId: S, customerId: "c1", from: "2026-11-10", to: "2026-11-10" });
  assert.deepEqual(nov10.rows.map((r) => r.billNo), ["SI-2"]);
  assert.deepEqual(customerProductHistory(data, { shopId: S }).rows, []);
  assert.deepEqual(customerProductHistory({}, { shopId: S, customerId: "c1" }).totals, { lines: 0, bills: 0, net: 0 });
});

test("a product no longer in the master still shows by its bill name; zero-qty lines do not skew the average", () => {
  const extra = bill("m", "SI-M", "2026-11-25", [{ productId: "gone", code: "Z-1", name: "Old Item", qty: 2, unit: "Pcs", unitPrice: 5, lineTotal: 10, vatAmt: 0 }, line("p2", 0, 50, { lineTotal: 0 })]);
  const h = customerProductHistory({ salesInvoices: [...salesInvoices, extra], products }, { shopId: S, customerId: "c1" });
  const old = h.products.find((p) => p.productId === "gone");
  assert.deepEqual([old.name, old.code, old.qty, old.avgBasePrice], ["Old Item", "Z-1", 2, 5]);
  const pad = h.products.find((p) => p.productId === "p2");
  assert.equal(pad.avgBasePrice, 50);
  assert.equal(priceSummary([]), null);
  assert.equal(priceSummary([{ baseQty: 0, net: 5 }]), null);
});

test("customerOptions: one entry per customer id, walk-ins by name, only live bills of the shop", () => {
  const opts = customerOptions(salesInvoices, S);
  assert.deepEqual(opts.map((o) => [o.key, o.name, o.bills]), [["id:c2", "Other", 1], ["id:c1", "Star Garage", 3], ["n:star garage", "star garage", 1]]);
  assert.deepEqual(customerOptions([], S), []);
});
