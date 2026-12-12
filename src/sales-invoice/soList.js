// Sales order list report: per order what was ordered, what has gone out (delivery notes and invoices made straight
// from the order; an invoice made from one of those delivery notes is the same goods, so it is not counted again),
// what is still to deliver (quantity and value) and what an order converted short left undelivered.
// An order is converted once: while it is open everything not delivered is still to come; after it became a
// delivery note / invoice the rest can no longer be delivered from it, so it shows as short, not pending.
// Value = remaining quantity x the line's price with its discount and VAT, scaled by the order's bill discount,
// adjustment and round off (grand total / sum of line totals), so an order with nothing delivered pends its total.
import { orderLineKey } from "../purchase/purchaseDocs.js";
import { sameId } from "../utils/docIds.js";

const n2 = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const r2 = (v) => Math.round((n2(v) + Number.EPSILON) * 100) / 100;
const q4 = (v) => parseFloat(n2(v).toFixed(4));
const LIVE = (d) => d && d.status !== "cancelled" && d.status !== "draft" && !d.isDeleted && !d.deleted;

/** The live documents that took goods out against the order: its delivery notes, and invoices made from it directly. */
export function deliveriesOf(order, deliveryNotes = [], salesInvoices = []) {
  const mine = (d) => LIVE(d) && sameId(d.salesOrderId, order.id);
  return [
    ...(deliveryNotes || []).filter(mine),
    ...(salesInvoices || []).filter((d) => mine(d) && !d.deliveryNoteId && d.invoiceType !== "delivery"),
  ];
}

/** -> { state, orderedQty, deliveredQty, pendingQty, pendingValue, shortQty, pendingLines, value, deliveredBy: [no] } */
export function orderDelivery(order, deliveryNotes = [], salesInvoices = []) {
  const docs = deliveriesOf(order, deliveryNotes, salesInvoices);
  const out = new Map();
  docs.forEach((d) => (d.items || []).forEach((it) => { const k = orderLineKey(it); out.set(k, (out.get(k) || 0) + n2(it.qty)); }));
  const items = order.items || [];
  const lineSum = items.reduce((t, it) => t + n2(it.lineTotal), 0);
  const ratio = lineSum > 0 ? n2(order.grandTotal) / lineSum : 1;
  const state = order.status === "cancelled" ? "cancelled" : order.status === "draft" ? "draft" : order.status === "open" ? "open" : (order.status || "open");
  const waiting = state === "open";
  let orderedQty = 0, deliveredQty = 0, pendingQty = 0, pendingValue = 0, shortQty = 0, pendingLines = 0;
  items.forEach((it) => {
    const k = orderLineKey(it), qty = n2(it.qty);
    const got = Math.min(qty, out.get(k) || 0);
    out.set(k, (out.get(k) || 0) - got);
    const rest = qty - got;
    orderedQty += qty;
    deliveredQty += got;
    if (state === "cancelled" || state === "draft" || rest <= 1e-9) return;
    if (!waiting) { shortQty += rest; return; }
    pendingQty += rest;
    pendingValue += qty > 0 ? rest * (n2(it.lineTotal) / qty) * ratio : 0;
    pendingLines += 1;
  });
  return {
    state, orderedQty: q4(orderedQty), deliveredQty: q4(deliveredQty), pendingQty: q4(pendingQty), pendingValue: r2(pendingValue),
    shortQty: q4(shortQty), pendingLines, value: r2(order.grandTotal), deliveredBy: docs.map((d) => d.invoiceNo || "").filter(Boolean),
  };
}

/** Totals of the listed orders; cancelled and draft orders count in `count` only, never in the money. */
export function soListTotals(rows) {
  const live = (rows || []).filter((r) => r.state !== "cancelled" && r.state !== "draft");
  return {
    count: (rows || []).length, liveCount: live.length,
    value: r2(live.reduce((t, r) => t + r.value, 0)),
    orderedQty: q4(live.reduce((t, r) => t + r.orderedQty, 0)),
    deliveredQty: q4(live.reduce((t, r) => t + r.deliveredQty, 0)),
    pendingQty: q4(live.reduce((t, r) => t + r.pendingQty, 0)),
    pendingValue: r2(live.reduce((t, r) => t + r.pendingValue, 0)),
    shortQty: q4(live.reduce((t, r) => t + r.shortQty, 0)),
    pendingOrders: live.filter((r) => r.pendingQty > 1e-9).length,
  };
}

const STATE_EN = { draft: "Draft", open: "Pending", delivered: "Delivered", invoiced: "Invoiced", cancelled: "Cancelled" };
export const SO_LIST_COLS = ["Date", "Order No", "Customer", "Delivery By", "Value", "Ordered Qty", "Delivered Qty", "Undelivered Qty", "Undelivered Value", "Short Qty", "Delivered By", "Status"];

/** CSV rows (fixed English headers, plain numbers). rows: [{ order, ...orderDelivery }]. */
export function soListCsvRows(rows) {
  const t = soListTotals(rows);
  return [
    SO_LIST_COLS,
    ...rows.map((r) => [String(r.order.invoiceDate || "").slice(0, 10), r.order.invoiceNo || "", r.order.customerName || "", String(r.order.validUntil || "").slice(0, 10),
      r.value.toFixed(2), String(r.orderedQty), String(r.deliveredQty), String(r.pendingQty), r.pendingValue.toFixed(2), String(r.shortQty), r.deliveredBy.join(" "), STATE_EN[r.state] || r.state]),
    ["Total", `${t.liveCount} order(s)`, "", "", t.value.toFixed(2), String(t.orderedQty), String(t.deliveredQty), String(t.pendingQty), t.pendingValue.toFixed(2), String(t.shortQty), "", `${t.pendingOrders} with goods to deliver`],
  ];
}

export const soListFileName = (from, to) => `sales-orders-${from || "start"}_${to || "today"}.csv`;
