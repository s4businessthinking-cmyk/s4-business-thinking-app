import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  classifyStuckQueueRow,
  isStoredAppendOnlyDenial,
  mergeDroppedQueuePayload,
  patchSyncData,
  queueItemBelongsToActiveShop,
  rebuiltQueuePayload,
} from "./syncQueuePolicy.js";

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

describe("classifyStuckQueueRow", () => {
  const UID = "owner-uid";
  const opts = { shopId: SHOP, uid: UID };
  const stuck = (collection, id = "d1", operation = "UPDATE") => ({
    collection_name: collection,
    document_id: id,
    operation,
    last_error: `Missing or insufficient permissions (create ${collection}/${id}, shopId none).`,
  });
  const local = (data, deleted = 0) => ({ data_json: JSON.stringify(data), deleted });
  const receipt = (extra = {}) => ({
    shopId: SHOP, createdBy: UID, receiptNo: "R-1", customerName: "A", method: "cash",
    totalAmount: 100, allocations: [{ invoiceId: "i1", amount: 100 }], status: "active", receiptDate: "2026-11-01", ...extra,
  });

  it("repairs a refused shopId-less create whose local record passes the create rule", () => {
    assert.equal(classifyStuckQueueRow(stuck("salesReceipts"), local(receipt()), opts), "repair");
    assert.equal(classifyStuckQueueRow(stuck("salesReceipts"), local(receipt({ shopId: "" })), opts), "repair");
    assert.equal(classifyStuckQueueRow(stuck("reminders"), local({ createdBy: UID, title: "X" }), opts), "repair");
  });

  it("skips rows that are not shopId-less create denials", () => {
    const other = { ...stuck("salesReceipts"), last_error: `Missing or insufficient permissions (create salesReceipts/d1, shopId ${SHOP}).` };
    assert.equal(classifyStuckQueueRow(other, local(receipt()), opts), "skip:other-error");
    assert.equal(classifyStuckQueueRow({ ...stuck("salesReceipts"), last_error: "network error" }, local(receipt()), opts), "skip:other-error");
    assert.equal(classifyStuckQueueRow({ ...stuck("salesReceipts"), last_error: null }, local(receipt()), opts), "skip:other-error");
  });

  it("skips deletes, missing or deleted local records and other shops", () => {
    assert.equal(classifyStuckQueueRow(stuck("salesReceipts", "d1", "DELETE"), local(receipt()), opts), "skip:delete");
    assert.equal(classifyStuckQueueRow(stuck("salesReceipts"), null, opts), "skip:no-local-record");
    assert.equal(classifyStuckQueueRow(stuck("salesReceipts"), local(receipt(), 1), opts), "skip:deleted-locally");
    assert.equal(classifyStuckQueueRow(stuck("salesReceipts"), local(receipt({ shopId: "other-shop" })), opts), "skip:other-shop");
  });

  it("holds records another user created", () => {
    assert.equal(classifyStuckQueueRow(stuck("salesReturns"), local({ shopId: SHOP, createdBy: "staff-uid" }), opts), "hold:other-user");
    assert.equal(classifyStuckQueueRow(stuck("salesReturns"), local({ shopId: SHOP }), opts), "hold:other-user");
    assert.equal(classifyStuckQueueRow(stuck("salesReturns"), local({ shopId: SHOP, createdBy: UID }), { shopId: SHOP, uid: "" }), "hold:other-user");
  });

  it("holds cancelled or incomplete vouchers the create rule would refuse", () => {
    assert.equal(classifyStuckQueueRow(stuck("purchasePayments"), local(receipt({ paymentNo: "P-1", vendorName: "V", status: "cancelled" })), opts), "hold:cancelled-voucher");
    assert.equal(classifyStuckQueueRow(stuck("salesReceipts"), local(receipt({ allocations: [] })), opts), "hold:invalid-voucher");
    assert.equal(classifyStuckQueueRow(stuck("salesReceipts"), local(receipt({ method: "crypto" })), opts), "hold:invalid-voucher");
  });

  it("holds entries dated inside the locked period", () => {
    assert.equal(classifyStuckQueueRow(stuck("salesReceipts"), local(receipt()), { ...opts, lockDate: "2026-11-15" }), "hold:period-locked");
    assert.equal(classifyStuckQueueRow(stuck("salesReceipts"), local(receipt()), { ...opts, lockDate: "2026-10-31" }), "repair");
  });
});

describe("rebuiltQueuePayload", () => {
  it("uploads the full local record tagged for the shop", () => {
    const out = JSON.parse(rebuiltQueuePayload("salesReceipts", "d1", { receiptNo: "R-1", shopId: "" }, SHOP));
    assert.deepEqual(out, { collectionName: "salesReceipts", documentId: "d1", data: { receiptNo: "R-1", shopId: SHOP, id: "d1" } });
  });
});

describe("queueItemBelongsToActiveShop", () => {
  const item = (shopId, collectionName = "salesInvoices", documentId = "d1") => ({
    collection_name: collectionName,
    document_id: documentId,
    payload: { collectionName, documentId, data: shopId ? { shopId } : {} },
  });

  it("holds rows tagged for another shop", () => {
    assert.equal(queueItemBelongsToActiveShop(item("shop-b"), "shop-a"), false);
  });

  it("allows rows for the active shop", () => {
    assert.equal(queueItemBelongsToActiveShop(item("shop-a"), "shop-a"), true);
  });

  it("allows untagged rows (repair path may stamp shopId later)", () => {
    assert.equal(queueItemBelongsToActiveShop(item(""), "shop-a"), true);
  });

  it("holds foreign shop documents in the shops collection", () => {
    assert.equal(queueItemBelongsToActiveShop(item("", "shops", "shop-b"), "shop-a"), false);
    assert.equal(queueItemBelongsToActiveShop(item("", "shops", "shop-a"), "shop-a"), true);
  });

  it("denies everything when there is no active shop", () => {
    assert.equal(queueItemBelongsToActiveShop(item("shop-a"), ""), false);
  });
});
