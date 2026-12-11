// Purchase order approval. The owner sets an amount limit (shop.poApprovalLimit, 0 = no approval needed). A purchase order
// above the limit made by anyone but the owner waits for the owner's approval before it can be sent to the supplier,
// received against, or billed. po.approval: "none" (no approval was needed), "pending", "approved", "rejected".
const n2 = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);

export const APPROVAL_STATES = ["pending", "approved", "rejected"];

/** The limit from the shop record; 0 when not set (or not a positive number). */
export function approvalLimitOf(shop) {
  const v = Number(shop?.poApprovalLimit);
  return Number.isFinite(v) && v > 0 ? v : 0;
}

export const approvalOf = (po) => { const s = String(po?.approval || "").toLowerCase(); return APPROVAL_STATES.includes(s) ? s : "none"; };

/** True when this order is above the limit and the person saving it is not the owner. */
export const needsApproval = (total, limit, isOwner) => !isOwner && n2(limit) > 0 && n2(total) > n2(limit) + 1e-9;

const CLEARED = { approvedBy: "", approvedByName: "", approvedAt: "", rejectedBy: "", rejectedByName: "", rejectedAt: "", approvalNote: "" };

/** Fields for a new order. */
export function approvalOnCreate(total, limit, { isOwner = false } = {}) {
  return needsApproval(total, limit, isOwner) ? { approval: "pending" } : { approval: "none" };
}

/**
 * Fields to merge into an edited order. A non-owner's edit sends it back for approval when it is (still) above the limit,
 * and clears an old approval / rejection when it no longer needs one. The owner's edit never changes the approval state.
 */
export function approvalOnEdit(prior, total, limit, { isOwner = false } = {}) {
  if (isOwner) return {};
  const state = approvalOf(prior);
  if (needsApproval(total, limit, false)) return state === "pending" ? {} : { approval: "pending", ...CLEARED };
  return state === "none" ? {} : { approval: "none", ...CLEARED };
}

/** Patch for the owner's decision. */
export function decisionPatch(action, { uid = "", name = "", nowIso = new Date().toISOString(), note = "" } = {}) {
  if (action === "approve") return { approval: "approved", ...CLEARED, approvedBy: uid, approvedByName: name, approvedAt: nowIso, approvalNote: String(note || "").trim() };
  if (action === "reject") return { approval: "rejected", ...CLEARED, rejectedBy: uid, rejectedByName: name, rejectedAt: nowIso, approvalNote: String(note || "").trim() };
  throw new Error(`Unknown approval action: ${action}`);
}

/** The order may be sent to the supplier, received against and billed. */
export const orderIsReleased = (po) => approvalOf(po) === "none" || approvalOf(po) === "approved";

/** Why an order cannot be sent / received / billed yet; "" when it can. */
export function releaseBlockReason(po, bn = false) {
  const s = approvalOf(po);
  if (s === "pending") return bn ? "এই অর্ডার মালিকের অনুমোদনের অপেক্ষায় আছে" : "This order is waiting for the owner's approval";
  if (s === "rejected") return bn ? `এই অর্ডার বাতিল করা হয়েছে (অনুমোদন হয়নি)${po?.approvalNote ? `: ${po.approvalNote}` : ""}` : `This order was rejected${po?.approvalNote ? `: ${po.approvalNote}` : ""}`;
  return "";
}

export const pendingApprovals = (orders, shopId = "") => (orders || []).filter((o) => o && !o.isDeleted && !o.deleted && o.status !== "cancelled" && approvalOf(o) === "pending" && (!shopId || !o.shopId || o.shopId === shopId));
