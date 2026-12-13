import { EventEmitter } from "node:events";
import { randomUUID } from "node:crypto";
import { allowed, canBackupShop, isOwnerOfShop, makeRuleContext, ownsShopRecord, RULES, UNSCOPED_LIST_COLLECTIONS } from "./rules.js";
import { matchesQuery, sortDocs, shopFilterValue, validateQuery } from "./query.js";
import { fail } from "./errors.js";
import { createMutex, deepEqual, isPlainObject } from "./util.js";
import { redactUserDocData } from "./sanitize.js";
import { createStockBalances, STOCK_BALANCES } from "./stockBalances.js";
import { assertShopSerialsUnique } from "./serialUniqueness.js";
import { SHOP_SECRETS_COLLECTION, mergeSecretsDoc, shopSecretsDocId, splitShopSecrets, stripShopSecrets } from "../../src/shared/shopSecrets.js";

const BACKUP_FORMAT = "s4-shop-backup";
const SINGLE_DOC_PER_SHOP = new Set(["shops", "productMaintenance"]);
// Owner-only collections omitted from staff backup exports (secrets / PIN material).
const EXPORT_OWNER_ONLY_COLLECTIONS = new Set([SHOP_SECRETS_COLLECTION, "ownerPinSecrets"]);

// Write-value sentinels sent by the client shim, e.g. { __s4op: "serverTimestamp" }.
const OP_KEY = "__s4op";
const isSentinel = (v) => isPlainObject(v) && typeof v[OP_KEY] === "string";
const DELETE = Symbol("delete");

function resolveValue(value, previous, now) {
  if (isSentinel(value)) {
    switch (value[OP_KEY]) {
      case "serverTimestamp": return now;
      case "delete": return DELETE;
      case "increment": {
        const base = typeof previous === "number" ? previous : 0;
        return base + Number(value.n || 0);
      }
      case "arrayUnion": {
        const base = Array.isArray(previous) ? [...previous] : [];
        for (const item of value.items || []) if (!base.some((x) => JSON.stringify(x) === JSON.stringify(item))) base.push(item);
        return base;
      }
      case "arrayRemove": {
        const drop = (value.items || []).map((x) => JSON.stringify(x));
        return Array.isArray(previous) ? previous.filter((x) => !drop.includes(JSON.stringify(x))) : [];
      }
      default: fail("invalid-argument", `unknown field op ${value[OP_KEY]}`);
    }
  }
  if (Array.isArray(value)) return value.map((v) => resolveValue(v, undefined, now));
  if (isPlainObject(value)) {
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      const r = resolveValue(v, undefined, now);
      if (r !== DELETE) out[k] = r;
    }
    return out;
  }
  return value;
}

function deepMerge(base, patch, now) {
  const out = { ...(base || {}) };
  for (const [k, v] of Object.entries(patch || {})) {
    if (isPlainObject(v) && !isSentinel(v) && isPlainObject(out[k])) {
      out[k] = deepMerge(out[k], v, now);
      continue;
    }
    const r = resolveValue(v, out[k], now);
    if (r === DELETE) delete out[k];
    else out[k] = r;
  }
  return out;
}

function applyUpdate(base, patch, now) {
  const out = structuredClone(base || {});
  for (const [path, v] of Object.entries(patch || {})) {
    const parts = path.split(".");
    let cur = out;
    for (let i = 0; i < parts.length - 1; i += 1) {
      if (!isPlainObject(cur[parts[i]])) cur[parts[i]] = {};
      cur = cur[parts[i]];
    }
    const last = parts[parts.length - 1];
    const r = resolveValue(v, cur[last], now);
    if (r === DELETE) delete cur[last];
    else cur[last] = r;
  }
  return out;
}

const ID_RE = /^[^/]{1,180}$/;
const COLLECTION_RE = /^[A-Za-z0-9_]{1,64}$/;

function checkPath(collection, id) {
  if (!COLLECTION_RE.test(String(collection || ""))) fail("invalid-argument", "bad collection name");
  if (!ID_RE.test(String(id || ""))) fail("invalid-argument", "bad document id");
}

const shopIdForRow = (collection, id, data) => {
  if (collection === "shops" || collection === "productMaintenance") return id;
  return typeof data?.shopId === "string" ? data.shopId : null;
};

// Two shops can hold documents with the same id (e.g. the same product catalogue imported into
// both). The first shop keeps the plain id; a later shop's copy is stored as "<shopId>::<id>"
// and is always exposed to clients under the plain id.
const SCOPE_SEP = "::";
const MAX_PHYSICAL_ID = 191;
const scopable = (collection) => !SINGLE_DOC_PER_SHOP.has(collection) && !UNSCOPED_LIST_COLLECTIONS.has(collection);
const scopedId = (shopId, id) => `${shopId}${SCOPE_SEP}${id}`;
const fitsScoped = (shopId, id) => scopedId(shopId, id).length <= MAX_PHYSICAL_ID;
const logicalId = (row) => {
  const prefix = row.shopId ? `${row.shopId}${SCOPE_SEP}` : "";
  return prefix && row.id.startsWith(prefix) ? row.id.slice(prefix.length) : row.id;
};
const userShopOf = (ctx) => (typeof ctx?.user?.shopId === "string" && ctx.user.shopId ? ctx.user.shopId : null);

// Only the non-empty secret values of a shop record (a blank from an older app never wipes a stored secret).
function nonEmptySecrets(secrets) {
  const out = {};
  const asp = Object.fromEntries(Object.entries(secrets.eInvoiceAsp || {}).filter(([, v]) => v));
  if (Object.keys(asp).length) out.eInvoiceAsp = asp;
  const rem = Object.fromEntries(Object.entries(secrets.overdueReminders || {}).filter(([, p]) => p.url || p.token));
  if (Object.keys(rem).length) out.overdueReminders = rem;
  return out;
}

function toWire(row, { viewerUid, collection, docId, viewerIsOwner = false } = {}) {
  let data = row.data;
  if (collection === "users" && data) {
    data = redactUserDocData(data, viewerUid, docId, viewerIsOwner);
  }
  // Integration secrets live in the owner-only settings collection; a shop record never carries them out.
  if (collection === "shops" && data) data = stripShopSecrets(data);
  return { id: logicalId(row), data, version: row.version, updateTime: row.updatedAt };
}

export function createStore({ db, license = null, vendorDeskSync = null }) {
  const bus = new EventEmitter();
  bus.setMaxListeners(0);
  const lock = createMutex();
  const stockBalances = createStockBalances({ db, scopedId, logicalId, maxPhysicalId: MAX_PHYSICAL_ID });
  // Balances follow the documents just written; a failure here never undoes the commit itself.
  const balanceEventsFor = async (changes, now, rebuildShopId = null) => {
    try {
      return rebuildShopId ? await stockBalances.rebuildShop(rebuildShopId, now) : await stockBalances.applyChanges(changes, now);
    } catch (error) {
      console.error("[S4 stockBalances] refresh failed", error);
      stockBalances.reset();
      return [];
    }
  };

  const loadDoc = async (collection, id) => (await db.getDoc(collection, id))?.data ?? null;
  const listDocs = async (collection, shopId) => {
    const rows = await db.listDocs(collection, shopId);
    return (rows || []).map((row) => ({ ...(row.data || {}), id: row.id }));
  };
  const ctxFor = (uid) => makeRuleContext(uid, loadDoc, listDocs);

  // Folds secrets into the shop's settings document (inside the caller's transaction). -> the change event.
  async function writeShopSecrets(t, shopId, secrets, now) {
    const id = shopSecretsDocId(shopId);
    const row = await db.getDoc(SHOP_SECRETS_COLLECTION, id);
    const data = { ...mergeSecretsDoc(row?.data, secrets), shopId, updatedAt: now };
    const version = (row ? row.version : 0) + 1;
    await t.putDoc({ collection: SHOP_SECRETS_COLLECTION, id, shopId, data, version, createdAt: row ? row.createdAt : now, updatedAt: now });
    return { collection: SHOP_SECRETS_COLLECTION, id, before: row ? row.data : null, after: data, version, updateTime: now };
  }

  // One pass at start-up: shop records saved before secrets moved out hand them to the settings collection.
  function moveLegacyShopSecrets() {
    return lock(async () => {
      let moved = 0;
      for (const row of await db.listDocs("shops")) {
        const { shop, secrets } = splitShopSecrets(row.data);
        if (!Object.keys(secrets).length) continue;
        const now = new Date().toISOString();
        const keep = nonEmptySecrets(secrets);
        await db.tx(async (t) => {
          await t.putDoc({ collection: "shops", id: row.id, shopId: row.shopId, data: shop, version: row.version + 1, createdAt: row.createdAt, updatedAt: now });
          if (Object.keys(keep).length) await writeShopSecrets(t, row.id, keep, now);
        });
        moved += 1;
      }
      return moved;
    });
  }

  async function canRead(ctx, collection, id, data, list = false) {
    return allowed(ctx, "read", collection, { id, res: data, list });
  }

  // Team profiles: only the shop owner gets a teammate's full user doc (see redactUserDocData).
  const viewerOwnsUserDoc = async (ctx, collection, data) =>
    collection === "users" && typeof data?.shopId === "string" && data.shopId !== "" && (await ownsShopRecord(ctx, data.shopId));

  async function redactForViewer(ctx, collection, id, data) {
    if (collection === "shops" && data) return stripShopSecrets(data);
    if (collection !== "users" || !data) return data;
    return redactUserDocData(data, ctx?.uid || null, String(id), await viewerOwnsUserDoc(ctx, collection, data));
  }

  async function resolveReadRow(ctx, collection, id) {
    const plain = await db.getDoc(collection, id);
    const shop = userShopOf(ctx);
    if (!shop || !scopable(collection) || !fitsScoped(shop, id)) return plain;
    if (plain && (!plain.shopId || plain.shopId === shop)) return plain;
    return (await db.getDoc(collection, scopedId(shop, id))) || plain;
  }

  async function getDocument(uid, collection, id) {
    checkPath(collection, id);
    const ctx = await ctxFor(uid);
    const row = await resolveReadRow(ctx, collection, String(id));
    // the log line names the document, so a refused read can be traced to its caller
    if (!(await canRead(ctx, collection, id, row?.data ?? null))) fail("permission-denied", `Missing or insufficient permissions (get ${collection}/${id}${row ? "" : ", no such document"}).`);
    if (!row) return null;
    const viewerIsOwner = await viewerOwnsUserDoc(ctx, collection, row.data);
    return toWire(row, { viewerUid: uid, collection, docId: String(id), viewerIsOwner });
  }

  async function candidateRows(q) {
    const shopId = shopFilterValue(q);
    if (shopId !== undefined) return db.listDocs(q.collection, shopId === null ? null : String(shopId));
    if (UNSCOPED_LIST_COLLECTIONS.has(q.collection)) return db.listDocs(q.collection);
    fail("invalid-argument", `queries on ${q.collection} must filter by shopId`);
  }

  async function runQuery(uid, rawQuery, ctx) {
    const q = validateQuery(rawQuery);
    const context = ctx || (await ctxFor(uid));
    const rows = await candidateRows(q);
    const visible = [];
    for (const row of rows) {
      const id = logicalId(row);
      if (matchesQuery(q, id, row.data) && (await canRead(context, q.collection, id, row.data, true))) {
        const viewerIsOwner = await viewerOwnsUserDoc(context, q.collection, row.data);
        visible.push(toWire(row, { viewerUid: uid, collection: q.collection, docId: id, viewerIsOwner }));
      }
    }
    const sorted = sortDocs(q, visible);
    return q.limit ? sorted.slice(0, q.limit) : sorted;
  }

  // writes: [{ op: "set"|"update"|"delete", collection, id, data, merge }]
  // preconditions: [{ collection, id, version }] (version 0 = must not exist)
  function commit(uid, writes, preconditions = []) {
    if (!Array.isArray(writes) || writes.length === 0) fail("invalid-argument", "writes required");
    if (writes.length > 500) fail("invalid-argument", "max 500 writes per commit");

    return lock(async () => {
      const ctx = await ctxFor(uid);
      const userShop = userShopOf(ctx);
      const now = new Date().toISOString();
      const withScoped = (collection, id) =>
        userShop && scopable(collection) && fitsScoped(userShop, id) ? [id, scopedId(userShop, id)] : [id];

      for (const p of preconditions || []) {
        checkPath(p.collection, p.id);
        const [plainId, sId] = withScoped(p.collection, String(p.id));
        const row = (sId && (await db.getDoc(p.collection, sId))) || (await db.getDoc(p.collection, plainId));
        if ((row ? row.version : 0) !== Number(p.version || 0)) fail("aborted", "Document changed during transaction; retry.");
      }

      // All target documents are read up front, one query per collection instead of one per write.
      const existing = new Map();
      const idsByCollection = new Map();
      for (const w of writes) {
        checkPath(w.collection, w.id);
        for (const id of withScoped(w.collection, String(w.id))) {
          const key = `${w.collection}/${id}`;
          if (existing.has(key)) continue;
          existing.set(key, null);
          if (!idsByCollection.has(w.collection)) idsByCollection.set(w.collection, []);
          idsByCollection.get(w.collection).push(id);
        }
      }
      for (const [collection, ids] of idsByCollection) {
        for (const row of await db.getDocs(collection, ids)) existing.set(`${collection}/${row.id}`, row);
      }

      // A shop's own copy wins; a set that claims the writer's shop on an id another shop owns
      // starts that copy instead of being rejected as a takeover.
      const physicalIdFor = (w) => {
        const id = String(w.id);
        const [, sId] = withScoped(w.collection, id);
        if (!sId) return id;
        if (existing.get(`${w.collection}/${sId}`)) return sId;
        const plain = existing.get(`${w.collection}/${id}`);
        if (plain?.shopId && plain.shopId !== userShop && w.op === "set" && w.data?.shopId === userShop) return sId;
        return id;
      };

      const staged = new Map();
      for (const w of writes) {
        const physicalId = physicalIdFor(w);
        const key = `${w.collection}/${physicalId}`;
        let entry = staged.get(key);
        if (!entry) {
          const row = existing.get(key);
          entry = { collection: w.collection, id: String(w.id), physicalId, row, after: row ? row.data : null };
          staged.set(key, entry);
        }
        if (w.op === "delete") {
          entry.after = null;
        } else if (w.op === "set") {
          if (!isPlainObject(w.data)) fail("invalid-argument", "set needs an object");
          entry.after = w.merge ? deepMerge(entry.after, w.data, now) : resolveValue(w.data, undefined, now);
        } else if (w.op === "update") {
          if (!entry.after) fail("not-found", `No document to update: ${key}`);
          if (!isPlainObject(w.data)) fail("invalid-argument", "update needs an object");
          entry.after = applyUpdate(entry.after, w.data, now);
        } else {
          fail("invalid-argument", `unknown op ${w.op}`);
        }
      }

      // A shop record never stores integration secrets: the owner's go to the owner-only settings document,
      // anyone else's are dropped (staff may write counters on the shop record, never its credentials).
      const secretMoves = [];
      for (const e of staged.values()) {
        if (e.collection !== "shops" || !e.after) continue;
        const { shop, secrets } = splitShopSecrets(e.after);
        if (!Object.keys(secrets).length) continue;
        e.after = shop;
        const keep = nonEmptySecrets(secrets);
        const owner = (await ownsShopRecord(ctx, e.id)) || (!e.row && e.after.ownerUid === ctx.uid);
        if (Object.keys(keep).length && owner) secretMoves.push({ shopId: e.id, secrets: keep });
      }

      const changes = [];
      for (const e of staged.values()) {
        const before = e.row ? e.row.data : null;
        if (!before && !e.after) continue;
        const op = !before ? "create" : e.after ? "update" : "delete";
        const ok = await allowed(ctx, op, e.collection, { id: e.id, res: before, req: e.after });
        if (!ok) {
          const docShop = (e.after || before)?.shopId ?? "none";
          fail("permission-denied", `Missing or insufficient permissions (${op} ${e.collection}/${e.id}, shopId ${docShop}).`);
        }
        changes.push({ ...e, before, op });
      }

      if (license?.assertCanAddShopMember) {
        for (const c of changes) {
          if (c.collection === "users" && c.op === "create" && c.after?.shopId) {
            await license.assertCanAddShopMember(c.after.shopId);
          }
        }
      }
      if (license?.assertCanAddBranch) {
        for (const c of changes) {
          if (c.collection === "shops" && c.op === "create" && String(c.id || "").includes("-bf-")) {
            const parent = String(c.id).split("-bf-")[0];
            if (parent) await license.assertCanAddBranch(parent);
          }
        }
      }

      for (const c of changes) {
        if ((c.op === "create" || c.op === "update") && c.after?.shopId) {
          await assertShopSerialsUnique({
            shopId: c.after.shopId,
            collection: c.collection,
            id: c.id,
            after: c.after,
            listDocs: (col, shop) => db.listDocs(col, shop),
            logicalId,
          });
        }
      }

      const secretEvents = [];
      const results = await db.tx(async (t) => {
        const out = [];
        const puts = [];
        for (const c of changes) {
          if (c.op === "delete") {
            await t.deleteDoc(c.collection, c.physicalId);
            out.push({ collection: c.collection, id: c.id, version: 0 });
            continue;
          }
          const version = (c.row ? c.row.version : 0) + 1;
          puts.push({
            collection: c.collection,
            id: c.physicalId,
            shopId: shopIdForRow(c.collection, c.id, c.after),
            data: c.after,
            version,
            createdAt: c.row ? c.row.createdAt : now,
            updatedAt: now,
          });
          out.push({ collection: c.collection, id: c.id, version });
        }
        if (puts.length) await t.putDocs(puts);
        for (const m of secretMoves) secretEvents.push(await writeShopSecrets(t, m.shopId, m.secrets, now));
        return out;
      });

      const balanceEvents = await balanceEventsFor(changes, now);
      changes.forEach((c, i) => {
        bus.emit("change", {
          collection: c.collection,
          id: c.id,
          before: c.before,
          after: c.after,
          version: results[i]?.version || 0,
          updateTime: now,
        });
      });
      balanceEvents.forEach((evt) => bus.emit("change", evt));
      secretEvents.forEach((evt) => bus.emit("change", evt));

      if (vendorDeskSync?.upsertFromShop) {
        for (const c of changes) {
          if (c.collection !== "shops" || !c.after || String(c.id || "").includes("-bf-")) continue;
          try {
            await vendorDeskSync.upsertFromShop({
              shopId: c.id,
              companyName: c.after.companyName,
              shopName: c.after.companyName,
              ownerName: c.after.ownerName,
              mobile: c.after.mobile,
              phone: c.after.phone,
              email: c.after.email,
            });
          } catch (error) {
            console.warn("[S4 ERP] vendor desk shop sync failed:", error?.message || error);
          }
        }
      }

      return { commitTime: now, results };
    });
  }

  // Listener snapshots do not take the commit lock (a large catalogue read would stall every
  // write); realtime.js buffers changes that land during the read and replays the newer ones.
  const snapshotQuery = (uid, q) => runQuery(uid, q);
  const snapshotDoc = (uid, collection, id) => getDocument(uid, collection, id);

  async function assertCanExportShop(uid, shopId) {
    const ctx = await ctxFor(uid);
    if (!shopId || !(await canBackupShop(ctx, shopId))) {
      fail("permission-denied", "Only the shop owner or a staff member with backup permission can export this shop.");
    }
    return ctx;
  }

  // Restore is owner-only: staff with manageBackup must not overwrite live data or escalate via crafted archives.
  async function assertCanRestoreShop(uid, shopId) {
    const ctx = await ctxFor(uid);
    if (!shopId || !(await isOwnerOfShop(ctx, shopId))) {
      fail("permission-denied", "Only the shop owner can restore a backup into this shop.");
    }
    return ctx;
  }

  // Full copy of one shop. Staff exports omit owner-only secret collections and redact teammate profiles.
  async function exportShop(uid, shopId) {
    shopId = String(shopId || "");
    const ctx = await assertCanExportShop(uid, shopId);
    const ownerExport = await isOwnerOfShop(ctx, shopId);
    const collections = {};
    let documentCount = 0;
    for (const name of Object.keys(RULES)) {
      // Derived from the stock documents; a restore rebuilds it.
      if (name === STOCK_BALANCES) continue;
      if (!ownerExport && EXPORT_OWNER_ONLY_COLLECTIONS.has(name)) continue;
      const rows = SINGLE_DOC_PER_SHOP.has(name) ? [await db.getDoc(name, shopId)].filter(Boolean) : await db.listDocs(name, shopId);
      if (!rows.length) continue;
      collections[name] = rows.map((r) => {
        let data = r.data;
        if (!ownerExport && name === "users") {
          data = redactUserDocData(data, ctx.uid, logicalId(r), false);
        }
        return { id: logicalId(r), data };
      });
      documentCount += rows.length;
    }
    return {
      format: BACKUP_FORMAT,
      version: 1,
      shopId,
      createdAt: new Date().toISOString(),
      documentCount,
      collections,
      exportScope: ownerExport ? "owner" : "staff",
    };
  }

  // Writes the backup's documents back (overwriting current versions) after the same allowed()
  // checks as a normal commit. Append-only auditLogs are never overwritten. Documents created
  // after the backup are kept; foreign-shop rows are skipped.
  function restoreShop(uid, backup) {
    if (backup?.format !== BACKUP_FORMAT || backup.version !== 1 || !isPlainObject(backup.collections)) {
      fail("invalid-argument", "This is not an S4 shop backup file.");
    }
    const shopId = String(backup.shopId || "");
    return lock(async () => {
      const ctx = await assertCanRestoreShop(uid, shopId);
      const now = new Date().toISOString();
      const plan = [];
      let unchanged = 0;
      let skipped = 0;
      for (const [collection, docs] of Object.entries(backup.collections)) {
        if (collection === STOCK_BALANCES) continue;
        if (!RULES[collection] || !Array.isArray(docs)) {
          skipped += Array.isArray(docs) ? docs.length : 0;
          continue;
        }
        for (const d of docs) {
          const id = String(d?.id ?? "");
          if (!isPlainObject(d?.data) || !ID_RE.test(id) || shopIdForRow(collection, id, d.data) !== shopId) {
            skipped += 1;
            continue;
          }
          let physicalId = id;
          let row = await db.getDoc(collection, id);
          if (row && row.shopId !== shopId) {
            if (!scopable(collection) || !fitsScoped(shopId, id)) {
              skipped += 1;
              continue;
            }
            physicalId = scopedId(shopId, id);
            row = await db.getDoc(collection, physicalId);
          }
          if (row && deepEqual(row.data, d.data)) {
            unchanged += 1;
            continue;
          }
          // Append-only: never rewrite existing audit rows from a backup.
          if (collection === "auditLogs" && row) {
            skipped += 1;
            continue;
          }
          const before = row ? row.data : null;
          const op = before ? "update" : "create";
          const ok = await allowed(ctx, op, collection, { id, res: before, req: d.data });
          if (!ok) {
            fail(
              "permission-denied",
              `Restore blocked: missing permission to ${op} ${collection}/${id}. The archive was not applied.`
            );
          }
          plan.push({ collection, id, physicalId, row, data: d.data, op });
        }
      }

      const auditId = randomUUID();
      const auditData = {
        shopId,
        action: "restore",
        collection: "shops",
        docId: shopId,
        docNo: "BACKUP RESTORE",
        amount: null,
        note: `Restored ${plan.length} record(s); skipped ${skipped}; unchanged ${unchanged}`,
        byUid: ctx.uid,
        byName: String(ctx.user?.personName || ctx.user?.name || ctx.user?.email || ""),
        byRole: String(ctx.user?.role || "owner"),
        createdAt: now,
      };
      if (!(await allowed(ctx, "create", "auditLogs", { id: auditId, res: null, req: auditData }))) {
        fail("permission-denied", "Restore blocked: could not record the restore audit event.");
      }

      const versions = await db.tx(async (t) => {
        const out = [];
        for (const p of plan) {
          const version = (p.row ? p.row.version : 0) + 1;
          await t.putDoc({
            collection: p.collection,
            id: p.physicalId,
            shopId,
            data: p.data,
            version,
            createdAt: p.row ? p.row.createdAt : now,
            updatedAt: now,
          });
          out.push(version);
        }
        await t.putDoc({
          collection: "auditLogs",
          id: auditId,
          shopId,
          data: auditData,
          version: 1,
          createdAt: now,
          updatedAt: now,
        });
        return out;
      });

      plan.forEach((p, i) => {
        bus.emit("change", {
          collection: p.collection,
          id: p.id,
          before: p.row ? p.row.data : null,
          after: p.data,
          version: versions[i],
          updateTime: now,
        });
      });
      bus.emit("change", {
        collection: "auditLogs",
        id: auditId,
        before: null,
        after: auditData,
        version: 1,
        updateTime: now,
      });
      (await balanceEventsFor([], now, shopId)).forEach((evt) => bus.emit("change", evt));
      return { restored: plan.length, unchanged, skipped, restoredAt: now, auditId };
    });
  }

  async function pingDb() {
    // Cheap dependency check used by GET /ready (must not require auth).
    if (typeof db.findAccountByUid === "function") {
      await db.findAccountByUid("__ready_ping__");
      return true;
    }
    await db.getDoc("shops", "__ready_ping__");
    return true;
  }

  return { bus, ctxFor, canRead, redactForViewer, moveLegacyShopSecrets, getDocument, runQuery, commit, validateQuery, snapshotQuery, snapshotDoc, exportShop, restoreShop, pingDb };
}
