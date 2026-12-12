// Branch / internal stock transfer list report. Per transfer: quantity sent, accepted, damaged and still to come, and
// the value sent (quantity x the unit cost saved on the line); the same by receiving branch, with totals and the CSV
// rows. Cancelled transfers count in `count` only.
import { handledQuantityForLine, numberValue, receivedQuantityForLine } from "./branchTransferDomain.js";

const r2 = (v) => Math.round((numberValue(v) + Number.EPSILON) * 100) / 100;
const q4 = (v) => parseFloat(numberValue(v).toFixed(4));

const dayOf = (value) => {
  if (!value) return "";
  const raw = value?.toDate?.() || value;
  const parsed = raw instanceof Date ? raw : new Date(raw);
  return Number.isNaN(parsed.getTime()) ? String(value).slice(0, 10) : parsed.toISOString().slice(0, 10);
};

/** The day a transfer left: dispatched, else created (as the list's date filter reads it). */
export const transferDay = (t) => dayOf(t?.dispatchedAt || t?.createdAt || t?.updatedAt);

/** -> { state, from, to, lines, sent, accepted, damaged, remaining, value } */
export function transferRow(t) {
  const items = t?.items || [];
  const live = t?.status !== "cancelled";
  let sent = 0, accepted = 0, handled = 0, remaining = 0, value = 0;
  items.forEach((it) => {
    const qty = numberValue(it.quantity);
    const done = handledQuantityForLine(t, it.lineId);
    sent += qty;
    accepted += receivedQuantityForLine(t, it.lineId);
    handled += done;
    remaining += Math.max(0, qty - done);
    value += qty * numberValue(it.unitCost);
  });
  return {
    state: live ? "live" : "cancelled",
    from: t?.sourceBranchName || t?.sourceShopName || "", to: t?.branchName || "",
    lines: items.length, sent: q4(sent), accepted: q4(accepted), damaged: q4(handled - accepted),
    remaining: q4(remaining), value: r2(value),
  };
}

const add = (g, r) => {
  g.count += 1;
  g.sent = q4(g.sent + r.sent);
  g.accepted = q4(g.accepted + r.accepted);
  g.damaged = q4(g.damaged + r.damaged);
  g.remaining = q4(g.remaining + r.remaining);
  g.value = r2(g.value + r.value);
  if (r.remaining > 0) g.open += 1;
};
const blank = () => ({ count: 0, open: 0, sent: 0, accepted: 0, damaged: 0, remaining: 0, value: 0 });

/** Totals of the listed transfers (live ones); open = transfers with quantity still to come. */
export function transferListTotals(rows) {
  const t = blank();
  (rows || []).filter((r) => r.state !== "cancelled").forEach((r) => add(t, r));
  return { listed: (rows || []).length, liveCount: t.count, open: t.open, sent: t.sent, accepted: t.accepted, damaged: t.damaged, remaining: t.remaining, value: t.value };
}

/** By receiving branch (live transfers), most value first: [{ branch, count, open, sent, accepted, damaged, remaining, value }]. */
export function transfersByBranch(rows) {
  const m = new Map();
  (rows || []).filter((r) => r.state !== "cancelled").forEach((r) => {
    const k = r.to || "-";
    if (!m.has(k)) m.set(k, { branch: k, ...blank() });
    add(m.get(k), r);
  });
  return [...m.values()].sort((a, b) => b.value - a.value || a.branch.localeCompare(b.branch));
}

/** CSV rows (fixed English headers): the list, then the by-branch block. withValue: false leaves the value columns out. */
export function transferCsvRows(rows, { statusName = (s) => s, withValue = true } = {}) {
  const t = transferListTotals(rows);
  const v = (x) => (withValue ? [x.toFixed(2)] : []);
  return [
    ["Date", "Transfer No", "From", "To Branch", "Receiver", "Items", "Sent", "Accepted", "Damaged", "Remaining", ...(withValue ? ["Value"] : []), "Status", "Note"],
    ...rows.map((r) => [transferDay(r.doc), r.doc.transferNo || "", r.from, r.to, r.doc.receiverName || "",
      (r.doc.items || []).map((it) => `${it.name || ""} x${q4(it.quantity)}`).join(" + "),
      String(r.sent), String(r.accepted), String(r.damaged), String(r.remaining), ...v(r.value), statusName(r.doc.status), r.doc.note || ""]),
    ["Total", `${t.liveCount} transfer(s)`, "", "", "", t.open ? `${t.open} still open` : "", String(t.sent), String(t.accepted), String(t.damaged), String(t.remaining), ...v(t.value), "", ""],
    [],
    ["By branch", "Transfers", "Open", "Sent", "Accepted", "Damaged", "Remaining", ...(withValue ? ["Value"] : [])],
    ...transfersByBranch(rows).map((g) => [g.branch, String(g.count), String(g.open), String(g.sent), String(g.accepted), String(g.damaged), String(g.remaining), ...v(g.value)]),
  ];
}

export const transferFileName = (from, to) => `branch-transfers-${from || "start"}_${to || "today"}.csv`;
