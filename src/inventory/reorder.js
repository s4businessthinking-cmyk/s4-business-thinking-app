// Reorder / low-stock list. The rules live in replenish.js (reorder point, stock on order, sales rate, suppliers); this file
// keeps the plain list for callers that only have a stock map, and the print / Excel / copy-text layouts.
import { replenishRows, reorderLevels, watchedProducts } from "./replenish.js";

export { reorderLevels, watchedProducts };

/**
 * stockMap: Map(productId -> base quantity on hand). -> rows at or below the reorder level, most urgent first (see
 * replenish.js for the row fields). Without sales or order data the level is the typed Min Stock Level.
 */
export const lowStockRows = (products, stockMap) => replenishRows(products, { stockMap }).rows;

export const REORDER_COLS = ["Code", "Product", "Brand", "Category", "Rack", "Unit", "In stock", "On order", "Reorder level", "Max level", "Reorder qty", "Days left", "Supplier", "Suggested buy"];
const qtyText = (v) => String(Math.round((Number(v) || 0) * 10000) / 10000);

/**
 * pick(row) may return { qty, supplier } the way the screen has them (typed buy quantity, chosen supplier);
 * without it the row's own suggestion and supplier are used.
 */
export const reorderRows = (rows, pick = null) => [
  REORDER_COLS,
  ...rows.map((r) => {
    const x = pick ? pick(r) || {} : {};
    const qty = x.qty != null && x.qty !== "" ? x.qty : r.suggest;
    const supplier = x.supplier != null ? x.supplier : r.vendorName;
    return [r.code, r.name, r.brand, r.category, r.rack, r.unit, qtyText(r.stock), r.onOrder ? qtyText(r.onOrder) : "", qtyText(r.min), r.max ? qtyText(r.max) : "", r.reorderQty ? qtyText(r.reorderQty) : "",
      r.daysLeft == null ? "" : String(Math.floor(r.daysLeft)), supplier || "", qtyText(qty)];
  }),
];
export const reorderFileName = (day) => `low-stock-${day || "today"}.csv`;

/** Plain-text list for copying into a message or a supplier order (no prices). pick as for reorderRows. */
export const reorderText = (rows, { shopName = "", day = "", bn = false, pick = null } = {}) => [
  `${shopName ? `${shopName} - ` : ""}${bn ? "স্টক কম / অর্ডার করতে হবে" : "Low stock / to reorder"}${day ? ` (${day})` : ""}`,
  ...rows.map((r, i) => {
    const x = pick ? pick(r) || {} : {};
    const qty = x.qty != null && x.qty !== "" ? x.qty : r.suggest;
    return `${i + 1}. ${r.name}${r.code ? ` [${r.code}]` : ""} - ${bn ? "স্টক" : "stock"} ${qtyText(r.stock)} ${r.unit}, ${bn ? "কিনুন" : "buy"} ${qtyText(qty)}`;
  }),
].join("\n");
