// Owner switches for behaviour the shop can turn on or off (Settings -> Options). Saved on the shop record as
// shop.shopOptions; every switch defaults to how S4 worked before the switch existed, so nothing changes until the
// owner changes it.

export const SHOP_OPTION_DEFAULTS = Object.freeze({
  // warn on the sales bill, quotation and sales order when a product is sold below its cost (reports/saleCost.js)
  warnBelowCost: false,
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
