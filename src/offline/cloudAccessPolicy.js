const CLOUD_CACHE_KEY = "s4-cloud-access-allowed";
// Only set by setCloudAccessCache / applyCloudAccessPolicy — not by localStorage alone.
let cloudAccessAllowed = false;
const CLOUD_FEATURE_TOKENS = new Set(["cloud-sync", "firebase-sync", "online-sync"]);

export function setCloudAccessCache(allowed) {
  cloudAccessAllowed = !!allowed;
  try {
    localStorage.setItem(CLOUD_CACHE_KEY, allowed ? "1" : "0");
  } catch {
    /* ignore */
  }
}

export function cloudFeaturesFromLicensePayload(payload) {
  const features = Array.isArray(payload?.features) ? payload.features : [];
  return features.some((item) => CLOUD_FEATURE_TOKENS.has(String(item || "").trim().toLowerCase()));
}

export function syncCloudAccessCacheFromLicense(licenseStatus) {
  if (licenseStatus?.status !== "ACTIVE") {
    return isCloudAccessAllowedSync();
  }
  const allowed = cloudFeaturesFromLicensePayload(licenseStatus?.payload);
  setCloudAccessCache(allowed);
  return allowed;
}

const TRIAL_ACTIVE = "TRIAL_ACTIVE";
const LICENSE_ACTIVE = "ACTIVE";

/**
 * Trial = 15-day online demo (email login + cloud). Paid license Y/N sets cloud via payload features.
 */
export function applyCloudAccessPolicy(accessStatus) {
  if (import.meta.env?.VITE_S4_CLOUD_ALWAYS === "1") {
    setCloudAccessCache(true);
    return true;
  }

  const license = accessStatus?.license;
  const trialStatus =
    accessStatus?.trialStatus || accessStatus?.trial?.status || "";

  if (license?.status === LICENSE_ACTIVE) {
    return syncCloudAccessCacheFromLicense({
      status: license.status,
      payload: license.payload,
    });
  }

  // Trial days left do not reopen cloud sync for a device its ended or revoked licence has blocked.
  if (trialStatus === TRIAL_ACTIVE && accessStatus?.accessAllowed !== false) {
    setCloudAccessCache(true);
    return true;
  }

  setCloudAccessCache(false);
  return false;
}

export function isCloudAccessAllowedSync() {
  if (import.meta.env?.VITE_S4_CLOUD_ALWAYS === "1") return true;
  return cloudAccessAllowed === true;
}

const TRIAL_EXPIRED = "TRIAL_EXPIRED";

function readTrialStatus(accessStatus) {
  return String(
    accessStatus?.trialStatus || accessStatus?.trial?.status || ""
  ).trim();
}

/** Login screen: offer Create Account (same rule as EXE — not only localStorage cache). */
export function shouldOfferCloudSignup(accessStatus, { online = true } = {}) {
  if (!online) return false;
  if (import.meta.env?.VITE_S4_CLOUD_ALWAYS === "1") return true;

  const trialStatus = readTrialStatus(accessStatus);
  if (trialStatus === TRIAL_EXPIRED) return false;
  if (trialStatus === TRIAL_ACTIVE || trialStatus === "TRIAL_NOT_STARTED") return true;

  if (isCloudAccessAllowedSync()) return true;

  const license = accessStatus?.license;
  const licenseStatus = String(
    accessStatus?.licenseStatus || license?.status || ""
  ).trim();
  if (licenseStatus === LICENSE_ACTIVE) {
    return cloudFeaturesFromLicensePayload(license?.payload);
  }

  const reason = String(accessStatus?.accessReason || accessStatus?.trial?.reason || "");
  if (
    reason === "TRIAL_REQUIRES_ONLINE" ||
    reason === "TRIAL_SERVER_UNAVAILABLE" ||
    reason === "TRIAL_NOT_STARTED"
  ) {
    return true;
  }

  return trialStatus !== TRIAL_EXPIRED;
}

export const CLOUD_NOT_LICENSED = "CLOUD_NOT_LICENSED";