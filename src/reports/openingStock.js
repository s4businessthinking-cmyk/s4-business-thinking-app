// Opening Stock Register: the stock each product started with, as entered on the product master (Opening Stock
// Entry / import) - quantity, opening rate, value, opening warehouse and rack. It is the first line of every stock
// figure (stockMath.js adds the movements on top), and its value is what the Balance Sheet calls opening stock
// (balanceSheet.js openingStockValue): quantity x opening rate, or the landing cost when no opening rate was given.
// A product with no opening quantity is not listed. A negative opening is listed and marked; it has no value.

const n = (v) => parseFloat(String(v ?? "").replace(/,/g, "")) || 0;
const r2 = (v) => Math.round((n(v) + Number.EPSILON) * 100) / 100;
const q4 = (v) => parseFloat(n(v).toFixed(4));

/**
 * products: the product master rows to list (already filtered by the screen's search / category).
 * -> { rows, totals: { count, qty, value, unpriced, negative } }
 * row: { id, code, name, brand, category, unit, qty, rate, rateFrom: "opening" | "landing" | "", value, warehouse, rack }
 * rows: by name. unpriced: rows in stock with no rate at all (valued 0). negative: rows below zero.
 */
export function openingStockRegister(products) {
  const rows = (products || []).filter((p) => p?.id && Math.abs(n(p.openingStock)) > 1e-9).map((p) => {
    const qty = q4(p.openingStock);
    const own = n(p.openingRate), landing = n(p.landingCost);
    const rate = own || landing;
    return {
      id: p.id, code: p.code || p.barcode || "", name: p.name || "", brand: p.brand || p.company || "", category: p.category || "", unit: p.unit || "",
      qty, rate, rateFrom: own ? "opening" : landing ? "landing" : "", value: qty > 0 ? r2(qty * rate) : 0,
      warehouse: p.openingWarehouse || "", rack: p.rackLocation || "",
    };
  }).sort((a, b) => String(a.name).localeCompare(String(b.name)) || String(a.code).localeCompare(String(b.code)));
  const totals = {
    count: rows.length, qty: q4(rows.reduce((t, r) => t + r.qty, 0)), value: r2(rows.reduce((t, r) => t + r.value, 0)),
    unpriced: rows.filter((r) => r.qty > 0 && !r.rate).length, negative: rows.filter((r) => r.qty < 0).length,
  };
  return { rows, totals };
}
