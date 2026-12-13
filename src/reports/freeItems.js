// Sales [Free Items only] and Purchase [Free Items only]: the free lines (shared/freeLine.js) of the period's bills, from
// the analytics hubs' item register (buildSalesAnalytics / buildPurchaseAnalytics `lines`), so every filter of the
// screen applies. A free line has no price; what it is worth is its cost:
//   sales    - the cost saved on the bill (costAtSale; older bills at today's cost, as the margin counts it)
//   purchase - the product's cost today (average, else landing cost): an estimate of what the free goods are worth
// Listed per line, per product, per customer / supplier and per salesman / user.

import { productUnitCost } from "./saleCost.js";

const r2 = (v) => Math.round(((Number(v) || 0) + Number.EPSILON) * 100) / 100;
const q4 = (v) => Math.round(((Number(v) || 0) + Number.EPSILON) * 10000) / 10000;

/**
 * a: hub analytics result. opts: { kind: "sales" | "purchase", products } (purchase values free goods at today's cost).
 * -> { rows, byProduct, byParty, byPerson, totals }
 * row: { invoiceId, date, no, supplierNo, party, by, productId, code, name, qty, unit, baseQty, value, estimated }
 * group rows: { key, name, code?, lines, bills, qty (base units), value }; totals: { lines, bills, qty, value }.
 */
export function freeItemsReport(a, { kind = "sales", products = [] } = {}) {
  const sales = kind === "sales";
  const productById = new Map((products || []).map((p) => [p.id, p]));
  const rows = (a?.lines || []).filter((l) => l.free === true).map((l) => {
    const unitCost = sales ? null : productUnitCost(productById.get(l.productId));
    return {
      invoiceId: l.invoiceId, date: l.date, no: l.no, supplierNo: l.supplierNo || "", party: l.party || "", by: (sales ? l.salesman : l.user) || "",
      productId: l.productId || "", code: l.code || "", name: l.name || "", qty: l.qty, unit: l.unit || "", baseQty: q4(l.baseQty),
      value: sales ? r2(l.cost) : r2(q4(l.baseQty) * unitCost),
      // sales: a bill saved before costs were kept; purchase: always today's cost, never the bill's
      estimated: sales ? !!(l.estimated || l.unknown) : true,
    };
  });
  const group = (keyOf, nameOf, extra = () => ({})) => {
    const m = new Map();
    rows.forEach((r) => {
      const key = keyOf(r);
      if (!m.has(key)) m.set(key, { key, name: nameOf(r), ...extra(r), lines: 0, bills: new Set(), qty: 0, value: 0 });
      const g = m.get(key);
      g.lines += 1; g.bills.add(r.invoiceId); g.qty = q4(g.qty + r.baseQty); g.value = r2(g.value + r.value);
    });
    return [...m.values()].map((g) => ({ ...g, bills: g.bills.size })).sort((x, y) => y.value - x.value || y.qty - x.qty || String(x.name).localeCompare(String(y.name)));
  };
  return {
    rows,
    byProduct: group((r) => r.productId || `n:${r.code || r.name}`, (r) => r.name, (r) => ({ code: r.code })),
    byParty: group((r) => r.party || "-", (r) => r.party),
    byPerson: group((r) => r.by || "-", (r) => r.by),
    totals: { lines: rows.length, bills: new Set(rows.map((r) => r.invoiceId)).size, qty: q4(rows.reduce((t, r) => t + r.baseQty, 0)), value: r2(rows.reduce((t, r) => t + r.value, 0)) },
  };
}
