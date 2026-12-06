import { doc, setDoc, deleteDoc, getDoc, writeBatch, serverTimestamp } from "../backend/firestore";
import { auth, db } from "../firebase-config";
import {
  getPendingSyncQueue,
  markSyncDone,
  markSyncFailed,
  getOfflineStatus,
  persistOfflineDb,
  dedupePendingSyncQueue,
  SYNC_QUEUED_EVENT,
} from "./sqliteDb";
import {
  getProductCatalogMaintenance,
  stampProductCatalogEpoch,
} from "./productCatalogSync.js";
import { isCloudAccessAllowedSync } from "./cloudAccessPolicy.js";
import { isStoredAppendOnlyDenial, queueItemBelongsToActiveShop } from "./syncQueuePolicy.js";

const QUEUED_SYNC_DEBOUNCE_MS = 150;

let syncRunning = false;
let syncRequestedWhileRunning = false;
const pausedCollections = new Set();
const catalogMaintenanceCache = new Map();

// Firestore hard-caps a batch at 500 writes; stay well under it.
const BATCH_SIZE = 400;
// Pacing between successive batch commits so a large backlog (e.g. a
// multi-thousand-record backfill) doesn't ramp up write rate to a single
// collection too fast. Doubles (capped) after a batch that fails for a
// retryable reason, resets after a clean batch.
const BASE_BATCH_DELAY_MS = 300;
const PRIORITY_COLLECTIONS = ["orders"];
const MAX_BATCH_DELAY_MS = 5000;
const MAX_QUEUE_ITEMS_PER_PASS = 1200;
const FAILED_RETRY_BASE_MS = 60_000;
const FAILED_RETRY_MAX_MS = 30 * 60 * 1000;
const SYNC_AUTH_BACKOFF_MS = 120_000;
const SYNC_MASS_FAILURE_BACKOFF_MS = 5 * 60 * 1000;

let syncBackoffUntil = 0;
const RETRYABLE_ERROR_HINTS = [
  "unavailable",
  "resource-exhausted",
  "deadline-exceeded",
  "network",
  "fetch",
  "aborted",
  "internal",
];

// Firestore document id rules: no "/", not exactly "." or "..", must not
// match __*__ (reserved), and at most 1500 bytes. A legacy record whose id
// violates one of these will otherwise throw a low-level SDK error deep
// inside doc() that's hard to tell apart from a transient network failure —
// this gives it its own clear, specific, greppable reason instead.
function invalidDocumentIdReason(documentId) {
  const value = String(documentId || "");
  if (!value) return "DOCUMENT_ID_MISSING";
  if (value.includes("/")) return `INVALID_DOCUMENT_ID: "${value}" contains "/"`;
  if (value === "." || value === "..") return `INVALID_DOCUMENT_ID: "${value}" is a reserved name`;
  if (/^__.*__$/.test(value)) return `INVALID_DOCUMENT_ID: "${value}" matches the reserved __*__ pattern`;
  if (new TextEncoder().encode(value).length > 1500) {
    return `INVALID_DOCUMENT_ID: "${value.slice(0, 40)}..." exceeds the 1500-byte limit`;
  }
  return null;
}

function isOnline() {
  return typeof navigator !== "undefined" ? navigator.onLine : false;
}

function isRetryableError(error) {
  const text = String(error?.code || error?.message || error || "").toLowerCase();
  return RETRYABLE_ERROR_HINTS.some((hint) => text.includes(hint));
}

function isPermissionDeniedMessage(message) {
  const text = String(message || "").toLowerCase();
  return text.includes("insufficient permissions") || text.includes("permission-denied");
}

function shouldRetryQueueItem(item) {
  const status = String(item.status || "").toUpperCase();
  if (status !== "FAILED") return true;

  const retries = Number(item.retry_count || 0);
  if (retries < 4) return true;

  const updatedMs = Date.parse(item.updated_at || item.created_at || "") || 0;
  if (!updatedMs) return true;

  const exponent = Math.min(Math.max(0, retries - 4), 10);
  const backoff = Math.min(FAILED_RETRY_BASE_MS * 2 ** exponent, FAILED_RETRY_MAX_MS);
  return Date.now() >= updatedMs + backoff;
}

function cleanForFirestore(value) {
  if (value === undefined) return null;
  if (value === null) return null;

  if (Array.isArray(value)) {
    return value.map((item) => cleanForFirestore(item));
  }

  if (typeof value === "object") {
    const cleaned = {};
    for (const [key, val] of Object.entries(value)) {
      cleaned[key] = cleanForFirestore(val);
    }
    return cleaned;
  }

  return value;
}

function getFirebaseDocRef(collectionName, documentId) {
  if (!db) {
    throw new Error("Firebase Firestore is not ready.");
  }

  if (!collectionName || !documentId) {
    throw new Error("Missing collectionName or documentId for sync.");
  }

  const invalidReason = invalidDocumentIdReason(documentId);
  if (invalidReason) {
    throw new Error(invalidReason);
  }

  return doc(db, collectionName, documentId);
}

function chunkList(list, size) {
  const chunks = [];
  for (let i = 0; i < list.length; i += size) {
    chunks.push(list.slice(i, i + size));
  }
  return chunks;
}

function groupQueueByCollection(queue) {
  const groups = new Map();
  for (const item of queue) {
    const collectionName = item.payload?.collectionName || item.collection_name;
    if (!groups.has(collectionName)) groups.set(collectionName, []);
    groups.get(collectionName).push(item);
  }
  return groups;
}

async function resolveActiveShopId() {
  const uid = auth?.currentUser?.uid;
  if (!uid || !db) return "";
  try {
    const snap = await getDoc(doc(db, "users", uid));
    if (snap.exists()) return String(snap.data()?.shopId || "");
  } catch {
    return "";
  }
  return "";
}

/** Drops stale queue rows for another shop/user that can never succeed (blocks the whole sync pass). */
async function pruneOrphanGlobalSyncQueue() {
  const uid = auth?.currentUser?.uid;
  if (!uid || !db) return { pruned: 0 };

  const activeShopId = await resolveActiveShopId();
  if (!activeShopId) return { pruned: 0 };

  const queue = await getPendingSyncQueue();
  let pruned = 0;
  for (const item of queue) {
    const collectionName = item.payload?.collectionName || item.collection_name;
    const documentId = String(item.payload?.documentId || item.document_id || "");
    const operation = String(item.operation || "").toUpperCase();
    const rowShopId = String(item.payload?.data?.shopId || "");

    let drop = false;
    if (collectionName === "shops" && documentId && documentId !== activeShopId) {
      drop = true;
    }
    if (collectionName === "users" && operation === "CREATE" && documentId && documentId !== uid) {
      if (!rowShopId || rowShopId !== activeShopId) drop = true;
    }
    // Rows tagged for another (often legacy, pre-migration) shop id that the
    // server already refused: the server only accepts writes for the
    // signed-in user's own shop, so these can never succeed and only starve
    // the real backlog. The local record itself is left untouched.
    if (rowShopId && rowShopId !== activeShopId && isPermissionDeniedMessage(item.last_error)) {
      drop = true;
    }
    // An audit log the server refused to *update* is already stored there (logs are never changed).
    if (isStoredAppendOnlyDenial(collectionName, item.last_error, activeShopId)) {
      drop = true;
    }

    if (drop) {
      await markSyncDone(item.id, { skipPersist: true });
      pruned += 1;
    }
  }

  if (pruned) await persistOfflineDb();
  return { pruned };
}

function buildFirestorePayload(collectionName, documentId, data) {
  const cleaned = cleanForFirestore(data || {});
  return {
    ...cleaned,
    id: documentId,
    _cloud_collection: collectionName,
    _cloud_document_id: documentId,
    _cloud_synced_at: serverTimestamp(),
    _cloud_sync_status: "SYNCED",
  };
}

async function maintenanceForProductRow(data) {
  const shopId = String(data?.shopId || "");
  if (!shopId) return { active: false, catalogEpoch: 0, blocked: false };
  if (!catalogMaintenanceCache.has(shopId)) {
    catalogMaintenanceCache.set(shopId, await getProductCatalogMaintenance(shopId));
  }
  return catalogMaintenanceCache.get(shopId);
}

async function prepareSyncPayload(collectionName, data) {
  if (collectionName !== "products") return data || {};
  const maintenance = await maintenanceForProductRow(data);
  if (maintenance.blocked) {
    const error = new Error("PRODUCT_CATALOG_MAINTENANCE_ACTIVE");
    error.code = "PRODUCT_CATALOG_MAINTENANCE_ACTIVE";
    throw error;
  }
  return stampProductCatalogEpoch(data, maintenance);
}

// Per-item fallback path — used directly for small ad-hoc syncs, and as the
// batch-failure fallback so one bad document doesn't take an entire batch of
// otherwise-fine documents down with it.
async function syncOneQueueItem(item) {
  const operation = String(item.operation || "").toUpperCase();
  const payload = item.payload || {};
  const collectionName = payload.collectionName || item.collection_name;
  const documentId = payload.documentId || item.document_id;

  if (pausedCollections.has(collectionName)) {
    return { ok: true, skipped: true, reason: "COLLECTION_SYNC_PAUSED", collectionName, documentId };
  }

  const ref = getFirebaseDocRef(collectionName, documentId);

  if (operation === "DELETE") {
    await deleteDoc(ref);
    return { ok: true, operation, collectionName, documentId };
  }

  const prepared = await prepareSyncPayload(collectionName, payload.data);
  await setDoc(ref, buildFirestorePayload(collectionName, documentId, prepared), { merge: true });

  return { ok: true, operation, collectionName, documentId };
}

/**
 * Blanket per-collection re-upload of local rows (dirty or not), batched via
 * writeBatch. If a batch commit fails, falls back to committing each row in
 * that batch individually so a single malformed document's real error is
 * attributed to IT, not to every other row that would otherwise have gone
 * through fine. Paces itself between batches (with backoff after a
 * retryable-looking failure) instead of firing every batch back-to-back.
 */
export async function uploadLocalRecordsBatch(collectionName, records = []) {
  if (!db) {
    throw new Error("Firebase Firestore is not ready.");
  }

  if (pausedCollections.has(collectionName)) {
    return {
      uploaded: 0,
      failed: 0,
      skipped: true,
      reason: "COLLECTION_SYNC_PAUSED",
      collectionName,
      errors: [],
    };
  }

  let uploaded = 0;
  let failed = 0;
  const errors = [];
  let delayMs = BASE_BATCH_DELAY_MS;
  const chunks = chunkList(records, BATCH_SIZE);

  for (let i = 0; i < chunks.length; i += 1) {
    const rows = chunks[i]
      .map((row) => ({ row, documentId: row.document_id || row.data?.id }))
      .filter(({ documentId }) => {
        if (!documentId) failed += 1;
        return Boolean(documentId);
      });

    const buildRowPayload = async ({ row, documentId }) => {
      const raw = { ...(row.data || {}), id: documentId };
      delete raw._cloud_cached_at;
      const prepared = await prepareSyncPayload(collectionName, raw);
      return buildFirestorePayload(collectionName, documentId, prepared);
    };

    try {
      const batch = writeBatch(db);
      for (const entry of rows) {
        const payload = await buildRowPayload(entry);
        batch.set(getFirebaseDocRef(collectionName, entry.documentId), payload, { merge: true });
      }
      await batch.commit();
      uploaded += rows.length;
      delayMs = BASE_BATCH_DELAY_MS;
    } catch (error) {
      if (isRetryableError(error)) delayMs = Math.min(delayMs * 2, MAX_BATCH_DELAY_MS);

      for (const entry of rows) {
        try {
          const payload = await buildRowPayload(entry);
          await setDoc(getFirebaseDocRef(collectionName, entry.documentId), payload, { merge: true });
          uploaded += 1;
        } catch (itemError) {
          failed += 1;
          errors.push(itemError?.message || String(itemError));
        }
      }
    }

    if (i < chunks.length - 1) {
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }

  return { uploaded, failed, errors };
}

/**
 * Processes the whole sync_queue, grouped by collection and committed in
 * writeBatch chunks instead of one setDoc() per row. Thousands of queued
 * rows used to mean thousands of sequential round trips (and thousands of
 * full local-database re-serializations via markSyncDone/markSyncFailed) —
 * at that volume this was almost certainly hitting Firestore's write-rate
 * ramp-up limits and/or just taking long enough to look "stuck". A batch
 * that fails outright falls back to per-item processing so the real error
 * lands on the specific bad document instead of the whole chunk.
 */
export async function syncPendingQueueToFirebase() {
  if (Date.now() < syncBackoffUntil) {
    return { ok: false, skipped: true, reason: "SYNC_BACKOFF" };
  }
  if (!isCloudAccessAllowedSync()) {
    return { ok: false, skipped: true, reason: "CLOUD_NOT_LICENSED" };
  }
  if (!auth?.currentUser?.uid) {
    syncBackoffUntil = Date.now() + SYNC_AUTH_BACKOFF_MS;
    return { ok: false, skipped: true, reason: "FIREBASE_AUTH_REQUIRED" };
  }
  if (syncRunning) {
    syncRequestedWhileRunning = true;
    return {
      ok: false,
      skipped: true,
      reason: "Sync already running",
    };
  }

  if (!isOnline()) {
    return {
      ok: false,
      skipped: true,
      reason: "Offline",
    };
  }

  syncRunning = true;

  const result = {
    ok: true,
    startedAt: new Date().toISOString(),
    total: 0,
    done: 0,
    failed: 0,
    errors: [],
    prunedOrphans: 0,
    heldOtherShop: 0,
  };

  try {
    catalogMaintenanceCache.clear();

    const pruneResult = await pruneOrphanGlobalSyncQueue();
    result.prunedOrphans = pruneResult.pruned || 0;

    const dedupeResult = await dedupePendingSyncQueue();
    result.dedupedQueue = dedupeResult.removed || 0;

    const activeShopId = await resolveActiveShopId();
    const queue = await getPendingSyncQueue();
    result.total = queue.length;

    // Salesman orders first, then fresh writes; items that already failed go last so a stuck
    // backlog never delays a new order reaching the shop.
    const rank = (item) => {
      const collectionName = item.payload?.collectionName || item.collection_name;
      if (PRIORITY_COLLECTIONS.includes(collectionName)) return 0;
      return String(item.status || "").toUpperCase() === "FAILED" ? 2 : 1;
    };
    const forActiveShop = [];
    for (const item of queue) {
      if (!queueItemBelongsToActiveShop(item, activeShopId)) {
        result.heldOtherShop += 1;
        continue;
      }
      forActiveShop.push(item);
    }
    const runnable = forActiveShop
      .filter((item) => !pausedCollections.has(item.payload?.collectionName || item.collection_name))
      .filter((item) => shouldRetryQueueItem(item))
      .map((item, index) => ({ item, index, r: rank(item) }))
      .sort((a, b) => a.r - b.r || a.index - b.index)
      .map(({ item }) => item)
      .slice(0, MAX_QUEUE_ITEMS_PER_PASS);

    const batches = [];
    for (const [collectionName, items] of groupQueueByCollection(runnable)) {
      for (const part of chunkList(items, BATCH_SIZE)) {
        batches.push({ collectionName, items: part });
      }
    }

    let delayMs = BASE_BATCH_DELAY_MS;

    for (let b = 0; b < batches.length; b += 1) {
      const { collectionName, items } = batches[b];

      try {
        const batch = writeBatch(db);
        for (const item of items) {
          const operation = String(item.operation || "").toUpperCase();
          const payload = item.payload || {};
          const documentId = payload.documentId || item.document_id;
          const ref = getFirebaseDocRef(collectionName, documentId);
          if (operation === "DELETE") {
            batch.delete(ref);
          } else {
            batch.set(ref, buildFirestorePayload(collectionName, documentId, payload.data), { merge: true });
          }
        }
        await batch.commit();

        for (const item of items) {
          await markSyncDone(item.id, { skipPersist: true });
          result.done += 1;
        }
        delayMs = BASE_BATCH_DELAY_MS;
      } catch (batchError) {
        if (isRetryableError(batchError)) {
          delayMs = Math.min(delayMs * 2, MAX_BATCH_DELAY_MS);
        }

        for (const item of items) {
          try {
            const itemResult = await syncOneQueueItem(item);
            if (itemResult?.skipped) continue;
            await markSyncDone(item.id, { skipPersist: true });
            result.done += 1;
          } catch (itemError) {
            const message = itemError?.message || String(itemError);
            await markSyncFailed(item.id, message, { skipPersist: true });
            result.failed += 1;
            result.errors.push({
              queueId: item.id,
              collectionName: item.collection_name,
              documentId: item.document_id,
              error: message,
            });
          }
        }
      }

      // One persist per batch instead of one per row — for a multi-thousand
      // item backlog that's the difference between ~20 full-DB
      // serializations and thousands of them.
      await persistOfflineDb();

      if (b < batches.length - 1) {
        await new Promise((resolve) => setTimeout(resolve, delayMs));
      }
    }

    result.status = await getOfflineStatus();
    result.finishedAt = new Date().toISOString();

    if (result.failed > 0 && result.done === 0 && result.total > 0) {
      syncBackoffUntil = Date.now() + SYNC_MASS_FAILURE_BACKOFF_MS;
    }

    return result;
  } finally {
    syncRunning = false;
    if (syncRequestedWhileRunning) {
      syncRequestedWhileRunning = false;
      setTimeout(() => {
        syncPendingQueueToFirebase().catch((error) => console.warn("[S4 Sync] follow-up sync failed", error));
      }, 0);
    }
  }
}

// Pushes one collection's pending writes right away, even while a full sync pass is busy.
export async function syncCollectionNow(collectionName) {
  if (!isCloudAccessAllowedSync()) return { ok: false, skipped: true, reason: "CLOUD_NOT_LICENSED" };
  if (!collectionName || !isOnline() || pausedCollections.has(collectionName)) return { ok: false, skipped: true };
  const queue = await getPendingSyncQueue();
  const items = queue.filter((item) => (item.payload?.collectionName || item.collection_name) === collectionName);
  let done = 0;
  for (const item of items) {
    try {
      const res = await syncOneQueueItem(item);
      if (res?.skipped) continue;
      await markSyncDone(item.id, { skipPersist: true });
      done += 1;
    } catch (error) {
      console.warn(`[S4 Sync] ${collectionName} quick push failed`, error);
    }
  }
  if (done) await persistOfflineDb();
  return { ok: true, done, total: items.length };
}

export function pauseCollectionSync(collectionName) {
  if (collectionName) pausedCollections.add(collectionName);
  return { ok: true, collectionName };
}

export function resumeCollectionSync(collectionName) {
  if (collectionName) pausedCollections.delete(collectionName);
  return { ok: true, collectionName };
}

export function isCollectionSyncPaused(collectionName) {
  return pausedCollections.has(collectionName);
}

export function startAutoFirebaseSync(options = {}) {
  if (!isCloudAccessAllowedSync()) {
    return () => {};
  }

  const intervalMs = Number(options.intervalMs || 30000);

  const run = () => {
    if (!isCloudAccessAllowedSync()) return;
    syncPendingQueueToFirebase()
      .then((result) => {
        if (result?.total || result?.done || result?.failed) {
          console.log("[S4 Sync] Firebase sync result", result);
        }
      })
      .catch((error) => {
        console.warn("[S4 Sync] Firebase sync failed", error);
      });
  };

  window.addEventListener("online", run);

  // Upload right after each local save; a burst of saves becomes one sync.
  let queuedTimer = null;
  const onQueued = () => {
    if (!isOnline()) return;
    clearTimeout(queuedTimer);
    queuedTimer = setTimeout(run, QUEUED_SYNC_DEBOUNCE_MS);
  };
  window.addEventListener(SYNC_QUEUED_EVENT, onQueued);

  const onVisible = () => {
    if (typeof document !== "undefined" && document.visibilityState === "visible" && isOnline()) {
      run();
    }
  };

  if (typeof document !== "undefined") {
    document.addEventListener("visibilitychange", onVisible);
  }

  const timer = window.setInterval(() => {
    if (isOnline()) run();
  }, intervalMs);

  if (isOnline()) {
    window.setTimeout(run, 3000);
  }

  return {
    ok: true,
    intervalMs,
    stop: () => {
      window.removeEventListener("online", run);
      window.removeEventListener(SYNC_QUEUED_EVENT, onQueued);
      clearTimeout(queuedTimer);
      if (typeof document !== "undefined") {
        document.removeEventListener("visibilitychange", onVisible);
      }
      window.clearInterval(timer);
    },
  };
}