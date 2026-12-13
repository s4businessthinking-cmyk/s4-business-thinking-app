// Merge / Split report: the history of party ledgers merged into one and of bills split off to another party, read
// from the audit trail (MastersHub writes one auditLogs row per merge / split: action "merge" | "split", collection
// customers | vendors, docNo = the party it was taken from, note "merge -> <kept party> · <n> document(s)").
// A merged party also carries mergedInto / mergedAt on its master record, so a merge whose audit row is not on this
// device (never pulled, or made before the log existed) is still listed from the master, without a document count.

const lc = (v) => String(v ?? "").trim().toLowerCase();
const pad = (v) => String(v).padStart(2, "0");
// the local calendar day of a timestamp
const dayOf = (v) => {
  const d = new Date(String(v || ""));
  if (Number.isNaN(d.getTime())) return String(v || "").slice(0, 10);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};
const timeOf = (v) => { const d = new Date(String(v || "")); return Number.isNaN(d.getTime()) ? "" : `${pad(d.getHours())}:${pad(d.getMinutes())}`; };
const PARTY_OF = { customers: "customer", vendors: "vendor" };

/** "merge -> Al Noor · 3 document(s)" -> { to: "Al Noor", documents: 3 } (saved text may be in capitals). */
export function parseMergeNote(note) {
  const m = String(note || "").match(/^\s*(?:merge|split)\s*->\s*(.*?)\s*·\s*(\d+)\s*document\(s\)\s*$/i);
  return m ? { to: m[1], documents: Number(m[2]) } : { to: "", documents: null };
}

/**
 * auditLogs: the shop's audit rows. masters: { customers, vendors }.
 * opts: { shopId, from, to (day of the action), action ("" | "merge" | "split"), party ("" | "customer" | "vendor") }.
 * -> { rows, totals: { merges, splits, documents } }
 * row: { id, date, time, at, action, party, from, to, documents (null when not known), by, source: "audit" | "master" }
 * rows: newest first.
 */
export function mergeSplitReport(auditLogs, masters = {}, { shopId = "", from = "", to = "", action = "", party = "" } = {}) {
  const rows = [];
  const loggedMerge = new Set();
  (auditLogs || []).forEach((a) => {
    const act = lc(a?.action);
    const side = PARTY_OF[String(a?.collection || "")];
    if (!a || (act !== "merge" && act !== "split") || !side || (shopId && a.shopId !== shopId)) return;
    if (act === "merge" && a.docId) loggedMerge.add(`${side}:${a.docId}`);
    const note = parseMergeNote(a.note);
    rows.push({ id: `audit:${a.id || `${a.docId}:${a.createdAt}`}`, at: String(a.createdAt || ""), date: dayOf(a.createdAt), time: timeOf(a.createdAt), action: act, party: side,
      from: a.docNo || "", to: note.to, documents: note.documents, by: a.byName || "", source: "audit" });
  });
  [["customer", masters.customers, "customerName"], ["vendor", masters.vendors, "vendorName"]].forEach(([side, list, nameKey]) => (list || []).forEach((p) => {
    if (!p || !p.mergedInto || p.isDeleted || (shopId && p.shopId && p.shopId !== shopId) || loggedMerge.has(`${side}:${p.id}`)) return;
    rows.push({ id: `master:${side}:${p.id}`, at: String(p.mergedAt || ""), date: dayOf(p.mergedAt), time: timeOf(p.mergedAt), action: "merge", party: side,
      from: p[nameKey] || "", to: p.mergedIntoName || "", documents: null, by: p.mergedBy || "", source: "master" });
  }));
  const list = rows
    .filter((r) => (!action || r.action === action) && (!party || r.party === party) && (!from || r.date >= from) && (!to || r.date <= to))
    .sort((a, b) => b.at.localeCompare(a.at) || a.id.localeCompare(b.id));
  const totals = { merges: 0, splits: 0, documents: 0 };
  list.forEach((r) => { totals[r.action === "merge" ? "merges" : "splits"] += 1; totals.documents += r.documents || 0; });
  return { rows: list, totals };
}

export const MERGE_SPLIT_COLS = ["Date", "Time", "Action", "Party type", "From", "To", "Documents moved", "By"];
const dmy = (d) => (d ? String(d).slice(0, 10).split("-").reverse().join("/") : "");

/** CSV / print rows: header, one line per merge / split, total. */
export function mergeSplitRows(rep) {
  return [
    MERGE_SPLIT_COLS,
    ...rep.rows.map((r) => [dmy(r.date), r.time, r.action === "merge" ? "Merge" : "Split", r.party === "customer" ? "Customer" : "Supplier", r.from, r.to, r.documents == null ? "" : String(r.documents), r.by]),
    ["Total", "", `${rep.totals.merges} merge(s), ${rep.totals.splits} split(s)`, "", "", "", String(rep.totals.documents), ""],
  ];
}

export const mergeSplitFileName = (from, to) => `merge-split-${from || "start"}-${to || "today"}.csv`;
