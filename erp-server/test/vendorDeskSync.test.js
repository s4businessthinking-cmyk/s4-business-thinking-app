import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { startServer } from "../src/app.js";

let app;
let base;
const adminToken = "vendor-desk-sync-admin-token";

const cfg = {
  production: false,
  host: "127.0.0.1",
  port: 0,
  dbDriver: "sqlite",
  sqlitePath: ":memory:",
  jwtSecret: "test-secret-test-secret-test-secret-123",
  idTokenTtlSec: 3600,
  refreshTokenTtlSec: 3600,
  maxBodyBytes: 1024 * 1024,
  trustProxy: false,
  adminToken,
  trialDays: 15,
  sendMail: null,
};

async function api(path, { method = "GET", token, body, bearer } = {}) {
  const res = await fetch(`${base}${path}`, {
    method,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { "X-S4-Admin-Token": token } : {}),
      ...(bearer ? { Authorization: `Bearer ${bearer}` } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const json = await res.json().catch(() => ({}));
  return { httpStatus: res.status, ...json };
}

before(async () => {
  app = await startServer(cfg);
  base = `http://127.0.0.1:${app.port}`;
});

after(async () => {
  await app.close();
});

test("vendor desk sync: anonymous trial (no contact) does not create a desk lead", async () => {
  const fp = "anon00001111222233334444";
  const trial = await api("/v1/trial/resolve", {
    method: "POST",
    body: {
      deviceId: "anon-device-1",
      deviceFingerprint: fp,
      trialDays: 15,
    },
  });
  assert.equal(trial.httpStatus, 200);
  assert.equal(trial.ok, true);

  const listed = await api("/v1/admin/vendor-leads?q=anon-device-1", { token: adminToken });
  assert.equal(listed.httpStatus, 200);
  const hit = (listed.leads || []).find((l) => l.deviceFingerprint === fp);
  assert.equal(hit, undefined);
});

test("vendor desk sync: trial resolve creates searchable lead with device + days", async () => {
  const fp = "abcdef0123456789ffffeeee";
  const trial = await api("/v1/trial/resolve", {
    method: "POST",
    body: {
      deviceId: "pc-device-1",
      deviceFingerprint: fp,
      trialDays: 15,
      companyName: "Auto Trial Spare Parts",
      phone: "0501112233",
      contactName: "Owner",
    },
  });
  assert.equal(trial.httpStatus, 200);
  assert.equal(trial.ok, true);

  const listed = await api("/v1/admin/vendor-leads?q=Auto%20Trial", { token: adminToken });
  assert.equal(listed.httpStatus, 200);
  assert.ok(listed.count >= 1);
  const lead = listed.leads.find((l) => l.deviceFingerprint === fp);
  assert.ok(lead);
  assert.equal(lead.deviceId, "pc-device-1");
  assert.equal(lead.licenseStatus, "trial");
  assert.ok(lead.daysRemaining > 10);
  assert.equal(lead.activeDeviceCount, 1);
});

test("vendor desk sync: activate fills license id/key and device counts", async () => {
  const signup = await api("/v1/auth/signup", {
    method: "POST",
    body: { email: "desk-sync-owner@example.com", password: "Passw0rd!Pass" },
  });
  assert.equal(signup.httpStatus, 200, JSON.stringify(signup));
  assert.ok(signup.idToken);

  const fp = "1111222233334444555566667777";
  await api("/v1/trial/resolve", {
    method: "POST",
    body: {
      deviceId: "mobile-1",
      deviceFingerprint: fp,
      companyName: "Activate Sync LLC",
      phone: "0509998877",
    },
  });

  const before = await api("/v1/admin/vendor-leads?q=Activate%20Sync", { token: adminToken });
  const lead = before.leads.find((l) => l.deviceFingerprint === fp);
  assert.ok(lead);

  const actJson = await api("/v1/license/activate", {
    method: "POST",
    bearer: signup.idToken,
    body: {
      licenseId: "lic-sync-1",
      licenseKey: "S4-LIC-v1.test.payload",
      deviceId: "mobile-1",
      deviceFingerprint: fp,
      plan: "YEARLY",
      maxDevices: 3,
      expiresAt: new Date(Date.now() + 200 * 24 * 60 * 60 * 1000).toISOString(),
      shopName: "Activate Sync LLC",
      shopId: "shop-sync-1",
    },
  });
  assert.equal(actJson.httpStatus, 200, JSON.stringify(actJson));
  assert.equal(actJson.ok, true);
  assert.equal(actJson.activeDeviceCount, 1);

  const after = await api("/v1/admin/vendor-leads?q=lic-sync-1", { token: adminToken });
  assert.equal(after.count, 1);
  const updated = after.leads[0];
  assert.equal(updated.licenseId, "lic-sync-1");
  assert.equal(updated.licenseKey, "S4-LIC-v1.test.payload");
  assert.equal(updated.shopId, "shop-sync-1");
  assert.equal(updated.maxDevices, 3);
  assert.equal(updated.activeDeviceCount, 1);
  assert.equal(updated.licenseStatus, "active");
  assert.ok(updated.devices.length >= 1);
});
