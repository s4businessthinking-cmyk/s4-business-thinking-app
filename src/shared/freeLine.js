// Free item lines on sales and purchase bills: goods given to the customer, or received from the supplier, at no
// charge. A free line keeps its quantity - stock moves as on any line, and a sale's cost (costAtSale) is stamped as
// usual, so the margin counts what the free goods cost - but it has no price, discount or VAT. The line is saved with
// `free: true`; everything that prices a line passes it through freeLinePriced first.

/** True for a line marked free. */
export const isFreeLine = (it) => it?.free === true;

/**
 * The line as it is priced and saved: a free line at price 0 with no discount and no VAT (form values stay strings,
 * as the forms keep them). Other lines come back unchanged. kind: "sales" (unitPrice / vatPerc) or "purchase"
 * (unitCost / taxPerc).
 */
export function freeLinePriced(it, kind = "sales") {
  if (!isFreeLine(it)) return it;
  return kind === "purchase"
    ? { ...it, unitCost: "0", discountPerc: "0", discountFlat: "", taxPerc: "0" }
    : { ...it, unitPrice: "0", discountPerc: "0", discountFlat: "", vatPerc: "0" };
}

/**
 * The entry row with Free ticked or cleared. Ticking clears price, discount and VAT; clearing leaves the price empty so
 * the caller can put the product's rate back (sales re-prices for the unit; purchase leaves it to type).
 */
export function withFree(it, on, kind = "sales") {
  if (on) return freeLinePriced({ ...it, free: true }, kind);
  const rest = { ...(it || {}) };
  delete rest.free;
  return kind === "purchase" ? { ...rest, unitCost: "" } : { ...rest, unitPrice: "" };
}

/** The line as printed on a bill: a free line's name carries "(FREE)" so the customer / supplier sees why it costs nothing. */
export const freePrintName = (it) => (isFreeLine(it) ? { ...it, name: `${it.name || ""} (FREE)` } : it);
