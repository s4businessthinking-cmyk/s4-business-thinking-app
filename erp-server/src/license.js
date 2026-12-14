import { randomUUID, timingSafeEqual } from "node:crypto";
import { fail } from "./errors.js";
import {
  LICENSE_GRACE_MS_DEFAULT,
  entitlementOf as entitlementOfRow,
  buildLicenseEnforceDryRun,
  isExpired,
  nextLicenseAdminStatus,
} from "./licensePolicy.js";

function adminTokenMatches(expected, provided) {
  const a = Buffer.from(String(expected || ""), "utf8");
  const b = Buffer.from(String(provided || ""), "utf8");
  if (!a.length || a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

/** A key whose period has not ended, to the millisecond (a key that ended an hour ago is not handed out). */
function keyStillRuns(expiresAt, plan, now = Date.now()) {
  if (String(plan || "").toUpperCase() === "LIFETIME" || expiresAt == null || expiresAt === "") return true;
  const t = Date.parse(String(expiresAt));
  return Number.isFinite(t) && t > now;
}

function asInt(v, fallback) {
  const n = Number(v);
  return Number.isFinite(n) && n >= 1 ? Math.floor(n) : fallback;
}

export function createLicenseService({ cfg, db, store, vendorDeskSync = null }) {
  const revoked = new Set(
    String(cfg.revokedLicenseIds || "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean)
  );
  const graceMs = Number(cfg.licenseGraceMs || LICENSE_GRACE_MS_DEFAULT);
  const enforce = cfg.licenseEnforce === true;
  const policyOpts = (licenseStatuses = new Map()) => ({ revokedIds: revoked, licenseStatuses, graceMs });

  const entitlementOf = (row, licenseStatuses) => entitlementOfRow(row, policyOpts(licenseStatuses));

  /** Operator-set suspended/revoked status per licenseId (license_status table). */
  async function licenseStatusesFor(rows) {
    const out = new Map();
    if (!db.getLicenseStatus) return out;
    const ids = [...new Set(rows.map((r) => String(r?.licenseId || "")).filter(Boolean))];
    for (const id of ids) {
      const st = await db.getLicenseStatus(id);
      if (st?.status) out.set(id, st.status);
    }
    return out;
  }

  async function entitlementsOf(rows) {
    const statuses = await licenseStatusesFor(rows);
    return rows.map((row) => entitlementOf(row, statuses));
  }

  async function adminStatusOf(licenseId) {
    if (!licenseId || !db.getLicenseStatus) return null;
    return (await db.getLicenseStatus(licenseId))?.status || null;
  }

  async function assertLicenseUsable(licenseId) {
    const st = await adminStatusOf(licenseId);
    if (revoked.has(licenseId) || st === "revoked") fail("permission-denied", "license revoked");
    if (st === "suspended") fail("permission-denied", "license suspended. Contact S4 support.");
  }

  return {
    requireAdmin(req) {
      const configured = String(cfg.adminToken || "");
      if (!configured) fail("unavailable", "Admin API disabled (set S4_ADMIN_TOKEN).");
      const header = String(req.headers["x-s4-admin-token"] || "");
      const bearer = String(req.headers.authorization || "");
      const provided = header || (bearer.startsWith("Bearer ") ? bearer.slice(7) : "");
      if (!adminTokenMatches(configured, provided)) fail("unauthenticated", "Admin token required.");
    },

    async adminListActivations(req, { limit } = {}) {
      this.requireAdmin(req);
      const rows = await db.listRecentLicenseActivations(limit);
      return {
        ok: true,
        count: rows.length,
        activations: await entitlementsOf(rows),
      };
    },

    /**
     * Operator suspend / reactivate / revoke for a whole licenseId. Persistent (survives restart),
     * audited in license_events, and not overridable by device heartbeats. Revoked is terminal.
     */
    async adminSetLicenseStatus(req, body = {}) {
      this.requireAdmin(req);
      const licenseId = String(body.licenseId || "").trim();
      const action = String(body.action || "").trim();
      const reason = String(body.reason || "").trim().slice(0, 500);
      if (!licenseId || licenseId.length > 128) fail("invalid-argument", "licenseId is required");
      if (!["suspend", "reactivate", "revoke"].includes(action)) {
        fail("invalid-argument", "action must be one of: suspend, reactivate, revoke");
      }
      if (!reason) fail("invalid-argument", "reason is required");
      const current = (await adminStatusOf(licenseId)) || "active";
      const next = nextLicenseAdminStatus(current, action);
      if (!next) fail("failed-precondition", `Cannot ${action} a license that is ${current}.`);

      const now = new Date().toISOString();
      await db.setLicenseStatus({ licenseId, status: next, reason, updatedBy: "s4-admin", updatedAt: now });
      await db.insertLicenseEvent({
        id: randomUUID(),
        licenseId,
        activationId: null,
        eventType: `admin_${action}`,
        uid: "s4-admin",
        detail: { from: current, to: next, reason },
        createdAt: now,
      });
      return { ok: true, licenseId, previousStatus: current, licenseStatus: next, reason, updatedAt: now };
    },

    /**
     * Operator: deactivate one device activation row (status=deactivated).
     * Use to remove seed/junk devices from Vendor Desk without revoking a whole licenseId.
     */
    async adminDeactivateDevice(req, body = {}) {
      this.requireAdmin(req);
      const licenseId = String(body.licenseId || "").trim();
      const deviceId = String(body.deviceId || "").trim();
      const reason = String(body.reason || "").trim().slice(0, 500);
      if (!licenseId || !deviceId) fail("invalid-argument", "licenseId and deviceId are required");
      if (!reason) fail("invalid-argument", "reason is required");

      const existing = await db.getLicenseActivationByDevice(licenseId, deviceId);
      if (!existing) fail("not-found", "activation not found");
      if (existing.status === "deactivated") {
        return { ok: true, licenseId, deviceId, activationStatus: "deactivated", already: true };
      }

      const now = new Date().toISOString();
      const saved = await db.upsertLicenseActivation({
        ...existing,
        status: "deactivated",
        deactivatedAt: now,
        lastSeenAt: now,
      });
      await db.insertLicenseEvent({
        id: randomUUID(),
        licenseId,
        activationId: saved.id,
        eventType: "admin_deactivate_device",
        uid: "s4-admin",
        detail: { deviceId, shopId: existing.shopId || null, reason },
        createdAt: now,
      });
      return { ok: true, licenseId, deviceId, shopId: existing.shopId || null, activationStatus: "deactivated", reason, updatedAt: now };
    },

    async adminLicenseEvents(req, { licenseId, limit } = {}) {
      this.requireAdmin(req);
      const id = String(licenseId || "").trim();
      if (!id) fail("invalid-argument", "licenseId is required");
      const statusDetail = await db.getLicenseStatus(id);
      const events = await db.listLicenseEvents(id, limit);
      return { ok: true, licenseId: id, licenseStatus: statusDetail?.status || "active", statusDetail, events };
    },

    /** Read-only: what S4_LICENSE_ENFORCE=1 would do per shop. Does not enable enforce. */
    async adminLicenseDryRun(req) {
      this.requireAdmin(req);
      const shops = await db.listDocs("shops");
      const activationsByShopId = new Map();
      for (const shop of shops) {
        const shopId = String(shop.id || "");
        if (!shopId) continue;
        activationsByShopId.set(shopId, await db.listActiveLicenseActivationsByShop(shopId));
      }
      const statuses = await licenseStatusesFor([...activationsByShopId.values()].flat());
      return buildLicenseEnforceDryRun({
        shops,
        activationsByShopId,
        opts: policyOpts(statuses),
      });
    },

    async checkLicense(uid, { licenseId, shopId } = {}) {
      const id = String(licenseId || "").trim();
      if (!id) return { ok: false, reason: "LICENSE_ID_REQUIRED" };
      const active = await db.listActiveLicenseActivations(id);
      const shopActive = shopId ? await db.listActiveLicenseActivationsByShop(String(shopId)) : [];
      const adminStatus = await adminStatusOf(id);
      return {
        ok: true,
        licenseId: id,
        revoked: revoked.has(id) || adminStatus === "revoked",
        suspended: adminStatus === "suspended",
        checkedAt: new Date().toISOString(),
        activeDeviceCount: active.length,
        activations: await entitlementsOf(active),
        shopActivations: await entitlementsOf(shopActive),
        enforce,
        graceMs,
      };
    },

    /**
     * Device pulls a desk-issued signed key (internet required on PC).
     * Auth optional — same trust model as trial resolve (deviceId + fingerprint).
     */
    async pullLicenseForDevice({ deviceId, deviceFingerprint } = {}) {
      const id = String(deviceId || "").trim();
      const fp = String(deviceFingerprint || "").trim().toLowerCase();
      if (!id || fp.length < 16) {
        return { ok: false, reason: "DEVICE_REQUIRED" };
      }

      let licenseKey = "";
      let licenseId = "";
      let plan = "";
      let expiresAt = null;
      let maxDevices = null;
      let shopName = "";
      let phone = "";
      let source = "";

      if (db.findVendorLeadByDeviceFingerprint) {
        const lead = await db.findVendorLeadByDeviceFingerprint(fp);
        if (lead?.licenseKey && String(lead.deviceId || "") === id) {
          if (keyStillRuns(lead.licenseExpiresAt, lead.planInterest)) {
            licenseKey = String(lead.licenseKey);
            licenseId = String(lead.licenseId || "");
            plan = String(lead.planInterest || "");
            expiresAt = lead.licenseExpiresAt || null;
            maxDevices = lead.maxDevices;
            shopName = lead.companyName || "";
            phone = lead.phone || "";
            source = "vendor_lead";
          }
        }
      }

      if (!licenseKey && db.listActiveLicenseActivationsByFingerprint) {
        const rows = await db.listActiveLicenseActivationsByFingerprint(fp);
        // An old ended row for the same device must not hide the renewed one: take the live key that ends last.
        const endOf = (r) => (r.expiresAt ? Date.parse(String(r.expiresAt)) : Infinity);
        const hit = rows
          .filter((r) => String(r.deviceId || "") === id && r.meta?.licenseKey && keyStillRuns(r.expiresAt, r.plan))
          .sort((a, b) => endOf(b) - endOf(a))[0];
        if (hit) {
          {
            licenseKey = String(hit.meta.licenseKey);
            licenseId = String(hit.licenseId || "");
            plan = String(hit.plan || "");
            expiresAt = hit.expiresAt || null;
            maxDevices = hit.maxDevices;
            shopName = hit.meta?.shopName || "";
            phone = hit.meta?.phone || "";
            source = "activation_meta";
          }
        }
      }

      if (!licenseKey) {
        return { ok: true, found: false, deviceId: id, deviceFingerprint: fp };
      }

      // Never hand out a key the operator has suspended or revoked.
      const pulledStatus = await adminStatusOf(licenseId);
      if (licenseId && (revoked.has(licenseId) || pulledStatus === "suspended" || pulledStatus === "revoked")) {
        // The device may have no server login (it started while offline), so the status call is closed to it.
        // Naming the held licence here lets that device lock as well.
        return {
          ok: true,
          found: false,
          blocked: true,
          blockedLicenseId: licenseId,
          blockedStatus: pulledStatus === "suspended" ? "suspended" : "revoked",
          deviceId: id,
          deviceFingerprint: fp,
        };
      }

      return {
        ok: true,
        found: true,
        licenseKey,
        licenseId,
        plan,
        expiresAt,
        maxDevices,
        shopName,
        phone,
        deviceId: id,
        deviceFingerprint: fp,
        source,
        pulledAt: new Date().toISOString(),
      };
    },

    async activateLicense(uid, body = {}) {
      const licenseId = String(body.licenseId || "").trim();
      const deviceId = String(body.deviceId || "").trim();
      const deviceFingerprint = String(body.deviceFingerprint || "").trim();
      if (!licenseId || !deviceId || !deviceFingerprint) {
        fail("invalid-argument", "licenseId, deviceId and deviceFingerprint are required");
      }
      await assertLicenseUsable(licenseId);

      const maxDevices = asInt(body.maxDevices, 1);
      const maxUsers = body.maxUsers == null || body.maxUsers === "" ? null : asInt(body.maxUsers, null);
      const maxBranches = body.maxBranches == null || body.maxBranches === "" ? null : asInt(body.maxBranches, null);
      const plan = String(body.plan || "").trim().toUpperCase() || null;
      const expiresAt = body.expiresAt ? String(body.expiresAt) : null;
      const shopId = body.shopId ? String(body.shopId) : null;
      const payloadFingerprint = body.payloadFingerprint ? String(body.payloadFingerprint) : null;
      const now = new Date().toISOString();

      if (expiresAt && isExpired(expiresAt, 0) && plan !== "LIFETIME") {
        fail("failed-precondition", "license already expired");
      }

      // Prefer shopId from the authenticated member profile when present.
      let boundShopId = shopId;
      if (store) {
        const profile = await store.getDocument(uid, "users", uid);
        if (profile?.data?.shopId) boundShopId = String(profile.data.shopId);
      }

      const existing = await db.getLicenseActivationByDevice(licenseId, deviceId);
      const active = await db.listActiveLicenseActivations(licenseId);
      const otherActive = active.filter((a) => a.deviceId !== deviceId);

      if (!existing || existing.status !== "active") {
        if (otherActive.length >= maxDevices) {
          fail(
            "resource-exhausted",
            `Device limit reached for this license (${maxDevices}). Deactivate another device first.`
          );
        }
      }

      const record = {
        id: existing?.id || randomUUID(),
        licenseId,
        shopId: boundShopId,
        uid,
        deviceId,
        deviceFingerprint,
        plan,
        maxDevices,
        maxUsers,
        maxBranches,
        status: "active",
        expiresAt: plan === "LIFETIME" ? null : expiresAt,
        activatedAt: existing?.activatedAt || now,
        deactivatedAt: null,
        lastSeenAt: now,
        payloadFingerprint,
        meta: {
          features: Array.isArray(body.features) ? body.features.slice(0, 64) : undefined,
          customerName: body.customerName ? String(body.customerName).slice(0, 200) : undefined,
          shopName: body.shopName ? String(body.shopName).slice(0, 200) : undefined,
        },
      };

      const saved = await db.upsertLicenseActivation(record);
      await db.insertLicenseEvent({
        id: randomUUID(),
        licenseId,
        activationId: saved.id,
        eventType: existing ? "reactivate_or_heartbeat" : "activate",
        uid,
        detail: { deviceId, shopId: boundShopId, maxDevices },
        createdAt: now,
      });

      const activeDeviceCount = (await db.listActiveLicenseActivations(licenseId)).length;
      if (vendorDeskSync?.upsertFromActivation) {
        try {
          await vendorDeskSync.upsertFromActivation({
            licenseId,
            licenseKey: body.licenseKey,
            shopId: boundShopId,
            deviceId,
            deviceFingerprint,
            plan,
            maxDevices,
            expiresAt,
            shopName: body.shopName,
            customerName: body.customerName,
            phone: body.phone,
            email: body.email,
          });
        } catch (error) {
          console.warn("[S4 ERP] vendor desk activate sync failed:", error?.message || error);
        }
      }

      return {
        ok: true,
        activationId: saved.id,
        licenseId,
        shopId: boundShopId,
        deviceId,
        state: (await entitlementsOf([saved]))[0].state,
        maxDevices,
        activeDeviceCount,
        activatedAt: saved.activatedAt,
        lastSeenAt: now,
      };
    },

    async deactivateLicense(uid, body = {}) {
      const licenseId = String(body.licenseId || "").trim();
      const deviceId = String(body.deviceId || "").trim();
      if (!licenseId || !deviceId) fail("invalid-argument", "licenseId and deviceId are required");

      const existing = await db.getLicenseActivationByDevice(licenseId, deviceId);
      if (!existing) fail("not-found", "activation not found");
      if (existing.uid !== uid) {
        // Shop owner may release a device bound to their shop.
        let ownerOk = false;
        if (store && existing.shopId) {
          const profile = await store.getDocument(uid, "users", uid);
          ownerOk = profile?.data?.role === "owner" && profile?.data?.shopId === existing.shopId;
        }
        if (!ownerOk) fail("permission-denied", "cannot deactivate another user's device");
      }

      const now = new Date().toISOString();
      const saved = await db.upsertLicenseActivation({
        ...existing,
        status: "deactivated",
        deactivatedAt: now,
        lastSeenAt: now,
      });
      await db.insertLicenseEvent({
        id: randomUUID(),
        licenseId,
        activationId: saved.id,
        eventType: "deactivate",
        uid,
        detail: { deviceId },
        createdAt: now,
      });
      return { ok: true, licenseId, deviceId, activationStatus: "deactivated" };
    },

    /**
     * Count existing shop members before a new users create (call inside store commit lock).
     * No active ledger row or no maxUsers → no limit (pilot compatibility).
     */
    async assertCanAddShopMember(shopId) {
      const id = String(shopId || "");
      if (!id) return;
      const rows = await db.listActiveLicenseActivationsByShop(id);
      const live = (await entitlementsOf(rows)).filter((e) => e.state === "active" || e.state === "grace");
      if (!live.length) return;
      const maxUsers = live.map((e) => e.maxUsers).find((n) => n != null && n >= 1);
      if (maxUsers == null) return;
      const allUsers = await db.listDocs("users");
      const count = allUsers.filter(
        (r) => r?.data?.shopId === id && r?.data?.isDeleted !== true && r?.data?.disabled !== true
      ).length;
      if (count >= maxUsers) {
        fail("resource-exhausted", `User limit reached for this license (${maxUsers}).`);
      }
    },

    /** Count branch company files (`{parent}-bf-*`) before creating another. */
    async assertCanAddBranch(parentShopId) {
      const parent = String(parentShopId || "");
      if (!parent) return;
      const rows = await db.listActiveLicenseActivationsByShop(parent);
      const live = (await entitlementsOf(rows)).filter((e) => e.state === "active" || e.state === "grace");
      if (!live.length) return;
      const maxBranches = live.map((e) => e.maxBranches).find((n) => n != null && n >= 1);
      if (maxBranches == null) return;
      const shops = await db.listDocs("shops");
      const prefix = `${parent}-bf-`;
      const count = shops.filter((r) => String(r.id || "").startsWith(prefix)).length;
      if (count >= maxBranches) {
        fail("resource-exhausted", `Branch limit reached for this license (${maxBranches}).`);
      }
    },

    /** Used by HTTP layer when S4_LICENSE_ENFORCE=1. Legacy shops with no ledger row remain allowed. */
    async assertShopEntitled(uid) {
      if (!enforce) return { ok: true, enforced: false };
      if (!store) return { ok: true, enforced: false, reason: "NO_STORE" };
      const profile = await store.getDocument(uid, "users", uid);
      const shopId = profile?.data?.shopId ? String(profile.data.shopId) : "";
      if (!shopId) return { ok: true, enforced: true, reason: "NO_SHOP_YET" };

      const rows = await db.listActiveLicenseActivationsByShop(shopId);
      if (!rows.length) {
        // Compatibility: pilots without a server ledger entry keep access until dry-run cutover.
        return { ok: true, enforced: true, reason: "NO_SERVER_LICENSE_COMPAT" };
      }

      const entitlements = await entitlementsOf(rows);
      const live = entitlements.filter((e) => e.state === "active" || e.state === "grace");
      if (!live.length) {
        const top = entitlements[0];
        fail("permission-denied", `Shop license is ${top.state}. Renew or contact S4 support.`);
      }
      return { ok: true, enforced: true, entitlement: live[0] };
    },
  };
}
