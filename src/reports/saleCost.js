// Cost of goods frozen on a sales line when the bill is saved, so a margin report shows what the goods cost on the day
// they were sold instead of today's cost. costAtSale is the cost of one BASE unit (the product's own unit) - the line's
// cost is costAtSale x itemBaseQty(line), so a Box of 10 costs ten pieces.
// The cost is the product's saved average cost (kept up to date by every purchase and purchase return, see
// averageCost.js savedAverageCost), or its landing cost when no average was saved yet.
// Bills saved before this field existed have no costAtSale; reports value those lines at the product's cost on the
// day the report is run and mark them as estimated (lineCostOf).
import { n } from "./reportFilters.js";
import { itemBaseQty } from "../inventory/unitConversion.js";

const r4 = (v) => Math.round((Number(v) + Number.EPSILON) * 10000) / 10000;

/** Cost of one base unit of the product right now: saved average cost, else landing cost, else 0 (unknown). */
export function productUnitCost(product) {
  const avg = n(product?.averageCost);
  if (avg > 0) return r4(avg);
  const landing = n(product?.landingCost);
  return landing > 0 ? r4(landing) : 0;
}

/**
 * Put costAtSale on every stock line of a bill being saved.
 * productOf(productId) -> product | null. priorItems: the lines of the same bill as saved before (an edit) - a product
 * that was already on the bill keeps the cost it was sold at, so editing an old bill does not move its margin.
 * Service lines and lines without a product are left as they are; a product with no known cost gets no field.
 */
export function stampSaleCosts(items, productOf, priorItems = []) {
  const prior = new Map();
  (priorItems || []).forEach((it) => {
    if (it?.productId && n(it.costAtSale) > 0 && !prior.has(it.productId)) prior.set(it.productId, n(it.costAtSale));
  });
  return (items || []).map((it) => {
    if (!it?.productId || it.isService) return it;
    const cost = prior.get(it.productId) || productUnitCost(productOf ? productOf(it.productId) : null);
    if (!(cost > 0)) {
      if (it.costAtSale == null) return it;
      const { costAtSale, ...rest } = it;
      return rest;
    }
    return { ...it, costAtSale: cost };
  });
}

/** Fields a return line copies from the sold line: a sales return takes the goods back at the cost they were sold at. */
export function soldCostFields(billLine) {
  const cost = n(billLine?.costAtSale);
  return cost > 0 ? { costAtSale: cost } : {};
}

/**
 * Cost of one sales (or sales return) line in base units.
 * -> { qty (base units), cost, estimated: true when the line has no saved cost and today's product cost was used,
 *      unknown: true when no cost could be found at all }
 */
export function lineCostOf(it, product) {
  const qty = itemBaseQty(it, product);
  const saved = n(it?.costAtSale);
  if (saved > 0) return { qty, cost: qty * saved, estimated: false, unknown: false };
  const now = productUnitCost(product);
  return { qty, cost: qty * now, estimated: true, unknown: !(now > 0) };
}
