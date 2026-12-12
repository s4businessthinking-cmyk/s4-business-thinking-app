// Sales Abstract / Purchase Abstract: the period on one printable page, built from buildSalesAnalytics /
// buildPurchaseAnalytics so every filter of the screen applies. A block of totals (the KPI figures), then short
// sections - payment method, period, top products, top customers / suppliers, top salesmen / users, and location and
// area when the shop has more than one - each with its largest rows and the rest in one "others" row. Every section's
// value is the bills' net without VAT, so each section adds up to the bills' net in the totals.

const r2 = (v) => Math.round(((Number(v) || 0) + Number.EPSILON) * 100) / 100;
const q4 = (v) => Math.round((Number(v) || 0) * 10000) / 10000;
const n = (v) => Number(v) || 0;

/** Most periods a section shows; more days fold into months, more months into years. */
export const MAX_PERIOD_ROWS = 12;
export const OTHERS_KEY = "__others__";

/** Periods folded so there are at most MAX_PERIOD_ROWS: days -> months -> years. rows: byPeriod ({ period, count, net }). */
export function foldPeriods(rows) {
  let list = (rows || []).map((r) => ({ key: r.period, count: n(r.count), net: r2(r.net) }));
  for (const len of [7, 4]) {
    if (list.length <= MAX_PERIOD_ROWS) break;
    if (!list.some((r) => r.key.length > len)) continue;
    const m = new Map();
    list.forEach((r) => {
      const key = r.key.slice(0, len);
      const row = m.get(key) || { key, count: 0, net: 0 };
      row.count += r.count; row.net = r2(row.net + r.net);
      m.set(key, row);
    });
    list = [...m.values()];
  }
  return list.sort((a, b) => a.key.localeCompare(b.key));
}

/**
 * The largest `size` rows by net, the rest in one OTHERS_KEY row ({ key, others: count, count, qty, net }); each row
 * gets share = % of the section's net. rows: [{ key, name?, count?, qty?, net }].
 */
export function topWithOthers(rows, size = 5, { keepOrder = false } = {}) {
  const list = (rows || []).filter((r) => r && (n(r.net) || n(r.count)));
  const sorted = keepOrder ? list : [...list].sort((a, b) => n(b.net) - n(a.net) || String(a.name || a.key).localeCompare(String(b.name || b.key)));
  const total = sorted.reduce((t, r) => t + n(r.net), 0);
  const share = (v) => (total ? r2((v / total) * 100) : null);
  const head = sorted.slice(0, size).map((r) => ({ ...r, share: share(n(r.net)) }));
  const rest = sorted.slice(size);
  if (rest.length) {
    const net = r2(rest.reduce((t, r) => t + n(r.net), 0));
    head.push({ key: OTHERS_KEY, others: rest.length, count: rest.reduce((t, r) => t + n(r.count), 0), qty: q4(rest.reduce((t, r) => t + n(r.qty), 0)), net, share: share(net) });
  }
  return head;
}

/**
 * a: the result of buildSalesAnalytics (kind "sales") or buildPurchaseAnalytics (kind "purchase").
 * opts: { kind, top: rows per section, canSeeCost (sales cost / margin in the totals) }
 * -> { totals: [{ key, value, kind: "count" | "money" | "qty" | "pct" }], sections: [{ key, rows }] }
 * Section keys: method, period, product, party, user, location (only with 2+ locations), area (only when an area is
 * known). Row: { key, name?, count, qty?, net, share }.
 */
export function buildAbstract(a, { kind = "sales", top = 5, canSeeCost = false } = {}) {
  if (!a) return { totals: [], sections: [] };
  const k = a.kpi || {};
  const sales = kind === "sales";
  const money = (key, value) => ({ key, value: r2(value), kind: "money" });
  const totals = [
    { key: "bills", value: n(k.count), kind: "count" },
    money("gross", k.gross), money("vat", k.vat), money("net", k.net),
    ...(k.discount == null ? [] : [money("discount", k.discount)]),
    { key: "returnsCount", value: n(k.returnsCount), kind: "count" }, money("returns", k.returnsTotal),
    money(sales ? "netSales" : "netPurchases", sales ? k.netSales : k.netPurchases),
    money("avgBill", k.avgBill), { key: "qty", value: q4(k.qty), kind: "qty" },
    ...(k.paid == null ? [] : [money("paid", k.paid)]),
    ...(k.balance == null ? [] : [money("balance", k.balance)]),
    ...(sales && canSeeCost ? [money("cost", n(k.salesCost) - n(k.returnsCost)), money("margin", k.margin), { key: "marginPct", value: k.marginPct, kind: "pct" }] : []),
  ];
  const sections = [
    { key: "method", rows: topWithOthers((a.byMethod || []).map((r) => ({ key: r.key, count: r.count, net: r.net })), 6) },
    { key: "period", rows: topWithOthers(foldPeriods(a.byPeriod), MAX_PERIOD_ROWS, { keepOrder: true }) },
    { key: "product", rows: topWithOthers((a.byProduct || []).map((r) => ({ key: r.key, name: [r.code, r.name].filter(Boolean).join(" "), count: r.bills, qty: r.qty, net: r.net })), top) },
    { key: "party", rows: topWithOthers(((sales ? a.byCustomer : a.byVendor) || []).map((r) => ({ key: r.key, name: r.name, count: r.count, net: r.net })), top) },
    { key: "user", rows: topWithOthers(((sales ? a.bySalesman : a.byUser) || []).filter((r) => r.count).map((r) => ({ key: r.key, count: r.count, net: r.net })), top) },
  ];
  if ((a.byLocation || []).filter((r) => r.count).length > 1) {
    sections.push({ key: "location", rows: topWithOthers(a.byLocation.filter((r) => r.count).map((r) => ({ key: r.key, name: r.savedName, count: r.count, qty: r.qty, net: r.net })), top) });
  }
  if ((a.byArea || []).some((r) => r.count && r.name)) {
    sections.push({ key: "area", rows: topWithOthers(a.byArea.filter((r) => r.count).map((r) => ({ key: r.key, name: r.name, count: r.count, qty: r.qty, net: r.net })), top) });
  }
  return { totals, sections };
}
