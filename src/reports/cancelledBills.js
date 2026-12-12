// Cancelled bills report for sales or purchases: every cancelled bill with who cancelled it and when. Who and when come
// from the audit log (utils/auditLog.js: action "cancel" on the bill's id), the latest such entry; a bill cancelled
// before the log was kept, or whose log entry was not written, falls back to what the bill itself carries
// (cancelledAt / cancelledByName, else its last update) and is marked so. The period is the day it was cancelled.
// Bills only: quotations, delivery notes, branch-transfer bills and party opening balances are left out. A cancelled
// bill moves no money or stock, so these figures are what the bill would have been, not what the books show.
import { n, r2, dayOf, inRange } from "./reportFilters.js";
import { auditActionKey, auditCollectionKey } from "../utils/auditKeys.js";

const lc = (v) => String(v || "").trim().toLowerCase();
const KIND = {
  sales: { col: "salesInvoices", party: (b) => b.customerName, mobile: (b) => b.customerMobile, isBill: (b) => b.docKind !== "quotation" && b.invoiceType !== "delivery" },
  purchase: { col: "purchaseInvoices", party: (b) => b.vendorName, mobile: (b) => b.vendorMobile, isBill: (b) => !b.internalTransfer && b.sourceType !== "branch_transfer" },
};
const dayOfTime = (iso) => {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return dayOf(iso);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

/** Latest audit "cancel" entry per bill id of one collection: Map(docId -> { at, by, role, amount }). */
export function cancelEntries(auditLogs, collection, shopId = "") {
  const out = new Map();
  (auditLogs || []).forEach((a) => {
    if (!a || a.isDeleted || (shopId && a.shopId && a.shopId !== shopId)) return;
    if (auditActionKey(a.action) !== "cancel" || auditCollectionKey(a.collection) !== collection || !a.docId) return;
    const cur = out.get(a.docId);
    if (cur && String(cur.at) >= String(a.createdAt || "")) return;
    out.set(a.docId, { at: a.createdAt || "", by: String(a.byName || "").trim(), role: a.byRole || "" });
  });
  return out;
}

/**
 * bills: the sales or purchase invoices; auditLogs: the shop's audit log rows.
 * opts: { kind: "sales" | "purchase", shopId, from, to, party (name / mobile / supplier bill no text), by (a name, any case) }
 * -> { rows: [{ id, no, supplierNo, billDate, party, total, vat, net, paid, cancelledAt, cancelledDay, by, fromAudit }],
 *      byUser: [{ by, count, total }], totals: { count, total, vat, net, paid, withoutAudit }, users: [names] }
 * rows newest cancellation first.
 */
export function cancelledBills(bills, auditLogs, { kind = "sales", shopId = "", from = "", to = "", party = "", by = "" } = {}) {
  const k = KIND[kind] || KIND.sales;
  const log = cancelEntries(auditLogs, k.col, shopId);
  const partyQ = lc(party);
  const all = (bills || []).filter((b) => b && !b.isDeleted && !b.deleted && b.status === "cancelled" && (!shopId || !b.shopId || b.shopId === shopId)
    && b.source !== "openingBalance" && k.isBill(b)).map((b) => {
    const e = log.get(b.id);
    const at = e?.at || b.cancelledAt || b.updatedAt || "";
    const total = r2(n(b.grandTotal)), vat = r2(n(kind === "purchase" ? b.totalTax ?? b.totalVat : b.totalVat));
    return {
      id: b.id, no: b.invoiceNo || "", supplierNo: b.supplierInvoiceNo || "", billDate: dayOf(b.invoiceDate), party: String(k.party(b) || "").trim(), mobile: k.mobile(b) || "",
      total, vat, net: r2(total - vat), paid: r2(n(b.amountPaid)), cancelledAt: at, cancelledDay: dayOfTime(at) || dayOf(b.invoiceDate),
      by: e?.by || String(b.cancelledByName || "").trim(), fromAudit: !!e,
    };
  });
  // names compare without case: the log and the bill may carry the same person in different case
  const users = [...new Map(all.filter((r) => r.by).map((r) => [lc(r.by), r.by])).values()].sort();
  const rows = all.filter((r) => inRange(r.cancelledDay, from, to)
    && (!partyQ || [r.party, r.mobile, r.no, r.supplierNo].some((v) => lc(v).includes(partyQ)))
    && (!by || lc(r.by) === lc(by)))
    .sort((a, b) => String(b.cancelledAt).localeCompare(String(a.cancelledAt)) || String(b.no).localeCompare(String(a.no), undefined, { numeric: true }));

  const byUser = new Map();
  const totals = { count: 0, total: 0, vat: 0, net: 0, paid: 0, withoutAudit: 0 };
  rows.forEach((r) => {
    const key = lc(r.by);
    const u = byUser.get(key) || { by: r.by || "", count: 0, total: 0 };
    u.count += 1; u.total = r2(u.total + r.total);
    byUser.set(key, u);
    totals.count += 1;
    totals.total = r2(totals.total + r.total); totals.vat = r2(totals.vat + r.vat); totals.net = r2(totals.net + r.net); totals.paid = r2(totals.paid + r.paid);
    if (!r.fromAudit) totals.withoutAudit += 1;
  });
  return { rows, byUser: [...byUser.values()].sort((a, b) => b.total - a.total || a.by.localeCompare(b.by)), totals, users };
}
