import assert from "node:assert/strict";
import test from "node:test";
import {
  localRecordBelongsToShop,
  parsedRowsIndicateShopCache,
  SHOP_CACHE_SIGNAL_COLLECTIONS,
} from "./shopLocalCachePolicy.js";

test("localRecordBelongsToShop: legacy rows without shopId count for active shop", () => {
  assert.equal(localRecordBelongsToShop({ expenseNo: "E-1" }, "s1"), true);
  assert.equal(localRecordBelongsToShop({ shopId: "s2" }, "s1"), false);
  assert.equal(localRecordBelongsToShop({ shopId: "s1", deleted: true }, "s1"), false);
});

test("parsedRowsIndicateShopCache: expenses-only still counts as hydrated", () => {
  const hit = parsedRowsIndicateShopCache(
    [{ data_json: JSON.stringify({ shopId: "s1", expenseNo: "EX-9", grandTotal: 10 }) }],
    "s1"
  );
  assert.equal(hit, true);
});

test("SHOP_CACHE_SIGNAL_COLLECTIONS includes expenses and securityCheques", () => {
  assert.ok(SHOP_CACHE_SIGNAL_COLLECTIONS.includes("expenses"));
  assert.ok(SHOP_CACHE_SIGNAL_COLLECTIONS.includes("securityCheques"));
});

test("SHOP_CACHE_SIGNAL_COLLECTIONS includes employeeDocs and securityChequeDocs", () => {
  assert.ok(SHOP_CACHE_SIGNAL_COLLECTIONS.includes("employeeDocs"));
  assert.ok(SHOP_CACHE_SIGNAL_COLLECTIONS.includes("securityChequeDocs"));
});