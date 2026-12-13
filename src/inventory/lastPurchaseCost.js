// Latest purchase-bill line per product, for the "Last Cost" shown while billing.
// Same rules as the Purchase screen: cancelled and draft bills are left out, newest bill date wins.

const billDay = (v) => String(v || "").slice(0, 10);
const stamp = (inv) => String(inv.createdAt || inv.updatedAt || "");

/** Landing cost of one bill line per base unit: after discount, VAT left out (what a confirmed purchase saves on the product). */
export function lineNetCost(it) {
  const factor = Number(it?.unitFactor) > 0 ? Number(it.unitFactor) : 1;
  const qty = Number(it?.qty) || 0;
  const lineTotal = Number(it?.lineTotal);
  if (qty > 0 && Number.isFinite(lineTotal) && lineTotal > 0) {
    // + the line's share of the bill's freight when the bill was saved with freight in cost (settings/optionRules.js)
    const net = (lineTotal - (Number(it.taxAmt) || 0) + Math.max(0, Number(it.landedExtra) || 0)) / qty / factor;
    if (net > 0) return Math.round(net * 10000) / 10000;
  }
  const unit = parseFloat(it?.unitCost);
  return unit > 0 ? Math.round((unit / factor) * 10000) / 10000 : 0;
}

/**
 * @param {Array} purchaseInvoices bill documents (each with items[])
 * @param {Set<string>|string[]|null} onlyProductIds limit the result to these product ids (null = all)
 * @param {string} shopId bills of other shops are skipped; bills without a shopId are kept
 * @returns {Record<string, { cost: number, date: string, invoiceNo: string }>} cost = landing cost per base unit of the newest bill line
 */
export function lastPurchaseCostByProduct(purchaseInvoices, onlyIds = null, shopId = "") {
  const onlyProductIds = onlyIds == null ? null : (onlyIds instanceof Set ? onlyIds : new Set(onlyIds));
  const out = Object.create(null);
  const sortKeys = Object.create(null);
  for (const inv of purchaseInvoices || []) {
    if (!inv) continue;
    if (inv.status === "cancelled" || inv.status === "draft" || inv.isDeleted) continue;
    if (inv.source === "openingBalance" || inv.internalTransfer === true || inv.sourceType === "branch_transfer") continue;
    if (shopId && inv.shopId && inv.shopId !== shopId) continue;
    const date = billDay(inv.invoiceDate);
    if (!date) continue;
    const key = `${date}\t${stamp(inv)}`;
    for (const it of inv.items || []) {
      const pid = it?.productId;
      if (!pid || (onlyProductIds && !onlyProductIds.has(pid))) continue;
      const cost = lineNetCost(it);
      if (!(cost > 0)) continue;
      if (sortKeys[pid] === undefined || key >= sortKeys[pid]) {
        sortKeys[pid] = key;
        out[pid] = { cost, date, invoiceNo: String(inv.invoiceNo || "") };
      }
    }
  }
  return out;
}
