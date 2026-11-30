/**
 * Collections scanned to decide whether this device already has offline shop data.
 * Keep aligned with SHOP_PULL_COLLECTIONS in cloudPullService.js (+ stock_ledger).
 */
export const SHOP_CACHE_SIGNAL_COLLECTIONS = [
  "products",
  "companies",
  "customers",
  "vendors",
  "orders",
  "purchaseInvoices",
  "purchasePayments",
  "supplierPayments",
  "salesInvoices",
  "quotations",
  "deliveryNotes",
  "salesReceipts",
  "expenses",
  "salesReturns",
  "purchaseReturns",
  "stockAdjustments",
  "locationMoves",
  "warrantyClaims",
  "accountVouchers",
  "purchaseOrders",
  "salesOrders",
  "goodsReceipts",
  "employees",
  "employeeDocs",
  "attendance",
  "bankReconciliations",
  "jobOrders",
  "counterShifts",
  "partners",
  "partnerEntries",
  "partnerDocs",
  "reminders",
  "masterLists",
  "users",
  "auditLogs",
  "branchTransferSettings",
  "branches",
  "branchTransfers",
  "branchTransferReceipts",
  "stockBalances",
  "settings",
  "branchStockBalances",
  "branchStockMovements",
  "securityCheques",
  "securityChequeDocs",
  "stock_ledger",
];

/** EXISTS query: match explicit shopId or legacy rows without shopId (single-shop device). */
export function sqliteShopRowExistsSql() {
  return `SELECT 1 AS hit
    FROM local_records
    WHERE collection_name = ?
      AND deleted = 0
      AND (
        json_extract(data_json, '$.shopId') = ?
        OR json_extract(data_json, '$.shopId') IS NULL
        OR trim(COALESCE(json_extract(data_json, '$.shopId'), '')) = ''
      )
      AND (
        COALESCE(json_extract(data_json, '$.deleted'), 0) IN (0, 'false')
      )
    LIMIT 1`;
}

/** @param {object} data parsed data_json row */
export function localRecordBelongsToShop(data, shopId) {
  if (!data || data.deleted) return false;
  const want = String(shopId || "").trim();
  if (!want) return false;
  const recordShopId = String(data.shopId || "").trim();
  return !recordShopId || recordShopId === want;
}

/** @param {{ data?: object, data_json?: string }[]} rows */
export function parsedRowsIndicateShopCache(rows, shopId) {
  for (const row of rows) {
    let data = row.data;
    if (!data && row.data_json != null) {
      try {
        data = JSON.parse(row.data_json || "{}");
      } catch {
        continue;
      }
    }
    if (localRecordBelongsToShop(data, shopId)) return true;
  }
  return false;
}