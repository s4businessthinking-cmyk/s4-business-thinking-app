import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { isStoredAppendOnlyDenial, mergeDroppedQueuePayload, patchSyncData } from "./syncQueuePolicy.js";

const SHOP = "9821a39e-4ee9-4160-8504-40580e744b11";
const row = (operation, data) => ({
  operation,
  payload_json: JSON.stringify({ collectionName: "salesReceipts", documentId: "r1", ...(data ? { data } : {}) }),
});

describe("patchSyncData", () => {
  it("carries the merged record's shopId on a patch that did not send one", () => {
    const out = patchSyncData({ status: "cancelled" }, { shopId: SHOP, receiptNo: "R-1", status: "cancelled" }, "r1", "t");
    assert.deepEqual(out, { status: "cancelled", shopId: SHOP, id: "r1", _offline_updated_at: "t" });
  });

  it("uploads only patched fields besides shopId", () => {
    const out = patchSyncData({ note: "X" }, { shopId: SHOP, receiptNo: "R-1", amount: 50, note: "X" }, "r1", "t");
    assert.equal(out.receiptNo, undefined);
    assert.equal(out.amount, undefined);
  });

  it("adds no shopId key when the local record has none", () => {
    const out = patchSyncData({ note: "X" }, { note: "X" }, "r1", "t");
    assert.equal("shopId" in out, false);
  });
});

describe("mergeDroppedQueuePayload", () => {
  it("keeps a dropped CREATE's fields under the newer patch", () => {
    const kept = row("UPDATE", { status: "cancelled", id: "r1" });
    const dropped = row("CREATE", { shopId: SHOP, receiptNo: "R-1", status: "posted", createdBy: "u1", id: "r1" });
    const merged = JSON.parse(mergeDroppedQueuePayload(kept, dropped));
    assert.equal(merged.collectionName, "salesReceipts");
    assert.deepEqual(merged.data, { shopId: SHOP, receiptNo: "R-1", status: "cancelled", createdBy: "u1", id: "r1" });
  });

  it("keeps an earlier patch's fields when two patches collapse", () => {
    const merged = JSON.parse(mergeDroppedQueuePayload(row("UPDATE", { note: "B" }), row("UPDATE", { status: "cancelled", note: "A" })));
    assert.deepEqual(merged.data, { status: "cancelled", note: "B" });
  });

  it("leaves a newer DELETE alone and does not resurrect data past it", () => {
    assert.equal(mergeDroppedQueuePayload(row("DELETE"), row("CREATE", { shopId: SHOP })), null);
    assert.equal(mergeDroppedQueuePayload(row("UPDATE", { note: "B" }), row("DELETE")), null);
  });

  it("ignores an unreadable dropped payload", () => {
    assert.equal(mergeDroppedQueuePayload(row("UPDATE", { note: "B" }), { operation: "CREATE", payload_json: "{bad" }), null);
  });
});

describe("isStoredAppendOnlyDenial", () => {
  const denied = (op, coll, shop) => `Missing or insufficient permissions (${op} ${coll}/a1, shopId ${shop}).`;

  it("treats a refused audit log update for the signed-in shop as already stored", () => {
    assert.equal(isStoredAppendOnlyDenial("auditLogs", denied("update", "auditLogs", SHOP), SHOP), true);
  });

  it("keeps a refused audit log create (the server does not hold it yet)", () => {
    assert.equal(isStoredAppendOnlyDenial("auditLogs", denied("create", "auditLogs", SHOP), SHOP), false);
    assert.equal(isStoredAppendOnlyDenial("auditLogs", denied("create", "auditLogs", "none"), SHOP), false);
  });

  it("keeps an update refused on another shop's row", () => {
    assert.equal(isStoredAppendOnlyDenial("auditLogs", denied("update", "auditLogs", "other-shop"), SHOP), false);
  });

  it("only applies to append-only collections and real permission errors", () => {
    assert.equal(isStoredAppendOnlyDenial("salesReceipts", denied("update", "salesReceipts", SHOP), SHOP), false);
    assert.equal(isStoredAppendOnlyDenial("auditLogs", "network error", SHOP), false);
    assert.equal(isStoredAppendOnlyDenial("auditLogs", denied("update", "auditLogs", SHOP), ""), false);
  });
});
