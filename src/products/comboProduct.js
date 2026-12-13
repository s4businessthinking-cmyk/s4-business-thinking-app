// Combo product: a product sold as a package. Its components are the product's own parts list (manufacturingBom:
// [{ productId, qtyPer }]) and the flag isCombo. On a sales bill the combo line is replaced by one line per component,
// so stock, cost of sales and VAT follow the components; the combo itself never holds stock.
// The combo price is shared over the components by their own selling value (qty per combo x price), to the cent,
// so the lines add up to combo price x quantity exactly.
import { normalizeManufacturingBom } from "../inventory/manufacturingBom.js";

const n = (v) => parseFloat(String(v ?? "").replace(/,/g, "")) || 0;
const priceOf = (p) => n(p?.vatExclusive) || n(p?.mrp) || n(p?.vatInclusive);

/** The components of a combo product, or [] when the product is not a combo. */
export function comboParts(product) {
  if (!product || product.isCombo !== true) return [];
  return normalizeManufacturingBom(product.manufacturingBom, { productId: product.id });
}
export const isComboProduct = (product) => comboParts(product).length > 0;

/**
 * The bill lines a combo line becomes.
 * entry: the combo line as typed { qty, unitPrice (without VAT), vatPerc, discountPerc }; productOf(id) -> product.
 * -> { lines: [{ productId, name, code, brand, unit, qty, unitPrice, vatPerc, discountPerc, comboOf, comboName }] }
 *    or { error: "qty" | "missing" | "inactive" | "nested", name } when the combo cannot be sold as it stands.
 */
export function expandCombo(product, entry, productOf) {
  const parts = comboParts(product);
  const qty = n(entry?.qty);
  if (!parts.length || !(qty > 0)) return { error: "qty", name: product?.name || "" };
  const rows = [];
  for (const part of parts) {
    const p = productOf ? productOf(part.productId) : null;
    if (!p || p.isDeleted) return { error: "missing", name: part.name || part.productId };
    if (String(p.status || "").toLowerCase() === "inactive") return { error: "inactive", name: p.name || part.name };
    if (isComboProduct(p)) return { error: "nested", name: p.name || part.name };
    rows.push({ part, p, lineQty: Math.round(part.qtyPer * qty * 10000) / 10000 });
  }
  const totalCents = Math.round(n(entry?.unitPrice) * qty * 100);
  let weights = rows.map((r) => priceOf(r.p) * r.lineQty);
  if (!(weights.reduce((t, w) => t + w, 0) > 0)) weights = rows.map((r) => r.lineQty);
  const sum = weights.reduce((t, w) => t + w, 0);
  const exact = weights.map((w) => (totalCents * w) / sum);
  const cents = exact.map(Math.floor);
  let left = totalCents - cents.reduce((t, c) => t + c, 0);
  exact.map((v, i) => [v - cents[i], i]).sort((a, b) => b[0] - a[0] || a[1] - b[1]).forEach(([, i]) => { if (left > 0) { cents[i] += 1; left -= 1; } });
  const lines = rows.map((r, i) => ({
    productId: r.p.id, name: r.p.name || r.part.name || "", code: r.p.code || r.part.code || "", brand: r.p.brand || "",
    unit: r.p.unit || r.part.unit || "Pcs", qty: String(r.lineQty),
    // 6 places so qty x rate lands back on the line's share of the combo price
    unitPrice: String(parseFloat((cents[i] / 100 / r.lineQty).toFixed(6))),
    vatPerc: String(entry?.vatPerc ?? r.p.salesVat ?? "0"), discountPerc: String(entry?.discountPerc ?? "0"), discountFlat: "",
    serialNo: "", comboOf: product.id, comboName: String(product.name || "").trim(),
  }));
  return { lines };
}

/**
 * Buying side: a combo is sold, never bought (its components are). The first line of a purchase bill / order / GRN
 * whose product is a combo, or null. lines: [{ productId, name }]; productOf(id) -> product.
 */
export function comboLineIn(lines, productOf) {
  return (lines || []).find((l) => l?.productId && isComboProduct(productOf ? productOf(l.productId) : null)) || null;
}
