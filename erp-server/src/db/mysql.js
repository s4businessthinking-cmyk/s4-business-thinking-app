import mysql from "mysql2/promise";

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS documents (
    collection VARCHAR(64) NOT NULL,
    id VARCHAR(191) NOT NULL,
    shop_id VARCHAR(191) NULL,
    data LONGTEXT NOT NULL,
    version BIGINT NOT NULL,
    created_at VARCHAR(32) NOT NULL,
    updated_at VARCHAR(32) NOT NULL,
    PRIMARY KEY (collection, id),
    KEY idx_documents_shop (collection, shop_id)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin`,
  `CREATE TABLE IF NOT EXISTS accounts (
    uid VARCHAR(128) NOT NULL PRIMARY KEY,
    email VARCHAR(191) NULL UNIQUE,
    password_hash VARCHAR(255) NULL,
    firebase_hash VARCHAR(255) NULL,
    firebase_salt VARCHAR(255) NULL,
    disabled TINYINT NOT NULL DEFAULT 0,
    created_at VARCHAR(32) NOT NULL,
    updated_at VARCHAR(32) NOT NULL
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin`,
  `CREATE TABLE IF NOT EXISTS sessions (
    id VARCHAR(64) NOT NULL PRIMARY KEY,
    uid VARCHAR(128) NOT NULL,
    token_hash VARCHAR(128) NOT NULL,
    expires_at VARCHAR(32) NOT NULL,
    created_at VARCHAR(32) NOT NULL,
    KEY idx_sessions_uid (uid)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin`,
  `CREATE TABLE IF NOT EXISTS trial_devices (
    device_fingerprint VARCHAR(128) NOT NULL PRIMARY KEY,
    device_id VARCHAR(64) NOT NULL,
    first_installed_at VARCHAR(32) NOT NULL,
    trial_started_at VARCHAR(32) NOT NULL,
    trial_ends_at VARCHAR(32) NOT NULL,
    trial_days INT NOT NULL,
    status VARCHAR(32) NOT NULL,
    created_at VARCHAR(32) NOT NULL,
    updated_at VARCHAR(32) NOT NULL
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin`,
  `CREATE TABLE IF NOT EXISTS license_activations (
    id VARCHAR(64) NOT NULL PRIMARY KEY,
    license_id VARCHAR(128) NOT NULL,
    shop_id VARCHAR(191) NULL,
    uid VARCHAR(128) NOT NULL,
    device_id VARCHAR(128) NOT NULL,
    device_fingerprint VARCHAR(128) NOT NULL,
    plan VARCHAR(32) NULL,
    max_devices INT NOT NULL DEFAULT 1,
    max_users INT NULL,
    max_branches INT NULL,
    status VARCHAR(32) NOT NULL,
    expires_at VARCHAR(32) NULL,
    activated_at VARCHAR(32) NOT NULL,
    deactivated_at VARCHAR(32) NULL,
    last_seen_at VARCHAR(32) NOT NULL,
    payload_fingerprint VARCHAR(128) NULL,
    meta_json LONGTEXT NULL,
    UNIQUE KEY idx_lic_act_device (license_id, device_id),
    KEY idx_lic_act_license (license_id, status),
    KEY idx_lic_act_shop (shop_id, status)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin`,
  `CREATE TABLE IF NOT EXISTS license_events (
    id VARCHAR(64) NOT NULL PRIMARY KEY,
    license_id VARCHAR(128) NOT NULL,
    activation_id VARCHAR(64) NULL,
    event_type VARCHAR(64) NOT NULL,
    uid VARCHAR(128) NULL,
    detail_json LONGTEXT NULL,
    created_at VARCHAR(32) NOT NULL,
    KEY idx_lic_events_license (license_id, created_at)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin`,
];

function toLicenseActivation(row) {
  if (!row) return null;
  return {
    id: row.id,
    licenseId: row.license_id,
    shopId: row.shop_id,
    uid: row.uid,
    deviceId: row.device_id,
    deviceFingerprint: row.device_fingerprint,
    plan: row.plan,
    maxDevices: Number(row.max_devices),
    maxUsers: row.max_users == null ? null : Number(row.max_users),
    maxBranches: row.max_branches == null ? null : Number(row.max_branches),
    status: row.status,
    expiresAt: row.expires_at,
    activatedAt: row.activated_at,
    deactivatedAt: row.deactivated_at,
    lastSeenAt: row.last_seen_at,
    payloadFingerprint: row.payload_fingerprint,
    meta: row.meta_json ? JSON.parse(row.meta_json) : null,
  };
}

function toDocRow(row) {
  if (!row) return null;
  return {
    collection: row.collection,
    id: row.id,
    shopId: row.shop_id,
    data: JSON.parse(row.data),
    version: Number(row.version),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function toAccount(row) {
  if (!row) return null;
  return {
    uid: row.uid,
    email: row.email,
    passwordHash: row.password_hash,
    firebaseHash: row.firebase_hash,
    firebaseSalt: row.firebase_salt,
    disabled: !!row.disabled,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

const PUT_DOC = `
  INSERT INTO documents (collection, id, shop_id, data, version, created_at, updated_at)
  VALUES (?, ?, ?, ?, ?, ?, ?)
  ON DUPLICATE KEY UPDATE shop_id = VALUES(shop_id), data = VALUES(data), version = VALUES(version), updated_at = VALUES(updated_at)
`;

const PUT_DOCS = `
  INSERT INTO documents (collection, id, shop_id, data, version, created_at, updated_at)
  VALUES ?
  ON DUPLICATE KEY UPDATE shop_id = VALUES(shop_id), data = VALUES(data), version = VALUES(version), updated_at = VALUES(updated_at)
`;

export async function createMysqlDb(options) {
  const pool = mysql.createPool({
    ...options,
    connectionLimit: 6,
    charset: "utf8mb4",
    supportBigNumbers: true,
  });
  for (const sql of SCHEMA) await pool.query(sql);

  const one = async (sql, params) => (await pool.query(sql, params))[0][0] || null;

  return {
    driver: "mysql",
    async getDoc(collection, id) {
      return toDocRow(await one("SELECT * FROM documents WHERE collection = ? AND id = ?", [collection, id]));
    },
    async getDocs(collection, ids) {
      const out = [];
      for (let i = 0; i < ids.length; i += 500) {
        const [rows] = await pool.query("SELECT * FROM documents WHERE collection = ? AND id IN (?)", [collection, ids.slice(i, i + 500)]);
        out.push(...rows.map(toDocRow));
      }
      return out;
    },
    async listDocs(collection, shopId) {
      const [rows] = shopId === undefined
        ? await pool.query("SELECT * FROM documents WHERE collection = ?", [collection])
        : await pool.query("SELECT * FROM documents WHERE collection = ? AND shop_id = ?", [collection, shopId]);
      return rows.map(toDocRow);
    },
    async tx(fn) {
      const conn = await pool.getConnection();
      try {
        await conn.beginTransaction();
        const result = await fn({
          async putDoc(r) {
            await conn.query(PUT_DOC, [r.collection, r.id, r.shopId ?? null, JSON.stringify(r.data), r.version, r.createdAt, r.updatedAt]);
          },
          async putDocs(rows) {
            for (let i = 0; i < rows.length; i += 100) {
              const values = rows.slice(i, i + 100).map((r) => [r.collection, r.id, r.shopId ?? null, JSON.stringify(r.data), r.version, r.createdAt, r.updatedAt]);
              await conn.query(PUT_DOCS, [values]);
            }
          },
          async deleteDoc(collection, id) {
            await conn.query("DELETE FROM documents WHERE collection = ? AND id = ?", [collection, id]);
          },
        });
        await conn.commit();
        return result;
      } catch (error) {
        await conn.rollback().catch(() => {});
        throw error;
      } finally {
        conn.release();
      }
    },
    async findAccountByEmail(email) {
      return toAccount(await one("SELECT * FROM accounts WHERE email = ?", [email]));
    },
    async findAccountByUid(uid) {
      return toAccount(await one("SELECT * FROM accounts WHERE uid = ?", [uid]));
    },
    async insertAccount(a) {
      await pool.query(
        "INSERT INTO accounts (uid, email, password_hash, firebase_hash, firebase_salt, disabled, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
        [a.uid, a.email, a.passwordHash ?? null, a.firebaseHash ?? null, a.firebaseSalt ?? null, a.disabled ? 1 : 0, a.createdAt, a.updatedAt]
      );
    },
    async setPassword(uid, passwordHash, now) {
      await pool.query("UPDATE accounts SET password_hash = ?, firebase_hash = NULL, firebase_salt = NULL, updated_at = ? WHERE uid = ?", [passwordHash, now, uid]);
    },
    async insertSession(s) {
      await pool.query("INSERT INTO sessions (id, uid, token_hash, expires_at, created_at) VALUES (?, ?, ?, ?, ?)", [s.id, s.uid, s.tokenHash, s.expiresAt, s.createdAt]);
    },
    async getSession(id) {
      const row = await one("SELECT * FROM sessions WHERE id = ?", [id]);
      return row ? { id: row.id, uid: row.uid, tokenHash: row.token_hash, expiresAt: row.expires_at } : null;
    },
    async deleteSession(id) {
      await pool.query("DELETE FROM sessions WHERE id = ?", [id]);
    },
    async deleteSessionsForUid(uid) {
      await pool.query("DELETE FROM sessions WHERE uid = ?", [uid]);
    },
    async getTrialDevice(deviceFingerprint) {
      const row = await one(
        "SELECT * FROM trial_devices WHERE device_fingerprint = ?",
        [deviceFingerprint]
      );
      if (!row) return null;
      return {
        deviceFingerprint: row.device_fingerprint,
        deviceId: row.device_id,
        firstInstalledAt: row.first_installed_at,
        trialStartedAt: row.trial_started_at,
        trialEndsAt: row.trial_ends_at,
        trialDays: Number(row.trial_days),
        status: row.status,
        createdAt: row.created_at,
        updatedAt: row.updated_at,
      };
    },
    async insertTrialDevice(record) {
      await pool.query(
        `INSERT INTO trial_devices (
          device_fingerprint, device_id, first_installed_at, trial_started_at,
          trial_ends_at, trial_days, status, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          record.deviceFingerprint,
          record.deviceId,
          record.firstInstalledAt,
          record.trialStartedAt,
          record.trialEndsAt,
          record.trialDays,
          record.status,
          record.createdAt,
          record.updatedAt,
        ]
      );
    },
    async getLicenseActivationByDevice(licenseId, deviceId) {
      return toLicenseActivation(
        await one("SELECT * FROM license_activations WHERE license_id = ? AND device_id = ?", [licenseId, deviceId])
      );
    },
    async listActiveLicenseActivations(licenseId) {
      const [rows] = await pool.query(
        "SELECT * FROM license_activations WHERE license_id = ? AND status = 'active'",
        [licenseId]
      );
      return rows.map(toLicenseActivation);
    },
    async listActiveLicenseActivationsByShop(shopId) {
      const [rows] = await pool.query(
        "SELECT * FROM license_activations WHERE shop_id = ? AND status = 'active'",
        [shopId]
      );
      return rows.map(toLicenseActivation);
    },
    async listRecentLicenseActivations(limit = 50) {
      const n = Math.min(200, Math.max(1, Number(limit) || 50));
      const [rows] = await pool.query(
        "SELECT * FROM license_activations ORDER BY COALESCE(last_seen_at, activated_at) DESC LIMIT ?",
        [n]
      );
      return rows.map(toLicenseActivation);
    },
    async upsertLicenseActivation(record) {
      const existing = await this.getLicenseActivationByDevice(record.licenseId, record.deviceId);
      if (existing) {
        await pool.query(
          `UPDATE license_activations SET
            shop_id = ?, uid = ?, device_fingerprint = ?, plan = ?, max_devices = ?,
            max_users = ?, max_branches = ?, status = ?, expires_at = ?,
            deactivated_at = ?, last_seen_at = ?, payload_fingerprint = ?, meta_json = ?
          WHERE id = ?`,
          [
            record.shopId ?? null,
            record.uid,
            record.deviceFingerprint,
            record.plan ?? null,
            record.maxDevices,
            record.maxUsers ?? null,
            record.maxBranches ?? null,
            record.status,
            record.expiresAt ?? null,
            record.deactivatedAt ?? null,
            record.lastSeenAt,
            record.payloadFingerprint ?? null,
            record.meta ? JSON.stringify(record.meta) : null,
            existing.id,
          ]
        );
        return { ...existing, ...record, id: existing.id };
      }
      await pool.query(
        `INSERT INTO license_activations (
          id, license_id, shop_id, uid, device_id, device_fingerprint, plan,
          max_devices, max_users, max_branches, status, expires_at, activated_at,
          deactivated_at, last_seen_at, payload_fingerprint, meta_json
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          record.id,
          record.licenseId,
          record.shopId ?? null,
          record.uid,
          record.deviceId,
          record.deviceFingerprint,
          record.plan ?? null,
          record.maxDevices,
          record.maxUsers ?? null,
          record.maxBranches ?? null,
          record.status,
          record.expiresAt ?? null,
          record.activatedAt,
          record.deactivatedAt ?? null,
          record.lastSeenAt,
          record.payloadFingerprint ?? null,
          record.meta ? JSON.stringify(record.meta) : null,
        ]
      );
      return record;
    },
    async insertLicenseEvent(event) {
      await pool.query(
        `INSERT INTO license_events (id, license_id, activation_id, event_type, uid, detail_json, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [
          event.id,
          event.licenseId,
          event.activationId ?? null,
          event.eventType,
          event.uid ?? null,
          event.detail ? JSON.stringify(event.detail) : null,
          event.createdAt,
        ]
      );
    },
    async close() {
      await pool.end();
    },
  };
}
