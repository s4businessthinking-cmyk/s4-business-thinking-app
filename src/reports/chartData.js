// Chart data for the Sales / Purchase Graph views: built from buildSalesAnalytics / buildPurchaseAnalytics so every
// filter of the screen applies. The trend is net after returns per period (the P&L figure, so the columns add up to
// the KPI); the bar charts are the top products and top customers / suppliers by net. Axis ticks are "nice" steps
// (1, 2 or 5 times a power of ten) from zero, or from below zero when a period nets negative.

const r2 = (v) => Math.round(((Number(v) || 0) + Number.EPSILON) * 100) / 100;
const n = (v) => Number(v) || 0;

/** Most columns the trend draws; more days fold into months, more months into years. */
export const MAX_COLUMNS = 62;

/** Nice axis: { min, max, step, ticks } covering lo..hi with about `count` steps, always including zero. */
export function niceTicks(lo, hi, count = 4) {
  const low = Math.min(0, n(lo)), high = Math.max(0, n(hi));
  if (low === high) return { min: 0, max: 1, step: 1, ticks: [0, 1] };
  const raw = (high - low) / Math.max(1, count);
  const pow = 10 ** Math.floor(Math.log10(raw));
  // the finest 1 / 2 / 5 step that keeps the axis to count + 2 intervals at most
  const intervals = (s) => Math.ceil(high / s - 1e-9) - Math.floor(low / s + 1e-9);
  const step = [1, 2, 5, 10, 20].map((m) => m * pow).find((s) => intervals(s) <= count + 2);
  const min = Math.floor(low / step) * step, max = Math.ceil(high / step) * step;
  const ticks = [];
  for (let v = min; v <= max + step / 2; v += step) ticks.push(r2(v));
  return { min: r2(min), max: r2(max), step, ticks };
}

/** Periods ({ key, value, count }) folded until there are at most max: days -> months -> years. */
export function foldColumns(rows, max = MAX_COLUMNS) {
  let list = (rows || []).map((r) => ({ ...r }));
  for (const len of [7, 4]) {
    if (list.length <= max) break;
    if (!list.some((r) => r.key.length > len)) continue;
    const m = new Map();
    list.forEach((r) => {
      const key = r.key.slice(0, len);
      const row = m.get(key) || { key, value: 0, count: 0 };
      row.value = r2(row.value + r.value); row.count += r.count;
      m.set(key, row);
    });
    list = [...m.values()];
  }
  return list.sort((a, b) => a.key.localeCompare(b.key));
}

/** Next day ("YYYY-MM-DD") or month ("YYYY-MM") key. */
function nextKey(k) {
  if (k.length === 7) {
    const [yy, mm] = k.split("-").map(Number);
    return mm === 12 ? `${yy + 1}-01` : `${yy}-${String(mm + 1).padStart(2, "0")}`;
  }
  const d = new Date(`${k}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

/**
 * Every day (or month, matching the rows' keys) from `from` to `to` - else from the first to the last row - with the
 * days that had no bills at zero, so the time axis has no hidden gaps. rows: [{ key, value, count }].
 */
export function fillPeriods(rows, from = "", to = "") {
  const list = rows || [];
  if (!list.length) return [];
  const len = list[0].key.length;
  const sorted = [...list].sort((a, b) => a.key.localeCompare(b.key));
  const start = (from || sorted[0].key).slice(0, len), end = (to || sorted[sorted.length - 1].key).slice(0, len);
  const byKey = new Map(list.map((r) => [r.key, r]));
  const out = [];
  // a range that does not cover the rows (or is huge) falls back to the rows themselves
  if (start > sorted[0].key || end < sorted[sorted.length - 1].key) return sorted;
  for (let k = start, guard = 0; k <= end && guard < 4000; k = nextKey(k), guard += 1) out.push(byKey.get(k) || { key: k, value: 0, count: 0 });
  return out;
}

/**
 * a: buildSalesAnalytics (kind "sales") / buildPurchaseAnalytics (kind "purchase") result. opts: { kind, top, from, to }
 * (the screen's dates: the trend shows every day / month of the range, empty ones at zero).
 * -> { trend: [{ key, value, count }], products: [{ key, label, value, qty, share }], parties: [{ key, label, value, count, share }] }
 * trend value = net after returns of the period; products / parties value = bills' net, largest first.
 */
export function chartSeries(a, { kind = "sales", top = 10, from = "", to = "" } = {}) {
  if (!a) return { trend: [], products: [], parties: [] };
  const after = kind === "sales" ? "netSales" : "netPurchases";
  const trend = foldColumns(fillPeriods((a.byPeriod || []).map((r) => ({ key: r.period, value: r2(r[after]), count: n(r.count) })), from, to));
  const ranked = (rows, label) => {
    const list = (rows || []).filter((r) => n(r.net)).sort((x, y) => n(y.net) - n(x.net));
    const total = list.reduce((t, r) => t + n(r.net), 0);
    return list.slice(0, top).map((r) => ({ ...label(r), key: r.key, value: r2(r.net), share: total ? r2((n(r.net) / total) * 100) : null }));
  };
  return {
    trend,
    products: ranked(a.byProduct, (r) => ({ label: [r.code, r.name].filter(Boolean).join(" ") || "-", qty: r.qty })),
    parties: ranked(kind === "sales" ? a.byCustomer : a.byVendor, (r) => ({ label: r.name || "-", count: r.count })),
  };
}
