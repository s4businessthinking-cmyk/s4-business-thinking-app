import { offlineList, offlinePatch, offlineUpsert } from "../offline/offlineRepository.js";
import { isActiveProduct } from "../app/mainAppHelpers.js";
import { listOwnerCompanyFiles } from "./branchCompanyFile.js";
import { childPartySyncPlan, childProductSyncPlan } from "./branchCompanyFileIds.js";

const mapRow = (r) => r?.data || r;

async function listCollection(collection) {
  const rows = await offlineList(collection).catch(() => []);
  const list = (Array.isArray(rows) ? rows : rows?.records || []).map(mapRow).filter(Boolean);
  return list;
}

/** Push HQ product master fields to every child company file (each child keeps its own copy id, childCopyId). */
export async function syncProductsFromParentToBranches(parentShopId, { priceOnly = false } = {}) {
  if (!parentShopId) return { updated: 0, children: 0 };
  const files = await listOwnerCompanyFiles(parentShopId);
  const children = files.filter((f) => f.kind === "branch").map((f) => f.shopId);
  if (!children.length) return { updated: 0, children: 0 };

  const products = await listCollection("products");
  const parentRows = products.filter((p) => p.shopId === parentShopId && isActiveProduct(p));
  let updated = 0;
  const now = new Date().toISOString();
  const fields = priceOnly
    ? ["salePrice", "landingCost", "mrp", "wsPrice", "rate", "taxPerc", "updatedAt"]
    : null;

  const stamp = { syncedFromParentShopId: parentShopId, syncedAt: now, updatedAt: now };
  for (const childShopId of children) {
    // A new copy is written whole; an existing copy gets only the HQ fields that changed (offlinePatch sends just
    // those), so the branch's own fields on the server are never replaced by this device's older copy.
    for (const step of childProductSyncPlan(products, parentRows, childShopId, { fields, stamp })) {
      if (step.op === "create") await offlineUpsert("products", step.id, step.doc);
      else if (step.op === "patch") await offlinePatch("products", step.id, step.patch, step.base);
      else continue;
      updated += 1;
    }
  }
  return { updated, children: children.length };
}

/** Copy new/changed HQ customers and vendors to child files (each as its own copy, childCopyId). */
export async function syncPartiesFromParentToBranches(parentShopId) {
  if (!parentShopId) return { customers: 0, vendors: 0 };
  const files = await listOwnerCompanyFiles(parentShopId);
  const children = files.filter((f) => f.kind === "branch").map((f) => f.shopId);
  if (!children.length) return { customers: 0, vendors: 0 };

  const customers = await listCollection("customers");
  const vendors = await listCollection("vendors");
  const parentCust = customers.filter((c) => c.shopId === parentShopId && !c.isDeleted);
  const parentVend = vendors.filter((v) => v.shopId === parentShopId && !v.isDeleted);
  let cu = 0;
  let ve = 0;
  const now = new Date().toISOString();

  for (const childShopId of children) {
    for (const collection of [
      { name: "customers", parentRows: parentCust },
      { name: "vendors", parentRows: parentVend },
    ]) {
      const childRows = (collection.name === "customers" ? customers : vendors).filter((r) => r.shopId === childShopId);
      // Every HQ party, so an edit at HQ reaches the branch's existing copy (mergeSharedParties is for the screens).
      // A new copy is written whole; an existing one gets only the HQ fields that changed (offlinePatch).
      const stamp = { syncedFromParentShopId: parentShopId, syncedAt: now, updatedAt: now };
      for (const step of childPartySyncPlan(childRows, collection.parentRows, childShopId, stamp)) {
        if (step.op === "create") await offlineUpsert(collection.name, step.id, step.doc);
        else if (step.op === "patch") await offlinePatch(collection.name, step.id, step.patch, step.base);
        else continue;
        if (collection.name === "customers") cu += 1;
        else ve += 1;
      }
    }
  }
  return { customers: cu, vendors: ve };
}

export async function runFullParentCatalogSync(parentShopId) {
  const products = await syncProductsFromParentToBranches(parentShopId);
  const parties = await syncPartiesFromParentToBranches(parentShopId);
  return { products, parties };
}