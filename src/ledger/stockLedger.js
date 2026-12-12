// Stock written off / found (stock adjustments) and warranty units replaced by the company, as ledger entries.
// The ledger books purchases as an expense and brings stock in from the count on the balance sheet (periodic method),
// so the stock change itself is already in profit. These entries only move the value between accounts inside the P&L,
// the way an abnormal loss is taken out of purchases:
//   loss    Dr Stock Adjustment              Cr Purchase
//   surplus Dr Purchase                      Cr Stock Adjustment
//   warranty Dr Purchase                     Cr Warranty Replacement Stock
// Ledger profit, the balance sheet and the P&L (accountsCalc.stockEffects) are not changed by them - nothing counts twice.
// Goods sent to a branch that keeps its own company file are not a loss: the stock-out posted on dispatch
// (branchDispatchStockDoc.js, branchTransferOut) moves their value out of Purchase into Goods in Transit, an asset, and the
// inter-company journal posted when the branch receives them takes it on to Due from <branch>:
//   dispatch Dr Goods in Transit               Cr Purchase
//   receipt  Dr Due from <branch>              Cr Goods in Transit
// What stays in Goods in Transit is still on the way, arrived damaged, or the difference between the cost on the
// transfer and the average cost.
// Value: base quantity x weighted average purchase cost up to the entry's own day, the cost the stock value uses; with
// the FIFO method (reports/stockValuation.js), the cost of the layers the entry used / added - the same as the P&L.
import { addAdjustments, addWarrantyClaims, adjustmentDay, warrantyStockDay } from "../inventory/stockMovements.js";
import { averageCosts } from "../reports/averageCost.js";
import { fifoPeriod, fifoRun } from "../reports/stockValuation.js";
import { r2, livePurchasesOf, liveReturnsOf } from "../reports/reportFilters.js";
import { hasConvertCost } from "../returns/stockConvert.js";

export const STOCK_ADJUSTMENT_ACCOUNT = "Stock Adjustment";
export const WARRANTY_STOCK_ACCOUNT = "Warranty Replacement Stock";
export const GOODS_IN_TRANSIT_ACCOUNT = "Goods in Transit";

/** A stock-out posted when goods are sent to a branch's own company file: a transfer, not a write-off. */
export const isBranchTransferOut = (adj) => adj?.branchTransferOut === true;

/**
 * data: the ledger's data (stockAdjustments / warrantyClaims at the top, in extras or rows.extras). products: the product
 * master; without it nothing is posted. -> [{ kind: "stockAdjust" | "branchTransferOut" | "warrantyStock", date, no, col, id, narration, value }]
 * value: stock taken out less stock put in (adjustments, a loss is positive) or stock received (warranty).
 */
export function stockLedgerEntries(data, { shopId = "", products = [], method = "average" } = {}) {
  if (!products?.length) return [];
  const fifoByDoc = method === "fifo" ? fifoPeriod(fifoRun(products, data, { shopId }), {}).byDoc : null;
  const pick = (k) => data?.[k] || data?.extras?.[k] || data?.rows?.extras?.[k] || [];
  const productById = new Map(products.filter((p) => p?.id).map((p) => [p.id, p]));
  const purchases = livePurchasesOf(data?.purchaseInvoices || data?.rows?.purchaseInvoices, shopId).filter((inv) => inv.source !== "openingBalance");
  const purchRet = liveReturnsOf(pick("purchaseReturns"), shopId);
  const avgByDay = new Map();
  const avgAt = (day) => {
    if (!avgByDay.has(day)) avgByDay.set(day, averageCosts(products, purchases, day, purchRet, pick("stockAdjustments"), shopId));
    return avgByDay.get(day);
  };
  // inCost: a costed loosening / bundling puts its pieces in at the saved cost (accountsCalc stockEffects does the same).
  const valueOf = (moved, day, inCost = null) => {
    const avg = avgAt(day);
    let t = 0;
    moved.forEach((q, id) => { if (productById.has(id)) t += q * (inCost?.has(id) ? inCost.get(id) : avg.get(id) || 0); });
    return r2(t);
  };
  const out = [];
  pick("stockAdjustments").forEach((adj) => {
    const moved = new Map();
    addAdjustments([adj], shopId, moved, productById);
    const day = adjustmentDay(adj);
    if (!moved.size || !day) return;
    const inCost = hasConvertCost(adj) ? new Map(adj.items.filter((it) => it.direction === "in").map((it) => [it.productId, Number(it.unitCost)])) : null;
    const value = fifoByDoc ? r2(fifoByDoc.get(adj.id) || 0) : r2(-valueOf(moved, day, inCost));
    if (value === 0) return;
    if (isBranchTransferOut(adj)) {
      out.push({ kind: "branchTransferOut", date: day, no: adj.adjustNo || "", col: "stockAdjustments", id: adj.id, narration: [adj.transferNo, adj.branchName].filter(Boolean).join(" · ") || adj.note || "", value });
      return;
    }
    out.push({ kind: "stockAdjust", date: day, no: adj.adjustNo || "", col: "stockAdjustments", id: adj.id, narration: [adj.reason, adj.note].filter(Boolean).join(" · "), value });
  });
  pick("warrantyClaims").forEach((c) => {
    const moved = new Map();
    addWarrantyClaims([c], shopId, moved, productById);
    const day = warrantyStockDay(c);
    if (!moved.size || !day) return;
    const value = fifoByDoc ? r2(fifoByDoc.get(c.id) || 0) : valueOf(moved, day);
    if (value === 0) return;
    out.push({ kind: "warrantyStock", date: day, no: c.claimNo || "", col: "warrantyClaims", id: c.id, narration: c.note || "", value });
  });
  return out;
}
