// Customer wise price list: one customer's own selling price for a product and unit, kept on the customer record as
// specialPrices: [{ productId, unit, price }] (price without VAT). It comes before the customer-type rate and the
// product's default rate when a sales line is priced; a product with no own price is priced as before.
// Edited on Price List > Customer rates.

const n = (v) => parseFloat(String(v ?? "").replace(/,/g, "")) || 0;
const unitKey = (u) => String(u || "").trim().toLowerCase();
export const MAX_SPECIAL_PRICES = 2000;

/** Saved list cleaned: one row per product + unit, positive price. */
export function normalizeSpecialPrices(list) {
  const out = [];
  const seen = new Set();
  (Array.isArray(list) ? list : []).forEach((r) => {
    const productId = String(r?.productId || "").trim();
    const price = Math.round(n(r?.price) * 10000) / 10000;
    const key = `${productId}|${unitKey(r?.unit)}`;
    if (!productId || !(price > 0) || seen.has(key) || out.length >= MAX_SPECIAL_PRICES) return;
    seen.add(key);
    out.push({ productId, unit: String(r?.unit || "").trim(), price });
  });
  return out;
}

/** The customer's own price of a product in a unit, or 0. A row saved without a unit stands for the product's base unit. */
export function specialPriceOf(customer, product, unit) {
  if (!customer || !product?.id) return 0;
  const want = unitKey(unit || product.unit || "Pcs");
  const base = unitKey(product.unit || "Pcs");
  const hit = normalizeSpecialPrices(customer.specialPrices).find((r) => r.productId === product.id && (unitKey(r.unit) || base) === want);
  return hit ? hit.price : 0;
}

/** The list with a product + unit set to a price; an empty or zero price takes the row out. */
export function withSpecialPrice(list, productId, unit, price) {
  const rest = normalizeSpecialPrices(list).filter((r) => !(r.productId === productId && unitKey(r.unit) === unitKey(unit)));
  return n(price) > 0 ? normalizeSpecialPrices([...rest, { productId, unit, price }]) : rest;
}
