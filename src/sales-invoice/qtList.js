// Quotation summary: each quotation is open (still valid), expired (open past its valid-until date), converted
// (an invoice or delivery note was made from it), cancelled or a draft; with the value of what it became, the
// days it has left / has been expired, and the converted / open / expired totals and the conversion rate.
// Conversion rate = converted / (converted + open + expired), by count and by quoted value; drafts and cancelled
// quotations never count. A converted quotation's billed value comes from its live invoices / delivery notes
// (quotationId, ids without case); one whose invoice was cancelled is open again (the cancel reopens it).
import { sameId } from "../utils/docIds.js";

const n2 = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const r2 = (v) => Math.round((n2(v) + Number.EPSILON) * 100) / 100;
const LIVE = (d) => d && d.status !== "cancelled" && d.status !== "draft" && !d.isDeleted && !d.deleted;
const dayNo = (iso) => { const [y, m, d] = String(iso || "").slice(0, 10).split("-").map(Number); return y && m && d ? Date.UTC(y, m - 1, d) / 86400000 : null; };

/** draft | open | expired | converted | cancelled */
export function quoteState(q, today) {
  if (q.status === "cancelled") return "cancelled";
  if (q.status === "draft") return "draft";
  if (q.status === "converted") return "converted";
  const until = dayNo(q.validUntil), now = dayNo(today);
  return until != null && now != null && until < now ? "expired" : "open";
}

/** -> { state, daysLeft (open: days to valid-until, expired: negative, else null), convertedTo: [{ id, no }], billedValue, value } */
export function quoteOutcome(q, { salesInvoices = [], deliveryNotes = [] } = {}, today = "") {
  const state = quoteState(q, today);
  const docs = state === "converted" ? [...(salesInvoices || []), ...(deliveryNotes || [])].filter((d) => LIVE(d) && sameId(d.quotationId, q.id)) : [];
  const until = dayNo(q.validUntil), now = dayNo(today);
  return {
    state, daysLeft: (state === "open" || state === "expired") && until != null && now != null ? until - now : null,
    convertedTo: docs.map((d) => ({ id: d.id, no: d.invoiceNo || "" })), billedValue: r2(docs.reduce((t, d) => t + n2(d.grandTotal), 0)), value: r2(q.grandTotal),
  };
}

/** Converted / open / expired counts and values, drafts and cancelled apart, and the conversion rate (0-100, null when nothing counts). */
export function quoteSummary(rows) {
  const pick = (st) => (rows || []).filter((r) => r.state === st);
  const sum = (list, k = "value") => r2(list.reduce((t, r) => t + r[k], 0));
  const open = pick("open"), expired = pick("expired"), converted = pick("converted");
  const decided = open.length + expired.length + converted.length;
  const decidedValue = sum(open) + sum(expired) + sum(converted);
  return {
    count: (rows || []).length,
    open: { count: open.length, value: sum(open) }, expired: { count: expired.length, value: sum(expired) },
    converted: { count: converted.length, value: sum(converted), billedValue: sum(converted, "billedValue") },
    drafts: pick("draft").length, cancelled: pick("cancelled").length,
    rate: decided ? Math.round((converted.length / decided) * 1000) / 10 : null,
    valueRate: decidedValue > 0 ? Math.round((sum(converted) / decidedValue) * 1000) / 10 : null,
  };
}

const STATE_EN = { draft: "Draft", open: "Open", expired: "Expired", converted: "Converted", cancelled: "Cancelled" };
export const QT_LIST_COLS = ["Date", "Quotation No", "Customer", "Valid Until", "Days Left", "Value", "Converted To", "Billed Value", "Status"];

/** CSV rows (fixed English headers, plain numbers) and the summary lines under them. rows: [{ quote, ...quoteOutcome }]. */
export function quoteListCsvRows(rows) {
  const s = quoteSummary(rows);
  const pct = (v) => (v == null ? "" : `${v}%`);
  return [
    QT_LIST_COLS,
    ...rows.map((r) => [String(r.quote.invoiceDate || "").slice(0, 10), r.quote.invoiceNo || "", r.quote.customerName || "", String(r.quote.validUntil || "").slice(0, 10),
      r.daysLeft == null ? "" : String(r.daysLeft), r.value.toFixed(2), r.convertedTo.map((d) => d.no).join(" "), r.billedValue.toFixed(2), STATE_EN[r.state] || r.state]),
    [],
    ["Summary", "Count", "Value"],
    ["Converted", String(s.converted.count), s.converted.value.toFixed(2)],
    ["Open", String(s.open.count), s.open.value.toFixed(2)],
    ["Expired", String(s.expired.count), s.expired.value.toFixed(2)],
    ["Conversion rate", pct(s.rate), pct(s.valueRate)],
    ["Billed from converted", "", s.converted.billedValue.toFixed(2)],
    ["Drafts / cancelled", `${s.drafts} / ${s.cancelled}`, ""],
  ];
}

export const quoteListFileName = (from, to) => `quotations-${from || "start"}_${to || "today"}.csv`;
