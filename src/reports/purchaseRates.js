// Purchase rate analysis: per product, the lowest, highest, last and average purchase rate over a period, the supplier
// who gave the lowest rate, and the average rate month by month. A rate here is the landing cost of one base unit
// (vendorHistory.js purchaseLines -> lineNetCost: after the line discount, without VAT), so a Box and single pieces
// compare and the figures match the Supplier history view and the bill screens' Lnd. Cost. Averages are weighted by
// base quantity. Bills are the live purchase bills the P&L counts (no drafts, cancelled, branch-transfer or opening
// balance bills), scoped by shop.
import { r2 } from "./reportFilters.js";
import { purchaseLines } from "./vendorHistory.js";

const q4 = (v) => Math.round((Number(v) || 0) * 10000) / 10000;
const newestFirst = (a, b) => b.date.localeCompare(a.date) || b.billNo.localeCompare(a.billNo, undefined, { numeric: true });
const pick = (r) => (r ? { rate: r.landing, vendor: r.vendor, bill: r.billNo, date: r.date, invoiceId: r.invoiceId } : null);

/**
 * data: { purchaseInvoices, products }. filters: { shopId, product (text or id), brand, category, from, to }.
 * -> { months: ["YYYY-MM", ...] (oldest first), rows: [{ key, productId, code, name, unit, brand, category, lines,
 *      suppliers, qty (base), min, max, last: { rate, vendor, bill, date, invoiceId }, avg, cheapestSupplier:
 *      { vendor, avg }, byMonth: { "YYYY-MM": avg }, change (% from the first to the last month with a rate, null when
 *      only one month) }] by name }
 */
export function purchaseRateAnalysis(data, filters = {}) {
  const lines = purchaseLines(data, filters).filter((r) => r.baseQty > 0 && r.landing > 0);
  const months = [...new Set(lines.map((r) => r.date.slice(0, 7)))].sort();
  const groups = new Map();
  lines.forEach((r) => { if (!groups.has(r.productKey)) groups.set(r.productKey, []); groups.get(r.productKey).push(r); });
  const weighted = (list) => {
    const qty = list.reduce((t, r) => t + r.baseQty, 0);
    return qty > 0 ? r2(list.reduce((t, r) => t + r.landing * r.baseQty, 0) / qty) : 0;
  };
  const rows = [...groups.entries()].map(([key, list]) => {
    const sorted = [...list].sort(newestFirst);
    // lowest / highest: ties go to the newest line
    const min = sorted.reduce((m, r) => (r.landing < m.landing ? r : m), sorted[0]);
    const max = sorted.reduce((m, r) => (r.landing > m.landing ? r : m), sorted[0]);
    const bySupplier = new Map();
    list.forEach((r) => { if (!bySupplier.has(r.vendorKey)) bySupplier.set(r.vendorKey, []); bySupplier.get(r.vendorKey).push(r); });
    const cheapest = [...bySupplier.values()].map((l) => ({ vendor: l[0].vendor, avg: weighted(l) }))
      .sort((a, b) => a.avg - b.avg || a.vendor.localeCompare(b.vendor))[0];
    const byMonth = {};
    months.forEach((m) => { const l = list.filter((r) => r.date.startsWith(m)); if (l.length) byMonth[m] = weighted(l); });
    const withRate = months.filter((m) => byMonth[m] != null);
    const first = byMonth[withRate[0]], lastMonth = byMonth[withRate[withRate.length - 1]];
    return {
      key, productId: list[0].productId, code: list[0].code, name: list[0].name, unit: list[0].productUnit, brand: list[0].brand, category: list[0].category,
      lines: list.length, suppliers: bySupplier.size, qty: q4(list.reduce((t, r) => t + r.baseQty, 0)),
      min: pick(min), max: pick(max), last: pick(sorted[0]), avg: weighted(list), cheapestSupplier: cheapest, byMonth,
      change: withRate.length > 1 && first > 0 ? r2(((lastMonth - first) / first) * 100) : null,
    };
  }).sort((a, b) => a.name.localeCompare(b.name) || a.code.localeCompare(b.code));
  return { months, rows };
}
