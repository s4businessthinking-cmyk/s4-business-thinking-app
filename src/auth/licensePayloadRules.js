const LICENSE_APP_ID = "com.s4businessthinking.app";
const LICENSE_PLANS = new Set(["LIFETIME", "MONTHLY", "YEARLY", "CUSTOM"]);
const LICENSE_STATUS = { ACTIVE: "ACTIVE", EXPIRED: "EXPIRED" };
/** Fired on window when a licence screen has just re-read the access status, so the app shell follows it. */
export const LICENSE_ACCESS_CHANGED_EVENT = "s4-license-access-changed";

function readPayloadString(payload, key) {
  return typeof payload?.[key] === "string" ? payload[key].trim() : "";
}

function readPayloadPhone(payload) {
  return readPayloadString(payload, "phone")
    || readPayloadString(payload, "mobileNumber")
    || readPayloadString(payload, "mobile");
}

function readPayloadDate(payload, key) {
  const value = payload?.[key];
  if (value == null || value === "") return null;
  const time = new Date(value).getTime();
  return Number.isFinite(time) ? time : NaN;
}

function normalizePlan(plan) {
  return String(plan || "").trim().toUpperCase();
}

function normalizePartyName(value) {
  return String(value || "").replace(/\s+/g, " ").trim().toLowerCase();
}

function normalizePhoneDigits(value) {
  return String(value || "").replace(/\D/g, "");
}

function validateRequiredPayloadFields(payload) {
  if (!payload || typeof payload !== "object") {
    return { ok: false, reason: "INVALID_PAYLOAD" };
  }

  const required = [
    "licenseId",
    "customerName",
    "shopName",
    "plan",
    "status",
    "issuedAt",
    "notBefore",
    "maxDevices",
    "features",
    "appId",
    "version",
    "deviceId",
    "deviceFingerprint",
  ];

  const missing = required.filter((key) => {
    if (key === "features") return !Array.isArray(payload.features);
    return payload[key] == null || payload[key] === "";
  });

  if (!readPayloadPhone(payload)) {
    missing.push("phone");
  }

  if (missing.length > 0) {
    return { ok: false, reason: "MISSING_PAYLOAD_FIELDS", missing };
  }

  return { ok: true };
}

export function licenseActivationErrorText(reason, lang = "en") {
  const bn = lang === "bn";
  const map = {
    MISSING_PAYLOAD_FIELDS: bn
      ? "লাইসেন্সে প্রয়োজনীয় তথ্য নেই (কোম্পানি, মোবাইল, Device ID, Fingerprint)"
      : "License is missing required fields (company, mobile, device ID, fingerprint)",
    MISSING_DEVICE_ID_IN_LICENSE: bn ? "কীতে Device ID নেই — নতুন কী বানান" : "Key has no device ID — generate a new key",
    MISSING_DEVICE_FINGERPRINT_IN_LICENSE: bn ? "কীতে Device fingerprint নেই — নতুন কী বানান" : "Key has no device fingerprint — generate a new key",
    LICENSE_DEVICE_MISMATCH: bn ? "এই কী অন্য ডিভাইসের — এই ডিভাইসের ID দিয়ে নতুন কী নিন" : "This key is for another device — issue a key for this device ID",
    LICENSE_DEVICE_FINGERPRINT_MISMATCH: bn ? "Device fingerprint মিলছে না" : "Device fingerprint does not match",
    LICENSE_SHOP_MISMATCH: bn ? "দোকানের নাম (Company Name) কীর সাথে মিলছে না" : "Company name does not match the key",
    LICENSE_PHONE_MISMATCH: bn ? "মোবাইল নম্বর কীর সাথে মিলছে না" : "Mobile number does not match the key",
    SHOP_OR_PHONE_NOT_SET_ON_DEVICE: bn
      ? "আগে Settings → Account & Company-এ Company Name ও মোবাইল নম্বর সেভ করুন"
      : "Save Company Name and mobile in Settings → Account & Company first",
    MISSING_PARTY_FIELDS_IN_LICENSE: bn ? "কীতে কোম্পানি বা মোবাইল নেই" : "Key is missing company or mobile",
    SIGNATURE_INVALID: bn ? "লাইসেন্স সিগনেচার মিলছে না — কী আবার কপি করুন বা নতুন কী নিন" : "License signature invalid — copy the key again or request a new one",
    INVALID_LICENSE_KEY_FORMAT: bn ? "লাইসেন্স কী ফরম্যাট ভুল" : "Invalid license key format",
    ONLINE_REQUIRED_FOR_LICENSE: bn
      ? "লাইসেন্স অ্যাক্টিভ/রিনিউ করতে ইন্টারনেট লাগবে — অনলাইন হয়ে আবার চেষ্টা করুন"
      : "Internet required to activate or renew the license — go online and try again",
    LICENSE_ONLINE_ACTIVATE_FAILED: bn
      ? "সার্ভারে লাইসেন্স অ্যাক্টিভ হয়নি — নেট চেক করে আবার চেষ্টা করুন"
      : "Server could not activate the license — check internet and try again",
    LICENSE_LOGIN_REQUIRED: bn
      ? "সার্ভারে লগইন নেই — লগআউট করে ইন্টারনেট চালু রেখে আবার লগইন করুন, তারপর আবার চেষ্টা করুন"
      : "Not signed in to the server — log out, log in again with internet on, then try again",
    LICENSE_SERVER_UNREACHABLE: bn
      ? "সার্ভারে পৌঁছানো যায়নি — ইন্টারনেট চেক করে আবার চেষ্টা করুন"
      : "Could not reach the server — check internet and try again",
    LICENSE_EXPIRED: bn ? "এই কীর মেয়াদ শেষ — নতুন কী নিন" : "This key has expired — ask for a new key",
    LICENSE_REVOKED: bn
      ? "এই লাইসেন্স S4 বাতিল করেছে — নতুন কী-র জন্য সাপোর্টে যোগাযোগ করুন"
      : "This license was revoked by S4 — contact support for a new key",
    LICENSE_SUSPENDED: bn
      ? "এই লাইসেন্স S4 সাময়িক বন্ধ রেখেছে — সাপোর্টে যোগাযোগ করুন"
      : "This license is suspended by S4 — contact support",
    LICENSE_DEVICE_LIMIT: bn
      ? "এই লাইসেন্সের ডিভাইস সীমা পূর্ণ — অন্য ডিভাইস বাদ দিন অথবা এই ডিভাইসের জন্য নতুন কী নিন"
      : "Device limit of this license is reached — release another device or ask for a key for this device",
    LICENSE_ON_HOLD: bn
      ? "এই ডিভাইসের লাইসেন্স S4 বন্ধ রেখেছে — সাপোর্টে যোগাযোগ করুন"
      : "The license of this device is on hold at S4 — contact support",
    LICENSE_NOT_ISSUED_YET: bn
      ? "এই ডিভাইসের জন্য এখনো কোনো লাইসেন্স দেওয়া হয়নি — নিচের ডিভাইস আইডি সাপোর্টে পাঠান"
      : "No license has been issued for this device yet — send the device ID below to support",
  };
  return map[reason] || reason || (bn ? "লাইসেন্স অ্যাক্টিভ হয়নি" : "License not activated");
}

function validateLicensePartyMatch(payload, { shopName = "", phone = "", required = true } = {}) {
  const licShop = readPayloadString(payload, "shopName");
  const licPhone = readPayloadPhone(payload);
  if (!licShop || !licPhone) {
    return { ok: false, reason: "MISSING_PARTY_FIELDS_IN_LICENSE" };
  }
  if (!required) return { ok: true };

  const expectedShop = normalizePartyName(shopName);
  const expectedPhone = normalizePhoneDigits(phone);
  if (!expectedShop || !expectedPhone) {
    return { ok: false, reason: "SHOP_OR_PHONE_NOT_SET_ON_DEVICE" };
  }
  if (normalizePartyName(licShop) !== expectedShop) {
    return { ok: false, reason: "LICENSE_SHOP_MISMATCH" };
  }
  if (normalizePhoneDigits(licPhone) !== expectedPhone) {
    return { ok: false, reason: "LICENSE_PHONE_MISMATCH" };
  }
  return { ok: true };
}

export function validateLicensePayload(payload, {
  deviceId = "",
  deviceFingerprint = "",
  shopName = "",
  phone = "",
} = {}) {
  const required = validateRequiredPayloadFields(payload);
  if (!required.ok) return required;

  const plan = normalizePlan(payload.plan);
  if (!LICENSE_PLANS.has(plan)) {
    return { ok: false, reason: "INVALID_LICENSE_PLAN" };
  }

  if (payload.status !== LICENSE_STATUS.ACTIVE) {
    return { ok: false, reason: "LICENSE_STATUS_NOT_ACTIVE" };
  }

  if (payload.appId !== LICENSE_APP_ID) {
    return { ok: false, reason: "LICENSE_APP_MISMATCH" };
  }

  if (!Number.isInteger(Number(payload.version)) || Number(payload.version) < 1) {
    return { ok: false, reason: "INVALID_LICENSE_VERSION" };
  }

  if (!Number.isInteger(Number(payload.maxDevices)) || Number(payload.maxDevices) < 1) {
    return { ok: false, reason: "INVALID_MAX_DEVICES" };
  }

  if (!Array.isArray(payload.features) || payload.features.some((item) => typeof item !== "string")) {
    return { ok: false, reason: "INVALID_FEATURES" };
  }

  const issuedAt = readPayloadDate(payload, "issuedAt");
  const notBefore = readPayloadDate(payload, "notBefore");
  const expiresAt = readPayloadDate(payload, "expiresAt");

  if (!Number.isFinite(issuedAt) || !Number.isFinite(notBefore)) {
    return { ok: false, reason: "INVALID_LICENSE_DATES" };
  }

  if (plan !== "LIFETIME" && !Number.isFinite(expiresAt)) {
    return { ok: false, reason: "EXPIRES_AT_REQUIRED" };
  }

  if (plan === "LIFETIME" && payload.expiresAt && !Number.isFinite(expiresAt)) {
    return { ok: false, reason: "INVALID_LICENSE_DATES" };
  }

  const now = Date.now();

  if (issuedAt > now) {
    return { ok: false, reason: "LICENSE_NOT_YET_VALID" };
  }

  if (notBefore > now) {
    return { ok: false, reason: "LICENSE_NOT_BEFORE" };
  }

  if (plan !== "LIFETIME" && expiresAt <= now) {
    return { ok: false, reason: "LICENSE_EXPIRED", status: LICENSE_STATUS.EXPIRED };
  }

  const payloadDeviceId = readPayloadString(payload, "deviceId");
  const payloadDeviceFingerprint = readPayloadString(payload, "deviceFingerprint");

  if (!payloadDeviceId) {
    return { ok: false, reason: "MISSING_DEVICE_ID_IN_LICENSE" };
  }
  if (!payloadDeviceFingerprint) {
    return { ok: false, reason: "MISSING_DEVICE_FINGERPRINT_IN_LICENSE" };
  }
  if (!deviceId) {
    return { ok: false, reason: "LOCAL_DEVICE_ID_UNAVAILABLE" };
  }
  if (!deviceFingerprint) {
    return { ok: false, reason: "LOCAL_DEVICE_FINGERPRINT_UNAVAILABLE" };
  }
  if (payloadDeviceId !== deviceId) {
    return { ok: false, reason: "LICENSE_DEVICE_MISMATCH" };
  }
  if (payloadDeviceFingerprint !== deviceFingerprint) {
    return { ok: false, reason: "LICENSE_DEVICE_FINGERPRINT_MISMATCH" };
  }

  const party = validateLicensePartyMatch(payload, { shopName, phone, required: true });
  if (!party.ok) return party;

  return {
    ok: true,
    reason: "VALID_PAYLOAD",
    status: LICENSE_STATUS.ACTIVE,
    plan,
  };
}

/** Title and one-line instruction of the lock screen for each reason the app is blocked. */
export function licenseLockText(accessReason, licenseStatus, lang = "en") {
  const bn = lang === "bn";
  const reason = String(accessReason || "");
  const L = (b, e) => (bn ? b : e);
  if (reason === "CLOCK_ROLLBACK") {
    return {
      title: L("ডিভাইসের তারিখ/সময় ঠিক করুন", "Fix your device date and time"),
      note: L(
        "ফোন/পিসির তারিখ ঠিক করুন। তবুও সমস্যা থাকলে সাপোর্টে লিখুন — নিচে WhatsApp / ইমেইল আছে।",
        "Correct the device clock. If it still blocks you, contact support below (WhatsApp / email)."
      ),
    };
  }
  if (reason === "LICENSE_SUSPENDED") {
    return {
      title: L("লাইসেন্স সাময়িক বন্ধ", "License suspended"),
      note: L(
        "S4 এই লাইসেন্স সাময়িক বন্ধ রেখেছে। সাপোর্টে যোগাযোগ করুন; চালু করা হলে \"আমার লাইসেন্স খুঁজুন\" চাপুন।",
        "S4 has suspended this license. Contact support; once it is reactivated press \"Check for my license\"."
      ),
    };
  }
  if (reason === "LICENSE_REVOKED" || reason === "LICENSE_REVOKED_ONLINE") {
    return {
      title: L("লাইসেন্স বাতিল", "License revoked"),
      note: L(
        "S4 এই লাইসেন্স বাতিল করেছে। নতুন কী-র জন্য সাপোর্টে যোগাযোগ করুন।",
        "S4 has revoked this license. Contact support for a new key."
      ),
    };
  }
  if (reason === "LICENSE_DEVICE_MISMATCH" || reason === "LICENSE_INVALID") {
    return {
      title: L("এই লাইসেন্স এই ডিভাইসের নয়", "This license is not for this device"),
      note: L(
        "প্রতিটা পিসি / ফোন / ব্রাউজারের নিজের কী লাগে। নিচের ডিভাইস আইডি সাপোর্টে পাঠান।",
        "Each PC, phone or browser needs its own key. Send the device ID below to support."
      ),
    };
  }
  if (reason === "LICENSE_EXPIRED" || licenseStatus === "EXPIRED") {
    return {
      title: L("লাইসেন্সের মেয়াদ শেষ", "License expired"),
      note: L(
        "রিনিউ করতে সাপোর্টে যোগাযোগ করুন। রিনিউ হলে \"আমার লাইসেন্স খুঁজুন\" চাপুন, অথবা নতুন কী পেস্ট করুন।",
        "Contact support to renew. After the renewal press \"Check for my license\", or paste the new key."
      ),
    };
  }
  if (reason === "TRIAL_REQUIRES_ONLINE" || reason === "TRIAL_SERVER_UNAVAILABLE" || reason === "TRIAL_NOT_STARTED") {
    return {
      title: L("ইন্টারনেট দরকার", "Internet needed"),
      note: L(
        "প্রথমবার চালু করতে ইন্টারনেট লাগে। নেট চালু করে আবার চেষ্টা করুন।",
        "The first start needs internet. Go online and try again."
      ),
    };
  }
  return {
    title: L("ফ্রি ট্রায়াল শেষ", "Free trial expired"),
    note: L(
      "চালিয়ে যেতে লাইসেন্স নিন: সাপোর্টে যোগাযোগ করুন, তারপর \"আমার লাইসেন্স খুঁজুন\" চাপুন অথবা কী পেস্ট করুন।",
      "Get a license to continue: contact support, then press \"Check for my license\" or paste the key."
    ),
  };
}

/** Why the server step of an activation failed, as a code the screens can explain. Pure. */
export function onlineActivationFailureReason(online) {
  const reason = String(online?.reason || "");
  if (reason === "OFFLINE") return "ONLINE_REQUIRED_FOR_LICENSE";
  if (reason === "AUTH_REQUIRED" || reason === "AUTH_TOKEN_FAILED") return "LICENSE_LOGIN_REQUIRED";
  if (online?.skipped) return "LICENSE_SERVER_UNREACHABLE";
  if (/revoked/i.test(reason)) return "LICENSE_REVOKED";
  if (/suspended/i.test(reason)) return "LICENSE_SUSPENDED";
  if (/already expired/i.test(reason)) return "LICENSE_EXPIRED";
  if (/device limit/i.test(reason)) return "LICENSE_DEVICE_LIMIT";
  return "LICENSE_ONLINE_ACTIVATE_FAILED";
}

/** What stopped a device that once had a licence (the trial is over as well). Pure. */
export function blockedLicenceReason(license) {
  if (!license || license.status === "NOT_FOUND") return "";
  if (license.status === "EXPIRED") {
    return license.lastError === "LICENSE_REVOKED_ONLINE" ? "LICENSE_REVOKED" : "LICENSE_EXPIRED";
  }
  if (license.status === "INVALID") {
    return license.reason === "LICENSE_DEVICE_MISMATCH" ? "LICENSE_DEVICE_MISMATCH" : "LICENSE_INVALID";
  }
  return "";
}
