// Delivery note list report: per note what went out (quantity, value at the note's rate), what the invoice made from it
// billed, and what is still not invoiced, with how many days the goods have been out unbilled.
// A note becomes one invoice: while it is not invoiced everything on it is waiting to be billed; once invoiced, goods the
// invoice left off can no longer be billed from the note, so they show as not billed (goods gone, no money asked).
// Invoices are matched by their deliveryNoteId, live ones only; values leave VAT out (a note carries none).
import { orderLineKey } from "../purchase/purchaseDocs.js";
import { sameId } from "../utils/docIds.js";

const n2 = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const r2 = (v) => Math.round((n2(v) + Number.EPSILON) * 100) / 100;
const q4 = (v) => parseFloat(n2(v).toFixed(4));
const LIVE = (d) => d && d.status !== "cancelled" && d.status !== "draft" && !d.isDeleted && !d.deleted;
const dayNo = (iso) => { const [y, m, d] = String(iso || "").slice(0, 10).split("-").map(Number); return y && m && d ? Date.UTC(y, m - 1, d) / 86400000 : null; };
const unitRate = (it) => (n2(it.qty) > 0 && n2(it.lineTotal) > 0 ? (n2(it.lineTotal) - n2(it.vatAmt)) / n2(it.qty) : n2(it.unitPrice));

/** Live invoices made from the note. */
export const invoicesOfNote = (dn, salesInvoices = []) => (salesInvoices || []).filter((s) => LIVE(s) && s.invoiceType !== "delivery" && sameId(s.deliveryNoteId, dn.id));

/** -> { state, invoices: [{ id, no, date }], deliveredQty, deliveredValue, invoicedQty, invoicedValue, pendingQty, pendingValue, shortQty, shortValue, ageDays, value } */
export function dnInvoicing(dn, salesInvoices = [], asOf = "") {
  const bills = invoicesOfNote(dn, salesInvoices);
  const billed = new Map();
  bills.forEach((s) => (s.items || []).forEach((it) => {
    const k = orderLineKey(it), cur = billed.get(k) || { qty: 0, net: 0 };
    billed.set(k, { qty: cur.qty + n2(it.qty), net: cur.net + n2(it.qty) * unitRate(it) });
  }));
  const rateOf = new Map([...billed].map(([k, v]) => [k, v.qty > 0 ? v.net / v.qty : 0]));
  const state = dn.status === "cancelled" ? "cancelled" : dn.status === "draft" ? "draft" : bills.length || dn.status === "invoiced" ? "invoiced" : "notInvoiced";
  let deliveredQty = 0, deliveredValue = 0, invoicedQty = 0, invoicedValue = 0, restQty = 0, restValue = 0;
  (dn.items || []).forEach((it) => {
    const k = orderLineKey(it), qty = n2(it.qty), b = billed.get(k);
    const take = b ? Math.min(qty, b.qty) : 0;
    if (b) b.qty -= take;
    deliveredQty += qty;
    deliveredValue += qty * unitRate(it);
    invoicedQty += take;
    invoicedValue += take * (rateOf.get(k) || 0);
    restQty += qty - take;
    restValue += (qty - take) * unitRate(it);
  });
  const live = state === "invoiced" || state === "notInvoiced";
  const waiting = state === "notInvoiced";
  const short = live && !waiting && restQty > 1e-9;
  const from = dayNo(dn.invoiceDate), to = dayNo(asOf);
  return {
    state, invoices: bills.map((s) => ({ id: s.id, no: s.invoiceNo || "", date: String(s.invoiceDate || "").slice(0, 10) })),
    deliveredQty: q4(deliveredQty), deliveredValue: r2(deliveredValue), invoicedQty: q4(invoicedQty), invoicedValue: r2(invoicedValue),
    pendingQty: waiting ? q4(restQty) : 0, pendingValue: waiting ? r2(restValue) : 0,
    shortQty: short ? q4(restQty) : 0, shortValue: short ? r2(restValue) : 0,
    ageDays: waiting && from != null && to != null ? Math.max(0, to - from) : null, value: r2(dn.grandTotal),
  };
}

/** Totals of the listed notes; cancelled and draft notes count in `count` only. */
export function dnListTotals(rows) {
  const live = (rows || []).filter((r) => r.state !== "cancelled" && r.state !== "draft");
  const q = (k) => q4(live.reduce((t, r) => t + r[k], 0)), m = (k) => r2(live.reduce((t, r) => t + r[k], 0));
  return {
    count: (rows || []).length, liveCount: live.length, value: m("value"),
    deliveredQty: q("deliveredQty"), deliveredValue: m("deliveredValue"), invoicedQty: q("invoicedQty"), invoicedValue: m("invoicedValue"),
    pendingQty: q("pendingQty"), pendingValue: m("pendingValue"), shortQty: q("shortQty"), shortValue: m("shortValue"),
    pendingNotes: live.filter((r) => r.pendingQty > 1e-9).length,
    oldestDays: live.reduce((t, r) => (r.ageDays != null && r.ageDays > t ? r.ageDays : t), 0),
  };
}

const STATE_EN = { draft: "Draft", notInvoiced: "Not invoiced", invoiced: "Invoiced", cancelled: "Cancelled" };
export const DN_LIST_COLS = ["Date", "DN No", "Customer", "Sales Order", "Delivered Qty", "Delivered Value", "Invoiced Qty", "Invoiced Value", "Not Invoiced Qty", "Not Invoiced Value", "Days Out", "Not Billed Qty", "Not Billed Value", "Invoice No", "Status"];

/** CSV rows (fixed English headers, plain numbers). rows: [{ note, ...dnInvoicing }]. */
export function dnListCsvRows(rows) {
  const t = dnListTotals(rows);
  return [
    DN_LIST_COLS,
    ...rows.map((r) => [String(r.note.invoiceDate || "").slice(0, 10), r.note.invoiceNo || "", r.note.customerName || "", r.note.salesOrderNo || "",
      String(r.deliveredQty), r.deliveredValue.toFixed(2), String(r.invoicedQty), r.invoicedValue.toFixed(2), String(r.pendingQty), r.pendingValue.toFixed(2),
      r.ageDays == null ? "" : String(r.ageDays), String(r.shortQty), r.shortValue.toFixed(2), r.invoices.map((i) => i.no).join(" "), STATE_EN[r.state] || r.state]),
    ["Total", `${t.liveCount} note(s)`, "", "", String(t.deliveredQty), t.deliveredValue.toFixed(2), String(t.invoicedQty), t.invoicedValue.toFixed(2), String(t.pendingQty), t.pendingValue.toFixed(2),
      t.pendingNotes ? `oldest ${t.oldestDays}` : "", String(t.shortQty), t.shortValue.toFixed(2), "", `${t.pendingNotes} not invoiced`],
  ];
}

export const dnListFileName = (from, to) => `delivery-notes-${from || "start"}_${to || "today"}.csv`;
