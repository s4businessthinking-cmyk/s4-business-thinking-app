// Options "create the customer / supplier from the name typed on a bill": a bill saved with a typed name that is not
// in the master gets a master record (name, mobile, address as typed), so the party has a code, a ledger of its own
// and shows in the lists. A name already in the master is linked instead of made twice.
// Walk-in style names ("Walk-in", "Cash", "Cash customer" ...) are counter sales and never become a master record.

const norm = (v) => String(v ?? "").trim().replace(/\s+/g, " ").toLowerCase();
const WALK_IN = /^(walk[\s-]?in( customer)?|cash( customer| sale| sales| purchase)?|counter( sale| customer)?|n\/?a|-+)$/i;
const NAME_KEY = { customer: "customerName", vendor: "vendorName" };

/**
 * kind: "customer" | "vendor". doc: { id (party id on the bill), name }. parties: the master list.
 * -> null (nothing to do) | { link: party } (same name is in the master) | { create: name }.
 */
export function typedPartyPlan(kind, doc, parties) {
  const name = String(doc?.name ?? "").trim().replace(/\s+/g, " ");
  if (doc?.id || !name || WALK_IN.test(name)) return null;
  const key = NAME_KEY[kind] || NAME_KEY.customer;
  const hit = (parties || []).find((p) => p && !p.isDeleted && norm(p[key]) === norm(name));
  return hit ? { link: hit } : { create: name };
}

/** The new master record for a typed name. */
export function newPartyRecord(kind, { shopId, name, code, mobile = "", address = "", trn = "", uid = "", now = "" }) {
  const base = { shopId, status: "active", mobileNumber: String(mobile || "").trim(), address: String(address || "").trim(), trnNumber: String(trn || "").trim(),
    createdBy: uid, createdAt: now, createdFrom: "bill" };
  return kind === "vendor" ? { ...base, vendorName: name, vendorCode: code } : { ...base, customerName: name, customerCode: code, paymentType: "cash" };
}
