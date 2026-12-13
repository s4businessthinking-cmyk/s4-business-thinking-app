// Sales / purchase return list report: per return its quantity, value before VAT, VAT and total, and how it was
// settled - set off against bill balances (appliedToInvoice), refunded now (refund voucher) or kept on the party as
// an advance still to pay out / receive (refundMode "advance") - with totals and the CSV rows for Excel.
// A credit / debit note for money only (noteType "value") has no goods, so no quantity. Cancelled returns count in
// `count` only, never in the money.
import { isAdvanceRefund, isValueNote } from "./returnsDomain.js";

const n2 = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const r2 = (v) => Math.round((n2(v) + Number.EPSILON) * 100) / 100;
const q4 = (v) => parseFloat(n2(v).toFixed(4));

/** -> { state: "live" | "cancelled", valueNote, qty, subtotal, vat, total, offBill, refunded, advance } */
export function returnSettlement(r) {
  const valueNote = isValueNote(r);
  const total = r2(r.total), vat = r2(r.totalVat);
  const refund = r2(r.refundAmount), advance = isAdvanceRefund(r) ? refund : 0;
  return {
    state: r.status === "cancelled" ? "cancelled" : "live", valueNote,
    qty: valueNote ? 0 : q4((r.items || []).reduce((t, it) => t + n2(it.qty), 0)),
    subtotal: r2(r.subtotal ?? total - vat), vat, total,
    offBill: r2(r.appliedToInvoice), refunded: r2(refund - advance), advance,
  };
}

/** Totals of the listed returns (live ones). */
export function returnListTotals(rows) {
  const live = (rows || []).filter((r) => r.state !== "cancelled");
  const m = (k) => r2(live.reduce((t, r) => t + r[k], 0));
  return {
    count: (rows || []).length, liveCount: live.length, valueNotes: live.filter((r) => r.valueNote).length,
    qty: q4(live.reduce((t, r) => t + r.qty, 0)),
    subtotal: m("subtotal"), vat: m("vat"), total: m("total"), offBill: m("offBill"), refunded: m("refunded"), advance: m("advance"),
  };
}

export const RETURN_LIST_COLS = ["Date", "Return No", "Bill No", "Party", "Reason", "Qty", "Before VAT", "VAT", "Total", "Off Bill Balance", "Refunded", "Kept As Advance", "Status"];

/** CSV rows (fixed English headers, plain numbers). rows: [{ ret, ...returnSettlement }]. */
export function returnListCsvRows(rows) {
  const t = returnListTotals(rows);
  return [
    RETURN_LIST_COLS,
    ...rows.map((r) => [String(r.ret.returnDate || r.ret.createdAt || "").slice(0, 10), r.ret.returnNo || "",
      `${r.ret.invoiceNo || ""}${r.ret.supplierInvoiceNo ? ` (${r.ret.supplierInvoiceNo})` : ""}`, r.ret.partyName || "", r.ret.reason || "",
      r.valueNote ? "Value note" : String(r.qty), r.subtotal.toFixed(2), r.vat.toFixed(2), r.total.toFixed(2), r.offBill.toFixed(2), r.refunded.toFixed(2), r.advance.toFixed(2),
      r.state === "cancelled" ? "Cancelled" : "Active"]),
    ["Total", `${t.liveCount} return(s)`, "", "", "", String(t.qty), t.subtotal.toFixed(2), t.vat.toFixed(2), t.total.toFixed(2), t.offBill.toFixed(2), t.refunded.toFixed(2), t.advance.toFixed(2), ""],
  ];
}

export const returnListFileName = (kind, from, to) => `${kind === "purchase" ? "purchase" : "sales"}-returns-${from || "start"}_${to || "today"}.csv`;
