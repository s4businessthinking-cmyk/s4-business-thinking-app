import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

const SCHEMA = `
  PRAGMA journal_mode = WAL;
  PRAGMA synchronous = NORMAL;
  CREATE TABLE IF NOT EXISTS documents (
    collection TEXT NOT NULL,
    id TEXT NOT NULL,
    shop_id TEXT,
    data TEXT NOT NULL,
    version INTEGER NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    PRIMARY KEY (collection, id)
  );
  CREATE INDEX IF NOT EXISTS idx_documents_shop ON documents (collection, shop_id);
  CREATE TABLE IF NOT EXISTS accounts (
    uid TEXT PRIMARY KEY,
    email TEXT UNIQUE,
    password_hash TEXT,
    firebase_hash TEXT,
    firebase_salt TEXT,
    disabled INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS sessions (
    id TEXT PRIMARY KEY,
    uid TEXT NOT NULL,
    token_hash TEXT NOT NULL,
    expires_at TEXT NOT NULL,
    created_at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_sessions_uid ON sessions (uid);
  CREATE TABLE IF NOT EXISTS trial_devices (
    device_fingerprint TEXT PRIMARY KEY,
    device_id TEXT NOT NULL,
    first_installed_at TEXT NOT NULL,
    trial_started_at TEXT NOT NULL,
    trial_ends_at TEXT NOT NULL,
    trial_days INTEGER NOT NULL,
    status TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS license_activations (
    id TEXT PRIMARY KEY,
    license_id TEXT NOT NULL,
    shop_id TEXT,
    uid TEXT NOT NULL,
    device_id TEXT NOT NULL,
    device_fingerprint TEXT NOT NULL,
    plan TEXT,
    max_devices INTEGER NOT NULL DEFAULT 1,
    max_users INTEGER,
    max_branches INTEGER,
    status TEXT NOT NULL,
    expires_at TEXT,
    activated_at TEXT NOT NULL,
    deactivated_at TEXT,
    last_seen_at TEXT NOT NULL,
    payload_fingerprint TEXT,
    meta_json TEXT
  );
  CREATE INDEX IF NOT EXISTS idx_lic_act_license ON license_activations (license_id, status);
  CREATE INDEX IF NOT EXISTS idx_lic_act_shop ON license_activations (shop_id, status);
  CREATE UNIQUE INDEX IF NOT EXISTS idx_lic_act_device ON license_activations (license_id, device_id);
  CREATE TABLE IF NOT EXISTS license_events (
    id TEXT PRIMARY KEY,
    license_id TEXT NOT NULL,
    activation_id TEXT,
    event_type TEXT NOT NULL,
    uid TEXT,
    detail_json TEXT,
    created_at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_lic_events_license ON license_events (license_id, created_at);
  CREATE TABLE IF NOT EXISTS license_status (
    license_id TEXT PRIMARY KEY,
    status TEXT NOT NULL,
    reason TEXT,
    updated_by TEXT,
    updated_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS mail_codes (
    code_key TEXT PRIMARY KEY,
    hash TEXT NOT NULL,
    expires_at INTEGER NOT NULL,
    sent_at INTEGER NOT NULL,
    tries INTEGER NOT NULL,
    sends_json TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS vendor_leads (
    id TEXT PRIMARY KEY,
    company_name TEXT NOT NULL,
    contact_name TEXT,
    phone TEXT,
    email TEXT,
    stage TEXT NOT NULL,
    payment_status TEXT NOT NULL,
    plan_interest TEXT NOT NULL,
    amount_aed REAL,
    next_follow_up_at TEXT,
    notes TEXT,
    shop_id TEXT,
    license_id TEXT,
    license_key TEXT,
    license_expires_at TEXT,
    license_issued_at TEXT,
    device_id TEXT,
    device_fingerprint TEXT,
    max_devices INTEGER,
    source TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_vendor_leads_stage ON vendor_leads (stage, updated_at);
  CREATE INDEX IF NOT EXISTS idx_vendor_leads_follow ON vendor_leads (next_follow_up_at);
  CREATE INDEX IF NOT EXISTS idx_vendor_leads_fp ON vendor_leads (device_fingerprint);
  CREATE INDEX IF NOT EXISTS idx_vendor_leads_license ON vendor_leads (license_id);
  CREATE INDEX IF NOT EXISTS idx_vendor_leads_shop ON vendor_leads (shop_id);
`;

function toVendorLead(row) {
  if (!row) return null;
  return {
    id: row.id,
    companyName: row.company_name,
    contactName: row.contact_name,
    phone: row.phone,
    email: row.email,
    stage: row.stage,
    paymentStatus: row.payment_status,
    planInterest: row.plan_interest,
    amountAed: row.amount_aed == null ? null : Number(row.amount_aed),
    nextFollowUpAt: row.next_follow_up_at,
    notes: row.notes,
    shopId: row.shop_id,
    licenseId: row.license_id,
    licenseKey: row.license_key,
    licenseExpiresAt: row.license_expires_at,
    licenseIssuedAt: row.license_issued_at,
    deviceId: row.device_id,
    deviceFingerprint: row.device_fingerprint,
    maxDevices: row.max_devices == null ? null : Number(row.max_devices),
    source: row.source,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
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

export function createSqliteDb(file) {
  if (file !== ":memory:") fs.mkdirSync(path.dirname(path.resolve(file)), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec(SCHEMA);
  {
    const cols = db.prepare("PRAGMA table_info(vendor_leads)").all().map((c) => c.name);
    if (!cols.includes("max_devices")) {
      db.exec("ALTER TABLE vendor_leads ADD COLUMN max_devices INTEGER");
    }
  }

  const st = {
    getDoc: db.prepare("SELECT * FROM documents WHERE collection = ? AND id = ?"),
    listByShop: db.prepare("SELECT * FROM documents WHERE collection = ? AND shop_id = ?"),
    listAll: db.prepare("SELECT * FROM documents WHERE collection = ?"),
    putDoc: db.prepare(`
      INSERT INTO documents (collection, id, shop_id, data, version, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT (collection, id) DO UPDATE SET
        shop_id = excluded.shop_id, data = excluded.data, version = excluded.version, updated_at = excluded.updated_at
    `),
    deleteDoc: db.prepare("DELETE FROM documents WHERE collection = ? AND id = ?"),
    accountByEmail: db.prepare("SELECT * FROM accounts WHERE email = ?"),
    accountByUid: db.prepare("SELECT * FROM accounts WHERE uid = ?"),
    insertAccount: db.prepare(`
      INSERT INTO accounts (uid, email, password_hash, firebase_hash, firebase_salt, disabled, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `),
    setPassword: db.prepare("UPDATE accounts SET password_hash = ?, firebase_hash = NULL, firebase_salt = NULL, updated_at = ? WHERE uid = ?"),
    insertSession: db.prepare("INSERT INTO sessions (id, uid, token_hash, expires_at, created_at) VALUES (?, ?, ?, ?, ?)"),
    getSession: db.prepare("SELECT * FROM sessions WHERE id = ?"),
    deleteSession: db.prepare("DELETE FROM sessions WHERE id = ?"),
    deleteSessionsForUid: db.prepare("DELETE FROM sessions WHERE uid = ?"),
    getTrialDevice: db.prepare("SELECT * FROM trial_devices WHERE device_fingerprint = ?"),
    insertTrialDevice: db.prepare(`
      INSERT INTO trial_devices (
        device_fingerprint, device_id, first_installed_at, trial_started_at,
        trial_ends_at, trial_days, status, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `),
    getLicenseActivationByDevice: db.prepare(
      "SELECT * FROM license_activations WHERE license_id = ? AND device_id = ?"
    ),
    listActiveLicenseActivations: db.prepare(
      "SELECT * FROM license_activations WHERE license_id = ? AND status = 'active'"
    ),
    listActiveLicenseActivationsByShop: db.prepare(
      "SELECT * FROM license_activations WHERE shop_id = ? AND status = 'active'"
    ),
    listActiveLicenseActivationsByFingerprint: db.prepare(
      "SELECT * FROM license_activations WHERE lower(device_fingerprint) = lower(?) AND status = 'active' ORDER BY COALESCE(last_seen_at, activated_at) DESC"
    ),
    listRecentLicenseActivations: db.prepare(
      "SELECT * FROM license_activations ORDER BY COALESCE(last_seen_at, activated_at) DESC LIMIT ?"
    ),
    insertLicenseActivation: db.prepare(`
      INSERT INTO license_activations (
        id, license_id, shop_id, uid, device_id, device_fingerprint, plan,
        max_devices, max_users, max_branches, status, expires_at, activated_at,
        deactivated_at, last_seen_at, payload_fingerprint, meta_json
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `),
    updateLicenseActivation: db.prepare(`
      UPDATE license_activations SET
        shop_id = ?, uid = ?, device_fingerprint = ?, plan = ?, max_devices = ?,
        max_users = ?, max_branches = ?, status = ?, expires_at = ?,
        deactivated_at = ?, last_seen_at = ?, payload_fingerprint = ?, meta_json = ?
      WHERE id = ?
    `),
    insertLicenseEvent: db.prepare(`
      INSERT INTO license_events (id, license_id, activation_id, event_type, uid, detail_json, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `),
    listLicenseEvents: db.prepare(
      "SELECT * FROM license_events WHERE license_id = ? ORDER BY created_at DESC LIMIT ?"
    ),
    getLicenseStatus: db.prepare("SELECT * FROM license_status WHERE license_id = ?"),
    upsertLicenseStatus: db.prepare(`
      INSERT INTO license_status (license_id, status, reason, updated_by, updated_at)
      VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(license_id) DO UPDATE SET
        status = excluded.status, reason = excluded.reason,
        updated_by = excluded.updated_by, updated_at = excluded.updated_at
    `),
    deleteLicenseStatus: db.prepare("DELETE FROM license_status WHERE license_id = ?"),
    getMailCode: db.prepare("SELECT * FROM mail_codes WHERE code_key = ?"),
    upsertMailCode: db.prepare(`
      INSERT INTO mail_codes (code_key, hash, expires_at, sent_at, tries, sends_json)
      VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT(code_key) DO UPDATE SET
        hash = excluded.hash, expires_at = excluded.expires_at, sent_at = excluded.sent_at,
        tries = excluded.tries, sends_json = excluded.sends_json
    `),
    deleteMailCodesBefore: db.prepare("DELETE FROM mail_codes WHERE sent_at < ?"),
    getVendorLead: db.prepare("SELECT * FROM vendor_leads WHERE id = ?"),
    getVendorLeadByFingerprint: db.prepare(
      "SELECT * FROM vendor_leads WHERE lower(device_fingerprint) = lower(?) ORDER BY updated_at DESC LIMIT 1"
    ),
    getVendorLeadByLicenseId: db.prepare(
      "SELECT * FROM vendor_leads WHERE license_id = ? ORDER BY updated_at DESC LIMIT 1"
    ),
    getVendorLeadByShopId: db.prepare(
      "SELECT * FROM vendor_leads WHERE shop_id = ? ORDER BY updated_at DESC LIMIT 1"
    ),
    getVendorLeadByPhone: db.prepare(
      "SELECT * FROM vendor_leads WHERE phone = ? ORDER BY updated_at DESC LIMIT 1"
    ),
    getVendorLeadByEmail: db.prepare(
      "SELECT * FROM vendor_leads WHERE lower(email) = lower(?) ORDER BY updated_at DESC LIMIT 1"
    ),
    insertVendorLead: db.prepare(`
      INSERT INTO vendor_leads (
        id, company_name, contact_name, phone, email, stage, payment_status, plan_interest,
        amount_aed, next_follow_up_at, notes, shop_id, license_id, license_key, license_expires_at,
        license_issued_at, device_id, device_fingerprint, max_devices, source, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `),
    updateVendorLead: db.prepare(`
      UPDATE vendor_leads SET
        company_name=?, contact_name=?, phone=?, email=?, stage=?, payment_status=?,
        plan_interest=?, amount_aed=?, next_follow_up_at=?, notes=?, shop_id=?, license_id=?,
        license_key=?, license_expires_at=?, license_issued_at=?,
        device_id=?, device_fingerprint=?, max_devices=?, source=?, updated_at=?
      WHERE id=?
    `),
    deleteVendorLead: db.prepare("DELETE FROM vendor_leads WHERE id = ?"),
  };

  function toLicenseEvent(row) {
    return {
      id: row.id,
      licenseId: row.license_id,
      activationId: row.activation_id,
      eventType: row.event_type,
      uid: row.uid,
      detail: row.detail_json ? JSON.parse(row.detail_json) : null,
      createdAt: row.created_at,
    };
  }

  function toMailCode(row) {
    if (!row) return null;
    return {
      key: row.code_key,
      hash: row.hash,
      expiresAt: Number(row.expires_at),
      sentAt: Number(row.sent_at),
      tries: Number(row.tries),
      sends: JSON.parse(row.sends_json || "[]"),
    };
  }

  function toLicenseStatus(row) {
    if (!row) return null;
    return {
      licenseId: row.license_id,
      status: row.status,
      reason: row.reason,
      updatedBy: row.updated_by,
      updatedAt: row.updated_at,
    };
  }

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

  const writer = {
    async putDoc(r) {
      st.putDoc.run(r.collection, r.id, r.shopId ?? null, JSON.stringify(r.data), r.version, r.createdAt, r.updatedAt);
    },
    async putDocs(rows) {
      for (const r of rows) await writer.putDoc(r);
    },
    async deleteDoc(collection, id) {
      st.deleteDoc.run(collection, id);
    },
  };

  return {
    driver: "sqlite",
    async getDoc(collection, id) {
      return toDocRow(st.getDoc.get(collection, id));
    },
    async getDocs(collection, ids) {
      return ids.map((id) => toDocRow(st.getDoc.get(collection, id))).filter(Boolean);
    },
    async listDocs(collection, shopId) {
      const rows = shopId === undefined ? st.listAll.all(collection) : st.listByShop.all(collection, shopId);
      return rows.map(toDocRow);
    },
    async tx(fn) {
      db.exec("BEGIN");
      try {
        const result = await fn(writer);
        db.exec("COMMIT");
        return result;
      } catch (error) {
        db.exec("ROLLBACK");
        throw error;
      }
    },
    async findAccountByEmail(email) {
      return toAccount(st.accountByEmail.get(email));
    },
    async findAccountByUid(uid) {
      return toAccount(st.accountByUid.get(uid));
    },
    async insertAccount(a) {
      st.insertAccount.run(a.uid, a.email, a.passwordHash ?? null, a.firebaseHash ?? null, a.firebaseSalt ?? null, a.disabled ? 1 : 0, a.createdAt, a.updatedAt);
    },
    async setPassword(uid, passwordHash, now) {
      st.setPassword.run(passwordHash, now, uid);
    },
    async insertSession(s) {
      st.insertSession.run(s.id, s.uid, s.tokenHash, s.expiresAt, s.createdAt);
    },
    async getSession(id) {
      const row = st.getSession.get(id);
      return row ? { id: row.id, uid: row.uid, tokenHash: row.token_hash, expiresAt: row.expires_at } : null;
    },
    async deleteSession(id) {
      st.deleteSession.run(id);
    },
    async deleteSessionsForUid(uid) {
      st.deleteSessionsForUid.run(uid);
    },
    async getTrialDevice(deviceFingerprint) {
      const row = st.getTrialDevice.get(deviceFingerprint);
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
      st.insertTrialDevice.run(
        record.deviceFingerprint,
        record.deviceId,
        record.firstInstalledAt,
        record.trialStartedAt,
        record.trialEndsAt,
        record.trialDays,
        record.status,
        record.createdAt,
        record.updatedAt
      );
    },
    async getLicenseActivationByDevice(licenseId, deviceId) {
      return toLicenseActivation(st.getLicenseActivationByDevice.get(licenseId, deviceId));
    },
    async listActiveLicenseActivations(licenseId) {
      return st.listActiveLicenseActivations.all(licenseId).map(toLicenseActivation);
    },
    async listActiveLicenseActivationsByShop(shopId) {
      return st.listActiveLicenseActivationsByShop.all(shopId).map(toLicenseActivation);
    },
    async listActiveLicenseActivationsByFingerprint(deviceFingerprint) {
      const fp = String(deviceFingerprint || "").trim();
      if (!fp) return [];
      return st.listActiveLicenseActivationsByFingerprint.all(fp).map(toLicenseActivation);
    },
    async listRecentLicenseActivations(limit = 50) {
      const n = Math.min(200, Math.max(1, Number(limit) || 50));
      return st.listRecentLicenseActivations.all(n).map(toLicenseActivation);
    },
    async upsertLicenseActivation(record) {
      const existing = toLicenseActivation(st.getLicenseActivationByDevice.get(record.licenseId, record.deviceId));
      if (existing) {
        st.updateLicenseActivation.run(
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
          existing.id
        );
        return { ...existing, ...record, id: existing.id };
      }
      st.insertLicenseActivation.run(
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
        record.meta ? JSON.stringify(record.meta) : null
      );
      return record;
    },
    async insertLicenseEvent(event) {
      st.insertLicenseEvent.run(
        event.id,
        event.licenseId,
        event.activationId ?? null,
        event.eventType,
        event.uid ?? null,
        event.detail ? JSON.stringify(event.detail) : null,
        event.createdAt
      );
    },
    async listLicenseEvents(licenseId, limit = 100) {
      const n = Math.min(Math.max(Number(limit) || 100, 1), 500);
      return st.listLicenseEvents.all(licenseId, n).map(toLicenseEvent);
    },
    async getLicenseStatus(licenseId) {
      return toLicenseStatus(st.getLicenseStatus.get(licenseId));
    },
    async setLicenseStatus({ licenseId, status, reason, updatedBy, updatedAt }) {
      if (status === "active") {
        st.deleteLicenseStatus.run(licenseId);
        return null;
      }
      st.upsertLicenseStatus.run(licenseId, status, reason ?? null, updatedBy ?? null, updatedAt);
      return toLicenseStatus(st.getLicenseStatus.get(licenseId));
    },
    async getMailCode(key) {
      return toMailCode(st.getMailCode.get(key));
    },
    async putMailCode({ key, hash, expiresAt, sentAt, tries, sends }) {
      st.upsertMailCode.run(key, hash, expiresAt, sentAt, tries, JSON.stringify(sends || []));
    },
    async deleteMailCodesBefore(sentBefore) {
      st.deleteMailCodesBefore.run(sentBefore);
    },
    async getVendorLead(id) {
      return toVendorLead(st.getVendorLead.get(id));
    },
    async findVendorLeadByDeviceFingerprint(deviceFingerprint) {
      const fp = String(deviceFingerprint || "").trim();
      if (!fp) return null;
      return toVendorLead(st.getVendorLeadByFingerprint.get(fp));
    },
    async findVendorLeadByLicenseId(licenseId) {
      const id = String(licenseId || "").trim();
      if (!id) return null;
      return toVendorLead(st.getVendorLeadByLicenseId.get(id));
    },
    async findVendorLeadByShopId(shopId) {
      const id = String(shopId || "").trim();
      if (!id) return null;
      return toVendorLead(st.getVendorLeadByShopId.get(id));
    },
    async findVendorLeadByPhone(phone) {
      const p = String(phone || "").trim();
      if (!p) return null;
      return toVendorLead(st.getVendorLeadByPhone.get(p));
    },
    async findVendorLeadByEmail(email) {
      const e = String(email || "").trim();
      if (!e) return null;
      return toVendorLead(st.getVendorLeadByEmail.get(e));
    },
    async listVendorLeads({ stage = null, q = null, limit = 200 } = {}) {
      const n = Math.min(500, Math.max(1, Number(limit) || 200));
      let rows;
      if (stage && q) {
        const like = `%${q}%`;
        rows = db
          .prepare(
            `SELECT * FROM vendor_leads
             WHERE stage = ?
               AND (company_name LIKE ? OR contact_name LIKE ? OR phone LIKE ? OR email LIKE ? OR notes LIKE ?
                    OR license_id LIKE ? OR license_key LIKE ? OR shop_id LIKE ?
                    OR device_id LIKE ? OR device_fingerprint LIKE ?)
             ORDER BY COALESCE(next_follow_up_at, '9999'), updated_at DESC LIMIT ?`
          )
          .all(stage, like, like, like, like, like, like, like, like, like, like, n);
      } else if (stage) {
        rows = db
          .prepare(
            `SELECT * FROM vendor_leads WHERE stage = ?
             ORDER BY COALESCE(next_follow_up_at, '9999'), updated_at DESC LIMIT ?`
          )
          .all(stage, n);
      } else if (q) {
        const like = `%${q}%`;
        rows = db
          .prepare(
            `SELECT * FROM vendor_leads
             WHERE company_name LIKE ? OR contact_name LIKE ? OR phone LIKE ? OR email LIKE ? OR notes LIKE ?
                OR license_id LIKE ? OR license_key LIKE ? OR shop_id LIKE ?
                OR device_id LIKE ? OR device_fingerprint LIKE ?
             ORDER BY COALESCE(next_follow_up_at, '9999'), updated_at DESC LIMIT ?`
          )
          .all(like, like, like, like, like, like, like, like, like, like, n);
      } else {
        rows = db
          .prepare(
            `SELECT * FROM vendor_leads
             ORDER BY COALESCE(next_follow_up_at, '9999'), updated_at DESC LIMIT ?`
          )
          .all(n);
      }
      return rows.map(toVendorLead);
    },
    async upsertVendorLead(record) {
      const existing = await this.getVendorLead(record.id);
      if (existing) {
        st.updateVendorLead.run(
          record.companyName,
          record.contactName ?? null,
          record.phone ?? null,
          record.email ?? null,
          record.stage,
          record.paymentStatus,
          record.planInterest,
          record.amountAed ?? null,
          record.nextFollowUpAt ?? null,
          record.notes ?? null,
          record.shopId ?? null,
          record.licenseId ?? null,
          record.licenseKey ?? null,
          record.licenseExpiresAt ?? null,
          record.licenseIssuedAt ?? null,
          record.deviceId ?? null,
          record.deviceFingerprint ?? null,
          record.maxDevices ?? null,
          record.source ?? null,
          record.updatedAt,
          record.id
        );
        return { ...existing, ...record };
      }
      st.insertVendorLead.run(
        record.id,
        record.companyName,
        record.contactName ?? null,
        record.phone ?? null,
        record.email ?? null,
        record.stage,
        record.paymentStatus,
        record.planInterest,
        record.amountAed ?? null,
        record.nextFollowUpAt ?? null,
        record.notes ?? null,
        record.shopId ?? null,
        record.licenseId ?? null,
        record.licenseKey ?? null,
        record.licenseExpiresAt ?? null,
        record.licenseIssuedAt ?? null,
        record.deviceId ?? null,
        record.deviceFingerprint ?? null,
        record.maxDevices ?? null,
        record.source ?? null,
        record.createdAt,
        record.updatedAt
      );
      return record;
    },
    async deleteVendorLead(id) {
      st.deleteVendorLead.run(id);
    },
    async close() {
      db.close();
    },
  };
}
