/** Stable child shop id for a branch company file (Premier-style separate books). */
export function branchCompanyShopId(parentShopId, branchId) {
  const parent = String(parentShopId || "").trim();
  const branch = String(branchId || "").trim().replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 48);
  if (!parent || !branch) return "";
  return `${parent}-bf-${branch}`;
}
// A product / party copied from HQ into a branch company file gets its own id there: the device keeps one row per
// collection + id (offline/sqliteDb.js), so reusing the HQ id would overwrite the HQ row. The id is fixed per HQ id,
// so every device, receipt and catalog sync lands on the same copy.
export function childCopyId(childShopId, sourceId) {
  const child = String(childShopId || "").trim();
  const source = String(sourceId || "").trim();
  return child && source ? `${child}__${source}` : source;
}

/** The HQ id behind a company-file copy id (`<fileShopId>__<id>`); any other id is returned as is. */
export function sourceIdIn(id, fileShopId) {
  const value = String(id || "");
  const prefix = `${String(fileShopId || "").trim()}__`;
  return prefix !== "__" && value.startsWith(prefix) ? value.slice(prefix.length) : value;
}

// Opening stock is entered per company file (stockMath counts openingStock on each product row), so an HQ product
// copied into a branch file starts with none, and an HQ catalog sync never overwrites the branch's own values.
// Rack is a label (not in stockMath): a new copy keeps HQ's, an existing copy keeps the branch's.
// Average cost and last purchase are set by the branch's own purchases and returns (piInvoiceActions, ReturnsTab).
const BRANCH_COST_FIELDS = ["averageCost", "lastPurchaseCost", "lastPurchaseDate", "lastPurchaseVendorId", "lastPurchaseVendorName", "lastPurchaseInvoiceNo"];
export const BRANCH_OWN_PRODUCT_FIELDS = ["openingStock", "openingStockPosted", "openingRate", "openingWarehouse", "rack", ...BRANCH_COST_FIELDS];

/** A new branch-file copy of an HQ product: its own id, no opening stock. `stamp` adds the seed / sync markers. */
export function newChildProductCopy(product, childShopId, stamp = {}) {
  return {
    ...product,
    id: childCopyId(childShopId, product.id),
    shopId: childShopId,
    sourceProductId: product.id,
    openingStock: "",
    openingStockPosted: 0,
    openingRate: "",
    openingWarehouse: "",
    ...stamp,
  };
}

/** The rows of an offlineList answer: { records } (older callers got the array itself), each unwrapped from `data`. */
export function offlineRows(res) {
  return (Array.isArray(res) ? res : res?.records || []).map((r) => r?.data || r).filter(Boolean);
}

/**
 * Seeding a new branch company file: a copy of every live HQ product the file does not hold yet.
 * res: the offlineList("products") answer. isActive(product): live (not deleted, not blank). -> [{ id, doc }]
 */
export function productSeedPlan(res, parentShopId, childShopId, { isActive = (p) => !!p && p.isDeleted !== true && p.deleted !== true, stamp = {} } = {}) {
  if (!parentShopId || !childShopId || parentShopId === childShopId) return [];
  const list = offlineRows(res);
  const existingChild = new Set(list.filter((p) => p.shopId === childShopId).map((p) => p.id));
  return list
    .filter((p) => p.shopId === parentShopId && p.id && isActive(p))
    .map((p) => newChildProductCopy(p, childShopId, stamp))
    .filter((doc) => !existingChild.has(doc.id))
    .map((doc) => ({ id: doc.id, doc }));
}

/** An existing branch-file copy refreshed from its HQ product, keeping the branch's opening stock, rack, cost and last purchase. */
export function refreshedChildProduct(onChild, product, childShopId, stamp = {}) {
  const out = {
    ...onChild,
    ...product,
    id: childCopyId(childShopId, product.id),
    shopId: childShopId,
    sourceProductId: product.id,
    ...stamp,
  };
  BRANCH_OWN_PRODUCT_FIELDS.forEach((k) => {
    if (onChild && Object.prototype.hasOwnProperty.call(onChild, k)) out[k] = onChild[k];
    // A copy with no cost of its own starts from HQ's, as a new copy does; opening stock never comes from HQ.
    else if (!BRANCH_COST_FIELDS.includes(k)) delete out[k];
  });
  return out;
}

/** One file's rows by id, built once per sync (the first row wins, as a linear find would return). */
export function rowsById(rows, shopId) {
  const out = new Map();
  (rows || []).forEach((r) => {
    if (r?.id && r.shopId === shopId && !out.has(r.id)) out.set(r.id, r);
  });
  return out;
}

// Sync markers; they go out with a real change but never make one (a sync that changes nothing writes nothing).
const SYNC_STAMP_KEYS = ["syncedFromParentShopId", "syncedAt", "updatedAt", "_offline_updated_at"];
const sameValue = (a, b) => a === b || JSON.stringify(a) === JSON.stringify(b);

/**
 * The fields of `next` that differ from `current`, leaving out `keep` (fields the branch owns) and the sync markers.
 * Empty -> null (nothing to write); otherwise the changed fields plus next's sync markers.
 */
export function changedFieldsPatch(current, next, keep = []) {
  const patch = {};
  Object.keys(next || {}).forEach((k) => {
    if (SYNC_STAMP_KEYS.includes(k) || keep.includes(k)) return;
    if (!sameValue(current?.[k], next[k])) patch[k] = next[k];
  });
  if (!Object.keys(patch).length) return null;
  SYNC_STAMP_KEYS.forEach((k) => {
    if (k !== "_offline_updated_at" && next[k] !== undefined) patch[k] = next[k];
  });
  return patch;
}

/**
 * What an HQ catalog sync does in one branch file, per active HQ product: { op: "create", id, doc } for a product the
 * file lacks; { op: "patch", id, patch, base } with only the HQ fields that changed (`fields` when prices-only, else the
 * full refresh), never the branch's own fields, so a branch value newer than this device's copy is not written back;
 * { op: "skip", id } when nothing HQ owns changed.
 */
export function childProductSyncPlan(products, parentRows, childShopId, { fields = null, stamp = {} } = {}) {
  const onChildById = rowsById(products, childShopId);
  const plan = [];
  for (const p of parentRows || []) {
    if (!p?.id) continue;
    const id = childCopyId(childShopId, p.id);
    const onChild = onChildById.get(id);
    if (!onChild) {
      plan.push({ op: "create", id, doc: newChildProductCopy(p, childShopId, stamp) });
      continue;
    }
    const next = fields
      ? { ...onChild, ...fields.reduce((o, k) => ({ ...o, [k]: p[k] }), stamp) }
      : refreshedChildProduct(onChild, p, childShopId, stamp);
    const patch = changedFieldsPatch(onChild, next, BRANCH_OWN_PRODUCT_FIELDS);
    plan.push(patch ? { op: "patch", id, patch, base: onChild } : { op: "skip", id });
  }
  return plan;
}

// A customer that is also a vendor (and the other way round) names its other side by id. In a branch file that other
// side is the file's own copy, so the link is mapped like the row id; an HQ id there would point at the HQ party.
const PARTY_LINK_KEYS = ["linkedVendorId", "linkedCustomerId"];

/** The party's links as they read in the branch file (only the link keys the row carries; empty stays empty). */
export function childPartyLinks(row, childShopId) {
  const out = {};
  PARTY_LINK_KEYS.forEach((k) => {
    if (!row || !Object.prototype.hasOwnProperty.call(row, k)) return;
    const linked = String(row[k] || "").trim();
    out[k] = linked ? childCopyId(childShopId, sourceIdIn(linked, childShopId)) : row[k];
  });
  return out;
}

/**
 * What an HQ party sync does in one branch file, per HQ customer / vendor (taken from HQ directly, not from the
 * de-duplicated list the screens show): { op: "create", id, doc } for a party the file has no copy of; { op: "patch",
 * id, patch, base } with only the HQ fields that changed; { op: "skip", id } when nothing changed, when the branch
 * deleted its copy, or when the file still holds the party under the HQ id or another row linked to it (from before
 * copies got their own id), so no second copy is made.
 */
export function childPartySyncPlan(childRows, parentRows, childShopId, stamp = {}) {
  const localById = rowsById(childRows, childShopId);
  const linked = new Set();
  (childRows || []).forEach((r) => {
    if (r?.shopId !== childShopId) return;
    if (r.id) linked.add(r.id);
    if (r.sourcePartyId) linked.add(r.sourcePartyId);
  });
  const plan = [];
  for (const row of parentRows || []) {
    if (!row?.id || row.isDeleted) continue;
    const id = childCopyId(childShopId, row.id);
    const local = localById.get(id);
    const doc = { ...row, ...childPartyLinks(row, childShopId), id, shopId: childShopId, sourcePartyId: row.id, ...stamp };
    if (!local) {
      plan.push(linked.has(row.id) ? { op: "skip", id } : { op: "create", id, doc });
      continue;
    }
    const patch = local.isDeleted ? null : changedFieldsPatch(local, { ...local, ...doc });
    plan.push(patch ? { op: "patch", id, patch, base: local } : { op: "skip", id });
  }
  return plan;
}

/** The permission that lets a user save a party of this collection (the server's customers / vendors rules). */
export const PARTY_MANAGE_PERMISSION = { customers: "manageCustomers", vendors: "manageVendors" };

/**
 * The branch copies to create for HQ parties the file lacks (the create steps of childPartySyncPlan), only when the
 * user may save that collection: `can(permission)`, true for the owner. Otherwise none, so a device that still holds
 * HQ rows from another login never queues a write the server refuses.
 */
export function partyCopyCreates(collection, rows, childShopId, parentShopId, { can = null, stamp = {} } = {}) {
  const permission = PARTY_MANAGE_PERMISSION[collection];
  if (!permission || typeof can !== "function" || !can(permission)) return [];
  const list = rows || [];
  return childPartySyncPlan(
    list.filter((r) => r?.shopId === childShopId),
    list.filter((r) => r?.shopId === parentShopId),
    childShopId,
    stamp,
  ).filter((step) => step.op === "create");
}

/**
 * What a caller may do about a branch's company file. Creating it (shop record, seeded masters, chart of accounts) is
 * the owner's: the server takes that record only from the parent shop's owner, so a staff device would keep writes it
 * can never sync. -> "use" (it exists: this device has its record, or the branch already names it), "create" (owner),
 * or "refuse" (staff, no file yet).
 */
export function companyFileStep({ hasRecord = false, linkedId = "", isOwner = false } = {}) {
  if (hasRecord || String(linkedId || "").trim()) return "use";
  return isOwner ? "create" : "refuse";
}
