import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startServer } from "../src/app.js";

let app;
let base;
const adminToken = "vendor-crm-admin-token-phase";
const jwkDir = mkdtempSync(join(tmpdir(), "s4-lic-jwk-"));
const jwkPath = join(jwkDir, "private.jwk");
{
  const { privateKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
  writeFileSync(jwkPath, JSON.stringify(privateKey.export({ format: "jwk" })));
}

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
  licenseSigningJwkPath: jwkPath,
  sendMail: async () => {},
};

async function api(path, { method = "GET", token, body } = {}) {
  const res = await fetch(`${base}${path}`, {
    method,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { "X-S4-Admin-Token": token } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const json = await res.json();
  return { status: res.status, ...json };
}

before(async () => {
  app = await startServer(cfg);
  base = `http://127.0.0.1:${app.port}`;
});

after(async () => {
  await app.close();
});

test("vendor CRM: admin token required", async () => {
  const denied = await api("/v1/admin/vendor-leads");
  assert.equal(denied.status, 401);
});

test("vendor CRM: create update list delete lead", async () => {
  const created = await api("/v1/admin/vendor-leads", {
    method: "POST",
    token: adminToken,
    body: {
      companyName: "Gulf Parts Trading",
      contactName: "Amina",
      phone: "0501112233",
      stage: "inquiry",
      paymentStatus: "unpaid",
      planInterest: "YEARLY",
      amountAed: 2500,
      source: "WhatsApp",
    },
  });
  assert.equal(created.status, 200);
  assert.equal(created.ok, true);
  assert.equal(created.lead.companyName, "Gulf Parts Trading");
  assert.ok(created.lead.id);

  const listed = await api("/v1/admin/vendor-leads?q=Gulf", { token: adminToken });
  assert.equal(listed.status, 200);
  assert.equal(listed.count, 1);
  assert.equal(listed.summary.byStage.inquiry, 1);

  const updated = await api("/v1/admin/vendor-leads/update", {
    method: "POST",
    token: adminToken,
    body: {
      id: created.lead.id,
      stage: "won",
      paymentStatus: "paid",
    },
  });
  assert.equal(updated.status, 200);
  assert.equal(updated.lead.stage, "won");
  assert.equal(updated.lead.paymentStatus, "paid");

  const removed = await api("/v1/admin/vendor-leads/delete", {
    method: "POST",
    token: adminToken,
    body: { id: created.lead.id },
  });
  assert.equal(removed.status, 200);

  const after = await api("/v1/admin/vendor-leads", { token: adminToken });
  assert.equal(after.count, 0);
});

test("vendor CRM: issue signed license key", async () => {
  const created = await api("/v1/admin/vendor-leads", {
    method: "POST",
    token: adminToken,
    body: {
      companyName: "Issue Test Shop",
      contactName: "Owner",
      phone: "0509998877",
      stage: "proposal",
      paymentStatus: "paid",
      planInterest: "YEARLY",
      shopId: "shop-issue-test-1",
      deviceId: "dev-issue-1",
      deviceFingerprint: "fp-issue-1234567890abcd",
    },
  });
  assert.equal(created.status, 200);

  const issued = await api("/v1/admin/vendor-leads/issue-license", {
    method: "POST",
    token: adminToken,
    body: { id: created.lead.id },
  });
  assert.equal(issued.status, 200);
  assert.match(String(issued.licenseKey || ""), /^S4-LIC-v1\./);
  assert.equal(issued.lead.stage, "won");
  assert.ok(issued.payload.licenseId);
  assert.equal(issued.lead.licenseKey, issued.licenseKey);
  assert.ok(issued.lead.daysRemaining == null || issued.lead.daysRemaining > 300);
  assert.equal(issued.autoPull, true);

  const found = await api(`/v1/admin/vendor-leads?q=${encodeURIComponent(issued.payload.licenseId)}`, {
    token: adminToken,
  });
  assert.equal(found.status, 200);
  assert.equal(found.count, 1);
  assert.equal(found.leads[0].licenseKey, issued.licenseKey);

  const pulled = await api("/v1/license/pull", {
    method: "POST",
    body: {
      deviceId: "dev-issue-1",
      deviceFingerprint: "fp-issue-1234567890abcd",
    },
  });
  assert.equal(pulled.status, 200);
  assert.equal(pulled.ok, true);
  assert.equal(pulled.found, true);
  assert.equal(pulled.licenseKey, issued.licenseKey);
  assert.equal(pulled.licenseId, issued.payload.licenseId);

  const shopDevices = await api(`/v1/admin/vendor-shop-devices?shopId=shop-issue-test-1`, {
    token: adminToken,
  });
  assert.equal(shopDevices.status, 200);
  assert.ok(shopDevices.deviceCount >= 1);
  assert.ok(shopDevices.devices.some((d) => d.deviceId === "dev-issue-1"));
});

test("vendor CRM: re-issue blocked unless forceReplace; custom days work", async () => {
  const created = await api("/v1/admin/vendor-leads", {
    method: "POST",
    token: adminToken,
    body: {
      companyName: "Reissue Guard Shop",
      contactName: "Owner",
      phone: "0502223344",
      stage: "proposal",
      paymentStatus: "paid",
      planInterest: "YEARLY",
      shopId: "shop-reissue-1",
      deviceId: "dev-reissue-1",
      deviceFingerprint: "fp-reissue-1234567890ab",
    },
  });
  assert.equal(created.status, 200);

  const first = await api("/v1/admin/vendor-leads/issue-license", {
    method: "POST",
    token: adminToken,
    body: { id: created.lead.id, validDays: 180 },
  });
  assert.equal(first.status, 200);
  assert.equal(first.payload.plan, "CUSTOM");
  assert.ok(first.lead.daysRemaining == null || first.lead.daysRemaining <= 180);
  const key1 = first.licenseKey;

  const blocked = await api("/v1/admin/vendor-leads/issue-license", {
    method: "POST",
    token: adminToken,
    body: { id: created.lead.id, validDays: 30 },
  });
  assert.equal(blocked.status, 412);
  assert.match(String(blocked.error?.message || ""), /forceReplace|active license/i);

  const same = await api(`/v1/admin/vendor-leads?q=shop-reissue-1`, { token: adminToken });
  const lead = (same.leads || []).find((l) => l.id === created.lead.id);
  assert.equal(lead.licenseKey, key1);

  const replaced = await api("/v1/admin/vendor-leads/issue-license", {
    method: "POST",
    token: adminToken,
    body: { id: created.lead.id, validDays: 90, forceReplace: true },
  });
  assert.equal(replaced.status, 200);
  assert.notEqual(replaced.licenseKey, key1);
  assert.ok(replaced.lead.daysRemaining == null || replaced.lead.daysRemaining <= 90);
});

test("vendor CRM: issue and paste-save work without shopId", async () => {
  const created = await api("/v1/admin/vendor-leads", {
    method: "POST",
    token: adminToken,
    body: {
      companyName: "No ShopId Shop",
      contactName: "Owner",
      phone: "0507778899",
      stage: "proposal",
      paymentStatus: "paid",
      planInterest: "YEARLY",
      deviceId: "dev-no-shop-1",
      deviceFingerprint: "fp-noshop-1234567890ab",
    },
  });
  assert.equal(created.status, 200);
  assert.equal(created.lead.shopId || null, null);

  const issued = await api("/v1/admin/vendor-leads/issue-license", {
    method: "POST",
    token: adminToken,
    body: { id: created.lead.id, validDays: 60 },
  });
  assert.equal(issued.status, 200);
  assert.match(String(issued.licenseKey || ""), /^S4-LIC-v1\./);

  const blank = await api("/v1/admin/vendor-leads", {
    method: "POST",
    token: adminToken,
    body: {
      companyName: "No ShopId Shop B",
      phone: "0507778899",
      stage: "demo",
      deviceId: "dev-no-shop-1",
      deviceFingerprint: "fp-noshop-1234567890ab",
    },
  });
  const saved = await api("/v1/admin/vendor-leads/update", {
    method: "POST",
    token: adminToken,
    body: { id: blank.lead.id, licenseKey: issued.licenseKey },
  });
  assert.equal(saved.status, 200);
  assert.equal(saved.activatedFromKey, true);
  assert.ok(saved.lead.licenseExpiresAt);

  const pulled = await api("/v1/license/pull", {
    method: "POST",
    body: {
      deviceId: "dev-no-shop-1",
      deviceFingerprint: "fp-noshop-1234567890ab",
    },
  });
  assert.equal(pulled.status, 200);
  assert.equal(pulled.found, true);
});

test("vendor CRM: paste key + Save activates device and sets expiry", async () => {
  const created = await api("/v1/admin/vendor-leads", {
    method: "POST",
    token: adminToken,
    body: {
      companyName: "Paste Key Shop",
      contactName: "Owner",
      phone: "0501110000",
      stage: "proposal",
      paymentStatus: "paid",
      planInterest: "MONTHLY",
      shopId: "shop-paste-key-1",
      deviceId: "dev-paste-1",
      deviceFingerprint: "fp-paste-1234567890abcd",
    },
  });
  assert.equal(created.status, 200);

  const issued = await api("/v1/admin/vendor-leads/issue-license", {
    method: "POST",
    token: adminToken,
    body: { id: created.lead.id, plan: "MONTHLY" },
  });
  assert.equal(issued.status, 200);
  assert.match(String(issued.licenseKey || ""), /^S4-LIC-v1\./);

  const blank = await api("/v1/admin/vendor-leads", {
    method: "POST",
    token: adminToken,
    body: {
      companyName: "Paste Key Shop",
      contactName: "Owner",
      phone: "0501110000",
      stage: "demo",
      paymentStatus: "unpaid",
      planInterest: "UNDECIDED",
      shopId: "shop-paste-key-1",
      deviceId: "dev-paste-1",
      deviceFingerprint: "fp-paste-1234567890abcd",
    },
  });
  assert.equal(blank.status, 200);

  const saved = await api("/v1/admin/vendor-leads/update", {
    method: "POST",
    token: adminToken,
    body: {
      id: blank.lead.id,
      licenseKey: issued.licenseKey,
    },
  });
  assert.equal(saved.status, 200);
  assert.equal(saved.activatedFromKey, true);
  assert.equal(saved.lead.licenseId, issued.payload.licenseId);
  assert.equal(saved.lead.licenseKey, issued.licenseKey);
  assert.ok(saved.lead.licenseExpiresAt);
  assert.equal(saved.lead.planInterest, "MONTHLY");
  assert.equal(saved.lead.stage, "won");
  assert.ok(saved.lead.daysRemaining == null || saved.lead.daysRemaining <= 31);

  const pulled = await api("/v1/license/pull", {
    method: "POST",
    body: {
      deviceId: "dev-paste-1",
      deviceFingerprint: "fp-paste-1234567890abcd",
    },
  });
  assert.equal(pulled.status, 200);
  assert.equal(pulled.found, true);
  assert.equal(pulled.licenseKey, issued.licenseKey);
});
