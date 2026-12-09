// Pure license entitlement helpers (unit-testable; no DB).

export const LICENSE_GRACE_MS_DEFAULT = 7 * 24 * 60 * 60 * 1000;

export function isExpired(expiresAt, graceMs, now = Date.now()) {
  if (!expiresAt) return false;
  const t = Date.parse(String(expiresAt));
  if (!Number.isFinite(t)) return false;
  return t + graceMs < now;
}

export function isInGrace(expiresAt, graceMs, now = Date.now()) {
  if (!expiresAt) return false;
  const t = Date.parse(String(expiresAt));
  if (!Number.isFinite(t)) return false;
  return t < now && t + graceMs >= now;
}

/** Operator-set license-level states (license_status table). Revoked is terminal. */
export const LICENSE_ADMIN_STATUSES = ["suspended", "revoked"];

/** Allowed operator transitions: current license-level status -> action -> next status. */
export function nextLicenseAdminStatus(current, action) {
  const from = current || "active";
  if (from === "revoked") return null;
  if (action === "suspend") return from === "active" ? "suspended" : null;
  if (action === "reactivate") return from === "suspended" ? "active" : null;
  if (action === "revoke") return "revoked";
  return null;
}

export function entitlementOf(
  row,
  { revokedIds = new Set(), licenseStatuses = new Map(), graceMs = LICENSE_GRACE_MS_DEFAULT, now = Date.now() } = {}
) {
  if (!row) return null;
  const adminStatus = licenseStatuses.get(row.licenseId) || null;
  const revokedNow = revokedIds.has(row.licenseId) || row.status === "revoked" || adminStatus === "revoked";
  const suspendedNow = !revokedNow && (row.status === "suspended" || adminStatus === "suspended");
  const expired = isExpired(row.expiresAt, graceMs, now);
  const grace = !revokedNow && isInGrace(row.expiresAt, graceMs, now);
  let state = "active";
  if (revokedNow) state = "revoked";
  else if (suspendedNow) state = "suspended";
  else if (row.status === "deactivated" || row.status === "replaced") state = row.status;
  else if (expired) state = "expired";
  else if (grace) state = "grace";
  return {
    licenseId: row.licenseId,
    shopId: row.shopId,
    deviceId: row.deviceId,
    deviceFingerprint: row.deviceFingerprint,
    plan: row.plan,
    maxDevices: row.maxDevices,
    maxUsers: row.maxUsers,
    maxBranches: row.maxBranches,
    status: row.status,
    state,
    expiresAt: row.expiresAt,
    activatedAt: row.activatedAt,
    lastSeenAt: row.lastSeenAt,
  };
}

/**
 * Same rules as assertShopEntitled when S4_LICENSE_ENFORCE=1:
 * - no active-status ledger rows → allowed (pilot compat)
 * - active rows but none in active/grace state → would deny
 * - at least one live entitlement → entitled
 */
export function classifyShopForEnforce(activeStatusRows, opts = {}) {
  const rows = Array.isArray(activeStatusRows) ? activeStatusRows : [];
  if (!rows.length) {
    return {
      category: "no_ledger",
      wouldDeny: false,
      reason: "NO_SERVER_LICENSE_COMPAT",
    };
  }
  const entitlements = rows.map((row) => entitlementOf(row, opts));
  const live = entitlements.filter((e) => e.state === "active" || e.state === "grace");
  if (!live.length) {
    return {
      category: "would_deny",
      wouldDeny: true,
      reason: entitlements[0]?.state || "expired",
      entitlements,
    };
  }
  return {
    category: "entitled",
    wouldDeny: false,
    reason: "LIVE",
    entitlement: live[0],
    entitlements,
  };
}

export function buildLicenseEnforceDryRun({ shops, activationsByShopId, opts = {} }) {
  const shopList = Array.isArray(shops) ? shops : [];
  const byShop = activationsByShopId instanceof Map ? activationsByShopId : new Map();
  const summary = { entitled: 0, would_deny: 0, no_ledger: 0 };
  const shopsOut = [];

  for (const shop of shopList) {
    const shopId = String(shop?.id || shop?.shopId || "");
    if (!shopId) continue;
    const classified = classifyShopForEnforce(byShop.get(shopId) || [], opts);
    summary[classified.category] += 1;
    shopsOut.push({
      shopId,
      companyName: shop?.data?.companyName || shop?.companyName || null,
      category: classified.category,
      wouldDeny: classified.wouldDeny,
      reason: classified.reason,
      licenseId: classified.entitlement?.licenseId || classified.entitlements?.[0]?.licenseId || null,
      state: classified.entitlement?.state || classified.entitlements?.[0]?.state || null,
    });
  }

  return {
    ok: true,
    enforceWouldDenyCount: summary.would_deny,
    summary,
    shops: shopsOut,
    generatedAt: new Date().toISOString(),
    note:
      "Shops in would_deny would lose /v1/db/* access if S4_LICENSE_ENFORCE=1. no_ledger shops stay allowed (pilot compatibility).",
  };
}
