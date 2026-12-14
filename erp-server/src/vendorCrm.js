import { randomUUID } from "node:crypto";
import { fail } from "./errors.js";
import { issueSignedLicenseKey, parseLicenseKey } from "./licenseIssue.js";

function isSignedLicenseKey(value) {
  return /^S4-LIC-v1\./.test(String(value || "").trim());
}

async function writeDeskActivation(db, {
  licenseId,
  licenseKey,
  shopId,
  deviceId,
  deviceFingerprint,
  plan,
  expiresAt,
  companyName,
  phone,
  customerName,
  eventType = "vendor_desk_save_key",
  detail = {},
}) {
  const now = new Date().toISOString();
  await db.upsertLicenseActivation({
    id: randomUUID(),
    licenseId,
    shopId,
    uid: "vendor-desk-issue",
    deviceId,
    deviceFingerprint,
    plan,
    maxDevices: 1,
    maxUsers: null,
    maxBranches: null,
    status: "active",
    expiresAt: expiresAt || null,
    activatedAt: now,
    deactivatedAt: null,
    lastSeenAt: now,
    payloadFingerprint: null,
    meta: {
      licenseKey,
      issuedFrom: "vendor-desk",
      shopName: companyName,
      phone,
      customerName,
    },
  });
  await db.insertLicenseEvent({
    id: randomUUID(),
    licenseId,
    activationId: null,
    eventType,
    uid: "vendor-desk-issue",
    detail: { deviceId, shopId, plan, expiresAt: expiresAt || null, autoPull: true, ...detail },
    createdAt: now,
  });
  return now;
}

/** A licence period that has not ended yet. Compared to the millisecond: a key that ended an hour ago is over. */
function licenceAlive(expiresAt, plan, now = Date.now()) {
  if (String(plan || "").toUpperCase() === "LIFETIME" || expiresAt == null || expiresAt === "") return true;
  const t = Date.parse(String(expiresAt));
  return Number.isFinite(t) && t > now;
}

/** The key the desk replaced stops counting as a live device; the reason stays in that licence's history. */
async function retireReplacedActivation(db, { licenseId, deviceId, replacedBy, reason }) {
  if (!licenseId || !deviceId || licenseId === replacedBy) return;
  const old = await db.getLicenseActivationByDevice(licenseId, deviceId);
  if (!old || old.status !== "active") return;
  const now = new Date().toISOString();
  await db.upsertLicenseActivation({ ...old, status: "replaced", deactivatedAt: now, lastSeenAt: now });
  await db.insertLicenseEvent({
    id: randomUUID(),
    licenseId,
    activationId: old.id,
    eventType: "vendor_desk_replaced",
    uid: "vendor-desk-issue",
    detail: { deviceId, replacedBy, reason: reason || null },
    createdAt: now,
  });
}

/**
 * Manual key paste + Save: parse key → set dates/plan/ids → bind device on server ledger.
 */
async function applySavedLicenseKey(db, cfg, lead, { eventType = "vendor_desk_save_key" } = {}) {
  if (!isSignedLicenseKey(lead?.licenseKey)) return lead;

  const parsed = parseLicenseKey(lead.licenseKey, {
    signingJwkPath: cfg?.licenseSigningJwkPath,
    requireSignature: Boolean(String(cfg?.licenseSigningJwkPath || "").trim()),
  });
  const payload = parsed.payload;
  const plan = String(payload.plan || "").trim().toUpperCase() || lead.planInterest || "YEARLY";
  const deviceId = String(payload.deviceId || "").trim();
  const deviceFingerprint = String(payload.deviceFingerprint || "").trim().toLowerCase();
  // shopId optional — manual s4-license-generator keys have no shopId field; device bind is enough for pull.
  const shopId = String(lead.shopId || payload.shopId || "").trim() || null;
  if (lead.deviceId && lead.deviceId !== deviceId) {
    fail("invalid-argument", "Saved key deviceId does not match this lead Device ID");
  }
  if (lead.deviceFingerprint && String(lead.deviceFingerprint).toLowerCase() !== deviceFingerprint) {
    fail("invalid-argument", "Saved key fingerprint does not match this lead Device fingerprint");
  }

  const companyName = String(lead.companyName || payload.shopName || "").trim();
  const phone = String(lead.phone || payload.phone || "").trim();
  const customerName = String(lead.contactName || payload.customerName || companyName).trim();
  const now = await writeDeskActivation(db, {
    licenseId: payload.licenseId,
    licenseKey: parsed.licenseKey,
    shopId,
    deviceId,
    deviceFingerprint,
    plan,
    expiresAt: payload.expiresAt || null,
    companyName,
    phone,
    customerName,
    eventType,
  });

  return {
    ...lead,
    companyName: companyName || lead.companyName,
    phone: phone || lead.phone,
    shopId: shopId || lead.shopId || null,
    deviceId,
    deviceFingerprint,
    licenseId: payload.licenseId,
    licenseKey: parsed.licenseKey,
    licenseExpiresAt: payload.expiresAt || null,
    licenseIssuedAt: payload.issuedAt || now,
    maxDevices: Math.max(1, Math.floor(Number(payload.maxDevices) || 1)),
    planInterest: ["MONTHLY", "YEARLY", "LIFETIME", "CUSTOM"].includes(plan)
      ? plan
      : lead.planInterest || "YEARLY",
    stage: lead.stage === "lost" ? lead.stage : "won",
    paymentStatus: lead.paymentStatus === "unpaid" ? "paid" : lead.paymentStatus,
    updatedAt: now,
  };
}

export const VENDOR_LEAD_STAGES = Object.freeze([
  "inquiry",
  "qualified",
  "demo",
  "proposal",
  "won",
  "lost",
]);

export const VENDOR_PAYMENT_STATUSES = Object.freeze(["unpaid", "partial", "paid", "waived"]);

export const VENDOR_PLAN_INTERESTS = Object.freeze(["MONTHLY", "YEARLY", "LIFETIME", "CUSTOM", "UNDECIDED"]);

function trim(v, max) {
  const s = String(v ?? "").trim();
  return s.slice(0, max);
}

function normalizeStage(v) {
  const s = String(v || "inquiry").trim().toLowerCase();
  if (!VENDOR_LEAD_STAGES.includes(s)) fail("invalid-argument", `stage must be one of: ${VENDOR_LEAD_STAGES.join(", ")}`);
  return s;
}

function normalizePayment(v) {
  const s = String(v || "unpaid").trim().toLowerCase();
  if (!VENDOR_PAYMENT_STATUSES.includes(s)) {
    fail("invalid-argument", `paymentStatus must be one of: ${VENDOR_PAYMENT_STATUSES.join(", ")}`);
  }
  return s;
}

function normalizePlan(v) {
  const s = String(v || "UNDECIDED").trim().toUpperCase();
  if (!VENDOR_PLAN_INTERESTS.includes(s)) {
    fail("invalid-argument", `planInterest must be one of: ${VENDOR_PLAN_INTERESTS.join(", ")}`);
  }
  return s;
}

function parseAmount(v) {
  if (v == null || v === "") return null;
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0) fail("invalid-argument", "amountAed must be a non-negative number");
  return Math.round(n * 100) / 100;
}

function normalizeFollowUp(v) {
  if (v == null || v === "") return null;
  const s = String(v).trim();
  const t = Date.parse(s);
  if (!Number.isFinite(t)) fail("invalid-argument", "nextFollowUpAt must be an ISO date");
  return new Date(t).toISOString();
}

function buildLeadInput(body = {}, { partial = false } = {}) {
  const out = {};
  if (!partial || body.companyName !== undefined) {
    const companyName = trim(body.companyName, 200);
    if (!companyName) fail("invalid-argument", "companyName is required");
    out.companyName = companyName;
  }
  if (!partial || body.contactName !== undefined) out.contactName = trim(body.contactName, 120) || null;
  if (!partial || body.phone !== undefined) out.phone = trim(body.phone, 40) || null;
  if (!partial || body.email !== undefined) out.email = trim(body.email, 191).toLowerCase() || null;
  if (!partial || body.stage !== undefined) out.stage = normalizeStage(body.stage);
  if (!partial || body.paymentStatus !== undefined) out.paymentStatus = normalizePayment(body.paymentStatus);
  if (!partial || body.planInterest !== undefined) out.planInterest = normalizePlan(body.planInterest);
  if (!partial || body.amountAed !== undefined) out.amountAed = parseAmount(body.amountAed);
  if (!partial || body.nextFollowUpAt !== undefined) out.nextFollowUpAt = normalizeFollowUp(body.nextFollowUpAt);
  if (!partial || body.notes !== undefined) out.notes = trim(body.notes, 4000) || null;
  if (!partial || body.shopId !== undefined) out.shopId = trim(body.shopId, 191) || null;
  if (!partial || body.licenseId !== undefined) out.licenseId = trim(body.licenseId, 128) || null;
  if (!partial || body.licenseKey !== undefined) out.licenseKey = trim(body.licenseKey, 8000) || null;
  if (!partial || body.licenseExpiresAt !== undefined) out.licenseExpiresAt = normalizeFollowUp(body.licenseExpiresAt);
  if (!partial || body.licenseIssuedAt !== undefined) out.licenseIssuedAt = normalizeFollowUp(body.licenseIssuedAt);
  if (!partial || body.deviceId !== undefined) out.deviceId = trim(body.deviceId, 128) || null;
  if (!partial || body.deviceFingerprint !== undefined) {
    out.deviceFingerprint = trim(body.deviceFingerprint, 128) || null;
  }
  if (!partial || body.maxDevices !== undefined) {
    if (body.maxDevices == null || body.maxDevices === "") out.maxDevices = null;
    else {
      const n = Number(body.maxDevices);
      if (!Number.isFinite(n) || n < 1) fail("invalid-argument", "maxDevices must be >= 1");
      out.maxDevices = Math.floor(n);
    }
  }
  if (!partial || body.source !== undefined) out.source = trim(body.source, 80) || null;
  return out;
}

function daysRemainingFrom(expiresAt, now = Date.now()) {
  if (expiresAt == null || expiresAt === "") return null;
  const t = Date.parse(String(expiresAt));
  if (!Number.isFinite(t)) return null;
  return Math.ceil((t - now) / (24 * 60 * 60 * 1000));
}

function planTermDays(plan, lead = null) {
  if (lead?.licenseIssuedAt && lead?.licenseExpiresAt) {
    const a = Date.parse(String(lead.licenseIssuedAt));
    const b = Date.parse(String(lead.licenseExpiresAt));
    if (Number.isFinite(a) && Number.isFinite(b) && b >= a) {
      return Math.max(1, Math.round((b - a) / (24 * 60 * 60 * 1000)));
    }
  }
  const p = String(plan || "").toUpperCase();
  if (p === "MONTHLY") return 30;
  if (p === "YEARLY") return 365;
  if (p === "LIFETIME") return null;
  return null;
}

function enrichLead(lead, liveByShop = new Map(), extras = {}) {
  const daysRemaining =
    extras.daysRemaining !== undefined ? extras.daysRemaining : daysRemainingFrom(lead.licenseExpiresAt);
  const live = lead.shopId ? liveByShop.get(String(lead.shopId)) : null;
  let licenseStatus = extras.licenseStatus || "none";
  if (!extras.licenseStatus) {
    if (lead.licenseKey || lead.licenseId) {
      if (lead.planInterest === "LIFETIME" || lead.licenseExpiresAt == null || lead.licenseExpiresAt === "") {
        licenseStatus = "lifetime";
      } else if (licenceAlive(lead.licenseExpiresAt, lead.planInterest)) {
        licenseStatus = "active";
      } else {
        licenseStatus = "expired";
      }
    }
  }
  const maxDevices =
    extras.maxDevices != null
      ? extras.maxDevices
      : lead.maxDevices != null
        ? Number(lead.maxDevices)
        : null;
  const activeDeviceCount = extras.activeDeviceCount != null ? extras.activeDeviceCount : 0;
  return {
    ...lead,
    daysRemaining,
    licenseStatus,
    maxDevices,
    activeDeviceCount,
    devices: Array.isArray(extras.devices) ? extras.devices : [],
    trialEndsAt: extras.trialEndsAt || null,
    licenseAdminStatus: extras.licenseAdminStatus || null,
    planTermDays: extras.planTermDays !== undefined ? extras.planTermDays : planTermDays(lead.planInterest, lead),
    serverEntitlement: live?.category || null,
    serverState: live?.state || null,
  };
}

function mapActivationDevice(a) {
  return {
    deviceId: a.deviceId,
    deviceFingerprint: a.deviceFingerprint,
    licenseId: a.licenseId,
    licenseKey: a.meta?.licenseKey || null,
    shopId: a.shopId,
    plan: a.plan,
    maxDevices: a.maxDevices,
    expiresAt: a.expiresAt,
    status: a.status,
    activatedAt: a.activatedAt,
    lastSeenAt: a.lastSeenAt,
    kind: "licensed",
    platformHint: /mobile|android|ios|phone/i.test(String(a.deviceId || "")) ? "mobile" : "pc",
  };
}

async function loadShopDevices(db, shopId, lead = null) {
  const sid = String(shopId || "").trim();
  let activations = [];
  if (sid) {
    activations = await db.listActiveLicenseActivationsByShop(sid);
  } else if (lead?.licenseId) {
    activations = await db.listActiveLicenseActivations(String(lead.licenseId));
  }

  const byDevice = new Map();
  const isPilotJunk = (deviceId, fp) => {
    const d = String(deviceId || "").toLowerCase();
    const f = String(fp || "").toLowerCase();
    return d.includes("pilot") || f.includes("pilot") || d === "ops-pilot-seed" || f === "ops-pilot-seed-fp";
  };

  for (const a of activations) {
    if (isPilotJunk(a.deviceId, a.deviceFingerprint)) continue;
    const key = `${a.deviceId || ""}|${String(a.deviceFingerprint || "").toLowerCase()}`;
    if (!byDevice.has(key)) byDevice.set(key, mapActivationDevice(a));
  }

  // Leads for same shop may hold the latest signed key / trial device not yet activated.
  if (sid && db.listVendorLeads) {
    const shopLeads = await db.listVendorLeads({ q: sid, limit: 100 });
    for (const row of shopLeads) {
      if (String(row.shopId || "") !== sid) continue;
      if (!row.deviceId && !row.deviceFingerprint) continue;
      if (isPilotJunk(row.deviceId, row.deviceFingerprint)) continue;
      const key = `${row.deviceId || ""}|${String(row.deviceFingerprint || "").toLowerCase()}`;
      const existing = byDevice.get(key);
      if (existing) {
        if (!existing.licenseKey && row.licenseKey) existing.licenseKey = row.licenseKey;
        continue;
      }
      byDevice.set(key, {
        deviceId: row.deviceId,
        deviceFingerprint: row.deviceFingerprint,
        licenseId: row.licenseId,
        licenseKey: row.licenseKey || null,
        shopId: row.shopId,
        plan: row.planInterest,
        maxDevices: row.maxDevices,
        expiresAt: row.licenseExpiresAt,
        status: row.licenseKey || row.licenseId ? "lead" : "pending",
        activatedAt: row.licenseIssuedAt || row.createdAt,
        lastSeenAt: row.updatedAt,
        kind: row.licenseKey || row.licenseId ? "licensed" : "trial",
        platformHint: /mobile|android|ios|phone/i.test(String(row.deviceId || "")) ? "mobile" : "pc",
      });
    }
  }

  if (lead?.deviceFingerprint) {
    try {
      const trial = await db.getTrialDevice(String(lead.deviceFingerprint).toLowerCase());
      if (trial) {
        const key = `${trial.deviceId || lead.deviceId || ""}|${String(trial.deviceFingerprint || "").toLowerCase()}`;
        if (!byDevice.has(key)) {
          byDevice.set(key, {
            deviceId: trial.deviceId || lead.deviceId,
            deviceFingerprint: trial.deviceFingerprint || lead.deviceFingerprint,
            licenseId: null,
            licenseKey: null,
            shopId: sid || lead.shopId || null,
            plan: null,
            maxDevices: null,
            expiresAt: trial.trialEndsAt,
            status: "trial",
            activatedAt: trial.trialStartedAt || trial.firstInstalledAt,
            lastSeenAt: trial.updatedAt || null,
            kind: "trial",
            platformHint: /mobile|android|ios|phone/i.test(String(trial.deviceId || "")) ? "mobile" : "pc",
          });
        }
      }
    } catch {
      /* ignore */
    }
  }

  return [...byDevice.values()].sort((a, b) => String(b.lastSeenAt || "").localeCompare(String(a.lastSeenAt || "")));
}

async function enrichLeadLive(lead, liveByShop, db) {
  const devices = await loadShopDevices(db, lead.shopId, lead);
  const activations = lead.shopId
    ? await db.listActiveLicenseActivationsByShop(String(lead.shopId))
    : lead.licenseId
      ? await db.listActiveLicenseActivations(String(lead.licenseId))
      : [];

  const primary = activations[0] || devices[0] || null;
  const live = lead.shopId ? liveByShop.get(String(lead.shopId)) : null;

  // Fill empty lead fields from live server activations so desk always shows id/device/days.
  const merged = {
    ...lead,
    licenseId: lead.licenseId || primary?.licenseId || live?.licenseId || null,
    licenseExpiresAt: lead.licenseExpiresAt || primary?.expiresAt || null,
    licenseIssuedAt: lead.licenseIssuedAt || primary?.activatedAt || null,
    deviceId: lead.deviceId || primary?.deviceId || null,
    deviceFingerprint: lead.deviceFingerprint || primary?.deviceFingerprint || null,
    planInterest:
      lead.planInterest && lead.planInterest !== "UNDECIDED"
        ? lead.planInterest
        : primary?.plan || lead.planInterest || "UNDECIDED",
    maxDevices:
      lead.maxDevices != null
        ? lead.maxDevices
        : primary?.maxDevices != null
          ? Number(primary.maxDevices)
          : null,
  };

  const maxFromActs = activations.map((a) => Number(a.maxDevices)).find((n) => Number.isFinite(n) && n >= 1);
  const maxDevices =
    maxFromActs != null ? maxFromActs : merged.maxDevices != null ? Number(merged.maxDevices) : null;
  const activeDeviceCount = devices.length;

  const trialDevice = devices.find((d) => d.kind === "trial") || null;
  let licenseStatus;
  let daysRemaining = daysRemainingFrom(merged.licenseExpiresAt);
  if (merged.licenseKey || merged.licenseId || activations.length) {
    if (merged.planInterest === "LIFETIME" || (merged.licenseExpiresAt == null && primary?.plan === "LIFETIME")) {
      licenseStatus = "lifetime";
      daysRemaining = null;
    } else if (daysRemaining != null) {
      licenseStatus = licenceAlive(merged.licenseExpiresAt, merged.planInterest) ? "active" : "expired";
    } else {
      licenseStatus = "active";
    }
  } else if (trialDevice) {
    daysRemaining = daysRemainingFrom(trialDevice.expiresAt);
    licenseStatus = licenceAlive(trialDevice.expiresAt, "") ? "trial" : "trial_expired";
  } else {
    licenseStatus = "none";
  }

  // Operator suspend / revoke wins over the dates: the shop is stopped whatever the key says.
  const adminStatus = merged.licenseId && db.getLicenseStatus ? (await db.getLicenseStatus(String(merged.licenseId)))?.status || null : null;
  if (adminStatus === "suspended" || adminStatus === "revoked") licenseStatus = adminStatus;

  return enrichLead(merged, liveByShop, {
    daysRemaining,
    licenseStatus,
    maxDevices,
    activeDeviceCount,
    devices,
    trialEndsAt: trialDevice?.expiresAt || null,
    licenseAdminStatus: adminStatus,
    planTermDays: planTermDays(merged.planInterest || primary?.plan, merged),
  });
}

function summarize(leads) {
  const byStage = Object.fromEntries(VENDOR_LEAD_STAGES.map((s) => [s, 0]));
  const byPayment = Object.fromEntries(VENDOR_PAYMENT_STATUSES.map((s) => [s, 0]));
  let openValueAed = 0;
  let wonValueAed = 0;
  for (const lead of leads) {
    byStage[lead.stage] = (byStage[lead.stage] || 0) + 1;
    byPayment[lead.paymentStatus] = (byPayment[lead.paymentStatus] || 0) + 1;
    const amt = Number(lead.amountAed) || 0;
    if (lead.stage === "won") wonValueAed += amt;
    else if (lead.stage !== "lost") openValueAed += amt;
  }
  return {
    total: leads.length,
    byStage,
    byPayment,
    openValueAed: Math.round(openValueAed * 100) / 100,
    wonValueAed: Math.round(wonValueAed * 100) / 100,
  };
}

export function createVendorCrmService({ license, db, cfg }) {
  return {
    requireAdmin(req) {
      license.requireAdmin(req);
    },

    async list(req, { stage, q, limit } = {}) {
      this.requireAdmin(req);
      const rows = await db.listVendorLeads({
        stage: stage ? normalizeStage(stage) : null,
        q: q ? trim(q, 200) : null,
        limit: Math.min(500, Math.max(1, Number(limit) || 200)),
      });
      let liveByShop = new Map();
      try {
        const dry = await license.adminLicenseDryRun(req);
        liveByShop = new Map((dry.shops || []).map((s) => [String(s.shopId), s]));
      } catch {
        liveByShop = new Map();
      }
      const leads = [];
      for (const row of rows) {
        leads.push(await enrichLeadLive(row, liveByShop, db));
      }
      return {
        ok: true,
        count: leads.length,
        summary: summarize(rows),
        leads,
        signingConfigured: Boolean(String(cfg?.licenseSigningJwkPath || "").trim()),
      };
    },

    async create(req, body = {}) {
      this.requireAdmin(req);
      const data = buildLeadInput(body, { partial: false });
      const now = new Date().toISOString();
      let record = {
        id: randomUUID(),
        ...data,
        stage: data.stage || "inquiry",
        paymentStatus: data.paymentStatus || "unpaid",
        planInterest: data.planInterest || "UNDECIDED",
        createdAt: now,
        updatedAt: now,
      };
      if (isSignedLicenseKey(record.licenseKey)) {
        record = await applySavedLicenseKey(db, cfg, record, { eventType: "vendor_desk_save_key" });
        record.createdAt = now;
      }
      const saved = await enrichLeadLive(await db.upsertVendorLead(record), new Map(), db);
      return { ok: true, lead: saved, activatedFromKey: isSignedLicenseKey(record.licenseKey) };
    },

    async update(req, body = {}) {
      this.requireAdmin(req);
      const id = trim(body.id, 64);
      if (!id) fail("invalid-argument", "id is required");
      const existing = await db.getVendorLead(id);
      if (!existing) fail("not-found", "lead not found");
      const patch = buildLeadInput(body, { partial: true });
      let merged = {
        ...existing,
        ...patch,
        id: existing.id,
        createdAt: existing.createdAt,
        updatedAt: new Date().toISOString(),
      };
      // A newly pasted key + Save → parse days/date from the key and activate that device. A key that is already
      // saved is left alone: applying it again on every Save refused any change of device ("Saved key deviceId does
      // not match") and wrote the old licence back to the ledger.
      const activatedFromKey =
        patch.licenseKey !== undefined &&
        isSignedLicenseKey(patch.licenseKey) &&
        String(patch.licenseKey).trim() !== String(existing.licenseKey || "").trim();
      if (activatedFromKey) {
        merged = await applySavedLicenseKey(db, cfg, merged, { eventType: "vendor_desk_save_key" });
        // The key that was on this lead is no longer what the customer has: without this it stays live in the
        // ledger and the device can pull it again when it ends later than the pasted one.
        await retireReplacedActivation(db, {
          licenseId: existing.licenseId,
          deviceId: existing.deviceId,
          replacedBy: merged.licenseId,
          reason: "another key was saved on the desk lead",
        });
      } else if (
        isSignedLicenseKey(existing.licenseKey) &&
        (String(merged.deviceId || "") !== String(existing.deviceId || "") ||
          String(merged.deviceFingerprint || "").toLowerCase() !== String(existing.deviceFingerprint || "").toLowerCase())
      ) {
        // The lead now points at another device (new browser / PC / phone). The saved key belongs to the old one:
        // it stays in the ledger and in the shop device list, and this lead is free to get a key for the new device.
        const moved = `[device changed ${merged.updatedAt}] previous licence ${existing.licenseId || "-"} was for device ${existing.deviceId || "-"}`;
        merged.notes = merged.notes ? `${merged.notes}\n${moved}` : moved;
        merged.licenseKey = null;
        merged.licenseId = null;
        merged.licenseExpiresAt = null;
        merged.licenseIssuedAt = null;
      } else if (isSignedLicenseKey(existing.licenseKey) && isSignedLicenseKey(merged.licenseKey)) {
        // Licence id and dates come from the signed key; typing another date does not change what the customer has.
        merged.licenseId = existing.licenseId;
        merged.licenseExpiresAt = existing.licenseExpiresAt;
        merged.licenseIssuedAt = existing.licenseIssuedAt;
      }
      const saved = await enrichLeadLive(await db.upsertVendorLead(merged), new Map(), db);
      return { ok: true, lead: saved, activatedFromKey };
    },

    async remove(req, body = {}) {
      this.requireAdmin(req);
      const id = trim(body.id, 64);
      if (!id) fail("invalid-argument", "id is required");
      const existing = await db.getVendorLead(id);
      if (!existing) fail("not-found", "lead not found");
      await db.deleteVendorLead(id);
      return { ok: true, id };
    },

    async issueLicense(req, body = {}) {
      this.requireAdmin(req);
      const id = trim(body.id, 64);
      if (!id) fail("invalid-argument", "id is required");
      const existing = await db.getVendorLead(id);
      if (!existing) fail("not-found", "lead not found");

      const plan =
        String(body.plan || existing.planInterest || "")
          .trim()
          .toUpperCase() || "YEARLY";
      const deviceId = trim(body.deviceId || existing.deviceId, 128);
      const deviceFingerprint = trim(body.deviceFingerprint || existing.deviceFingerprint, 128).toLowerCase();
      const shopId = trim(body.shopId || existing.shopId, 191) || null;
      const phone = trim(body.phone || existing.phone, 40);
      const companyName = trim(body.companyName || existing.companyName, 200);
      if (!companyName) fail("invalid-argument", "shop name (companyName) is required to issue a key");
      if (!phone || phone.replace(/\D/g, "").length < 8) {
        fail("invalid-argument", "mobile/phone is required to issue a key");
      }
      if (!deviceId || !deviceFingerprint) {
        fail("invalid-argument", "deviceId and deviceFingerprint are required to issue a key");
      }

      const forceReplace = body.forceReplace === true || body.forceReplace === "true" || body.forceReplace === 1;
      const extend = body.extend === true || body.extend === "true" || body.mode === "extend";
      const reason = trim(body.reason, 500);
      const sameDevice =
        String(existing.deviceId || "") === deviceId &&
        String(existing.deviceFingerprint || "").toLowerCase() === deviceFingerprint;
      const hasKey = Boolean(existing.licenseKey && existing.licenseId && sameDevice);
      const adminStatus =
        hasKey && db.getLicenseStatus ? (await db.getLicenseStatus(String(existing.licenseId)))?.status || null : null;
      const lifetime =
        String(existing.planInterest || "").toUpperCase() === "LIFETIME" ||
        existing.licenseExpiresAt == null ||
        existing.licenseExpiresAt === "";
      const alive = hasKey && licenceAlive(existing.licenseExpiresAt, existing.planInterest);
      const validDaysRaw = body.validDays ?? body.days ?? body.licenseDays;

      // Renew / extend: a new key for the same device whose period starts where the current one ends
      // (or today when it has already ended), so days the customer paid for are not lost.
      let renewUntil = null;
      if (extend) {
        if (!reason) fail("invalid-argument", "reason is required to renew (it is kept in the licence history)");
        if (!hasKey) fail("failed-precondition", "This device has no licence to renew. Issue a new key.");
        if (adminStatus === "revoked") fail("failed-precondition", "This licence is revoked. Issue a new key.");
        if (adminStatus === "suspended") fail("failed-precondition", "This licence is suspended. Reactivate it first, then renew.");
        if (lifetime) fail("failed-precondition", "This licence is lifetime. There is nothing to renew.");
        const days = Math.floor(Number(validDaysRaw));
        if (!Number.isFinite(days) || days < 1) fail("invalid-argument", "validDays must be a positive number of days");
        const oldEnd = Date.parse(String(existing.licenseExpiresAt));
        renewUntil = new Date(Math.max(Date.now(), Number.isFinite(oldEnd) ? oldEnd : 0) + days * 24 * 60 * 60 * 1000).toISOString();
      } else if (hasKey && !forceReplace && adminStatus !== "revoked") {
        if (adminStatus === "suspended") {
          fail("failed-precondition", "This licence is suspended. Reactivate it, or revoke it before issuing a new key.");
        }
        if (alive) {
          fail(
            "failed-precondition",
            "This device already has an active licence key. Use Renew to add days, or send forceReplace=true to replace the key."
          );
        }
      }

      const issued = issueSignedLicenseKey({
        signingJwkPath: cfg?.licenseSigningJwkPath,
        customerName: existing.contactName || companyName,
        shopName: companyName,
        phone,
        deviceId,
        deviceFingerprint,
        plan: renewUntil ? "CUSTOM" : plan,
        validDays: renewUntil ? undefined : validDaysRaw,
        expiresAt: renewUntil,
        maxDevices: 1,
        withCloud: body.withCloud !== false,
      });
      const action = renewUntil ? "renew" : hasKey ? "replace" : "issue";

      const now = new Date().toISOString();
      const savedRaw = await db.upsertVendorLead({
        ...existing,
        companyName,
        phone,
        shopId,
        deviceId,
        deviceFingerprint,
        licenseId: issued.payload.licenseId,
        licenseKey: issued.licenseKey,
        licenseExpiresAt: issued.payload.expiresAt,
        licenseIssuedAt: now,
        maxDevices: 1,
        planInterest: issued.payload.plan,
        stage: existing.stage === "lost" ? existing.stage : "won",
        paymentStatus:
          existing.paymentStatus === "unpaid" && body.markPaid !== false ? "paid" : existing.paymentStatus,
        updatedAt: now,
        notes: existing.notes
          ? `${existing.notes}\n[${action} ${now}] ${issued.payload.licenseId} device=${deviceId} days=${issued.payload.validDays ?? "lifetime"}${reason ? ` reason=${reason}` : ""}`
          : `[${action} ${now}] ${issued.payload.licenseId} device=${deviceId} days=${issued.payload.validDays ?? "lifetime"}${reason ? ` reason=${reason}` : ""}`,
      });

      // Push onto server ledger so the device can /v1/license/pull and auto-activate online.
      try {
        await writeDeskActivation(db, {
          licenseId: issued.payload.licenseId,
          licenseKey: issued.licenseKey,
          shopId,
          deviceId,
          deviceFingerprint,
          plan: issued.payload.plan,
          expiresAt: issued.payload.expiresAt,
          companyName,
          phone,
          customerName: existing.contactName || companyName,
          eventType: renewUntil ? "vendor_desk_renew" : "vendor_desk_issue",
          detail: {
            action,
            reason: reason || null,
            replaces: hasKey ? existing.licenseId : null,
            previousExpiresAt: hasKey ? existing.licenseExpiresAt || null : null,
          },
        });
        if (hasKey) {
          await retireReplacedActivation(db, {
            licenseId: String(existing.licenseId),
            deviceId,
            replacedBy: issued.payload.licenseId,
            reason: reason || action,
          });
        }
      } catch (error) {
        console.warn("[S4 ERP] vendor desk issue ledger write failed:", error?.message || error);
      }

      const saved = await enrichLeadLive(savedRaw, new Map(), db);

      return {
        ok: true,
        lead: saved,
        licenseKey: issued.licenseKey,
        payload: {
          licenseId: issued.payload.licenseId,
          plan: issued.payload.plan,
          expiresAt: issued.payload.expiresAt,
          maxDevices: 1,
          deviceId: issued.payload.deviceId,
          deviceFingerprint: issued.payload.deviceFingerprint,
          shopId,
          shopName: companyName,
          phone,
        },
        action,
        replacedLicenseId: hasKey ? existing.licenseId : null,
        autoPull: true,
        note:
          "1 device = 1 key. For another PC, phone or browser of the same shop, issue again with that device ID and fingerprint. The app of the customer takes the key by itself when it is online.",
      };
    },

    async shopDevices(req, { shopId } = {}) {
      this.requireAdmin(req);
      const id = trim(shopId, 191);
      if (!id) fail("invalid-argument", "shopId is required");
      const devices = await loadShopDevices(db, id, { shopId: id });
      const leads = (await db.listVendorLeads({ q: id, limit: 100 })).filter(
        (l) => String(l.shopId || "") === id
      );
      return {
        ok: true,
        shopId: id,
        companyName: leads[0]?.companyName || null,
        phone: leads[0]?.phone || null,
        deviceCount: devices.length,
        devices,
        leads: leads.map((l) => ({
          id: l.id,
          companyName: l.companyName,
          phone: l.phone,
          licenseId: l.licenseId,
          deviceId: l.deviceId,
          stage: l.stage,
        })),
      };
    },
  };
}
