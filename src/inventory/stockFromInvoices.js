import { offlineList } from "../offline/offlineRepository";
import { beginInvoiceRowsLoad, invalidateInvoiceRowsCache } from "./stockRowsCache.js";
import { addAdjustments, addWarrantyClaims } from "./stockMovements.js";
import { computeStockMap, GOODS_RECEIPT_STOCK_STATUSES } from "./stockMath.js";

export { invalidateInvoiceRowsCache, addAdjustments, addWarrantyClaims, computeStockMap, GOODS_RECEIPT_STOCK_STATUSES };

export function rowsOf(res) {
  const records = Array.isArray(res) ? res : (res?.records || []);
  return records.map((r) => ({ ...(r.data || r), id: r.data?.id || r.document_id || r.id }));
}

// Staff may not read every bill that moves stock (the server sends each member only what their permissions allow),
// so on a staff device the on-hand count comes from the server's stockBalances plus this device's unsent documents.
let useServerStock = false;
export function setServerStockForStaff(on) {
  if (useServerStock === !!on) return;
  useServerStock = !!on;
  // Called while the app shell renders; tell open stock views after that render, not during it.
  queueMicrotask(invalidateInvoiceRowsCache);
}

// Saved here but never sent: the server's balance cannot include it yet.
const unsentOf = (res) => rowsOf((Array.isArray(res) ? res : (res?.records || [])).filter((r) => Number(r?.dirty) === 1 && !r?.data?._cloud_synced_at));

function serverStockOf(res) {
  const byShop = new Map();
  rowsOf(res).forEach((b) => {
    if (!b?.shopId || !b.productId || !Number.isFinite(Number(b.qty))) return;
    if (!byShop.has(b.shopId)) byShop.set(b.shopId, new Map());
    byShop.get(b.shopId).set(b.productId, Number(b.qty));
  });
  return byShop;
}

export async function loadInvoiceRows() {
  return beginInvoiceRowsLoad(async () => {
    const [pur, sal, dn, sr, pr, adj, grn, wc, bal] = await Promise.all([
      offlineList("purchaseInvoices"), offlineList("salesInvoices"), offlineList("deliveryNotes"),
      offlineList("salesReturns").catch(() => []), offlineList("purchaseReturns").catch(() => []), offlineList("stockAdjustments").catch(() => []),
      offlineList("goodsReceipts").catch(() => []), offlineList("warrantyClaims").catch(() => []),
      useServerStock ? offlineList("stockBalances").catch(() => []) : Promise.resolve([]),
    ]);
    const extras = {
      salesReturns: rowsOf(sr), purchaseReturns: rowsOf(pr), stockAdjustments: rowsOf(adj),
      goodsReceipts: rowsOf(grn), warrantyClaims: rowsOf(wc),
    };
    if (useServerStock) {
      extras.serverStock = serverStockOf(bal);
      extras.pending = {
        purchaseInvoices: unsentOf(pur), salesInvoices: unsentOf(sal), deliveryNotes: unsentOf(dn),
        salesReturns: unsentOf(sr), purchaseReturns: unsentOf(pr), stockAdjustments: unsentOf(adj),
        goodsReceipts: unsentOf(grn), warrantyClaims: unsentOf(wc),
      };
    }
    return { purchaseInvoices: rowsOf(pur), salesInvoices: rowsOf(sal), deliveryNotes: rowsOf(dn), extras, ...extras };
  });
}
