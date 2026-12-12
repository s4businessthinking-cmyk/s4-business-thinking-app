// Top items for the analytics hubs: the products of the period ranked by value (net, without VAT) or by quantity
// (base units), the first n with their rank, share of the total and running share, and the rest summed into one
// "others" row so the list still adds up to the product totals. Built from buildSalesAnalytics / buildPurchaseAnalytics
// byProduct, so every filter of the screen applies.

const r2 = (v) => Math.round(((Number(v) || 0) + Number.EPSILON) * 100) / 100;
const q4 = (v) => Math.round((Number(v) || 0) * 10000) / 10000;
const pctOf = (v, total) => (total > 0 ? r2((v / total) * 100) : null);

export const TOP_SIZES = [10, 20, 50, 100];

/**
 * products: byProduct rows ({ key, code, name, qty, net, cost?, ... }). opts: { by: "value" | "qty", n }.
 * -> { rows: [{ ...product, rank, share, cumShare }], others: { count, qty, net, cost } | null,
 *      totals: { count, qty, net, cost } } where share / cumShare are % of the ranked measure.
 * Ties keep a steady order: the other measure, then name.
 */
export function topItems(products, { by = "value", n = 10 } = {}) {
  const list = (products || []).filter((p) => p && (Number(p.net) || Number(p.qty)));
  const measure = by === "qty" ? (p) => Number(p.qty) || 0 : (p) => Number(p.net) || 0;
  const other = by === "qty" ? (p) => Number(p.net) || 0 : (p) => Number(p.qty) || 0;
  const sorted = [...list].sort((a, b) => measure(b) - measure(a) || other(b) - other(a) || String(a.name || a.key).localeCompare(String(b.name || b.key)));
  const sum = (rows, key) => rows.reduce((t, r) => t + (Number(r[key]) || 0), 0);
  const total = sorted.reduce((t, p) => t + measure(p), 0);
  const size = Math.max(1, Math.floor(Number(n) || 10));
  let run = 0;
  const rows = sorted.slice(0, size).map((p, i) => {
    run += measure(p);
    return { ...p, rank: i + 1, share: pctOf(measure(p), total), cumShare: pctOf(run, total) };
  });
  const rest = sorted.slice(size);
  const totals = { count: sorted.length, qty: q4(sum(sorted, "qty")), net: r2(sum(sorted, "net")), cost: r2(sum(sorted, "cost")) };
  const others = rest.length ? { count: rest.length, qty: q4(sum(rest, "qty")), net: r2(sum(rest, "net")), cost: r2(sum(rest, "cost")) } : null;
  return { rows, others, totals };
}
