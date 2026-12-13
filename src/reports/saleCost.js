// Cost of goods frozen on a sales line when the bill is saved, so a margin report shows what the goods cost on the day
// they were sold instead of today's cost. costAtSale is the cost of one BASE unit (the product's own unit) - the line's
// cost is costAtSale x itemBaseQty(line), so a Box of 10 costs ten pieces.
// The cost is the product's saved average cost (kept up to date by every purchase and purchase return, see
// averageCost.js savedAverageCost), or its landing cost when no average was saved yet.
// Bills saved before this field existed have no costAtSale; reports value those lines at the product's cost on the
// day the report is run and mark them as estimated (lineCostOf).
import { n } from "./reportFilters.js";
import { itemBaseQty } from "../inventory/unitConversion.js";
import { isFreeLine } from "../shared/freeLine.js";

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

const r2 = (v) => Math.round((Number(v) + Number.EPSILON) * 100) / 100;

/**
 * Lines of a bill being saved that sell a product below its cost (Options: warn selling below cost).
 * The selling price is what the margin report counts: the bill's net without VAT (billNet, in the shop currency, so
 * bill discount, adjustment and round off are included) shared over the lines by each line's net, per base unit.
 * The cost is the line's saved costAtSale, else the product's cost now; a product with no known cost is never flagged.
 * priorItems: the saved bill's lines on an edit - a product kept at the same or a higher rate was already accepted.
 * -> [{ productId, name, code, price, cost }] (per base unit, shop currency)
 */
export function belowCostLines(lines, productOf, { billNet = null, priorItems = [] } = {}) {
  // a free line is given away on purpose, not sold below cost
  const list = (lines || []).filter((it) => it?.productId && !it.isService && !isFreeLine(it));
  const lineNet = (it) => Math.max(0, n(it.lineTotal) - n(it.vatAmt));
  const weight = (lines || []).reduce((t, it) => t + lineNet(it), 0);
  const accepted = new Map();
  (priorItems || []).forEach((it) => {
    if (!it?.productId) return;
    const key = `${it.productId}|${it.unit || ""}`;
    accepted.set(key, Math.min(accepted.get(key) ?? Infinity, n(it.unitPrice)));
  });
  const out = [];
  list.forEach((it) => {
    const product = productOf ? productOf(it.productId) : null;
    const qty = itemBaseQty(it, product);
    if (!(qty > 0)) return;
    const was = accepted.get(`${it.productId}|${it.unit || ""}`);
    if (was != null && n(it.unitPrice) >= was - 0.005) return;
    const net = billNet != null && weight > 0 ? (n(billNet) * lineNet(it)) / weight : lineNet(it);
    const price = net / qty;
    const cost = n(it.costAtSale) > 0 ? n(it.costAtSale) : productUnitCost(product);
    if (cost > 0 && price < cost - 0.005) out.push({ productId: it.productId, name: String(it.name || product?.name || ""), code: String(it.code || product?.code || ""), price: r2(price), cost: r2(cost) });
  });
  return out;
}

/** "ok" (nothing to warn or the switch is off), "confirm" (owner / allowed staff are asked) or "block". */
export function belowCostAction({ enabled = false, lines = [], canAllow = false } = {}) {
  if (!enabled || !(lines || []).length) return "ok";
  return canAllow ? "confirm" : "block";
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
