// Pure helpers for what goes into sync_queue payloads (no SQLite / IndexedDB here, so node tests can load it).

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
