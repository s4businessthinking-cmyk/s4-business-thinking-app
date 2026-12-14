import { createPrivateKey, createPublicKey, createSign, createVerify, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { fail } from "./errors.js";

const LICENSE_PREFIX = "S4-LIC-v1";
const APP_ID = "com.s4businessthinking.app";
const VERSION = 1;
const BASE_FEATURES = ["offline-login", "offline-sync", "web", "desktop", "android"];
const CLOUD_FEATURES = ["firebase-sync", "cloud-sync", "online-sync"];
const PLAN_DAYS = { MONTHLY: 30, YEARLY: 365, LIFETIME: null, CUSTOM: null };

function resolvePlanAndDays(plan, validDays) {
  const planKey = String(plan || "").trim().toUpperCase();
  if (validDays != null && validDays !== "") {
    const days = Math.floor(Number(validDays));
    if (!Number.isFinite(days) || days < 1) {
      fail("invalid-argument", "validDays must be a positive number of days");
    }
    if (days >= 36500) {
      return { plan: "LIFETIME", days: null };
    }
    if (planKey === "MONTHLY" || planKey === "YEARLY" || planKey === "CUSTOM") {
      return { plan: planKey === "MONTHLY" && days <= 45 ? "MONTHLY" : planKey === "YEARLY" && days >= 300 ? "YEARLY" : "CUSTOM", days };
    }
    return { plan: "CUSTOM", days };
  }
  if (!Object.prototype.hasOwnProperty.call(PLAN_DAYS, planKey) || planKey === "UNDECIDED" || planKey === "CUSTOM") {
    fail("invalid-argument", "plan must be MONTHLY, YEARLY, or LIFETIME — or pass validDays for custom length");
  }
  return { plan: planKey, days: PLAN_DAYS[planKey] };
}

function base64Url(input) {
  return Buffer.from(input)
    .toString("base64")
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replaceAll("=", "");
}

function base64UrlToBuffer(value) {
  const s = String(value || "").replaceAll("-", "+").replaceAll("_", "/");
  const pad = s.length % 4 === 0 ? "" : "=".repeat(4 - (s.length % 4));
  return Buffer.from(`${s}${pad}`, "base64");
}

function addDays(date, days) {
  return new Date(date.getTime() + days * 24 * 60 * 60 * 1000);
}

function loadPrivateJwk(path) {
  const file = String(path || "").trim();
  if (!file) fail("unavailable", "License signing is not configured (S4_LICENSE_SIGNING_JWK_PATH).");
  let raw;
  try {
    raw = readFileSync(file, "utf8");
  } catch {
    fail("unavailable", "License signing key file is missing on the server.");
  }
  try {
    return JSON.parse(raw);
  } catch {
    fail("unavailable", "License signing key file is invalid JSON.");
  }
}

export function issueSignedLicenseKey({
  signingJwkPath,
  customerName,
  shopName,
  phone,
  deviceId,
  deviceFingerprint,
  plan,
  validDays,
  maxDevices = 1,
  withCloud = true,
  expiresAt = null,
}) {
  // A renewal names the end date itself (old end date + the days bought); the day count then follows from it.
  const fixedEnd = expiresAt ? Date.parse(String(expiresAt)) : NaN;
  if (expiresAt && (!Number.isFinite(fixedEnd) || fixedEnd <= Date.now())) {
    fail("invalid-argument", "expiresAt must be a future date");
  }
  if (Number.isFinite(fixedEnd)) validDays = Math.max(1, Math.ceil((fixedEnd - Date.now()) / (24 * 60 * 60 * 1000)));
  const resolved = resolvePlanAndDays(plan, validDays);
  const planKey = resolved.plan;
  const days = resolved.days;
  const id = String(deviceId || "").trim();
  const fp = String(deviceFingerprint || "").trim();
  if (!id || !fp) fail("invalid-argument", "deviceId and deviceFingerprint are required to issue a key");
  const company = String(shopName || customerName || "").trim();
  if (!company) fail("invalid-argument", "company/shop name is required");

  const privateJwk = loadPrivateJwk(signingJwkPath);
  const now = new Date();
  const features = withCloud ? [...BASE_FEATURES, ...CLOUD_FEATURES] : [...BASE_FEATURES];
  const payload = {
    licenseId: randomUUID(),
    customerName: String(customerName || company).trim().slice(0, 200),
    shopName: company.slice(0, 200),
    phone: String(phone || "").trim().slice(0, 40),
    deviceId: id.slice(0, 128),
    deviceFingerprint: fp.slice(0, 128),
    plan: planKey,
    status: "ACTIVE",
    issuedAt: now.toISOString(),
    notBefore: now.toISOString(),
    expiresAt: days == null ? null : Number.isFinite(fixedEnd) ? new Date(fixedEnd).toISOString() : addDays(now, days).toISOString(),
    maxDevices: Math.max(1, Math.floor(Number(maxDevices) || 1)),
    features,
    appId: APP_ID,
    version: VERSION,
  };
  if (days != null) payload.validDays = days;

  const payloadBase64Url = base64Url(JSON.stringify(payload));
  const privateKey = createPrivateKey({ key: privateJwk, format: "jwk" });
  const signer = createSign("SHA256");
  signer.update(`${LICENSE_PREFIX}.${payloadBase64Url}`);
  signer.end();
  const signatureBase64Url = base64Url(signer.sign(privateKey));
  const licenseKey = `${LICENSE_PREFIX}.${payloadBase64Url}.${signatureBase64Url}`;

  return { licenseKey, payload };
}

/** Decode S4-LIC-v1 key payload. Optionally verify ECDSA signature with the signing JWK. */
export function parseLicenseKey(licenseKey, { signingJwkPath = "", requireSignature = false } = {}) {
  const raw = String(licenseKey || "").trim();
  const parts = raw.split(".");
  if (parts.length !== 3 || parts[0] !== LICENSE_PREFIX) {
    fail("invalid-argument", "licenseKey must be S4-LIC-v1.<payload>.<signature>");
  }

  let payload;
  try {
    payload = JSON.parse(base64UrlToBuffer(parts[1]).toString("utf8"));
  } catch {
    fail("invalid-argument", "licenseKey payload is not valid JSON");
  }
  if (!payload || typeof payload !== "object") {
    fail("invalid-argument", "licenseKey payload missing");
  }
  if (!payload.licenseId || !payload.deviceId || !payload.deviceFingerprint) {
    fail("invalid-argument", "licenseKey must include licenseId, deviceId, deviceFingerprint");
  }

  const signingInput = `${LICENSE_PREFIX}.${parts[1]}`;
  if (requireSignature || String(signingJwkPath || "").trim()) {
    const privateJwk = loadPrivateJwk(signingJwkPath);
    const publicKey = createPublicKey(createPrivateKey({ key: privateJwk, format: "jwk" }));
    const verifier = createVerify("SHA256");
    verifier.update(signingInput);
    verifier.end();
    const ok = verifier.verify(publicKey, base64UrlToBuffer(parts[2]));
    if (!ok) {
      // Legacy scripts sometimes signed payload-only.
      const legacy = createVerify("SHA256");
      legacy.update(parts[1]);
      legacy.end();
      if (!legacy.verify(publicKey, base64UrlToBuffer(parts[2]))) {
        fail("invalid-argument", "licenseKey signature is invalid");
      }
    }
  }

  return { licenseKey: raw, payload, payloadPart: parts[1], signaturePart: parts[2] };
}
