import { randomUUID } from "node:crypto";

function trim(v, max) {
  const s = String(v ?? "").trim();
  return s ? s.slice(0, max) : "";
}

function shortFp(fp) {
  const s = String(fp || "").replace(/[^a-fA-F0-9]/g, "");
  return (s.slice(0, 8) || "device").toUpperCase();
}

function preferText(next, prev, max) {
  const n = trim(next, max);
  if (n) return n;
  return prev || null;
}

function preferId(next, prev) {
  const n = trim(next, 191);
  if (n) return n;
  return prev || null;
}

/**
 * Keep Vendor Desk in sync with live installs (trial) and license activations.
 * Matching order: licenseId → shopId → deviceFingerprint → create.
 */
export function createVendorDeskSync({ db }) {
  async function findLead({ licenseId, shopId, deviceFingerprint, phone, email } = {}) {
    if (licenseId && db.findVendorLeadByLicenseId) {
      const hit = await db.findVendorLeadByLicenseId(licenseId);
      if (hit) return hit;
    }
    if (shopId && db.findVendorLeadByShopId) {
      const hit = await db.findVendorLeadByShopId(shopId);
      if (hit) return hit;
    }
    if (deviceFingerprint && db.findVendorLeadByDeviceFingerprint) {
      const hit = await db.findVendorLeadByDeviceFingerprint(deviceFingerprint);
      if (hit) return hit;
    }
    if (phone && db.findVendorLeadByPhone) {
      const hit = await db.findVendorLeadByPhone(phone);
      if (hit && (!hit.shopId || !shopId || hit.shopId === shopId)) return hit;
    }
    if (email && db.findVendorLeadByEmail) {
      const hit = await db.findVendorLeadByEmail(email);
      if (hit && (!hit.shopId || !shopId || hit.shopId === shopId)) return hit;
    }
    return null;
  }

  async function saveLead(record) {
    return db.upsertVendorLead(record);
  }

  return {
    async upsertFromTrial(input = {}) {
      const deviceId = trim(input.deviceId, 128);
      const deviceFingerprint = trim(input.deviceFingerprint, 128).toLowerCase();
      if (!deviceId || !deviceFingerprint) return null;

      const companyFromInput = trim(input.shopName || input.companyName, 200);
      const contactFromInput = trim(input.contactName, 120);
      const phoneFromInput = trim(input.phone || input.mobile, 40);
      const emailFromInput = trim(input.email, 191).toLowerCase();
      const shopIdFromInput = trim(input.shopId, 191);
      const hasContact = !!(companyFromInput || contactFromInput || phoneFromInput || emailFromInput || shopIdFromInput);

      const existing = await findLead({
        shopId: input.shopId,
        deviceFingerprint,
        phone: input.phone || input.mobile,
        email: input.email,
      });

      // Anonymous trial (device only) stays off Vendor Desk until signup sends real contact.
      if (!hasContact && !existing) return null;
      if (!hasContact && existing) return existing;

      const now = new Date().toISOString();
      const existingIsPlaceholder = /^Trial install\b/i.test(String(existing?.companyName || ""));
      const companyName =
        companyFromInput ||
        (!existingIsPlaceholder ? existing?.companyName : "") ||
        `Trial install · ${shortFp(deviceFingerprint)}`;

      const record = {
        id: existing?.id || randomUUID(),
        companyName,
        contactName: preferText(input.contactName, existing?.contactName, 120),
        phone: preferText(input.phone || input.mobile, existing?.phone, 40),
        email: emailFromInput || existing?.email || null,
        stage: existing?.stage && existing.stage !== "lost" ? existing.stage : "demo",
        paymentStatus: existing?.paymentStatus || "unpaid",
        planInterest: existing?.planInterest || "UNDECIDED",
        amountAed: existing?.amountAed ?? null,
        nextFollowUpAt: existing?.nextFollowUpAt ?? null,
        notes: existing?.notes ?? null,
        shopId: preferId(input.shopId, existing?.shopId),
        licenseId: existing?.licenseId ?? null,
        licenseKey: existing?.licenseKey ?? null,
        licenseExpiresAt: existing?.licenseExpiresAt || input.trialEndsAt || null,
        licenseIssuedAt: existing?.licenseIssuedAt ?? null,
        maxDevices: existing?.maxDevices ?? null,
        deviceId,
        deviceFingerprint,
        source: existing?.source || "auto-trial",
        createdAt: existing?.createdAt || now,
        updatedAt: now,
      };

      // Trial window only fills expiry when no paid license expiry is stored yet.
      if (!existing?.licenseKey && !existing?.licenseId && input.trialEndsAt) {
        record.licenseExpiresAt = String(input.trialEndsAt);
      }

      return saveLead(record);
    },

    async upsertFromActivation(input = {}) {
      const licenseId = trim(input.licenseId, 128);
      const deviceId = trim(input.deviceId, 128);
      const deviceFingerprint = trim(input.deviceFingerprint, 128).toLowerCase();
      if (!licenseId || !deviceId || !deviceFingerprint) return null;

      const existing = await findLead({
        licenseId,
        shopId: input.shopId,
        deviceFingerprint,
        phone: input.phone || input.mobile,
        email: input.email,
      });
      const now = new Date().toISOString();
      const companyFromInput = trim(input.shopName || input.companyName || input.customerName, 200);
      const plan = trim(input.plan, 32).toUpperCase() || existing?.planInterest || "YEARLY";
      const maxDevices =
        input.maxDevices == null || input.maxDevices === ""
          ? existing?.maxDevices ?? null
          : Math.max(1, Math.floor(Number(input.maxDevices) || 1));

      const record = {
        id: existing?.id || randomUUID(),
        companyName: companyFromInput || existing?.companyName || `Licensed shop · ${shortFp(deviceFingerprint)}`,
        contactName: preferText(input.customerName || input.contactName, existing?.contactName, 120),
        phone: preferText(input.phone || input.mobile, existing?.phone, 40),
        email: preferText(input.email, existing?.email, 191),
        stage: existing?.stage === "lost" ? "lost" : "won",
        paymentStatus:
          existing?.paymentStatus && existing.paymentStatus !== "unpaid"
            ? existing.paymentStatus
            : existing?.paymentStatus || "paid",
        planInterest: ["MONTHLY", "YEARLY", "LIFETIME"].includes(plan) ? plan : existing?.planInterest || "YEARLY",
        amountAed: existing?.amountAed ?? null,
        nextFollowUpAt: existing?.nextFollowUpAt ?? null,
        notes: existing?.notes ?? null,
        shopId: preferId(input.shopId, existing?.shopId),
        licenseId,
        licenseKey: preferText(input.licenseKey, existing?.licenseKey, 8000),
        licenseExpiresAt:
          plan === "LIFETIME"
            ? null
            : preferText(input.expiresAt, existing?.licenseExpiresAt, 32),
        licenseIssuedAt: existing?.licenseIssuedAt || now,
        maxDevices,
        deviceId,
        deviceFingerprint,
        source: existing?.source?.startsWith("auto-") ? existing.source : existing?.source || "auto-activate",
        createdAt: existing?.createdAt || now,
        updatedAt: now,
      };

      return saveLead(record);
    },

    async upsertFromShop(input = {}) {
      const shopId = trim(input.shopId || input.id, 191);
      if (!shopId) return null;
      const companyName = trim(input.companyName || input.shopName, 200);
      if (!companyName) return null;

      const phone = trim(input.mobile || input.phone, 40);
      const email = trim(input.email, 191);
      const existing = await findLead({ shopId, phone, email });
      const now = new Date().toISOString();
      const record = {
        id: existing?.id || randomUUID(),
        companyName,
        contactName: preferText(input.ownerName || input.contactName, existing?.contactName, 120),
        phone: preferText(phone, existing?.phone, 40),
        email: preferText(email, existing?.email, 191),
        stage: existing?.stage || "demo",
        paymentStatus: existing?.paymentStatus || "unpaid",
        planInterest: existing?.planInterest || "UNDECIDED",
        amountAed: existing?.amountAed ?? null,
        nextFollowUpAt: existing?.nextFollowUpAt ?? null,
        notes: existing?.notes ?? null,
        shopId,
        licenseId: existing?.licenseId ?? null,
        licenseKey: existing?.licenseKey ?? null,
        licenseExpiresAt: existing?.licenseExpiresAt ?? null,
        licenseIssuedAt: existing?.licenseIssuedAt ?? null,
        maxDevices: existing?.maxDevices ?? null,
        deviceId: existing?.deviceId ?? null,
        deviceFingerprint: existing?.deviceFingerprint ?? null,
        source: existing?.source || "auto-shop",
        createdAt: existing?.createdAt || now,
        updatedAt: now,
      };
      return saveLead(record);
    },
  };
}
