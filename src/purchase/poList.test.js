import test from "node:test";
import assert from "node:assert/strict";
import { orderPending, poListCsvRows, poListFileName, poListTotals } from "./poList.js";

const po = (id, extra = {}) => ({ id, orderNo: id, orderDate: "2026-12-01", vendorName: "Gulf Parts", status: "open", approval: "none", expectedDate: "2026-12-10",
  items: [{ productId: "a", unit: "Pcs", qty: 10, unitCost: 5, taxPerc: 5 }, { productId: "b", unit: "Box", qty: 2, unitCost: 100, taxPerc: 0 }], grandTotal: 252.5, ...extra });
const grns = [{ id: "g1", purchaseOrderId: "PO-1", status: "confirmed", items: [{ productId: "a", unit: "Pcs", qty: 4 }] }];
const bills = [
  { id: "p1", purchaseOrderId: "PO-1", goodsReceiptId: "g1", status: "confirmed", items: [{ productId: "a", unit: "Pcs", qty: 4 }] },
  { id: "p2", purchaseOrderId: "PO-2", status: "paid", items: [{ productId: "a", unit: "Pcs", qty: 10 }, { productId: "b", unit: "Box", qty: 2 }] },
  { id: "p3", purchaseOrderId: "PO-1", status: "cancelled", items: [{ productId: "b", unit: "Box", qty: 2 }] },
];
const row = (order) => ({ order, ...orderPending(order, bills, grns) });

test("pending per order: what is still to come, valued at the order's cost with its VAT", () => {
  // PO-1: 4 of 10 Pcs came (GRN; its bill is the same goods), Box none -> 6 x 5 x 1.05 + 2 x 100 = 231.5
  assert.deepEqual(orderPending(po("PO-1"), bills, grns), { state: "partial", approval: "none", orderedQty: 12, receivedQty: 4, backorderedQty: 0, pendingQty: 8, pendingValue: 231.5, pendingLines: 2, value: 252.5 });
  const full = orderPending(po("PO-2"), bills, grns);
  assert.deepEqual([full.state, full.pendingQty, full.pendingValue], ["received", 0, 0]);
  // closed short and cancelled: nothing is waited for any more
  assert.deepEqual([orderPending(po("PO-1", { status: "closed" }), bills, grns).pendingValue, orderPending(po("PO-1", { status: "closed" }), bills, grns).state], [0, "closed"]);
  const x = orderPending(po("PO-9", { status: "cancelled", approval: "pending" }), bills, grns);
  assert.deepEqual([x.state, x.pendingQty, x.approval], ["cancelled", 0, "none"]);
  // a back-ordered line is not pending here
  const bo = orderPending(po("PO-3", { items: [{ productId: "a", unit: "Pcs", qty: 10, unitCost: 5, taxPerc: 0, backorderedQty: 3 }] }), bills, grns);
  assert.deepEqual([bo.pendingQty, bo.backorderedQty, bo.pendingValue], [7, 3, 35]);
});

test("totals leave cancelled orders out of the money; CSV rows", () => {
  const rows = [row(po("PO-1", { approval: "pending" })), row(po("PO-2")), row(po("PO-9", { status: "cancelled" }))];
  assert.deepEqual(poListTotals(rows), { count: 3, liveCount: 2, value: 505, pendingQty: 8, pendingValue: 231.5, pendingOrders: 1, approvalPending: 1 });
  const csv = poListCsvRows(rows);
  assert.equal(csv[0].join("|"), "Date|Order No|Supplier|Expected|Lines|Value|Ordered Qty|Received Qty|Pending Qty|Pending Value|Status|Approval");
  assert.deepEqual(csv[1], ["2026-12-01", "PO-1", "Gulf Parts", "2026-12-10", "2", "252.50", "12", "4", "8", "231.50", "Partly received", "Needs approval"]);
  assert.equal(csv[3][10], "Cancelled");
  assert.deepEqual(csv[4], ["Total", "2 order(s)", "", "", "", "505.00", "", "", "8", "231.50", "1 with goods to come", "1 need approval"]);
  assert.deepEqual(poListTotals([]), { count: 0, liveCount: 0, value: 0, pendingQty: 0, pendingValue: 0, pendingOrders: 0, approvalPending: 0 });
  assert.equal(poListFileName("2026-12-01", ""), "purchase-orders-2026-12-01_today.csv");
});
