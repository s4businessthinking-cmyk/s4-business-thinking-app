// Deactivated items: a product switched off instead of deleted. It keeps its stock, bills and history and stays in
// every report, but is no longer offered when a product is picked on a new sales / purchase / return line
// (sales-invoice/ProductLookupInputs.jsx leaves out status "inactive"). Reactivating puts it back.
// The switch is the product's status ("inactive"; anything else is active) with who / when / why beside it.

const lc = (v) => String(v ?? "").trim().toLowerCase();
const q4 = (v) => parseFloat((Number(v) || 0).toFixed(4));

export const isInactiveProduct = (p) => lc(p?.status) === "inactive";

/** What is saved on the product when it is switched off. */
export function deactivatePatch({ by = "", byName = "", reason = "", now = new Date() } = {}) {
  const at = new Date(now).toISOString();
  return { status: "inactive", deactivatedAt: at, deactivatedBy: by, deactivatedByName: byName, deactivateReason: String(reason || "").trim(), updatedAt: at, updatedBy: by };
}

/** What is saved when it is switched on again; the last deactivation stays on the record as history. */
export function reactivatePatch({ by = "", byName = "", now = new Date() } = {}) {
  const at = new Date(now).toISOString();
  return { status: "active", reactivatedAt: at, reactivatedBy: by, reactivatedByName: byName, updatedAt: at, updatedBy: by };
}

/**
 * products: the product master rows to list (already filtered by the screen). qty: Map(productId -> stock on hand).
 * -> { rows, totals: { count, withStock, qty } }
 * row: { id, code, name, brand, category, unit, qty, date (day it was switched off), by, reason }
 * rows: latest deactivation first, then name.
 */
export function deactivatedItems(products, qty = new Map()) {
  const rows = (products || []).filter((p) => p?.id && !p.isDeleted && !p.deleted && isInactiveProduct(p)).map((p) => ({
    id: p.id, code: p.code || p.barcode || "", name: p.name || "", brand: p.brand || p.company || "", category: p.category || "", unit: p.unit || "",
    qty: q4(qty?.get?.(p.id)), at: String(p.deactivatedAt || ""), date: String(p.deactivatedAt || "").slice(0, 10), by: p.deactivatedByName || "", reason: p.deactivateReason || "",
  })).sort((a, b) => b.at.localeCompare(a.at) || String(a.name).localeCompare(String(b.name)));
  return { rows, totals: { count: rows.length, withStock: rows.filter((r) => Math.abs(r.qty) > 1e-9).length, qty: q4(rows.reduce((t, r) => t + r.qty, 0)) } };
}
