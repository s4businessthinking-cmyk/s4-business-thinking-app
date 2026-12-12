import test from "node:test";
import assert from "node:assert/strict";
import { dispatchedOutIds, mainShopStock } from "./mainStock.js";
import { buildHqDispatchStockAdjustDoc } from "./branchDispatchStockDoc.js";

// The D10 live case: 10 oil bought; T2 sent 6 to Sharjah, 2 received there; T3 sent 2 and cancelled; T4 a draft of 1.
const line = (lineId, quantity) => ({ lineId, productId: "oil", name: "Oil", quantity });
const t2 = { id: "t2", shopId: "hq", transferNo: "BT-2", status: "partially_received", dispatchedAt: "2026-12-12", items: [line("l1", 6)], receipts: [{ lines: [{ lineId: "l1", receivedQty: 2, acceptedQty: 2 }] }] };
const t3 = { id: "t3", shopId: "hq", transferNo: "BT-3", status: "cancelled", dispatchedAt: "2026-12-12", items: [line("l1", 2)], receipts: [] };
const t4 = { id: "t4", shopId: "hq", transferNo: "BT-4", status: "draft", items: [line("l1", 1)], receipts: [] };
const peer = { id: "t5", shopId: "hq", transferKind: "peer", sourceBranchId: "dxb", status: "dispatched", items: [line("l1", 3)], receipts: [] };
const transfers = [t2, t3, t4, peer];
const atBranches = new Map([["oil", 2]]);

test("each branch its own file: the dispatched stock left the HQ total once, only the draft is reserved", () => {
  const out = buildHqDispatchStockAdjustDoc({ transfer: t2, actor: {} });
  const cancelled = { ...buildHqDispatchStockAdjustDoc({ transfer: t3, actor: {} }), status: "cancelled" };
  const ids = dispatchedOutIds([out, cancelled, { id: "x", branchTransferOut: true, branchTransferId: "t9", status: "confirmed", shopId: "other" }], "hq");
  assert.deepEqual([...ids], ["t2"]);
  // HQ total after the dispatch adjustment: 10 - 6 = 4 (Stock Hub showed 4; the form showed -2 before)
  assert.equal(mainShopStock(new Map([["oil", 4]]), { atBranches, transfers, outIds: ids, filePerBranch: true }).get("oil"), 3);
  assert.equal(mainShopStock(new Map([["oil", 4]]), { atBranches, transfers: [t2, t3], outIds: ids, filePerBranch: true }).get("oil"), 4);
});

test("one shop file: branch stock and goods on the way come off the shop total", () => {
  // nothing posted on dispatch: total 10, 2 at Sharjah, 4 still on the way, 1 reserved by the draft
  assert.equal(mainShopStock(new Map([["oil", 10]]), { atBranches, transfers, outIds: new Set(), filePerBranch: false }).get("oil"), 3);
});

test("the dispatch doc names the branch it went to", () => {
  const doc = buildHqDispatchStockAdjustDoc({ transfer: { ...t2, branchName: "Sharjah" }, actor: {} });
  assert.deepEqual([doc.branchName, doc.transferNo, doc.reason, doc.branchTransferOut], ["Sharjah", "BT-2", "branch_transfer_out", true]);
});
