import test from "node:test";
import assert from "node:assert/strict";
import initSqlJs from "sql.js";
import { LOCAL_AUTH_SCHEMA_VERSION, migrateLocalAuthSchema } from "./schemaMigration.js";

async function openDb() {
  const SQL = await initSqlJs();
  const db = new SQL.Database();
  db.run(`CREATE TABLE app_meta (key TEXT PRIMARY KEY, value TEXT, updated_at TEXT)`);
  db.run(`CREATE TABLE offline_sessions (id TEXT PRIMARY KEY, user_id TEXT, is_active INTEGER)`);
  const executeSql = (sql, params = []) => db.run(sql, params);
  const queryRows = (sql, params = []) => {
    const stmt = db.prepare(sql);
    stmt.bind(params);
    const rows = [];
    while (stmt.step()) rows.push(stmt.getAsObject());
    stmt.free();
    return rows;
  };
  return { db, executeSql, queryRows };
}

function insertUser(executeSql, id, extraColumns = "", extraValues = []) {
  const now = new Date().toISOString();
  executeSql(
    `INSERT INTO local_users
      (id, username, password_hash, password_salt, role, email, created_at, updated_at${extraColumns})
     VALUES (?, ?, 'h', 's', 'owner', ?, ?, ?${extraValues.map(() => ", ?").join("")})`,
    [id, id, `${id}@example.com`, now, now, ...extraValues]
  );
}

test("fresh install gets email_verified column at current schema version", async () => {
  const { executeSql, queryRows } = await openDb();
  const result = migrateLocalAuthSchema({ executeSql, queryRows });
  assert.equal(result.schemaVersion, LOCAL_AUTH_SCHEMA_VERSION);

  insertUser(executeSql, "pending", ", email_verified", [0]);
  const [row] = queryRows(`SELECT email_verified FROM local_users WHERE id = 'pending'`);
  assert.equal(row.email_verified, 0);
});

test("v2 database keeps existing users verified after upgrade", async () => {
  const { executeSql, queryRows } = await openDb();
  migrateLocalAuthSchema({ executeSql, queryRows });
  // Simulate a database that was created before the email_verified column existed.
  executeSql(`ALTER TABLE local_users DROP COLUMN email_verified`);
  executeSql(`UPDATE app_meta SET value = '2' WHERE key = 'schema_version'`);
  insertUser(executeSql, "existing");

  const result = migrateLocalAuthSchema({ executeSql, queryRows });
  assert.equal(result.migrated, true);

  const [row] = queryRows(`SELECT email_verified FROM local_users WHERE id = 'existing'`);
  assert.equal(row.email_verified, 1);
});

test("migration is idempotent at current version", async () => {
  const { executeSql, queryRows } = await openDb();
  migrateLocalAuthSchema({ executeSql, queryRows });
  const again = migrateLocalAuthSchema({ executeSql, queryRows });
  assert.equal(again.migrated, false);
  assert.equal(again.schemaVersion, LOCAL_AUTH_SCHEMA_VERSION);
});
