// Shared by the reports and the purchase screens, so the Avg. Cost shown on a product is the one the reports use.
import { itemBaseQty } from "../inventory/unitConversion.js";
import { n, dayOf } from "./reportFilters.js";
import { adjustmentDay } from "../inventory/stockMovements.js";
import { hasConvertCost } from "../returns/stockConvert.js";
import { lineLandedNet } from "../settings/optionRules.js";

// Weighted average purchase cost per base unit up to a date: opening stock at its rate plus every confirmed purchase (VAT excluded), minus purchase returns.
// adjustments: pieces put in by a loosening / bundling saved with its cost split count like a purchase at that cost.
export function averageCosts(products, purchases, upTo, purchaseReturns = [], adjustments = [], shopId = "") {
  const acc = new Map();
  (products || []).forEach((p) => {
    const q = n(p.openingStock);
    const rate = n(p.openingRate) || n(p.landingCost);
    acc.set(p.id, { qty: q > 0 ? q : 0, value: q > 0 ? q * rate : 0, fallback: n(p.landingCost) || n(p.averageCost) || rate });
  });
  const productById = new Map((products || []).map((p) => [p.id, p]));
  purchases.forEach((inv) => {
    if (upTo && dayOf(inv.invoiceDate) > upTo) return;
    (inv.items || []).forEach((it) => {
      if (!it?.productId || !acc.has(it.productId)) return;
      const q = itemBaseQty(it, productById.get(it.productId));
      if (q <= 0) return;
      // with its share of the bill's freight when the bill was saved that way (Options: freight in purchase cost)
      const net = lineLandedNet(it);
      const a = acc.get(it.productId);
      a.qty += q;
      a.value += net > 0 ? net : 0;
    });
  });
  (adjustments || []).forEach((adj) => {
    if (!adj || adj.isDeleted || adj.deleted || adj.status !== "confirmed" || !hasConvertCost(adj)) return;
    if (shopId && adj.shopId && adj.shopId !== shopId) return;
    if (upTo && adjustmentDay(adj) > upTo) return;
    adj.items.forEach((it) => {
      if (it.direction !== "in" || !it.productId || !acc.has(it.productId)) return;
      const q = itemBaseQty(it, productById.get(it.productId));
      if (q <= 0) return;
      const a = acc.get(it.productId);
      a.qty += q;
      a.value += q * Number(it.unitCost);
    });
  });
  (purchaseReturns || []).forEach((ret) => {
    if (upTo && dayOf(ret.returnDate) > upTo) return;
    (ret.items || []).forEach((it) => {
      if (!it?.productId || !acc.has(it.productId)) return;
      const q = itemBaseQty(it, productById.get(it.productId));
      if (q <= 0) return;
      // Return lines store gross `amount` + `vatAmt` (not lineTotal/taxAmt).
      const net = n(it.amount) - n(it.vatAmt);
      const a = acc.get(it.productId);
      a.qty = Math.max(0, a.qty - q);
      a.value = Math.max(0, a.value - (net > 0 ? net : 0));
    });
  });
  const out = new Map();
  acc.forEach((a, id) => out.set(id, a.qty > 0 && a.value > 0 ? a.value / a.qty : a.fallback));
  return out;
}

// Avg. Cost saved on a product after a purchase or return: the same average the closing stock uses, so the product
// screen and the balance sheet agree. null when there is nothing to average.
export function savedAverageCost(product, purchases, purchaseReturns = [], adjustments = [], shopId = "") {
  if (!product?.id) return null;
  const avg = averageCosts([product], purchases, undefined, purchaseReturns, adjustments, shopId).get(product.id);
  return avg > 0 ? avg : null;
}
