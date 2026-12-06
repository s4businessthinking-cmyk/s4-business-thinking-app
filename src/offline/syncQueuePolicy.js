// Pure helpers for what goes into sync_queue payloads (no SQLite / IndexedDB here, so node tests can load it).
import { periodLockBlock } from "../accounts/periodLock.js";

// An UPDATE uploads only the patched fields (merged on the server). It still carries the record's shopId:
// when the server has no copy yet the merge becomes a create, and a create without shopId is always refused.
export function patchSyncData(incoming, record, documentId, stamp) {
  const shopId = record?.shopId;
  return {
    ...(incoming || {}),
    ...(shopId ? { shopId } : {}),
    id: documentId,
    _offline_updated_at: stamp,
  };
}

// Written once, never changed: the server refuses every update, and its list query hides them from
// staff without the view permission, so a "not in the cloud list" check cannot tell missing from hidden.
export const APPEND_ONLY_COLLECTIONS = new Set(["auditLogs"]);

// The server words a refused write as "(<op> <collection>/<id>, shopId <shopId>)". An update refused on an
// append-only row of the signed-in shop means the server already holds that row, so the upload is done.
export function isStoredAppendOnlyDenial(collectionName, lastError, activeShopId) {
  if (!APPEND_ONLY_COLLECTIONS.has(collectionName) || !activeShopId) return false;
  const text = String(lastError || "");
  return text.includes("insufficient permissions")
    && text.includes(`(update ${collectionName}/`)
    && text.includes(`shopId ${activeShopId})`);
}

function parsePayload(json) {
  try {
    const value = JSON.parse(json || "{}");
    return value && typeof value === "object" ? value : {};
  } catch {
    return {};
  }
}

// Dedupe keeps the newest queue row per document. The older row's fields fill in what the newer one
// did not send, so dropping it never loses a CREATE's data (or its shopId) or an earlier patch's fields.
// Returns the kept row's new payload_json, or null when nothing should change.
export function mergeDroppedQueuePayload(kept, dropped) {
  const keptOp = String(kept?.operation || "").toUpperCase();
  const droppedOp = String(dropped?.operation || "").toUpperCase();
  if (keptOp === "DELETE" || droppedOp === "DELETE") return null;

  const olderData = parsePayload(dropped?.payload_json).data;
  if (!olderData || typeof olderData !== "object") return null;

  const newer = parsePayload(kept?.payload_json);
  return JSON.stringify({ ...newer, data: { ...olderData, ...(newer.data || {}) } });
}

// Repair of queue rows the server refused as "create <collection>/<id>, shopId none": the upload carried only
// a patch for a document the server never got. Such a row is rebuilt from the full local record only when
// that record would pass the server's create rule as the signed-in user; anything else is left for review.
const SHOPID_LESS_CREATE = /insufficient permissions \(create [A-Za-z0-9_]+\/[^,]+, shopId none\)/;

// Create rules that require the writer to be the record's creator (erp-server/src/rules.js).
const CREATOR_FIELD = {
  salesInvoices: "createdBy",
  salesReceipts: "createdBy",
  purchasePayments: "createdBy",
  supplierPayments: "createdBy",
  salesReturns: "createdBy",
  purchaseReturns: "createdBy",
  reminders: "createdBy",
  auditLogs: "byUid",
};

// Keep in step with validVoucher() in erp-server/src/rules.js.
const VOUCHER_FIELDS = {
  salesReceipts: ["receiptNo", "customerName"],
  purchasePayments: ["paymentNo", "vendorName"],
  supplierPayments: ["paymentNo", "supplierName"],
};
const VOUCHER_METHODS = ["cash", "cheque", "bank_transfer", "card"];

function validVoucher(data, noField, partyField) {
  const allocations = data.allocations;
  return typeof data[noField] === "string"
    && typeof data[partyField] === "string"
    && VOUCHER_METHODS.includes(data.method)
    && typeof data.totalAmount === "number"
    && data.totalAmount > 0
    && Array.isArray(allocations)
    && (allocations.length > 0 || (data.isRefund === true && typeof data.returnId === "string" && !!data.returnId))
    && data.status === "active";
}

export function localRecordData(localRow) {
  if (!localRow) return null;
  if (localRow.data && typeof localRow.data === "object") return localRow.data;
  const parsed = parsePayload(localRow.data_json);
  return Object.keys(parsed).length ? parsed : null;
}

// Returns "repair", "skip:<reason>" (nothing to do here) or "hold:<reason>" (needs the owner or another login).
export function classifyStuckQueueRow(queueRow, localRow, { shopId, uid, lockDate = "" } = {}) {
  const collectionName = String(queueRow?.collection_name || "");
  if (!SHOPID_LESS_CREATE.test(String(queueRow?.last_error || ""))) return "skip:other-error";
  if (String(queueRow?.operation || "").toUpperCase() === "DELETE") return "skip:delete";
  if (!localRow) return "skip:no-local-record";
  if (Number(localRow.deleted || 0) === 1) return "skip:deleted-locally";

  const data = localRecordData(localRow);
  if (!data) return "skip:no-local-record";

  const localShop = String(data.shopId || "").trim();
  if (!shopId || (localShop && localShop !== shopId)) return "skip:other-shop";

  const creatorField = CREATOR_FIELD[collectionName];
  if (creatorField && (!uid || data[creatorField] !== uid)) return "hold:other-user";

  const voucher = VOUCHER_FIELDS[collectionName];
  if (voucher && !validVoucher(data, voucher[0], voucher[1])) {
    return data.status === "cancelled" ? "hold:cancelled-voucher" : "hold:invalid-voucher";
  }

  if (lockDate && periodLockBlock({ collection: collectionName, op: "create", after: data, lockDate })) {
    return "hold:period-locked";
  }
  return "repair";
}

// The full local record, tagged for this shop, in the shape every ordinary save enqueues.
export function rebuiltQueuePayload(collectionName, documentId, data, shopId) {
  return JSON.stringify({ collectionName, documentId, data: { ...data, shopId, id: documentId } });
}

/**
 * Whether a sync_queue row may be uploaded under the currently signed-in shop.
 * Rows tagged for another shop must be held (not sent) so offline work for shop A
 * never posts under shop B's session after a shop switch.
 * Untagged rows (no shopId) are allowed through — repair/stamp paths handle them.
 */
export function queueItemBelongsToActiveShop(item, activeShopId) {
  const active = String(activeShopId || "").trim();
  if (!active) return false;
  const collectionName = String(item?.payload?.collectionName || item?.collection_name || "");
  const documentId = String(item?.payload?.documentId || item?.document_id || "");
  if (collectionName === "shops" && documentId && documentId !== active) return false;
  const rowShopId = String(item?.payload?.data?.shopId || "").trim();
  if (rowShopId && rowShopId !== active) return false;
  return true;
}
