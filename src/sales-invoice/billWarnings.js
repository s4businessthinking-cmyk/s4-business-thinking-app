// Sales bill warnings the owner can switch on or off (Settings -> Options, settings/shopOptions.js):
// price above MRP, the same product on two lines, and stock falling below the reorder level. Pure rules; the save
// flow (siSaveActions.js) asks the person and lets them go on - a warning never blocks.
import { itemBaseQty } from "../inventory/unitConversion.js";
import { isFreeLine } from "../shared/freeLine.js";
import { reorderLevels } from "../inventory/replenish.js";

const n = (v) => parseFloat(String(v ?? "").replace(/,/g, "")) || 0;
const r2 = (v) => Math.round((n(v) + Number.EPSILON) * 100) / 100;
// the product master's own reading of "VAT on MRP" (product-master/pricingFromLanding.js): on unless switched off
const vatOnMrp = (p) => p?.vatOnMrp !== false && p?.vatOnMrp !== "false" && p?.vatOnMrp !== 0;

/**
 * Lines sold above the product's MRP. lines: the built bill lines ({ productId, qty, unit, lineTotal, vatAmt }).
 * The price is per base unit after the line discount: without VAT when VAT is charged on top of the MRP (the
 * product's "VAT on MRP" tick), with VAT when the MRP already includes it. A product with no MRP is never flagged.
 * -> [{ productId, name, code, price, mrp }]
 */
export function aboveMrpLines(lines, productOf) {
  const out = [];
  (lines || []).forEach((it) => {
    if (!it?.productId || it.isService || isFreeLine(it)) return;
    const product = productOf ? productOf(it.productId) : null;
    // an MRP typed on the bill line (Options: MRP edit) stands for the product's
    const mrp = n(it.mrp) > 0 ? n(it.mrp) : n(product?.mrp);
    const qty = itemBaseQty(it, product);
    if (!(mrp > 0) || !(qty > 0)) return;
    const price = (vatOnMrp(product) ? n(it.lineTotal) - n(it.vatAmt) : n(it.lineTotal)) / qty;
    if (price > mrp + 0.005) out.push({ productId: it.productId, name: String(it.name || product?.name || ""), code: String(it.code || product?.code || ""), price: r2(price), mrp: r2(mrp) });
  });
  return out;
}

/**
 * Products entered on more than one line of the bill. A free line beside a priced one (buy 10, get 1 free) and the
 * same product from two batches are entered that way on purpose and are not counted.
 * -> [{ productId, name, count }]
 */
export function duplicateProductLines(lines) {
  const seen = new Map();
  (lines || []).forEach((it) => {
    if (!it?.productId || isFreeLine(it)) return;
    const key = `${it.productId}|${it.batchNo || ""}`;
    const e = seen.get(key) || { productId: it.productId, name: String(it.name || ""), count: 0 };
    e.count += 1;
    seen.set(key, e);
  });
  return [...seen.values()].filter((e) => e.count > 1);
}

/**
 * Products this bill takes below their reorder level. needed: Map(productId -> base qty on the bill);
 * available: Map(productId -> stock before the bill). A product with no reorder level, or one the bill already
 * oversells (that is the negative-stock warning), is left out.
 * -> [{ productId, name, left, level }]
 */
export function belowReorderLines(needed, available, productOf) {
  const out = [];
  (needed || new Map()).forEach((qty, id) => {
    const product = productOf ? productOf(id) : null;
    const level = n(reorderLevels(product || {}).min);
    const left = n(available?.get(id)) - n(qty);
    if (level > 0 && left >= -0.0001 && left < level - 0.0001) out.push({ productId: id, name: String(product?.name || id), left: r2(left), level: r2(level) });
  });
  return out;
}
