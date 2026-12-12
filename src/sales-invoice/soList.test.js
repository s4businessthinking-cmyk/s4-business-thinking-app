import test from "node:test";
import assert from "node:assert/strict";
import { deliveriesOf, orderDelivery, soListCsvRows, soListFileName, soListTotals } from "./soList.js";

// 10 a at 10 with 5% VAT (105.00) and 2 b at 50 with 10% discount, no VAT (90.00); 5% bill discount and VAT -> 185.25
const so = (id, extra = {}) => ({ id, invoiceNo: id, invoiceDate: "2026-12-01", customerName: "Al Noor", validUntil: "2026-12-10", status: "open",
  items: [{ productId: "a", unit: "Pcs", qty: 10, unitPrice: 10, lineTotal: 105 }, { productId: "b", unit: "Box", qty: 2, unitPrice: 50, lineTotal: 90 }], grandTotal: 185.25, ...extra });
const dns = [
  { id: "d1", invoiceNo: "DN-1", salesOrderId: "SO-1", status: "confirmed", items: [{ productId: "a", unit: "Pcs", qty: 4 }] },
  { id: "d2", invoiceNo: "DN-2", salesOrderId: "SO-1", status: "cancelled", items: [{ productId: "b", unit: "Box", qty: 2 }] },
  { id: "d3", invoiceNo: "DN-3", salesOrderId: "so-2", status: "invoiced", items: [{ productId: "a", unit: "Pcs", qty: 10 }, { productId: "b", unit: "Box", qty: 1 }] },
];
const sis = [
  // made from DN-3: the same goods, not counted again
  { id: "i1", invoiceNo: "SI-1", salesOrderId: "SO-2", deliveryNoteId: "d3", status: "paid", items: [{ productId: "a", unit: "Pcs", qty: 10 }, { productId: "b", unit: "Box", qty: 1 }] },
  { id: "i2", invoiceNo: "SI-2", salesOrderId: "SO-3", status: "confirmed", items: [{ productId: "a", unit: "Pcs", qty: 10 }, { productId: "b", unit: "Box", qty: 2 }] },
  { id: "i3", invoiceNo: "SI-3", salesOrderId: "SO-1", status: "draft", items: [{ productId: "b", unit: "Box", qty: 2 }] },
];
const row = (order) => ({ order, ...orderDelivery(order, dns, sis) });

test("what went out against an order: delivery notes and direct invoices, live only, ids without case", () => {
  assert.deepEqual(deliveriesOf(so("SO-1"), dns, sis).map((d) => d.invoiceNo), ["DN-1"]);
  assert.deepEqual(deliveriesOf(so("SO-2"), dns, sis).map((d) => d.invoiceNo), ["DN-3"]);
  assert.deepEqual(deliveriesOf(so("SO-3"), dns, sis).map((d) => d.invoiceNo), ["SI-2"]);
});

test("undelivered per order: open pends the rest at the order's price; converted short shows short, not pending", () => {
  // SO-1 open: 6 a and 2 b left -> (6 x 10.5 + 90) x 185.25 / 195 = 145.35
  assert.deepEqual(orderDelivery(so("SO-1"), dns, sis), { state: "open", orderedQty: 12, deliveredQty: 4, pendingQty: 8, pendingValue: 145.35, shortQty: 0, pendingLines: 2, value: 185.25, deliveredBy: ["DN-1"] });
  const nothing = orderDelivery(so("SO-9"), dns, sis);
  assert.deepEqual([nothing.pendingQty, nothing.pendingValue], [12, 185.25]);
  const short = orderDelivery(so("SO-2", { status: "delivered" }), dns, sis);
  assert.deepEqual([short.state, short.deliveredQty, short.pendingQty, short.pendingValue, short.shortQty], ["delivered", 11, 0, 0, 1]);
  const full = orderDelivery(so("SO-3", { status: "invoiced" }), dns, sis);
  assert.deepEqual([full.deliveredQty, full.shortQty, full.deliveredBy], [12, 0, ["SI-2"]]);
  for (const status of ["cancelled", "draft"]) {
    const x = orderDelivery(so("SO-1", { status }), dns, sis);
    assert.deepEqual([x.state, x.pendingQty, x.shortQty], [status, 0, 0]);
  }
});

test("totals leave cancelled and draft orders out; CSV rows", () => {
  const rows = [row(so("SO-1")), row(so("SO-2", { status: "delivered" })), row(so("SO-8", { status: "cancelled" })), row(so("SO-7", { status: "draft" }))];
  assert.deepEqual(soListTotals(rows), { count: 4, liveCount: 2, value: 370.5, orderedQty: 24, deliveredQty: 15, pendingQty: 8, pendingValue: 145.35, shortQty: 1, pendingOrders: 1 });
  const csv = soListCsvRows(rows);
  assert.equal(csv[0].join("|"), "Date|Order No|Customer|Delivery By|Value|Ordered Qty|Delivered Qty|Undelivered Qty|Undelivered Value|Short Qty|Delivered By|Status");
  assert.deepEqual(csv[1], ["2026-12-01", "SO-1", "Al Noor", "2026-12-10", "185.25", "12", "4", "8", "145.35", "0", "DN-1", "Pending"]);
  assert.deepEqual([csv[2][9], csv[2][10], csv[2][11], csv[3][11]], ["1", "DN-3", "Delivered", "Cancelled"]);
  assert.deepEqual(csv[5], ["Total", "2 order(s)", "", "", "370.50", "24", "15", "8", "145.35", "1", "", "1 with goods to deliver"]);
  assert.equal(soListFileName("", ""), "sales-orders-start_today.csv");
});
