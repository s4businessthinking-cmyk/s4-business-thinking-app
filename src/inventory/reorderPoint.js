// The reorder level of ONE product, worked out from the saved documents. The stock badge on the invoice screens uses it,
// so an automatic product shows the same amber warning that the Reorder list gives it (rules: replenish.js).
import { stockMovements } from "../reports/stockHub.js";
import { POLICY_DEFAULTS, reorderModeOf, reorderPointOf, salesRates } from "./replenish.js";

/**
 * rows: loadInvoiceRows() result. policy: reorderPolicyOf(shop). today: "YYYY-MM-DD" (defaults to the local day).
 * -> the level in base units: the typed Min Stock Level for a manual product, the sales-based level for an automatic one.
 */
export function reorderPointForProduct(product, rows, shopId, policy = POLICY_DEFAULTS, today) {
  if (!product?.id || reorderModeOf(product) !== "auto") return reorderPointOf(product, 0, policy);
  const movements = stockMovements([product], rows, shopId);
  const perDay = salesRates([product], movements, { today, lookbackDays: policy.lookbackDays }).get(product.id)?.perDay || 0;
  return reorderPointOf(product, perDay, policy);
}
