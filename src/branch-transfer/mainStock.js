// What the main shop (HQ) can still send. Where the stock sits depends on the branch transfer mode:
// - each branch its own company file (default): dispatching posts a stock-out adjustment in the sending file
//   (branchDispatchStockDoc.js), so the HQ total has already lost what was sent, and what a branch received is
//   counted in the branch's own file - the HQ total is taken as it is, less only what open transfers have
//   reserved but not yet dispatched;
// - one shop file: nothing is posted on dispatch, branch stock is part of the shop total, so the main shop holds the
//   total less what sits at branches and less what is still on an open transfer.
// A transfer is treated as already out when its own stock-out adjustment is there, so a transfer dispatched under the
// other mode is still counted once. Transfers sent from a branch (peer) never touch the main shop.
import { isPeerTransfer, numberValue, remainingQuantityForLine } from "./branchTransferDomain.js";

export const OPEN_TRANSFER_STATUSES = ["draft", "requested", "packed", "dispatched", "in_transit", "partially_received", "discrepancy"];

/** Transfer ids whose dispatch already took the stock out of this shop's file. */
export function dispatchedOutIds(stockAdjustments, shopId = "") {
  return new Set((stockAdjustments || [])
    .filter((a) => a && a.branchTransferOut && a.branchTransferId && a.status === "confirmed" && !a.isDeleted && !a.deleted && (!shopId || !a.shopId || a.shopId === shopId))
    .map((a) => a.branchTransferId));
}

/**
 * total: Map(productId -> the shop file's stock), atBranches: Map(productId -> qty at branches, positive part).
 * -> Map(productId -> qty the main shop can still send)
 */
export function mainShopStock(total, { atBranches = new Map(), transfers = [], outIds = new Set(), filePerBranch = true } = {}) {
  const out = new Map(total || []);
  if (!filePerBranch) atBranches.forEach((q, id) => { if (out.has(id)) out.set(id, out.get(id) - Math.max(0, numberValue(q))); });
  (transfers || []).forEach((t) => {
    if (!t || !OPEN_TRANSFER_STATUSES.includes(t.status) || isPeerTransfer(t) || outIds.has(t.id)) return;
    (t.items || []).forEach((it) => {
      if (out.has(it.productId)) out.set(it.productId, out.get(it.productId) - remainingQuantityForLine(t, it));
    });
  });
  out.forEach((v, k) => out.set(k, parseFloat(v.toFixed(4))));
  return out;
}
