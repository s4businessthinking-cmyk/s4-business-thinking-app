import { offlineList, offlineUpsert } from "../offline/offlineRepository.js";
import { mergeSharedParties, resolvePartyParentShopId } from "./companyPartyScope.js";
import { partyCopyCreates } from "./branchCompanyFileIds.js";

const mapPartyRow = (r) => ({ id: r.document_id || r.data?.id, ...(r.data || r) });

const ensuring = new Map();

/**
 * Branch company file: make sure it holds its own copy of every live HQ customer / vendor (the create steps of
 * childPartySyncPlan: NEW-14 ids, mapped links). Its lists then hold only its own rows, so no screen edits, deletes or
 * bills an HQ party under the HQ id. HQ edits reach existing copies through Sync from HQ. One run per file and
 * collection at a time. `rows`: every row of the collection on this device. `can`: the user's permission check; only a
 * user who may save the collection makes copies (partyCopyCreates). -> number of copies written.
 */
export function ensureChildPartyCopies(collection, rows, childShopId, parentShopId, { can = null, stamp = null } = {}) {
  const key = `${collection}:${childShopId}`;
  if (ensuring.has(key)) return ensuring.get(key);
  const run = (async () => {
    const now = new Date().toISOString();
    const creates = partyCopyCreates(collection, rows, childShopId, parentShopId, {
      can,
      stamp: stamp || { syncedFromParentShopId: parentShopId, syncedAt: now, updatedAt: now },
    });
    let written = 0;
    for (const step of creates) {
      await offlineUpsert(collection, step.id, step.doc);
      written += 1;
    }
    return written;
  })().finally(() => ensuring.delete(key));
  ensuring.set(key, run);
  return run;
}

async function loadPartiesForLedgerShop(collection, nameKey, shopId, shop, settings, can) {
  if (!shopId) return [];
  const readAll = async () => {
    const local = await offlineList(collection);
    return (local.records || local || []).map(mapPartyRow).filter((r) => r.id);
  };
  let rows = await readAll();
  const parentId = resolvePartyParentShopId({ ...shop, shopId }, settings);
  if (!parentId) {
    return rows
      .filter((r) => r.shopId === shopId && !r.isDeleted)
      .sort((a, b) => (a[nameKey] || "").localeCompare(b[nameKey] || ""));
  }
  if (await ensureChildPartyCopies(collection, rows, shopId, parentId, { can })) rows = await readAll();
  const live = rows.filter((r) => !r.isDeleted);
  return mergeSharedParties(live.filter((r) => r.shopId === shopId), live.filter((r) => r.shopId === parentId), nameKey);
}

/** `can`: the signed-in user's permission check (spare-parts-app `can`); without it no branch copies are made. */
export function loadCustomersForLedgerShop(shopId, shop, settings, { can = null } = {}) {
  return loadPartiesForLedgerShop("customers", "customerName", shopId, shop, settings, can);
}

export function loadVendorsForLedgerShop(shopId, shop, settings, { can = null } = {}) {
  return loadPartiesForLedgerShop("vendors", "vendorName", shopId, shop, settings, can);
}
