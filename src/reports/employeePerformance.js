// Performance by employee: one row per employee with what they sold (net after returns), the margin on it and the
// money they collected. Sales and margin come from buildSalesAnalytics (bySalesman: the bill's salesman, returns on the
// salesman of their bill), money from employeeCollection (who took it), so each column adds up to its own view and KPI.
// An employee who only took receipts (sold nothing in the period) still gets a row.
import { r2 } from "./reportFilters.js";
import { marginOf } from "./salesAnalytics.js";

/**
 * a: the result of buildSalesAnalytics; collection: the result of employeeCollection (rows, totals).
 * -> { rows: [{ key, name, bills, netSales, share, avgBill, returns, cost, margin, marginPct, estimated, unknown,
 *      collected, cash, bank, cheque, due }], totals: same fields }
 * share: % of the period's net sales; due: still due on their bills (null under a product filter, as in Employee bills).
 * Sorted by net sales, then money collected; the "-" row (no salesman / returns without a bill) last.
 */
export function employeePerformance(a, collection) {
  const map = new Map();
  const row = (key) => {
    if (!map.has(key)) map.set(key, { key, name: key, bills: 0, netSales: 0, share: null, avgBill: 0, returns: 0, cost: 0, margin: 0, marginPct: null, estimated: false, unknown: false, collected: 0, cash: 0, bank: 0, cheque: 0, due: a?.lineFilter ? null : 0 });
    return map.get(key);
  };
  (a?.bySalesman || []).forEach((s) => {
    Object.assign(row(s.key), { bills: s.count, netSales: s.netSales, avgBill: s.avgBill, returns: s.returns, cost: s.cost ?? 0, margin: s.margin ?? 0, marginPct: s.marginPct ?? null,
      estimated: !!s.estimated, unknown: !!s.unknown, due: a?.lineFilter ? null : s.balance });
  });
  (collection?.rows || []).forEach((c) => {
    Object.assign(row(c.key), { collected: c.net, cash: c.cash, bank: c.bank, cheque: c.cheque });
  });
  const total = a?.kpi?.netSales || 0;
  const rows = [...map.values()].map((r) => ({ ...r, share: total ? r2((r.netSales / total) * 100) : null }))
    .sort((x, y) => (x.key === "-") - (y.key === "-") || y.netSales - x.netSales || y.collected - x.collected || x.name.localeCompare(y.name));

  const sum = (k) => r2(rows.reduce((t, r) => t + (r[k] || 0), 0));
  const totals = {
    key: "", name: "", bills: rows.reduce((t, r) => t + r.bills, 0), netSales: sum("netSales"), share: total ? 100 : null,
    avgBill: a?.kpi?.avgBill || 0, returns: sum("returns"), ...marginOf(sum("netSales"), sum("cost")),
    estimated: rows.some((r) => r.estimated), unknown: rows.some((r) => r.unknown),
    collected: sum("collected"), cash: sum("cash"), bank: sum("bank"), cheque: sum("cheque"), due: a?.lineFilter ? null : sum("due"),
  };
  return { rows, totals };
}
