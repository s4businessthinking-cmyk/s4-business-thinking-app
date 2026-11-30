// Server-kept stock on hand per product (collection stockBalances, one doc per shop + product).
// The server sends each staff member only the bills their permissions allow, so a staff device cannot
// count stock from its own copies; it reads these balances instead (src/inventory/stockFromInvoices.js).
// The count is the app's own computeStockMap, run over every stock document of the shop.
import { computeStockMap, STOCK_SOURCE_COLLECTIONS } from "../../src/inventory/stockMath.js";

export const STOCK_BALANCES = "stockBalances";
export const STOCK_BALANCE_INPUTS = new Set(["products", ...STOCK_SOURCE_COLLECTIONS]);

const MAX_CACHED_SHOPS = 20;

const productIdsOf = (doc) => (doc?.items || []).map((it) => it?.productId).filter(Boolean);

// scopedId / logicalId come from store.js so balance docs follow the same physical-id scheme as the rest.
export function createStockBalances({ db, scopedId, logicalId, maxPhysicalId }) {
  // shopId -> Map(collection -> Map(id -> data)); least recently used shop first.
  const shops = new Map();

  async function shopDocs(shopId) {
    if (shops.has(shopId)) {
      const hit = shops.get(shopId);
      shops.delete(shopId);
      shops.set(shopId, hit);
      return { docs: hit, fresh: false };
    }
    const docs = new Map();
    for (const collection of STOCK_BALANCE_INPUTS) {
      const rows = await db.listDocs(collection, shopId);
      docs.set(collection, new Map((rows || []).map((row) => [logicalId(row), row.data])));
    }
    shops.set(shopId, docs);
    while (shops.size > MAX_CACHED_SHOPS) shops.delete(shops.keys().next().value);
    return { docs, fresh: true };
  }

  const listOf = (docs, collection) => [...docs.get(collection).entries()].map(([id, data]) => ({ ...data, id }));

  // changes: [{ collection, id, before, after }] already written. Returns the balance changes written.
  async function applyChanges(changes, now) {
    const byShop = new Map();
    for (const c of changes) {
      if (!STOCK_BALANCE_INPUTS.has(c.collection)) continue;
      const shopId = (c.after || c.before)?.shopId;
      if (typeof shopId !== "string" || !shopId) continue;
      if (!byShop.has(shopId)) byShop.set(shopId, []);
      byShop.get(shopId).push(c);
    }
    const out = [];
    for (const [shopId, list] of byShop) {
      const { docs, fresh } = await shopDocs(shopId);
      const touched = new Set();
      for (const c of list) {
        const ids = docs.get(c.collection);
        if (c.after && c.after.shopId === shopId) ids.set(String(c.id), c.after);
        else ids.delete(String(c.id));
        if (c.collection === "products") touched.add(String(c.id));
        else [...productIdsOf(c.before), ...productIdsOf(c.after)].forEach((id) => touched.add(String(id)));
      }
      // A shop loaded for the first time gets every balance (re)built, so older shops fill in on their first write.
      out.push(...(await writeBalances(shopId, docs, fresh ? null : touched, now)));
    }
    return out;
  }

  async function rebuildShop(shopId, now) {
    shops.delete(shopId);
    const { docs } = await shopDocs(shopId);
    return writeBalances(shopId, docs, null, now);
  }

  async function writeBalances(shopId, docs, onlyIds, now) {
    if (onlyIds && !onlyIds.size) return [];
    const products = listOf(docs, "products").filter((p) => !onlyIds || onlyIds.has(p.id));
    const extras = Object.fromEntries(STOCK_SOURCE_COLLECTIONS.map((col) => [col, listOf(docs, col)]));
    if (onlyIds) extras.onlyProductIds = onlyIds;
    const qty = computeStockMap(products, extras.purchaseInvoices, extras.salesInvoices, shopId, extras.deliveryNotes, extras);

    const wanted = new Map();
    qty.forEach((q, productId) => {
      const physicalId = scopedId(shopId, productId);
      if (physicalId.length <= maxPhysicalId) wanted.set(physicalId, { productId, qty: q });
    });
    // Products gone from the shop lose their balance doc.
    const gone = onlyIds ? [...onlyIds].filter((id) => !qty.has(id)).map((id) => scopedId(shopId, id)) : [];
    const existing = new Map();
    for (const row of await db.getDocs(STOCK_BALANCES, [...wanted.keys(), ...gone])) existing.set(row.id, row);
    if (!onlyIds) {
      for (const row of await db.listDocs(STOCK_BALANCES, shopId)) {
        existing.set(row.id, row);
        if (!wanted.has(row.id)) gone.push(row.id);
      }
    }

    const puts = [];
    const deletes = [];
    const events = [];
    wanted.forEach(({ productId, qty: q }, physicalId) => {
      const row = existing.get(physicalId);
      if (row && Number(row.data?.qty) === q) return;
      const data = { shopId, productId, qty: q, updatedAt: now };
      const version = (row ? row.version : 0) + 1;
      puts.push({ collection: STOCK_BALANCES, id: physicalId, shopId, data, version, createdAt: row ? row.createdAt : now, updatedAt: now });
      events.push({ collection: STOCK_BALANCES, id: productId, before: row ? row.data : null, after: data, version, updateTime: now });
    });
    for (const physicalId of new Set(gone)) {
      const row = existing.get(physicalId);
      if (!row) continue;
      deletes.push(physicalId);
      events.push({ collection: STOCK_BALANCES, id: logicalId(row), before: row.data, after: null, version: 0, updateTime: now });
    }
    if (!puts.length && !deletes.length) return [];
    await db.tx(async (t) => {
      for (const id of deletes) await t.deleteDoc(STOCK_BALANCES, id);
      if (puts.length) await t.putDocs(puts);
    });
    return events;
  }

  return { applyChanges, rebuildShop, reset: () => shops.clear() };
}
