import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { startServer } from "../src/app.js";

let app;
let base;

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
  adminToken: "test-admin-token-phase8",
  sendMail: async (message) => {
    sentMail.push(message);
  },
};
const sentMail = [];

async function api(path, body, token, headers = {}) {
  const res = await fetch(`${base}${path}`, {
    method: body === undefined ? "GET" : "POST",
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...headers,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const json = await res.json();
  return { status: res.status, ...json };
}

const lastCode = () => sentMail.at(-1).text.match(/\b(\d{6})\b/)[1];

async function signup(email, password) {
  assert.equal((await api("/v1/auth/signup-code", { email })).status, 200);
  return api("/v1/auth/signup", { email, password, code: lastCode() });
}

const commit = (token, writes) => api("/v1/db/commit", { writes }, token);
const set = (collection, id, data, merge = false) => ({ op: "set", collection, id, data, merge });

let owner;

before(async () => {
  app = await startServer(cfg);
  base = `http://127.0.0.1:${app.port}`;
  owner = await signup("harden-owner@shop.com", "secret11");
  assert.equal(
    (
      await commit(owner.idToken, [
        set("users", owner.uid, { shopId: "shop1", role: "owner", personName: "Owner" }),
        set("shops", "shop1", { ownerUid: owner.uid, companyName: "Harden Shop" }),
      ])
    ).status,
    200
  );
});

after(async () => {
  await app.close();
});

test("auth rate limit: ignores spoofed X-Forwarded-For when trustProxy is off", async () => {
  const email = `xff-${Date.now()}@example.com`;
  assert.equal((await api("/v1/auth/signup-code", { email })).status, 200);
  const code = lastCode();
  assert.equal((await api("/v1/auth/signup", { email, password: "Password1!", code })).status, 200);

  for (let i = 0; i < 11; i += 1) {
    const res = await fetch(`${base}/v1/auth/login`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Forwarded-For": `203.0.113.${i}`,
      },
      body: JSON.stringify({ email, password: "wrong-password" }),
    });
    const json = await res.json();
    if (i < 10) {
      assert.notEqual(json.error?.code, "resource-exhausted", `attempt ${i + 1} must not be rate-limited yet`);
    } else {
      assert.equal(res.status, 429);
      assert.equal(json.error?.code, "resource-exhausted");
    }
  }
});

test("invite: expired invite code cannot be redeemed", async () => {
  const code = "EXPIRED1X";
  assert.equal(
    (
      await commit(owner.idToken, [
        set("inviteCodes", code, {
          shopId: "shop1",
          used: false,
          expiresAt: "2000-01-01T00:00:00.000Z",
        }),
      ])
    ).status,
    200
  );
  const joiner = await signup(`expired-invite-${Date.now()}@example.com`, "Password1!");
  assert.equal(joiner.status, 200);
  const mark = await commit(joiner.idToken, [set("inviteCodes", code, { shopId: "shop1", used: true, usedBy: joiner.uid })]);
  assert.equal(mark.status, 403);
});

test("health: liveness and readiness endpoints", async () => {
  const live = await fetch(`${base}/health`);
  const liveJson = await live.json();
  assert.equal(live.status, 200);
  assert.equal(liveJson.live, true);
  const ready = await fetch(`${base}/ready`);
  const readyJson = await ready.json();
  assert.equal(ready.status, 200);
  assert.equal(readyJson.ready, true);
});

test("http: echoes X-Request-Id and exposes process metrics", async () => {
  const customId = `test-req-${Date.now()}`;
  const live = await fetch(`${base}/health`, { headers: { "X-Request-Id": customId } });
  assert.equal(live.status, 200);
  assert.equal(live.headers.get("x-request-id"), customId);

  const generated = await fetch(`${base}/health`);
  assert.equal(generated.status, 200);
  assert.match(String(generated.headers.get("x-request-id") || ""), /^[\w.:-]+$/);

  const metrics = await fetch(`${base}/metrics`);
  const metricsJson = await metrics.json();
  assert.equal(metrics.status, 200);
  assert.equal(metricsJson.ok, true);
  assert.ok(metricsJson.requests >= 1);
  assert.ok(metricsJson.responses?.["2xx"] >= 1);
  assert.equal(typeof metricsJson.avgLatencyMs, "number");
});

test("admin: license activations require S4 admin token", async () => {
  const denied = await fetch(`${base}/v1/admin/license-activations`);
  assert.equal(denied.status, 401);

  const wrong = await fetch(`${base}/v1/admin/license-activations`, {
    headers: { "X-S4-Admin-Token": "wrong-token" },
  });
  assert.equal(wrong.status, 401);

  const ok = await fetch(`${base}/v1/admin/license-activations?limit=10`, {
    headers: { "X-S4-Admin-Token": "test-admin-token-phase8" },
  });
  const json = await ok.json();
  assert.equal(ok.status, 200);
  assert.equal(json.ok, true);
  assert.ok(Array.isArray(json.activations));
});

test("admin: license dry-run is read-only and token-gated", async () => {
  const denied = await fetch(`${base}/v1/admin/license-dry-run`);
  assert.equal(denied.status, 401);

  const ok = await fetch(`${base}/v1/admin/license-dry-run`, {
    headers: { "X-S4-Admin-Token": "test-admin-token-phase8" },
  });
  const json = await ok.json();
  assert.equal(ok.status, 200);
  assert.equal(json.ok, true);
  assert.ok(json.summary);
  assert.equal(typeof json.summary.entitled, "number");
  assert.equal(typeof json.summary.would_deny, "number");
  assert.equal(typeof json.summary.no_ledger, "number");
  assert.match(String(json.note || ""), /would lose/i);
});

test("license: activate is idempotent and enforces maxDevices", async () => {
  const licenseId = `lic-${Date.now()}`;
  const first = await api(
    "/v1/license/activate",
    {
      licenseId,
      deviceId: "dev-a",
      deviceFingerprint: "fp-a",
      plan: "YEARLY",
      maxDevices: 1,
      expiresAt: new Date(Date.now() + 86400000).toISOString(),
      shopId: "shop1",
    },
    owner.idToken
  );
  assert.equal(first.status, 200);
  assert.equal(first.ok, true);
  assert.equal(first.activeDeviceCount, 1);

  const again = await api(
    "/v1/license/activate",
    {
      licenseId,
      deviceId: "dev-a",
      deviceFingerprint: "fp-a",
      plan: "YEARLY",
      maxDevices: 1,
      expiresAt: new Date(Date.now() + 86400000).toISOString(),
    },
    owner.idToken
  );
  assert.equal(again.status, 200);
  assert.equal(again.activationId, first.activationId);

  const secondDevice = await api(
    "/v1/license/activate",
    {
      licenseId,
      deviceId: "dev-b",
      deviceFingerprint: "fp-b",
      plan: "YEARLY",
      maxDevices: 1,
      expiresAt: new Date(Date.now() + 86400000).toISOString(),
    },
    owner.idToken
  );
  assert.equal(secondDevice.status, 429);

  const check = await api("/v1/license/check", { licenseId, shopId: "shop1" }, owner.idToken);
  assert.equal(check.status, 200);
  assert.equal(check.revoked, false);
  assert.equal(check.activeDeviceCount, 1);

  const deactivated = await api("/v1/license/deactivate", { licenseId, deviceId: "dev-a" }, owner.idToken);
  assert.equal(deactivated.status, 200);
  assert.equal(deactivated.activationStatus, "deactivated");
  const afterRelease = await api(
    "/v1/license/activate",
    {
      licenseId,
      deviceId: "dev-b",
      deviceFingerprint: "fp-b",
      plan: "YEARLY",
      maxDevices: 1,
      expiresAt: new Date(Date.now() + 86400000).toISOString(),
    },
    owner.idToken
  );
  assert.equal(afterRelease.status, 200);
});

test("license: maxUsers blocks additional staff creates", async () => {
  const licenseId = `lic-users-${Date.now()}`;
  assert.equal(
    (
      await api(
        "/v1/license/activate",
        {
          licenseId,
          deviceId: "dev-users",
          deviceFingerprint: "fp-users",
          plan: "YEARLY",
          maxDevices: 2,
          maxUsers: 1,
          expiresAt: new Date(Date.now() + 86400000).toISOString(),
          shopId: "shop1",
        },
        owner.idToken
      )
    ).status,
    200
  );
  // Owner already counts as the one allowed user.
  const staff = await signup(`maxuser-staff-${Date.now()}@example.com`, "Password1!");
  assert.equal(staff.status, 200);
  const blocked = await commit(owner.idToken, [
    set("users", staff.uid, { shopId: "shop1", role: "salesman", personName: "Extra" }),
  ]);
  assert.equal(blocked.status, 429);
});

test("tenant: queries without shopId fail closed on scoped collections", async () => {
  const res = await api("/v1/db/query", { collection: "customers", filters: [] }, owner.idToken);
  assert.equal(res.status, 400);
  assert.match(String(res.error?.message || ""), /shopId/);
});

test("license: maxBranches blocks extra branch company files", async () => {
  const licenseId = `lic-br-${Date.now()}`;
  assert.equal(
    (
      await api(
        "/v1/license/activate",
        {
          licenseId,
          deviceId: "dev-br",
          deviceFingerprint: "fp-br",
          plan: "YEARLY",
          maxDevices: 2,
          maxBranches: 1,
          expiresAt: new Date(Date.now() + 86400000).toISOString(),
          shopId: "shop1",
        },
        owner.idToken
      )
    ).status,
    200
  );
  assert.equal(
    (await commit(owner.idToken, [set("shops", "shop1-bf-b1", { ownerUid: owner.uid, companyName: "Branch 1" })])).status,
    200
  );
  const blocked = await commit(owner.idToken, [
    set("shops", "shop1-bf-b2", { ownerUid: owner.uid, companyName: "Branch 2" }),
  ]);
  assert.equal(blocked.status, 429);
});

test("serial: duplicate IMEI on two live purchases is rejected; purchase then sale is allowed", async () => {
  assert.equal(
    (
      await commit(owner.idToken, [
        set("purchaseInvoices", "pi-ser-1", {
          shopId: "shop1",
          invoiceNo: "PI-SER-1",
          invoiceDate: "2026-06-01",
          status: "confirmed",
          createdBy: owner.uid,
          items: [{ productId: "p-ser", name: "Phone", qty: 1, serialNo: "35-111 222" }],
        }),
      ])
    ).status,
    200
  );
  const dupPurchase = await commit(owner.idToken, [
    set("purchaseInvoices", "pi-ser-2", {
      shopId: "shop1",
      invoiceNo: "PI-SER-2",
      invoiceDate: "2026-06-02",
      status: "confirmed",
      createdBy: owner.uid,
      items: [{ productId: "p-ser", name: "Phone", qty: 1, serialNo: "35111222" }],
    }),
  ]);
  assert.equal(dupPurchase.status, 412);

  const saleOk = await commit(owner.idToken, [
    set("salesInvoices", "si-ser-1", {
      shopId: "shop1",
      invoiceNo: "SI-SER-1",
      invoiceDate: "2026-06-03",
      status: "confirmed",
      createdBy: owner.uid,
      items: [{ productId: "p-ser", name: "Phone", qty: 1, serialNo: "35111222" }],
    }),
  ]);
  assert.equal(saleOk.status, 200);
});
