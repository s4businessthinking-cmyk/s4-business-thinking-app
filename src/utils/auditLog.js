import { offlineCreate } from "../offline/offlineRepository";
import { v4 as uuidv4 } from "uuid";

export { AUDIT_ACTIONS, AUDIT_COLLECTION_LABELS, auditActionKey, auditCollectionKey } from "./auditKeys.js";

// Never throws: a failed log must not block the action it records.
export async function logAudit({ shopId, user, profile, action, collection, docId = "", docNo = "", amount = null, note = "" }) {
  if (!shopId || !user?.uid) return;
  try {
    await offlineCreate("auditLogs", {
      // its own id: without one offlineCreate takes docId as the row's id, so a second entry about the same
      // document replaced the first on this device and the server (append-only) refused it
      id: uuidv4(),
      shopId,
      action,
      collection,
      docId: String(docId || ""),
      docNo: String(docNo || ""),
      amount: amount == null || amount === "" ? null : Number(amount) || 0,
      note: String(note || ""),
      byUid: user.uid,
      byName: profile?.personName || profile?.name || user?.displayName || "",
      byRole: profile?.role || "",
      createdAt: new Date().toISOString(),
    });
  } catch (err) {
    console.warn("[S4 Audit] log failed", err);
  }
}
