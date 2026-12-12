// Goods received note list report: per note what came in (quantity, value at the note's rate) against what the
// supplier's bill made from it charged (quantity, value at the bill's own net rate, without VAT), with totals and the
// CSV rows for Excel. A bill made from one note or from several notes combined (goodsReceiptIds) is shared out over
// its notes in their order, line by line (product and unit), so a combined bill is not counted twice.
// notBilled = received but not on the bill yet (value at the note's rate); rateDiff = what the bill charged for the
// billed quantity less the note's value of it (positive = the bill is dearer).
import { billOfReceipt, orderLineKey } from "./purchaseDocs.js";

const idKey = (id) => String(id || "").toLowerCase();

const n2 = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const r2 = (v) => Math.round((n2(v) + Number.EPSILON) * 100) / 100;
const q4 = (v) => parseFloat(n2(v).toFixed(4));

// the bill's quantity and net value (without VAT) by product + unit
function billByKey(bill) {
  const m = new Map();
  (bill?.items || []).forEach((it) => {
    const k = orderLineKey(it), qty = n2(it.qty);
    if (qty <= 0) return;
    const net = n2(it.lineTotal) > 0 ? n2(it.lineTotal) - n2(it.taxAmt) : qty * n2(it.unitCost);
    const cur = m.get(k) || { qty: 0, net: 0 };
    m.set(k, { qty: cur.qty + qty, net: cur.net + net });
  });
  return m;
}

/** What the bill covers of each of its notes, in the bill's note order: Map(grnId -> Map(lineIndex -> { qty, value })). */
function shareBill(bill, receiptsById) {
  const left = billByKey(bill);
  const rate = new Map([...left].map(([k, v]) => [k, v.qty > 0 ? v.net / v.qty : 0]));
  const ids = (bill.goodsReceiptIds || []).length ? bill.goodsReceiptIds : [bill.goodsReceiptId];
  const out = new Map();
  ids.forEach((id) => {
    const g = receiptsById.get(idKey(id));
    const lines = new Map();
    (g?.items || []).forEach((it, i) => {
      const k = orderLineKey(it), rest = left.get(k);
      const take = rest ? Math.min(n2(it.qty), rest.qty) : 0;
      if (rest) rest.qty -= take;
      lines.set(i, { qty: take, value: take * (rate.get(k) || 0) });
    });
    out.set(idKey(id), lines);
  });
  return out;
}

/** -> { state: "cancelled" | "billed" | "notBilled", bill: { id, no, date } | null, receivedQty, receivedValue, billedQty, billedValue, notBilledQty, notBilledValue, rateDiff } */
export function grnBilling(grn, purchaseInvoices = [], goodsReceipts = []) {
  const items = grn.items || [];
  const receivedQty = items.reduce((t, it) => t + n2(it.qty), 0);
  const receivedValue = items.reduce((t, it) => t + n2(it.qty) * n2(it.unitCost), 0);
  const base = { receivedQty: q4(receivedQty), receivedValue: r2(receivedValue) };
  if (grn.status === "cancelled") return { state: "cancelled", bill: null, ...base, billedQty: 0, billedValue: 0, notBilledQty: 0, notBilledValue: 0, rateDiff: 0 };
  const bill = billOfReceipt(grn, purchaseInvoices);
  if (!bill) return { state: "notBilled", bill: null, ...base, billedQty: 0, billedValue: 0, notBilledQty: q4(receivedQty), notBilledValue: r2(receivedValue), rateDiff: 0 };
  const byId = new Map((goodsReceipts || []).map((g) => [idKey(g.id), g]));
  byId.set(idKey(grn.id), grn);
  const mine = shareBill(bill, byId).get(idKey(grn.id)) || new Map();
  let billedQty = 0, billedValue = 0, notBilledQty = 0, notBilledValue = 0, atNoteRate = 0;
  items.forEach((it, i) => {
    const got = mine.get(i) || { qty: 0, value: 0 };
    billedQty += got.qty;
    billedValue += got.value;
    atNoteRate += got.qty * n2(it.unitCost);
    notBilledQty += n2(it.qty) - got.qty;
    notBilledValue += (n2(it.qty) - got.qty) * n2(it.unitCost);
  });
  return {
    state: "billed", bill: { id: bill.id, no: bill.invoiceNo || "", date: String(bill.invoiceDate || "").slice(0, 10) }, ...base,
    billedQty: q4(billedQty), billedValue: r2(billedValue), notBilledQty: q4(notBilledQty), notBilledValue: r2(notBilledValue), rateDiff: r2(billedValue - atNoteRate),
  };
}

/** Totals of the listed notes; cancelled notes count in `count` only. */
export function grnListTotals(rows) {
  const live = (rows || []).filter((r) => r.state !== "cancelled");
  const sum = (k) => r2(live.reduce((t, r) => t + r[k], 0));
  return {
    count: (rows || []).length, liveCount: live.length, notBilledCount: live.filter((r) => r.state === "notBilled").length,
    receivedQty: q4(live.reduce((t, r) => t + r.receivedQty, 0)), receivedValue: sum("receivedValue"),
    billedQty: q4(live.reduce((t, r) => t + r.billedQty, 0)), billedValue: sum("billedValue"),
    notBilledQty: q4(live.reduce((t, r) => t + r.notBilledQty, 0)), notBilledValue: sum("notBilledValue"), rateDiff: sum("rateDiff"),
  };
}

const STATE_EN = { billed: "Billed", notBilled: "Not billed", cancelled: "Cancelled" };
export const GRN_LIST_COLS = ["Date", "GRN No", "Supplier", "Supplier DN", "Order No", "Received Qty", "Received Value", "Billed Qty", "Billed Value", "Not Billed Qty", "Not Billed Value", "Rate Difference", "Bill No", "Status"];

/** CSV rows (fixed English headers, plain numbers). rows: [{ grn, ...grnBilling }]. */
export function grnListCsvRows(rows) {
  const t = grnListTotals(rows);
  return [
    GRN_LIST_COLS,
    ...rows.map((r) => [String(r.grn.receiveDate || "").slice(0, 10), r.grn.grnNo || "", r.grn.vendorName || "", r.grn.supplierRef || "", r.grn.purchaseOrderNo || "",
      String(r.receivedQty), r.receivedValue.toFixed(2), String(r.billedQty), r.billedValue.toFixed(2), String(r.notBilledQty), r.notBilledValue.toFixed(2), r.rateDiff.toFixed(2), r.bill?.no || "", STATE_EN[r.state] || r.state]),
    ["Total", `${t.liveCount} note(s)`, "", "", "", String(t.receivedQty), t.receivedValue.toFixed(2), String(t.billedQty), t.billedValue.toFixed(2), String(t.notBilledQty), t.notBilledValue.toFixed(2), t.rateDiff.toFixed(2), "", `${t.notBilledCount} not billed`],
  ];
}

export const grnListFileName = (from, to) => `goods-received-notes-${from || "start"}_${to || "today"}.csv`;
