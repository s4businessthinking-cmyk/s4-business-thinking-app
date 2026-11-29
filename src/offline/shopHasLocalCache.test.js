import assert from "node:assert/strict";
import test from "node:test";
import initSqlJs from "sql.js";
import {
  SHOP_CACHE_SIGNAL_COLLECTIONS,
  sqliteShopRowExistsSql,
} from "./shopLocalCachePolicy.js";

async function openTestDb() {
  const SQL = await initSqlJs();
  const db = new SQL.Database();
  db.run(`
    CREATE TABLE local_records (
      id TEXT PRIMARY KEY,
      collection_name TEXT NOT NULL,
      document_id TEXT NOT NULL,
      data_json TEXT NOT NULL,
      deleted INTEGER NOT NULL DEFAULT 0,
      UNIQUE(collection_name, document_id)
    );
  `);
  return { SQL, db };
}

function insertRow(db, collectionName, documentId, data) {
  const id = `${collectionName}:${documentId}`;
  db.run(
    `INSERT INTO local_records (id, collection_name, document_id, data_json, deleted)
     VALUES (?, ?, ?, ?, 0)`,
    [id, collectionName, documentId, JSON.stringify(data)]
  );
}

function hasShopRow(db, collectionName, shopId) {
  const stmt = db.prepare(sqliteShopRowExistsSql());
  stmt.bind([collectionName, shopId]);
  const hit = stmt.step();
  stmt.free();
  return hit;
}

test("shopHasLocalCache SQL: finds shop row after many other-shop filler rows", async () => {
  const { db } = await openTestDb();
  for (let i = 0; i < 450; i++) {
    insertRow(db, "products", `p-${i}`, { shopId: "other", name: `Item ${i}` });
  }
  insertRow(db, "products", "mine", { shopId: "s1", name: "Mine" });
  assert.equal(hasShopRow(db, "products", "s1"), true);
  assert.equal(hasShopRow(db, "products", "other"), true);
});

test("shopHasLocalCache SQL: employeeDocs-only hydrates cache", async () => {
  const { db } = await openTestDb();
  insertRow(db, "employeeDocs", "doc-1", { shopId: "s1", title: "Contract" });
  assert.equal(hasShopRow(db, "employeeDocs", "s1"), true);
  assert.ok(SHOP_CACHE_SIGNAL_COLLECTIONS.includes("employeeDocs"));
});