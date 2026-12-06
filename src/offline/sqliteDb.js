import initSqlJs from "sql.js";
import { v4 as uuidv4 } from "uuid";
import {
  classifyStuckQueueRow,
  localRecordData,
  mergeDroppedQueuePayload,
  rebuiltQueuePayload,
} from "./syncQueuePolicy.js";
import { migrateLocalAuthSchema } from "../auth/schemaMigration";
import {
  SHOP_CACHE_SIGNAL_COLLECTIONS,
  sqliteShopRowExistsSql,
} from "./shopLocalCachePolicy.js";
import { wrapPersistError } from "./persistErrors.js";

const DB_NAME = "s4_business_thinking_offline_sqlite_v1";
const DB_STORE = "sqlite";
const DB_KEY = "main_db";

let SQL = null;
let db = null;
let bootPromise = null;

function getWasmPath() {
  const base = import.meta?.env?.BASE_URL || "./";
  return `${base}sql-wasm.wasm`;
}

let idbPromise = null;

function openIndexedDb() {
  if (idbPromise) return idbPromise;
  idbPromise = new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    const timer = setTimeout(() => {
      idbPromise = null;
      reject(new Error("IndexedDB open timed out"));
    }, 8000);

    request.onupgradeneeded = () => {
      const database = request.result;
      if (!database.objectStoreNames.contains(DB_STORE)) {
        database.createObjectStore(DB_STORE);
      }
    };

    request.onblocked = () => {
      clearTimeout(timer);
      idbPromise = null;
      reject(new Error("IndexedDB blocked"));
    };

    request.onsuccess = () => {
      clearTimeout(timer);
      const database = request.result;
      database.onclose = () => { idbPromise = null; };
      database.onversionchange = () => { database.close(); idbPromise = null; };
      resolve(database);
    };
    request.onerror = () => {
      clearTimeout(timer);
      idbPromise = null;
      reject(request.error);
    };
  });
  return idbPromise;
}

async function readDbBytes() {
  const database = await openIndexedDb();

  return new Promise((resolve, reject) => {
    const tx = database.transaction(DB_STORE, "readonly");
    const store = tx.objectStore(DB_STORE);
    const req = store.get(DB_KEY);

    req.onsuccess = () => resolve(req.result || null);
    req.onerror = () => reject(req.error);
  });
}

async function writeDbBytes(bytes) {
  const database = await openIndexedDb();

  return new Promise((resolve, reject) => {
    const tx = database.transaction(DB_STORE, "readwrite");
    const store = tx.objectStore(DB_STORE);
    const req = store.put(bytes, DB_KEY);

    req.onsuccess = () => resolve(true);
    req.onerror = () => reject(wrapPersistError(req.error || new Error("IndexedDB write failed")));
    tx.onabort = () => reject(wrapPersistError(tx.error || req.error || new Error("IndexedDB transaction aborted")));
  });
}

function exec(sql, params = []) {
  if (!db) throw new Error("Offline SQLite database is not ready.");

  const stmt = db.prepare(sql);
  try {
    stmt.bind(params);
    while (stmt.step()) {
      // execute all rows if any
    }
  } finally {
    stmt.free();
  }
}

function query(sql, params = []) {
  if (!db) throw new Error("Offline SQLite database is not ready.");

  const stmt = db.prepare(sql);
  const rows = [];

  try {
    stmt.bind(params);
    while (stmt.step()) {
      rows.push(stmt.getAsObject());
    }
  } finally {
    stmt.free();
  }

  return rows;
}

// db.export() serializes the whole database, so concurrent callers share one
// in-flight write plus at most one follow-up write that covers their changes.
let persistRunning = null;
let persistAgain = false;
let persistTimer = null;

async function persist() {
  if (!db) return false;
  if (persistTimer) {
    clearTimeout(persistTimer);
    persistTimer = null;
  }
  if (persistRunning) {
    persistAgain = true;
    return persistRunning;
  }
  persistRunning = (async () => {
    try {
      do {
        persistAgain = false;
        await writeDbBytes(db.export());
      } while (persistAgain);
      return true;
    } catch (error) {
      const wrapped = error?.code?.startsWith?.("PERSIST_") ? error : wrapPersistError(error);
      console.error("[S4 Offline] persist failed", wrapped.code || wrapped.message);
      throw wrapped;
    } finally {
      persistRunning = null;
    }
  })();
  return persistRunning;
}

// For re-downloadable cloud cache only; user edits must keep calling persist().
function schedulePersist(delayMs = 1500) {
  if (persistTimer) return;
  persistTimer = setTimeout(() => {
    persistTimer = null;
    persist().catch((error) => {
      console.warn("[S4 Offline] deferred persist failed", error?.code || error?.message || error);
      if (typeof window !== "undefined") {
        window.dispatchEvent(new CustomEvent("s4-persist-failed", { detail: { code: error?.code, message: error?.message } }));
      }
    });
  }, delayMs);
}

if (typeof window !== "undefined") {
  const flush = () => {
    if (persistTimer || db) persist().catch((error) => {
      console.warn("[S4 Offline] flush persist failed", error?.code || error?.message || error);
      window.dispatchEvent(new CustomEvent("s4-persist-failed", { detail: { code: error?.code, message: error?.message } }));
    });
  };
  window.addEventListener("pagehide", flush);
  window.addEventListener("beforeunload", flush);
  document.addEventListener?.("visibilitychange", () => {
    if (document.visibilityState === "hidden") flush();
  });
}

export function executeSql(sql, params = []) {
  exec(sql, params);
}

export function queryRows(sql, params = []) {
  return query(sql, params);
}

export async function persistOfflineDb() {
  const result = await persist();
  try {
    const { invalidateInvoiceRowsCache } = await import("../inventory/stockRowsCache.js");
    invalidateInvoiceRowsCache();
  } catch { /* stock cache is optional */ }
  return result;
}

/** Coalesce many small SQLite edits (e.g. session touch) into one IndexedDB write. */
export function scheduleOfflineDbPersist(delayMs = 1500) {
  schedulePersist(delayMs);
}

function initSchema() {
  db.run(`
    PRAGMA foreign_keys = ON;

    CREATE TABLE IF NOT EXISTS app_meta (
      key TEXT PRIMARY KEY,
      value TEXT,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS local_records (
      id TEXT PRIMARY KEY,
      collection_name TEXT NOT NULL,
      document_id TEXT NOT NULL,
      data_json TEXT NOT NULL,
      deleted INTEGER NOT NULL DEFAULT 0,
      dirty INTEGER NOT NULL DEFAULT 1,
      version INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE(collection_name, document_id)
    );

    CREATE TABLE IF NOT EXISTS sync_queue (
      id TEXT PRIMARY KEY,
      collection_name TEXT NOT NULL,
      document_id TEXT NOT NULL,
      operation TEXT NOT NULL,
      payload_json TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'PENDING',
      retry_count INTEGER NOT NULL DEFAULT 0,
      last_error TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS offline_sessions (
      id TEXT PRIMARY KEY,
      user_id TEXT,
      email TEXT,
      display_name TEXT,
      role TEXT,
      permissions_json TEXT,
      session_json TEXT,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_local_records_collection
      ON local_records(collection_name);

    CREATE INDEX IF NOT EXISTS idx_local_records_dirty
      ON local_records(dirty);

    CREATE INDEX IF NOT EXISTS idx_sync_queue_status
      ON sync_queue(status);

    CREATE INDEX IF NOT EXISTS idx_sync_queue_collection_doc
      ON sync_queue(collection_name, document_id);
  `);
}

const MAX_SYNC_RETRIES = 5;

export async function bootOfflineSqlite() {
  if (bootPromise) {
    try {
      return await bootPromise;
    } catch (error) {
      bootPromise = null;
      throw error;
    }
  }

  bootPromise = (async () => {
    SQL = await initSqlJs({
      locateFile: () => getWasmPath(),
    });

    const savedBytes = await readDbBytes();
    db = savedBytes ? new SQL.Database(new Uint8Array(savedBytes)) : new SQL.Database();

    initSchema();
    // Synced queue rows used to be kept with status DONE; they only bloat every export.
    db.run(`DELETE FROM sync_queue WHERE status = 'DONE'`);
    const migration = migrateLocalAuthSchema({
      executeSql: exec,
      queryRows: query,
    });

    const now = new Date().toISOString();
    db.run(
      `INSERT OR REPLACE INTO app_meta (key, value, updated_at)
       VALUES ('offline_engine_status', 'READY', ?)`,
      [now]
    );

    await persist();

    return {
      ok: true,
      engine: "SQLite",
      mode: "offline-primary-ready",
      database: DB_NAME,
      schemaVersion: migration.schemaVersion,
    };
  })().catch((error) => {
    bootPromise = null;
    throw error;
  });

  return bootPromise;
}

// skipPersist: the caller persists right after (e.g. together with its sync-queue row).
export async function saveLocalRecord(collectionName, documentId, data, options = {}) {
  await bootOfflineSqlite();

  const now = new Date().toISOString();
  const id = `${collectionName}:${documentId}`;
  const dataJson = JSON.stringify(data || {});

  db.run(
    `INSERT INTO local_records
      (id, collection_name, document_id, data_json, deleted, dirty, version, created_at, updated_at)
     VALUES (?, ?, ?, ?, 0, 1, 1, ?, ?)
     ON CONFLICT(collection_name, document_id)
     DO UPDATE SET
      data_json = excluded.data_json,
      deleted = 0,
      dirty = 1,
      version = local_records.version + 1,
      updated_at = excluded.updated_at`,
    [id, collectionName, documentId, dataJson, now, now]
  );

  if (!options.skipPersist) await persist();

  return { ok: true, id, collectionName, documentId };
}

export async function cacheCloudRecord(collectionName, documentId, data, options = {}) {
  await bootOfflineSqlite();

  const now = new Date().toISOString();
  const id = `${collectionName}:${documentId}`;

  const existing = query(
    `SELECT dirty, deleted, data_json
     FROM local_records
     WHERE collection_name = ? AND document_id = ?`,
    [collectionName, documentId]
  );

  if (Number(existing?.[0]?.dirty || 0) === 1) {
    return {
      ok: true,
      skipped: true,
      reason: "LOCAL_DIRTY_NOT_OVERWRITTEN",
      collectionName,
      documentId,
    };
  }

  if (existing?.[0] && Number(existing[0].deleted || 0) === 0) {
    try {
      const { _cloud_cached_at: _ignored, ...stored } = JSON.parse(existing[0].data_json || "{}");
      if (JSON.stringify(stored) === JSON.stringify({ ...(data || {}), id: documentId })) {
        return { ok: true, skipped: true, reason: "UNCHANGED", collectionName, documentId };
      }
    } catch {
      // unreadable cache row: overwrite below
    }
  }

  const dataJson = JSON.stringify({
    ...(data || {}),
    id: documentId,
    _cloud_cached_at: now,
  });

  db.run(
    `INSERT INTO local_records
      (id, collection_name, document_id, data_json, deleted, dirty, version, created_at, updated_at)
     VALUES (?, ?, ?, ?, 0, 0, 1, ?, ?)
     ON CONFLICT(collection_name, document_id)
     DO UPDATE SET
      data_json = excluded.data_json,
      deleted = 0,
      dirty = 0,
      version = local_records.version + 1,
      updated_at = excluded.updated_at`,
    [id, collectionName, documentId, dataJson, now, now]
  );

  if (!options.skipPersist) await persist();

  return { ok: true, collectionName, documentId };
}

export async function cacheCloudRecords(collectionName, records = []) {
  await bootOfflineSqlite();

  let cached = 0;
  let skipped = 0;

  for (const record of records) {
    const documentId = record?.id || record?.docId || record?.uid;

    if (!documentId) {
      skipped += 1;
      continue;
    }

    const result = await cacheCloudRecord(collectionName, documentId, record, { skipPersist: true });

    if (result?.skipped) skipped += 1;
    else cached += 1;
  }

  if (cached > 0) schedulePersist();

  return { ok: true, collectionName, cached, skipped };
}

export async function deleteLocalRecord(collectionName, documentId, options = {}) {
  await bootOfflineSqlite();

  const now = new Date().toISOString();
  const id = `${collectionName}:${documentId}`;

  db.run(
    `UPDATE local_records
     SET deleted = 1, dirty = 1, updated_at = ?
     WHERE collection_name = ? AND document_id = ?`,
    [now, collectionName, documentId]
  );

  if (!options.skipPersist) await persist();

  return { ok: true, id, collectionName, documentId };
}

export async function clearLocalCollection(collectionName) {
  await bootOfflineSqlite();

  const now = new Date().toISOString();

  db.run(`DELETE FROM local_records WHERE collection_name = ?`, [collectionName]);
  db.run(`DELETE FROM sync_queue WHERE collection_name = ?`, [collectionName]);

  db.run(
    `INSERT OR REPLACE INTO app_meta (key, value, updated_at)
     VALUES (?, ?, ?)`,
    [`collection_cleared:${collectionName}`, now, now]
  );

  await persist();

  return { ok: true, collectionName, clearedAt: now };
}

export async function clearLocalCollectionForShop(collectionName, shopId) {
  await bootOfflineSqlite();
  if (!collectionName || !shopId) throw new Error("Collection name and shopId are required.");

  const now = new Date().toISOString();
  const localRows = query(
    `SELECT document_id, data_json FROM local_records WHERE collection_name = ?`,
    [collectionName]
  );
  const documentIds = new Set(
    localRows
      .filter((row) => {
        try { return JSON.parse(row.data_json || "{}").shopId === shopId; }
        catch { return false; }
      })
      .map((row) => row.document_id)
  );
  const queueRows = query(
    `SELECT id, document_id, payload_json FROM sync_queue WHERE collection_name = ?`,
    [collectionName]
  );
  const queueIds = queueRows
    .filter((row) => {
      if (documentIds.has(row.document_id)) return true;
      try { return JSON.parse(row.payload_json || "{}").data?.shopId === shopId; }
      catch { return false; }
    })
    .map((row) => row.id);

  db.run("BEGIN");
  try {
    documentIds.forEach((documentId) => {
      db.run(
        `DELETE FROM local_records WHERE collection_name = ? AND document_id = ?`,
        [collectionName, documentId]
      );
    });
    queueIds.forEach((queueId) => db.run(`DELETE FROM sync_queue WHERE id = ?`, [queueId]));
    db.run(
      `INSERT OR REPLACE INTO app_meta (key, value, updated_at) VALUES (?, ?, ?)`,
      [`collection_cleared:${collectionName}:${shopId}`, now, now]
    );
    db.run("COMMIT");
  } catch (error) {
    db.run("ROLLBACK");
    throw error;
  }

  await persist();
  return {
    ok:true,
    collectionName,
    shopId,
    clearedRecords:documentIds.size,
    clearedQueueItems:queueIds.length,
    clearedAt:now,
  };
}

// Queue items written for a shop this account no longer belongs to can never
// be accepted by the server, so they are dropped instead of retried forever.
export async function dropSyncQueueForShop(shopId) {
  await bootOfflineSqlite();
  if (!shopId) return 0;
  const shopOf = (json) => {
    try { return JSON.parse(json || "{}").shopId; }
    catch { return undefined; }
  };
  const ids = query(
    `SELECT q.id, q.payload_json, r.data_json
       FROM sync_queue q
       LEFT JOIN local_records r ON r.collection_name = q.collection_name AND r.document_id = q.document_id`
  )
    .filter((row) => {
      let payloadShop;
      try { payloadShop = JSON.parse(row.payload_json || "{}").data?.shopId; }
      catch { payloadShop = undefined; }
      return (payloadShop ?? shopOf(row.data_json)) === shopId;
    })
    .map((row) => row.id);
  if (!ids.length) return 0;
  db.run("BEGIN");
  try {
    ids.forEach((id) => db.run(`DELETE FROM sync_queue WHERE id = ?`, [id]));
    db.run("COMMIT");
  } catch (error) {
    db.run("ROLLBACK");
    throw error;
  }
  await persist();
  return ids.length;
}

export async function purgeLocalRecord(collectionName, documentId) {
  await bootOfflineSqlite();

  db.run(
    `DELETE FROM local_records
     WHERE collection_name = ? AND document_id = ?`,
    [collectionName, documentId]
  );

  db.run(
    `DELETE FROM sync_queue
     WHERE collection_name = ? AND document_id = ?`,
    [collectionName, documentId]
  );

  await persist();

  return { ok: true, collectionName, documentId };
}

export async function getLocalRecord(collectionName, documentId) {
  await bootOfflineSqlite();

  const rows = query(
    `SELECT *
     FROM local_records
     WHERE collection_name = ? AND document_id = ? AND deleted = 0`,
    [collectionName, documentId]
  );
  if (!rows.length) return null;
  return { ...rows[0], data: JSON.parse(rows[0].data_json || "{}") };
}

// Unsynced local state (including local tombstones) that must win over cloud snapshots.
export async function getDirtyLocalRecords(collectionName) {
  await bootOfflineSqlite();

  return query(
    `SELECT document_id, data_json, deleted
     FROM local_records
     WHERE collection_name = ? AND dirty = 1`,
    [collectionName]
  ).map((row) => ({
    documentId: row.document_id,
    deleted: Number(row.deleted || 0) === 1,
    data: JSON.parse(row.data_json || "{}"),
  }));
}

// Drops cached copies of documents that no longer exist in the cloud; unsynced rows are kept.
export async function purgeCleanLocalRecords(collectionName, documentIds = []) {
  await bootOfflineSqlite();

  let purged = 0;
  for (const documentId of documentIds) {
    db.run(
      `DELETE FROM local_records
       WHERE collection_name = ? AND document_id = ? AND dirty = 0`,
      [collectionName, documentId]
    );
    purged += db.getRowsModified();
  }

  if (purged > 0) schedulePersist();

  return { ok: true, collectionName, purged };
}

export async function getLocalRecords(collectionName) {
  await bootOfflineSqlite();

  const rows = query(
    `SELECT *
     FROM local_records
     WHERE collection_name = ? AND deleted = 0
     ORDER BY updated_at DESC`,
    [collectionName]
  );

  return rows.map((row) => ({
    ...row,
    data: JSON.parse(row.data_json || "{}"),
  }));
}

/** Distinct collection names still held in local SQLite (for full offline backup). */
export async function listLocalCollectionNames() {
  await bootOfflineSqlite();
  const rows = query(
    `SELECT DISTINCT collection_name AS name
     FROM local_records
     WHERE deleted = 0
     ORDER BY collection_name`
  );
  return rows.map((row) => String(row.name || "")).filter(Boolean);
}

function localCollectionHasShopRow(collectionName, shopId) {
  return query(sqliteShopRowExistsSql(), [collectionName, shopId]).length > 0;
}

/** True when this device already holds offline rows for the shop (not only products). */
export async function shopHasLocalCache(shopId) {
  if (!shopId) return false;
  await bootOfflineSqlite();

  const shopRow = query(
    `SELECT 1 AS hit
     FROM local_records
     WHERE collection_name = 'shops' AND document_id = ? AND deleted = 0
     LIMIT 1`,
    [shopId]
  );
  if (shopRow.length) return true;

  const checked = new Set(SHOP_CACHE_SIGNAL_COLLECTIONS);
  for (const collectionName of SHOP_CACHE_SIGNAL_COLLECTIONS) {
    if (localCollectionHasShopRow(collectionName, shopId)) return true;
  }

  const extras = await listLocalCollectionNames();
  for (const collectionName of extras) {
    if (collectionName === "shops" || checked.has(collectionName)) continue;
    if (localCollectionHasShopRow(collectionName, shopId)) return true;
  }
  return false;
}

export async function enqueueSync(collectionName, documentId, operation, payload, options = {}) {
  await bootOfflineSqlite();

  const now = new Date().toISOString();
  const id = uuidv4();

  db.run(
    `INSERT INTO sync_queue
      (id, collection_name, document_id, operation, payload_json, status, retry_count, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, 'PENDING', 0, ?, ?)`,
    [
      id,
      collectionName,
      documentId,
      operation,
      JSON.stringify(payload || {}),
      now,
      now,
    ]
  );

  if (!options.skipPersist) await persist();

  if (typeof window !== "undefined") window.dispatchEvent(new Event(SYNC_QUEUED_EVENT));

  return { ok: true, queueId: id };
}

export const SYNC_QUEUED_EVENT = "s4-sync-queued";

export async function getPendingSyncQueue() {
  await bootOfflineSqlite();

  // Deliberately NOT capped by retry_count: a queue item that fails
  // MAX_SYNC_RETRIES times used to fall out of this query forever (and out of
  // getOfflineStatus()'s pendingSync count), so it silently stopped being
  // retried with no visible sign anything was wrong — the record stayed
  // "dirty" locally but nothing ever tried uploading it again. Every
  // non-DONE item is retried on every sync pass; retry_count/last_error are
  // kept for diagnostics only, not as a cutoff.
  const rows = query(
    `SELECT *
     FROM sync_queue
     WHERE status = 'PENDING' OR status = 'FAILED'
     ORDER BY created_at ASC`
  );

  return rows.map((row) => {
    let payload = {};
    try {
      payload = JSON.parse(row.payload_json || "{}");
    } catch {
      payload = {};
    }

    return {
      ...row,
      payload,
    };
  });
}

export async function markSyncDone(queueId, options = {}) {
  await bootOfflineSqlite();

  const now = new Date().toISOString();

  const rows = query(
    `SELECT collection_name, document_id
     FROM sync_queue
     WHERE id = ?`,
    [queueId]
  );

  db.run(`DELETE FROM sync_queue WHERE id = ?`, [queueId]);

  const item = rows?.[0];

  if (item?.collection_name && item?.document_id) {
    // A newer edit still queued for the same record keeps it dirty.
    db.run(
      `UPDATE local_records
       SET dirty = 0, updated_at = ?
       WHERE collection_name = ? AND document_id = ?
         AND NOT EXISTS (SELECT 1 FROM sync_queue WHERE collection_name = ? AND document_id = ?)`,
      [now, item.collection_name, item.document_id, item.collection_name, item.document_id]
    );
  }

  // A full sql.js export+IndexedDB write on every single row is fine for a
  // one-off user edit, but ruinous for a bulk sync pass over thousands of
  // queued items (that's an O(n) full-database re-serialize). Bulk callers
  // pass skipPersist and persist once after the whole chunk instead.
  if (!options.skipPersist) await persist();

  return { ok: true };
}

export async function markSyncFailed(queueId, errorMessage, options = {}) {
  await bootOfflineSqlite();

  const now = new Date().toISOString();

  db.run(
    `UPDATE sync_queue
     SET status = 'FAILED',
         retry_count = retry_count + 1,
         last_error = ?,
         updated_at = ?
     WHERE id = ?`,
    [String(errorMessage || "Unknown sync error"), now, queueId]
  );

  if (!options.skipPersist) await persist();

  return { ok: true };
}

export async function getOfflineStatus() {
  await bootOfflineSqlite();

  // Same as getPendingSyncQueue(): no retry_count cutoff, so a persistently
  // failing item keeps counting as pending instead of quietly vanishing.
  const pending = query(
    `SELECT COUNT(*) AS count
     FROM sync_queue
     WHERE status = 'PENDING' OR status = 'FAILED'`
  );

  const failing = query(
    `SELECT COUNT(*) AS count
     FROM sync_queue
     WHERE status = 'FAILED' AND retry_count >= ?`,
    [MAX_SYNC_RETRIES]
  );

  const local = query(
    `SELECT COUNT(*) AS count
     FROM local_records
     WHERE deleted = 0`
  );

  return {
    ok: true,
    engine: "SQLite",
    pendingSync: Number(pending?.[0]?.count || 0),
    // Diagnostic only: how many of the pending items have already failed
    // MAX_SYNC_RETRIES+ times (still retried, but worth a closer look if
    // this stays non-zero — e.g. a bad field value Firestore keeps rejecting).
    failingSync: Number(failing?.[0]?.count || 0),
    localRecords: Number(local?.[0]?.count || 0),
    online: navigator.onLine,
  };
}

/**
 * Diagnostic for the "repeatedly failing" bucket: groups permanently-retrying
 * queue items by their actual last_error + collection, so the real failure
 * reason (permission-denied / invalid-argument / resource-exhausted /
 * deadline-exceeded / etc.) is visible instead of a single opaque count.
 */
/** Keep the newest queue row per document; drop older duplicates (reconcile used to stack thousands). */
export async function dedupePendingSyncQueue() {
  await bootOfflineSqlite();

  // created_at is a full ISO string, so it sorts to the millisecond; datetime() would cut it to whole
  // seconds and let two edits in the same second come back in either order.
  const rows = query(
    `SELECT id, collection_name, document_id, operation, payload_json, created_at
     FROM sync_queue
     WHERE status IN ('PENDING', 'FAILED')
     ORDER BY created_at DESC, rowid DESC`
  );

  const keep = new Map();
  let removed = 0;
  for (const row of rows) {
    const key = `${row.collection_name}/${row.document_id}`;
    const kept = keep.get(key);
    if (kept) {
      const merged = mergeDroppedQueuePayload(kept, row);
      if (merged) {
        kept.payload_json = merged;
        db.run(`UPDATE sync_queue SET payload_json = ? WHERE id = ?`, [merged, kept.id]);
      }
      db.run(`DELETE FROM sync_queue WHERE id = ?`, [row.id]);
      removed += 1;
    } else {
      keep.set(key, row);
    }
  }

  if (removed) await persist();
  return { removed };
}

export async function getFailingSyncGroups(limit = 20) {
  await bootOfflineSqlite();

  const rows = query(
    `SELECT last_error, collection_name, COUNT(*) AS count,
            MIN(document_id) AS sample_document_id,
            MAX(retry_count) AS max_retry_count
     FROM sync_queue
     WHERE status = 'FAILED' AND retry_count >= ?
     GROUP BY last_error, collection_name
     ORDER BY count DESC
     LIMIT ?`,
    [MAX_SYNC_RETRIES, limit]
  );

  return rows.map((row) => ({
    lastError: row.last_error || "Unknown error",
    collectionName: row.collection_name,
    count: Number(row.count || 0),
    sampleDocumentId: row.sample_document_id,
    maxRetryCount: Number(row.max_retry_count || 0),
  }));
}

const QUEUE_WITH_LOCAL_SQL = `
  SELECT q.id, q.collection_name, q.document_id, q.operation, q.payload_json, q.status,
         q.retry_count, q.last_error, q.created_at, q.updated_at,
         l.data_json AS local_data_json, l.deleted AS local_deleted, l.dirty AS local_dirty
  FROM sync_queue q
  LEFT JOIN local_records l
    ON l.collection_name = q.collection_name AND l.document_id = q.document_id
  WHERE q.status IN ('PENDING', 'FAILED')
  ORDER BY q.collection_name, q.created_at`;

const localRowOf = (row) =>
  row.local_data_json == null ? null : { data_json: row.local_data_json, deleted: row.local_deleted };

/** Read-only snapshot of every waiting upload beside its local record (support / repair review). */
export async function exportSyncQueueRows() {
  await bootOfflineSqlite();

  return query(QUEUE_WITH_LOCAL_SQL).map((row) => {
    const payload = (() => {
      try { return JSON.parse(row.payload_json || "{}"); } catch { return {}; }
    })();
    const local = localRecordData(localRowOf(row));
    return {
      queueId: row.id,
      collectionName: row.collection_name,
      documentId: row.document_id,
      operation: row.operation,
      status: row.status,
      retryCount: Number(row.retry_count || 0),
      lastError: row.last_error || "",
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      payloadShopId: payload?.data?.shopId ?? null,
      localShopId: local ? local.shopId ?? null : null,
      localCreatedBy: local ? local.createdBy ?? local.byUid ?? null : null,
      localStatus: local ? local.status ?? null : null,
      localDeleted: row.local_deleted == null ? null : Number(row.local_deleted),
      localDirty: row.local_dirty == null ? null : Number(row.local_dirty),
      // Kept verbatim so a repair can be put back row by row.
      payloadJson: row.payload_json,
    };
  });
}

/**
 * Rebuilds "create ..., shopId none" uploads from the full local record (see classifyStuckQueueRow).
 * Only the payload and status of a "repair" row change; no row is ever deleted. dryRun reports only.
 */
export async function repairShopIdlessQueueRows(shopId, uid, { dryRun = true, lockDate = "", sampleLimit = 5 } = {}) {
  await bootOfflineSqlite();

  const counts = {};
  const samples = {};
  let repaired = 0;
  const now = new Date().toISOString();

  for (const row of query(QUEUE_WITH_LOCAL_SQL)) {
    const localRow = localRowOf(row);
    const verdict = classifyStuckQueueRow(row, localRow, { shopId, uid, lockDate });
    counts[verdict] = (counts[verdict] || 0) + 1;
    if (!samples[verdict]) samples[verdict] = [];
    if (samples[verdict].length < sampleLimit) samples[verdict].push(`${row.collection_name}/${row.document_id}`);

    if (dryRun || verdict !== "repair") continue;
    db.run(
      `UPDATE sync_queue SET payload_json = ?, status = 'PENDING', updated_at = ? WHERE id = ?`,
      [rebuiltQueuePayload(row.collection_name, row.document_id, localRecordData(localRow), shopId), now, row.id]
    );
    repaired += 1;
  }

  if (repaired) await persist();
  return { ok: true, dryRun, counts, samples, repaired };
}

/**
 * Bulk version of saveLocalRecord()+enqueueSync() for backfill/reconcile
 * passes that touch thousands of records at once. Doing that through the
 * normal per-record offlineUpsert() path persists (a full sql.js
 * export + IndexedDB write of the WHOLE local database) twice per record —
 * for a multi-thousand-record backfill that's tens of thousands of full-DB
 * serializations. This does all the row writes in one open transaction-like
 * pass and persists once at the end.
 */
export async function bulkEnqueueUpsert(collectionName, records = [], options = {}) {
  await bootOfflineSqlite();

  const now = new Date().toISOString();
  let queued = 0;

  for (const record of records) {
    const documentId = record?.documentId;
    if (!documentId) continue;

    const data = { ...(record.data || {}), id: documentId, _offline_updated_at: now };
    const localId = `${collectionName}:${documentId}`;
    const dataJson = JSON.stringify(data);

    db.run(
      `INSERT INTO local_records
        (id, collection_name, document_id, data_json, deleted, dirty, version, created_at, updated_at)
       VALUES (?, ?, ?, ?, 0, 1, 1, ?, ?)
       ON CONFLICT(collection_name, document_id)
       DO UPDATE SET
        data_json = excluded.data_json,
        deleted = 0,
        dirty = 1,
        version = local_records.version + 1,
        updated_at = excluded.updated_at`,
      [localId, collectionName, documentId, dataJson, now, now]
    );

    db.run(
      `DELETE FROM sync_queue
       WHERE collection_name = ? AND document_id = ? AND status IN ('PENDING', 'FAILED')`,
      [collectionName, documentId]
    );

    const queueId = uuidv4();
    db.run(
      `INSERT INTO sync_queue
        (id, collection_name, document_id, operation, payload_json, status, retry_count, created_at, updated_at)
       VALUES (?, ?, ?, 'UPSERT', ?, 'PENDING', 0, ?, ?)`,
      [
        queueId,
        collectionName,
        documentId,
        JSON.stringify({ collectionName, documentId, data }),
        now,
        now,
      ]
    );

    queued += 1;
  }

  if (queued > 0) {
    if (!options.skipPersist) await persist();
    if (typeof window !== "undefined") window.dispatchEvent(new Event(SYNC_QUEUED_EVENT));
  }

  return { ok: true, collectionName, queued };
}