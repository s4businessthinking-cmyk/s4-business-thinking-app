import test from "node:test";
import assert from "node:assert/strict";
import {
  blockedLicenceReason,
  licenseActivationErrorText,
  licenseLockText,
  onlineActivationFailureReason,
  validateLicensePayload,
} from "./licensePayloadRules.js";

const basePayload = {
  licenseId: "lic-1",
  customerName: "Test User",
  shopName: "Golden Link Auto",
  phone: "0506438545",
  plan: "LIFETIME",
  status: "ACTIVE",
  issuedAt: "2020-01-01T00:00:00.000Z",
  notBefore: "2020-01-01T00:00:00.000Z",
  maxDevices: 1,
  features: ["web"],
  appId: "com.s4businessthinking.app",
  version: 1,
  deviceId: "device-a",
  deviceFingerprint: "fp-a",
};

test("license rejects key without deviceId in payload", () => {
  const payload = { ...basePayload };
  delete payload.deviceId;
  const r = validateLicensePayload(payload, { deviceId: "device-a", deviceFingerprint: "fp-a" });
  assert.equal(r.ok, false);
  assert.equal(r.reason, "MISSING_PAYLOAD_FIELDS");
});

test("license rejects empty deviceId string in payload", () => {
  const payload = { ...basePayload, deviceId: "" };
  const r = validateLicensePayload(payload, { deviceId: "device-a", deviceFingerprint: "fp-a" });
  assert.equal(r.ok, false);
  assert.equal(r.reason, "MISSING_PAYLOAD_FIELDS");
});

test("license rejects device mismatch", () => {
  const r = validateLicensePayload(basePayload, { deviceId: "other", deviceFingerprint: "fp-a" });
  assert.equal(r.ok, false);
  assert.equal(r.reason, "LICENSE_DEVICE_MISMATCH");
});

test("license rejects shop or phone mismatch", () => {
  const r = validateLicensePayload(basePayload, {
    deviceId: "device-a",
    deviceFingerprint: "fp-a",
    shopName: "Wrong Shop",
    phone: "0506438545",
  });
  assert.equal(r.ok, false);
  assert.equal(r.reason, "LICENSE_SHOP_MISMATCH");
});

test("license accepts when all bindings match", () => {
  const r = validateLicensePayload(basePayload, {
    deviceId: "device-a",
    deviceFingerprint: "fp-a",
    shopName: "Golden Link Auto",
    phone: "0506438545",
  });
  assert.equal(r.ok, true);
});

test("a failed server step names the real cause, not 'internet required'", () => {
  assert.equal(onlineActivationFailureReason({ ok: false, skipped: true, reason: "OFFLINE" }), "ONLINE_REQUIRED_FOR_LICENSE");
  assert.equal(onlineActivationFailureReason({ ok: false, skipped: true, reason: "AUTH_REQUIRED" }), "LICENSE_LOGIN_REQUIRED");
  assert.equal(onlineActivationFailureReason({ ok: false, skipped: true, reason: "AUTH_TOKEN_FAILED" }), "LICENSE_LOGIN_REQUIRED");
  assert.equal(onlineActivationFailureReason({ ok: false, skipped: true, reason: "TIMEOUT" }), "LICENSE_SERVER_UNREACHABLE");
  assert.equal(onlineActivationFailureReason({ ok: false, skipped: false, reason: "license revoked" }), "LICENSE_REVOKED");
  assert.equal(onlineActivationFailureReason({ ok: false, skipped: false, reason: "license suspended. Contact S4 support." }), "LICENSE_SUSPENDED");
  assert.equal(onlineActivationFailureReason({ ok: false, skipped: false, reason: "license already expired" }), "LICENSE_EXPIRED");
  assert.equal(
    onlineActivationFailureReason({ ok: false, skipped: false, reason: "Device limit reached for this license (1). Deactivate another device first." }),
    "LICENSE_DEVICE_LIMIT"
  );
  assert.equal(onlineActivationFailureReason({ ok: false, skipped: false, reason: "HTTP_500" }), "LICENSE_ONLINE_ACTIVATE_FAILED");
});

test("a blocked device says what stopped its licence", () => {
  assert.equal(blockedLicenceReason({ status: "NOT_FOUND" }), "");
  assert.equal(blockedLicenceReason({ status: "EXPIRED", lastError: "LICENSE_VALID" }), "LICENSE_EXPIRED");
  assert.equal(blockedLicenceReason({ status: "EXPIRED", lastError: "LICENSE_REVOKED_ONLINE" }), "LICENSE_REVOKED");
  assert.equal(blockedLicenceReason({ status: "INVALID", reason: "LICENSE_DEVICE_MISMATCH" }), "LICENSE_DEVICE_MISMATCH");
  assert.equal(blockedLicenceReason({ status: "INVALID", reason: "LICENSE_SHOP_MISMATCH" }), "LICENSE_INVALID");
  assert.equal(blockedLicenceReason({ status: "ACTIVE" }), "");
});

test("the lock screen has its own title and instruction for every blocked state, in both languages", () => {
  const reasons = ["TRIAL_EXPIRED", "LICENSE_EXPIRED", "LICENSE_SUSPENDED", "LICENSE_REVOKED", "LICENSE_DEVICE_MISMATCH", "CLOCK_ROLLBACK", "TRIAL_REQUIRES_ONLINE"];
  for (const lang of ["en", "bn"]) {
    const titles = reasons.map((reason) => licenseLockText(reason, "", lang).title);
    assert.equal(new Set(titles).size, reasons.length, `distinct titles in ${lang}`);
    for (const reason of reasons) {
      const { title, note } = licenseLockText(reason, "", lang);
      assert.ok(title && note, `${reason} ${lang}`);
    }
  }
  assert.equal(licenseLockText("TRIAL_EXPIRED", "EXPIRED", "en").title, "License expired");
  assert.equal(licenseLockText("LICENSE_SUSPENDED", "ACTIVE", "en").title, "License suspended");
  assert.notEqual(licenseLockText("LICENSE_EXPIRED", "", "bn").title, licenseLockText("LICENSE_EXPIRED", "", "en").title);
});

test("every activation failure code has English and Bangla text", () => {
  const codes = ["LICENSE_LOGIN_REQUIRED", "LICENSE_SERVER_UNREACHABLE", "LICENSE_EXPIRED", "LICENSE_REVOKED", "LICENSE_SUSPENDED", "LICENSE_DEVICE_LIMIT", "LICENSE_ON_HOLD", "LICENSE_NOT_ISSUED_YET", "ONLINE_REQUIRED_FOR_LICENSE", "LICENSE_DEVICE_MISMATCH"];
  for (const code of codes) {
    const en = licenseActivationErrorText(code, "en");
    const bn = licenseActivationErrorText(code, "bn");
    assert.notEqual(en, code, `${code} has English text`);
    assert.notEqual(bn, code, `${code} has Bangla text`);
    assert.notEqual(en, bn, `${code} differs by language`);
  }
});
