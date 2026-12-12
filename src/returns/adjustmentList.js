// Stock adjustment list report: per adjustment the quantity taken out and put in and its value, and the same by reason.
// Value is the ledger's own figure (ledger/stockLedger.js stockLedgerEntries): stock taken out less stock put in at the
// weighted average purchase cost up to the adjustment's day, or the FIFO layers it used - so a loss is positive, stock
// found is negative, and the list agrees with the Stock Adjustment account. Quantities are in the line's own unit.
// Cancelled adjustments count in `count` only.

const n2 = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const r2 = (v) => Math.round((n2(v) + Number.EPSILON) * 100) / 100;
const q4 = (v) => parseFloat(n2(v).toFixed(4));

/** Adjustment id -> value, from stockLedgerEntries() output (entries of value 0 are not posted, so missing = 0). */
export const adjustmentValues = (entries) => new Map((entries || []).filter((e) => e.kind === "stockAdjust").map((e) => [e.id, r2(e.value)]));

/** -> { state: "live" | "cancelled", lines, qtyOut, qtyIn, value } */
export function adjustmentRow(adj, values = new Map()) {
  const items = adj.items || [];
  const sum = (dir) => q4(items.filter((it) => it.direction === dir).reduce((t, it) => t + n2(it.qty), 0));
  const live = adj.status !== "cancelled";
  return { state: live ? "live" : "cancelled", lines: items.length, qtyOut: sum("out"), qtyIn: sum("in"), value: live ? r2(values.get(adj.id) || 0) : 0 };
}

/** Totals of the listed adjustments (live ones): loss = value of the ones that lost stock, gain = found (as a positive figure). */
export function adjustmentTotals(rows) {
  const live = (rows || []).filter((r) => r.state !== "cancelled");
  return {
    count: (rows || []).length, liveCount: live.length,
    qtyOut: q4(live.reduce((t, r) => t + r.qtyOut, 0)), qtyIn: q4(live.reduce((t, r) => t + r.qtyIn, 0)),
    loss: r2(live.filter((r) => r.value > 0).reduce((t, r) => t + r.value, 0)),
    gain: r2(-live.filter((r) => r.value < 0).reduce((t, r) => t + r.value, 0)),
    value: r2(live.reduce((t, r) => t + r.value, 0)),
  };
}

/** By reason (live ones), in the order the reasons are listed: [{ reason, count, qtyOut, qtyIn, value }]. */
export function adjustmentsByReason(rows, reasonKeys = []) {
  const m = new Map();
  (rows || []).filter((r) => r.state !== "cancelled").forEach((r) => {
    const k = r.adj.reason || "other";
    const cur = m.get(k) || { reason: k, count: 0, qtyOut: 0, qtyIn: 0, value: 0 };
    m.set(k, { reason: k, count: cur.count + 1, qtyOut: q4(cur.qtyOut + r.qtyOut), qtyIn: q4(cur.qtyIn + r.qtyIn), value: r2(cur.value + r.value) });
  });
  const order = (k) => { const i = reasonKeys.indexOf(k); return i < 0 ? reasonKeys.length : i; };
  return [...m.values()].sort((a, b) => order(a.reason) - order(b.reason));
}

/** CSV rows (fixed English headers): the list, then the by-reason block. withValue: false leaves the cost columns out. */
export function adjustmentCsvRows(rows, { reasonName = (k) => k, reasonKeys = [], withValue = true } = {}) {
  const t = adjustmentTotals(rows);
  const v = (x) => (withValue ? [x.toFixed(2)] : []);
  return [
    ["Date", "Adjustment No", "Reason", "Note", "Lines", "Qty Out", "Qty In", ...(withValue ? ["Value (loss +)"] : []), "Status"],
    ...rows.map((r) => [String(r.adj.adjustDate || r.adj.createdAt || "").slice(0, 10), r.adj.adjustNo || "", reasonName(r.adj.reason), r.adj.note || "",
      String(r.lines), String(r.qtyOut), String(r.qtyIn), ...v(r.value), r.state === "cancelled" ? "Cancelled" : "Active"]),
    ["Total", `${t.liveCount} adjustment(s)`, "", "", "", String(t.qtyOut), String(t.qtyIn), ...v(t.value), ""],
    [],
    ["By reason", "Adjustments", "Qty Out", "Qty In", ...(withValue ? ["Value (loss +)"] : [])],
    ...adjustmentsByReason(rows, reasonKeys).map((g) => [reasonName(g.reason), String(g.count), String(g.qtyOut), String(g.qtyIn), ...v(g.value)]),
  ];
}

export const adjustmentFileName = (from, to) => `stock-adjustments-${from || "start"}_${to || "today"}.csv`;
