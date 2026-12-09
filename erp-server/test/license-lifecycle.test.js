import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import WebSocket from "ws";
import { startServer } from "../src/app.js";

// Operator suspend / reactivate / revoke with S4_LICENSE_ENFORCE=1 on a file-backed DB,
// so the status is proven to survive a server restart.

const ADMIN = "test-admin-token-lifecycle";
const dir = mkdtempSync(join(tmpdir(), "s4-lic-life-"));
const cfg = {
  production: false,
  host: "127.0.0.1",
  port: 0,
  dbDriver: "sqlite",
  sqlitePath: join(dir, "erp.db"),
  jwtSecret: "test-secret-test-secret-test-secret-123",
  idTokenTtlSec: 3600,
  refreshTokenTtlSec: 3600,
  maxBodyBytes: 1024 * 1024,
  trustProxy: false,
  adminToken: ADMIN,
  licenseEnforce: true,
  sendMail: async (message) => {
    sentMail.push(message);
  },
};
const sentMail = [];

let app;
let base;
let owner;
const licenseId = "lic-lifecycle-1";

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

const admin = { "X-S4-Admin-Token": ADMIN };
const setStatus = (body, headers = admin) => api("/v1/admin/license-status", body, null, headers);
const commit = (token, writes) => api("/v1/db/commit", { writes }, token);
const set = (collection, id, data) => ({ op: "set", collection, id, data, merge: false });
const lastCode = () => sentMail.at(-1).text.match(/\b(\d{6})\b/)[1];
const writeProduct = (n) =>
  commit(owner.idToken, [set("products", `p-life-${n}`, { shopId: "shop-life", name: `Item ${n}` })]);
const heartbeat = () =>
  api(
    "/v1/license/activate",
    {
      licenseId,
      deviceId: "dev-life",
      deviceFingerprint: "fp-life-0123456789",
      plan: "YEARLY",
      maxDevices: 2,
      expiresAt: new Date(Date.now() + 30 * 86400000).toISOString(),
    },
    owner.idToken
  );

/** Opens a realtime socket, subscribes to the shop's products and returns the first snap or err reply. */
function realtimeSubscribe(token) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`ws://127.0.0.1:${app.port}/v1/realtime`);
    const timer = setTimeout(() => {
      ws.terminate();
      reject(new Error("realtime timeout"));
    }, 3000);
    ws.on("error", reject);
    ws.on("open", () => ws.send(JSON.stringify({ t: "auth", token })));
    ws.on("message", (raw) => {
      const msg = JSON.parse(String(raw));
      if (msg.t === "ready") {
        ws.send(
          JSON.stringify({
            t: "sub",
            id: "s1",
            q: { collection: "products", filters: [["shopId", "==", "shop-life"]] },
          })
        );
        return;
      }
      if (msg.id === "s1" && (msg.t === "snap" || msg.t === "err")) {
        clearTimeout(timer);
        ws.close();
        resolve(msg);
      }
    });
  });
}

async function boot() {
  app = await startServer(cfg);
  base = `http://127.0.0.1:${app.port}`;
}

before(async () => {
  await boot();
  assert.equal((await api("/v1/auth/signup-code", { email: "life-owner@shop.com" })).status, 200);
  owner = await api("/v1/auth/signup", { email: "life-owner@shop.com", password: "secret11", code: lastCode() });
  assert.equal(owner.status, 200);
  const setup = await commit(owner.idToken, [
    set("users", owner.uid, { shopId: "shop-life", role: "owner", personName: "Owner" }),
    set("shops", "shop-life", { ownerUid: owner.uid, companyName: "Lifecycle Shop" }),
  ]);
  assert.equal(setup.status, 200);
  assert.equal((await heartbeat()).status, 200);
});

after(async () => {
  await app.close();
  rmSync(dir, { recursive: true, force: true });
});

test("license-status: admin token, action and reason are required", async () => {
  assert.equal((await setStatus({ licenseId, action: "suspend", reason: "x" }, {})).status, 401);
  assert.equal(
    (await setStatus({ licenseId, action: "suspend", reason: "x" }, { "X-S4-Admin-Token": "wrong" })).status,
    401
  );
  assert.equal((await setStatus({ licenseId, action: "pause", reason: "x" })).status, 400);
  assert.equal((await setStatus({ licenseId, action: "suspend" })).status, 400);
  // A shop owner's JWT is not an admin credential.
  assert.equal((await api("/v1/admin/license-status", { licenseId, action: "suspend", reason: "x" }, owner.idToken)).status, 401);
  assert.equal((await setStatus({ licenseId, action: "reactivate", reason: "not suspended" })).status, 412);
});

test("license-status: suspend blocks data API and heartbeat cannot undo it; reactivate restores", async () => {
  assert.equal((await writeProduct(1)).status, 200);
  const liveSub = await realtimeSubscribe(owner.idToken);
  assert.equal(liveSub.t, "snap");
  assert.ok(liveSub.docs.length >= 1);

  const suspended = await setStatus({ licenseId, action: "suspend", reason: "Invoice INV-9 overdue" });
  assert.equal(suspended.status, 200);
  assert.equal(suspended.previousStatus, "active");
  assert.equal(suspended.licenseStatus, "suspended");

  const denied = await writeProduct(2);
  assert.equal(denied.status, 403);
  assert.match(denied.error.message, /suspended/);
  assert.equal((await api("/v1/db/get", { collection: "shops", id: "shop-life" }, owner.idToken)).status, 403);

  // Realtime listeners are gated like /v1/db/* (no data stream for a suspended shop).
  const blockedSub = await realtimeSubscribe(owner.idToken);
  assert.equal(blockedSub.t, "err");
  assert.equal(blockedSub.code, "permission-denied");

  // Device heartbeat / re-activation must not flip the license back to active.
  const beat = await heartbeat();
  assert.equal(beat.status, 403);
  assert.equal((await writeProduct(3)).status, 403);

  const check = await api("/v1/license/check", { licenseId, shopId: "shop-life" }, owner.idToken);
  assert.equal(check.suspended, true);
  assert.equal(check.shopActivations[0].state, "suspended");

  const dry = await api("/v1/admin/license-dry-run", undefined, null, admin);
  const row = dry.shops.find((s) => s.shopId === "shop-life");
  assert.equal(row.wouldDeny, true);
  assert.equal(row.reason, "suspended");

  const back = await setStatus({ licenseId, action: "reactivate", reason: "Paid INV-9" });
  assert.equal(back.status, 200);
  assert.equal((await writeProduct(4)).status, 200);
  assert.equal((await heartbeat()).status, 200);
});

test("admin can deactivate one device activation without revoking the licenseId", async () => {
  const junkDevice = "ops-pilot-seed";
  await api(
    "/v1/license/activate",
    {
      licenseId,
      deviceId: junkDevice,
      deviceFingerprint: "ops-pilot-seed-fp",
      plan: "YEARLY",
      maxDevices: 2,
      expiresAt: new Date(Date.now() + 30 * 864e5).toISOString(),
    },
    owner.idToken
  );
  const bad = await api("/v1/admin/license-deactivate-device", { licenseId, deviceId: junkDevice }, null, admin);
  assert.equal(bad.status, 400);
  const res = await api(
    "/v1/admin/license-deactivate-device",
    { licenseId, deviceId: junkDevice, reason: "remove seed device" },
    null,
    admin
  );
  assert.equal(res.status, 200);
  assert.equal(res.activationStatus, "deactivated");
  // Shop still entitled via the original device.
  assert.equal((await writeProduct(4)).status, 200);
});

test("license-status: revoke is terminal and survives a server restart", async () => {
  assert.equal((await setStatus({ licenseId, action: "revoke", reason: "Chargeback" })).status, 200);
  assert.equal((await writeProduct(5)).status, 403);
  assert.equal((await setStatus({ licenseId, action: "reactivate", reason: "undo" })).status, 412);
  assert.equal((await setStatus({ licenseId, action: "suspend", reason: "undo" })).status, 412);

  await app.close();
  await boot();

  const afterRestart = await writeProduct(6);
  assert.equal(afterRestart.status, 403);
  assert.match(afterRestart.error.message, /revoked/);
  assert.equal((await heartbeat()).status, 403);
});

test("license-events: audit trail lists operator actions with reasons", async () => {
  assert.equal((await api(`/v1/admin/license-events?licenseId=${licenseId}`)).status, 401);
  const res = await api(`/v1/admin/license-events?licenseId=${licenseId}`, undefined, null, admin);
  assert.equal(res.status, 200);
  assert.equal(res.licenseStatus, "revoked");
  assert.equal(res.statusDetail.status, "revoked");
  const types = res.events.map((e) => e.eventType);
  for (const t of ["activate", "admin_suspend", "admin_reactivate", "admin_revoke"]) {
    assert.ok(types.includes(t), `missing ${t}`);
  }
  const revokeEvent = res.events.find((e) => e.eventType === "admin_revoke");
  assert.deepEqual(revokeEvent.detail, { from: "active", to: "revoked", reason: "Chargeback" });
});
