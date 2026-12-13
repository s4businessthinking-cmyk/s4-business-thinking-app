// Owner switches for behaviour the shop can turn on or off (Settings -> Options). Saved on the shop record as
// shop.shopOptions; every switch defaults to how S4 worked before the switch existed, so nothing changes until the
// owner changes it.

export const SHOP_OPTION_DEFAULTS = Object.freeze({
  // warn on the sales bill, quotation and sales order when a product is sold below its cost (reports/saleCost.js)
  warnBelowCost: false,
  // warn when a sales line is priced above the product's MRP (sales-invoice/billWarnings.js)
  warnAboveMrp: false,
  // warn when the bill takes a product below its reorder level (billWarnings.js)
  warnBelowReorder: false,
  // warn when a bill sells more than the stock on hand - was always on
  warnNegativeStock: true,
  // stop / ask when a credit bill takes the customer over their credit limit - was always on
  warnCreditLimit: true,
  // warn when the same product is on two lines of one sales bill (billWarnings.js)
  warnDuplicateLine: false,
  // refuse a product whose Code / Model another product already has (barcodes are always unique)
  blockDuplicateCode: false,
});

/** The shop's options with defaults filled in; unknown keys are dropped and values coerced to the default's type. */
export function shopOptionsOf(shop) {
  const saved = shop?.shopOptions && typeof shop.shopOptions === "object" ? shop.shopOptions : {};
  const out = {};
  Object.entries(SHOP_OPTION_DEFAULTS).forEach(([key, def]) => {
    const v = saved[key];
    out[key] = typeof def === "boolean" ? (v == null ? def : v === true || v === "true") : v ?? def;
  });
  return out;
}
