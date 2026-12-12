// Purchase order list report: per order the value, what is still to come (quantity and value), the delivery state and
// the approval state, with totals and the CSV rows for Excel. Received / pending quantities come from orderLines (goods
// received notes and bills made straight from the order), so the list agrees with the order screen.
// Pending value = remaining quantity x unit cost, VAT added at the line's rate (the order's own pricing). A cancelled
// order, and a closed one (the owner stopped waiting for the rest), has nothing pending.
import { orderLines, orderProgress } from "./purchaseDocs.js";
import { approvalOf } from "./poApproval.js";

const n2 = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const r2 = (v) => Math.round((n2(v) + Number.EPSILON) * 100) / 100;
const q4 = (v) => parseFloat(n2(v).toFixed(4));

/** -> { state, approval, orderedQty, receivedQty, backorderedQty, pendingQty, pendingValue, pendingLines, value } */
export function orderPending(order, purchaseInvoices = [], goodsReceipts = []) {
  const state = orderProgress(order, purchaseInvoices, goodsReceipts);
  const lines = orderLines(order, purchaseInvoices, goodsReceipts);
  const waiting = state !== "cancelled" && state !== "closed";
  let orderedQty = 0, receivedQty = 0, backorderedQty = 0, pendingQty = 0, pendingValue = 0, pendingLines = 0;
  lines.forEach((l) => {
    orderedQty += n2(l.qty);
    receivedQty += l.received;
    backorderedQty += l.backordered;
    if (!waiting || l.remaining <= 1e-9) return;
    pendingQty += l.remaining;
    pendingValue += l.remaining * n2(l.unitCost) * (1 + n2(l.taxPerc) / 100);
    pendingLines += 1;
  });
  return {
    state, approval: order.status === "cancelled" ? "none" : approvalOf(order),
    orderedQty: q4(orderedQty), receivedQty: q4(receivedQty), backorderedQty: q4(backorderedQty),
    pendingQty: q4(pendingQty), pendingValue: r2(pendingValue), pendingLines, value: r2(order.grandTotal),
  };
}

/** Totals of the listed orders; cancelled orders count in `count` only, never in the money. */
export function poListTotals(rows) {
  const live = (rows || []).filter((r) => r.state !== "cancelled");
  return {
    count: (rows || []).length, liveCount: live.length,
    value: r2(live.reduce((t, r) => t + r.value, 0)),
    pendingQty: q4(live.reduce((t, r) => t + r.pendingQty, 0)),
    pendingValue: r2(live.reduce((t, r) => t + r.pendingValue, 0)),
    pendingOrders: live.filter((r) => r.pendingQty > 1e-9).length,
    approvalPending: live.filter((r) => r.approval === "pending").length,
  };
}

const STATE_EN = { open: "Pending", partial: "Partly received", received: "Received", invoiced: "Invoiced", closed: "Closed", cancelled: "Cancelled" };
const APPROVAL_EN = { none: "", pending: "Needs approval", approved: "Approved", rejected: "Rejected" };
export const PO_LIST_COLS = ["Date", "Order No", "Supplier", "Expected", "Lines", "Value", "Ordered Qty", "Received Qty", "Pending Qty", "Pending Value", "Status", "Approval"];

/** CSV rows (fixed English headers, plain numbers). rows: [{ order, ...orderPending }]. */
export function poListCsvRows(rows) {
  const t = poListTotals(rows);
  return [
    PO_LIST_COLS,
    ...rows.map((r) => [String(r.order.orderDate || "").slice(0, 10), r.order.orderNo || "", r.order.vendorName || "", String(r.order.expectedDate || "").slice(0, 10), String((r.order.items || []).length),
      r.value.toFixed(2), String(r.orderedQty), String(r.receivedQty), String(r.pendingQty), r.pendingValue.toFixed(2), STATE_EN[r.state] || r.state, APPROVAL_EN[r.approval] || ""]),
    ["Total", `${t.liveCount} order(s)`, "", "", "", t.value.toFixed(2), "", "", String(t.pendingQty), t.pendingValue.toFixed(2), `${t.pendingOrders} with goods to come`, t.approvalPending ? `${t.approvalPending} need approval` : ""],
  ];
}

export const poListFileName = (from, to) => `purchase-orders-${from || "start"}_${to || "today"}.csv`;
