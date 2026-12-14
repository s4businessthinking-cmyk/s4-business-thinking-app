import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createPrivateKey, createSign, generateKeyPairSync, randomUUID } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startServer } from "../src/app.js";

// An expired shop must be restorable from the Vendor Desk: issue for the same or a new device, renew with days added
// to the running period, and the desk must say expired / suspended / revoked as the server sees it. Enforce is on.

const ADMIN = "test-admin-token-renew";
const DAY = 24 * 60 * 60 * 1000;
const dir = mkdtempSync(join(tmpdir(), "s4-lic-renew-"));
const jwkPath = join(dir, "private.jwk");
const privateJwk = generateKeyPairSync("ec", { namedCurve: "P-256" }).privateKey.export({ format: "jwk" });
writeFileSync(jwkPath, JSON.stringify(privateJwk));
const sentMail = [];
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
  adminToken: ADMIN,
  licenseSigningJwkPath: jwkPath,
  licenseEnforce: true,
  licenseGraceMs: 1,
  sendMail: async (message) => {
    sentMail.push(message);
  },
};

let app;
let base;
let seq = 0;

async function api(path, body, token, admin = false) {
  const res = await fetch(`${base}${path}`, {
    method: body === undefined ? "GET" : "POST",
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(admin ? { "X-S4-Admin-Token": ADMIN } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, ...(await res.json()) };
}
const adm = (path, body) => api(path, body, null, true);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const b64 = (x) => Buffer.from(x).toString("base64").replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");

/** A key as the manual generator signs it, with a chosen lifetime so a test can let it run out. */
function signKey({ deviceId, deviceFingerprint, shopName, phone, expiresInMs }) {
  const now = new Date();
  const payload = {
    licenseId: randomUUID(),
    customerName: shopName,
    shopName,
    phone,
    deviceId,
    deviceFingerprint,
    plan: "CUSTOM",
    status: "ACTIVE",
    issuedAt: now.toISOString(),
    notBefore: now.toISOString(),
    expiresAt: new Date(now.getTime() + expiresInMs).toISOString(),
    maxDevices: 1,
    features: ["offline-login", "web", "cloud-sync"],
    appId: "com.s4businessthinking.app",
    version: 1,
  };
  const part = b64(JSON.stringify(payload));
  const signer = createSign("SHA256");
  signer.update(`S4-LIC-v1.${part}`);
  signer.end();
  return { key: `S4-LIC-v1.${part}.${b64(signer.sign(createPrivateKey({ key: privateJwk, format: "jwk" })))}`, payload };
}

async function makeShop(tag) {
  seq += 1;
  const email = `renew${seq}@shop.test`;
  await api("/v1/auth/signup-code", { email });
  const code = sentMail.at(-1).text.match(/\b(\d{6})\b/)[1];
  const owner = await api("/v1/auth/signup", { email, password: "secret11", code });
  const shopId = `shop-${tag}`;
  const setup = await api(
    "/v1/db/commit",
    {
      writes: [
        { op: "set", collection: "users", id: owner.uid, data: { shopId, role: "owner", personName: "Owner" }, merge: false },
        { op: "set", collection: "shops", id: shopId, data: { ownerUid: owner.uid, companyName: `Renew ${tag}`, mobile: "0501112233" }, merge: false },
      ],
    },
    owner.idToken
  );
  assert.equal(setup.status, 200);
  const write = () =>
    api(
      "/v1/db/commit",
      { writes: [{ op: "set", collection: "products", id: `p-${tag}-${randomUUID()}`, data: { shopId, name: "x" }, merge: false }] },
      owner.idToken
    );
  return { owner, shopId, write, name: `Renew ${tag}`, deviceId: `dev-${tag}`, fp: `${tag}0000`.slice(0, 8) + "0123456789abcdef0123456789abcdef" };
}

/** A shop whose licence was activated by the customer and has since run out. */
async function expiredShop(tag) {
  const s = await makeShop(tag);
  const k = signKey({ deviceId: s.deviceId, deviceFingerprint: s.fp, shopName: s.name, phone: "0501112233", expiresInMs: 700 });
  const created = await adm("/v1/admin/vendor-leads", {
    companyName: s.name,
    phone: "0501112233",
    shopId: s.shopId,
    deviceId: s.deviceId,
    deviceFingerprint: s.fp,
    licenseKey: k.key,
  });
  assert.equal(created.status, 200);
  const act = await api(
    "/v1/license/activate",
    { licenseId: k.payload.licenseId, licenseKey: k.key, deviceId: s.deviceId, deviceFingerprint: s.fp, plan: "CUSTOM", maxDevices: 1, expiresAt: k.payload.expiresAt },
    s.owner.idToken
  );
  assert.equal(act.status, 200);
  await sleep(900);
  return { ...s, lead: created.lead, oldKey: k };
}

const leadOf = async (id) => (await adm("/v1/admin/vendor-leads?limit=300")).leads.find((l) => l.id === id);
const eventsOf = async (licenseId) => (await adm(`/v1/admin/license-events?licenseId=${licenseId}`)).events.map((e) => e.eventType);

before(async () => {
  app = await startServer(cfg);
  base = `http://127.0.0.1:${app.port}`;
});

after(async () => {
  await app.close();
  rmSync(dir, { recursive: true, force: true });
});

test("expired licence: the desk shows expired at once, the old key is not handed out, a new key restores the shop", async () => {
  const s = await expiredShop("same");
  assert.equal((await s.write()).status, 403);

  const lead = await leadOf(s.lead.id);
  assert.equal(lead.licenseStatus, "expired");
  assert.equal(lead.serverEntitlement, "would_deny");
  assert.equal((await api("/v1/license/pull", { deviceId: s.deviceId, deviceFingerprint: s.fp })).found, false);

  // Vendor Desk "Issue": first the lead fields (the saved key travels unchanged), then the key.
  const saved = await adm("/v1/admin/vendor-leads/update", { ...lead, planInterest: "CUSTOM" });
  assert.equal(saved.status, 200);
  assert.equal(saved.activatedFromKey, false);
  const issued = await adm("/v1/admin/vendor-leads/issue-license", { id: lead.id, plan: "CUSTOM", validDays: 90, reason: "paid 90 days" });
  assert.equal(issued.status, 200);
  assert.equal(issued.action, "replace");
  assert.equal(issued.replacedLicenseId, s.oldKey.payload.licenseId);

  // The server lets the shop in again before the device has even taken the key.
  assert.equal((await s.write()).status, 200);
  const pulled = await api("/v1/license/pull", { deviceId: s.deviceId, deviceFingerprint: s.fp });
  assert.equal(pulled.found, true);
  assert.equal(pulled.licenseKey, issued.licenseKey);

  const after = await leadOf(lead.id);
  assert.equal(after.licenseStatus, "active");
  assert.equal(after.daysRemaining, 90);
  assert.equal(after.serverEntitlement, "entitled");
  assert.ok((await eventsOf(issued.payload.licenseId)).includes("vendor_desk_issue"));
  assert.ok((await eventsOf(s.oldKey.payload.licenseId)).includes("vendor_desk_replaced"));
});

test("expired licence, customer on another browser: the desk accepts the new device and issues for it", async () => {
  const s = await expiredShop("moved");
  const newDevice = "dev-moved-new";
  const newFp = "movednew0123456789abcdef0123456789abcdef";

  const saved = await adm("/v1/admin/vendor-leads/update", { ...(await leadOf(s.lead.id)), deviceId: newDevice, deviceFingerprint: newFp });
  assert.equal(saved.status, 200);
  assert.equal(saved.lead.deviceId, newDevice);

  const issued = await adm("/v1/admin/vendor-leads/issue-license", { id: s.lead.id, plan: "MONTHLY", validDays: 30 });
  assert.equal(issued.status, 200);
  assert.equal(issued.action, "issue");
  assert.equal(issued.payload.deviceId, newDevice);
  assert.equal((await api("/v1/license/pull", { deviceId: newDevice, deviceFingerprint: newFp })).licenseKey, issued.licenseKey);
  assert.equal((await s.write()).status, 200);
});

test("a saved key decides the dates: typing another expiry on the desk changes nothing", async () => {
  const s = await makeShop("dates");
  const created = await adm("/v1/admin/vendor-leads", { companyName: s.name, phone: "0501112233", shopId: s.shopId, deviceId: s.deviceId, deviceFingerprint: s.fp });
  const issued = await adm("/v1/admin/vendor-leads/issue-license", { id: created.lead.id, plan: "MONTHLY", validDays: 30 });
  const typed = new Date(Date.now() + 400 * DAY).toISOString();
  const saved = await adm("/v1/admin/vendor-leads/update", { id: created.lead.id, licenseExpiresAt: typed });
  assert.equal(saved.status, 200);
  assert.equal(saved.lead.licenseExpiresAt, issued.payload.expiresAt);
  assert.deepEqual(await eventsOf(issued.payload.licenseId), ["vendor_desk_issue"]);
});

test("renew adds the days to the running period, needs a reason and leaves one live key", async () => {
  const s = await makeShop("renew");
  const created = await adm("/v1/admin/vendor-leads", { companyName: s.name, phone: "0501112233", shopId: s.shopId, deviceId: s.deviceId, deviceFingerprint: s.fp });
  const first = await adm("/v1/admin/vendor-leads/issue-license", { id: created.lead.id, plan: "MONTHLY", validDays: 30 });
  assert.equal(first.status, 200);

  const again = await adm("/v1/admin/vendor-leads/issue-license", { id: created.lead.id, plan: "MONTHLY", validDays: 30 });
  assert.equal(again.status, 412);
  const noReason = await adm("/v1/admin/vendor-leads/issue-license", { id: created.lead.id, extend: true, validDays: 365 });
  assert.equal(noReason.status, 400);

  const renewed = await adm("/v1/admin/vendor-leads/issue-license", { id: created.lead.id, extend: true, validDays: 365, reason: "Invoice INV-77 paid" });
  assert.equal(renewed.status, 200);
  assert.equal(renewed.action, "renew");
  assert.notEqual(renewed.payload.licenseId, first.payload.licenseId);
  assert.equal(Date.parse(renewed.payload.expiresAt), Date.parse(first.payload.expiresAt) + 365 * DAY);

  const lead = await leadOf(created.lead.id);
  assert.equal(lead.daysRemaining, 395);
  assert.equal(lead.licenseId, renewed.payload.licenseId);
  const live = (await adm("/v1/admin/license-activations?limit=100")).activations.filter((a) => a.deviceId === s.deviceId && a.status === "active");
  assert.deepEqual(live.map((a) => a.licenseId), [renewed.payload.licenseId]);

  const history = (await adm(`/v1/admin/license-events?licenseId=${renewed.payload.licenseId}`)).events;
  const renewEvent = history.find((e) => e.eventType === "vendor_desk_renew");
  assert.equal(renewEvent.detail.reason, "Invoice INV-77 paid");
  assert.equal(renewEvent.detail.replaces, first.payload.licenseId);
  assert.ok((await eventsOf(first.payload.licenseId)).includes("vendor_desk_replaced"));
  assert.equal((await api("/v1/license/pull", { deviceId: s.deviceId, deviceFingerprint: s.fp })).licenseKey, renewed.licenseKey);
  assert.equal((await s.write()).status, 200);
});

test("renew of an expired licence starts today", async () => {
  const s = await expiredShop("late");
  const renewed = await adm("/v1/admin/vendor-leads/issue-license", { id: s.lead.id, extend: true, validDays: 30, reason: "late payment" });
  assert.equal(renewed.status, 200);
  const days = (Date.parse(renewed.payload.expiresAt) - Date.now()) / DAY;
  assert.ok(days > 29.9 && days <= 30, `30 days from today, got ${days}`);
  assert.equal((await s.write()).status, 200);
});

test("suspended and revoked show on the desk; suspended cannot be renewed, revoked takes a new key", async () => {
  const s = await makeShop("held");
  const created = await adm("/v1/admin/vendor-leads", { companyName: s.name, phone: "0501112233", shopId: s.shopId, deviceId: s.deviceId, deviceFingerprint: s.fp });
  const first = await adm("/v1/admin/vendor-leads/issue-license", { id: created.lead.id, plan: "YEARLY", validDays: 365 });
  const licenseId = first.payload.licenseId;

  assert.equal((await adm("/v1/admin/license-status", { licenseId, action: "suspend", reason: "invoice overdue" })).status, 200);
  assert.equal((await leadOf(created.lead.id)).licenseStatus, "suspended");
  assert.equal((await s.write()).status, 403);
  assert.equal((await adm("/v1/admin/vendor-leads/issue-license", { id: created.lead.id, extend: true, validDays: 30, reason: "x" })).status, 412);
  assert.equal((await adm("/v1/admin/vendor-leads/issue-license", { id: created.lead.id, plan: "YEARLY", validDays: 365 })).status, 412);
  // A device without a server login learns of the hold from the pull.
  const heldPull = await api("/v1/license/pull", { deviceId: s.deviceId, deviceFingerprint: s.fp });
  assert.equal(heldPull.found, false);
  assert.equal(heldPull.blocked, true);
  assert.equal(heldPull.blockedLicenseId, licenseId);
  assert.equal(heldPull.blockedStatus, "suspended");

  assert.equal((await adm("/v1/admin/license-status", { licenseId, action: "reactivate", reason: "paid" })).status, 200);
  assert.equal((await api("/v1/license/pull", { deviceId: s.deviceId, deviceFingerprint: s.fp })).licenseId, licenseId);
  assert.equal((await leadOf(created.lead.id)).licenseStatus, "active");
  assert.equal((await s.write()).status, 200);

  assert.equal((await adm("/v1/admin/license-status", { licenseId, action: "revoke", reason: "chargeback" })).status, 200);
  assert.equal((await leadOf(created.lead.id)).licenseStatus, "revoked");
  assert.equal((await s.write()).status, 403);
  assert.equal((await adm("/v1/admin/license-status", { licenseId, action: "reactivate", reason: "x" })).status, 412);
  assert.equal((await api("/v1/license/pull", { deviceId: s.deviceId, deviceFingerprint: s.fp })).blockedStatus, "revoked");
  assert.equal((await adm("/v1/admin/vendor-leads/issue-license", { id: created.lead.id, extend: true, validDays: 30, reason: "x" })).status, 412);

  const fresh = await adm("/v1/admin/vendor-leads/issue-license", { id: created.lead.id, plan: "YEARLY", validDays: 365, reason: "new contract" });
  assert.equal(fresh.status, 200);
  assert.notEqual(fresh.payload.licenseId, licenseId);
  assert.equal((await leadOf(created.lead.id)).licenseStatus, "active");
  assert.equal((await s.write()).status, 200);
});

test("a key saved by hand on a lead retires the desk key that was there", async () => {
  const s = await makeShop("hand");
  const created = await adm("/v1/admin/vendor-leads", { companyName: s.name, phone: "0501112233", shopId: s.shopId, deviceId: s.deviceId, deviceFingerprint: s.fp });
  const desk = await adm("/v1/admin/vendor-leads/issue-license", { id: created.lead.id, plan: "YEARLY", validDays: 365 });
  assert.equal(desk.status, 200);

  // Shorter than the desk key: the device must get this one, not the longer key it replaced.
  const manual = signKey({ deviceId: s.deviceId, deviceFingerprint: s.fp, shopName: s.name, phone: "0501112233", expiresInMs: 30 * DAY });
  const saved = await adm("/v1/admin/vendor-leads/update", { id: created.lead.id, licenseKey: manual.key });
  assert.equal(saved.status, 200);
  assert.equal(saved.activatedFromKey, true);
  assert.equal(saved.lead.licenseId, manual.payload.licenseId);

  const live = (await adm("/v1/admin/license-activations?limit=100")).activations.filter((a) => a.deviceId === s.deviceId && a.status === "active");
  assert.deepEqual(live.map((a) => a.licenseId), [manual.payload.licenseId]);
  assert.ok((await eventsOf(desk.payload.licenseId)).includes("vendor_desk_replaced"));
  assert.equal((await api("/v1/license/pull", { deviceId: s.deviceId, deviceFingerprint: s.fp })).licenseKey, manual.key);

  // Saving the same key again changes nothing.
  const again = await adm("/v1/admin/vendor-leads/update", { id: created.lead.id, licenseKey: manual.key });
  assert.equal(again.activatedFromKey, false);
  assert.equal((await s.write()).status, 200);
});

test("invite sign-up as the app does it: code first, shop record only after joining, app default permissions", async () => {
  const s = await makeShop("join");
  const commit = (token, writes) => api("/v1/db/commit", { writes }, token);
  const set = (collection, id, data) => ({ op: "set", collection, id, data, merge: true });
  const email = "joiner@shop.test";
  await api("/v1/auth/signup-code", { email });
  const joiner = await api("/v1/auth/signup", { email, password: "secret55", code: sentMail.at(-1).text.match(/\b(\d{6})\b/)[1] });
  assert.equal(joiner.status, 200);
  assert.equal((await commit(s.owner.idToken, [set("inviteCodes", "JOIN2", { shopId: s.shopId, used: false })])).status, 200);

  // Before the account has joined: the code can be looked up, the shop cannot.
  assert.equal((await api("/v1/db/get", { collection: "inviteCodes", id: "JOIN2" }, joiner.idToken)).doc.data.shopId, s.shopId);
  assert.equal((await api("/v1/db/get", { collection: "shops", id: s.shopId }, joiner.idToken)).status, 403);

  assert.equal((await commit(joiner.idToken, [set("inviteCodes", "JOIN2", { shopId: s.shopId, used: true, usedBy: joiner.uid })])).status, 200);
  // What the app sends at sign-up (DEFAULT_PERMISSIONS).
  const appDefaults = {
    sendOrder: true, viewProducts: true, manageSales: true, manageCustomers: true,
    editDraftSales: true, editConfirmedSales: true, editDraftPurchase: true, editConfirmedPurchase: true,
    printCustomers: true, printSales: true, manageProducts: false, managePurchase: false,
  };
  const profile = { shopId: s.shopId, role: "salesman", inviteCode: "JOIN2" };
  const tooMuch = await commit(joiner.idToken, [set("users", joiner.uid, { ...profile, permissions: { ...appDefaults, managePurchase: true } })]);
  assert.equal(tooMuch.status, 403);
  assert.equal((await commit(joiner.idToken, [set("users", joiner.uid, { ...profile, permissions: appDefaults })])).status, 200);

  assert.equal((await api("/v1/db/get", { collection: "shops", id: s.shopId }, joiner.idToken)).doc.data.companyName, s.name);
  assert.equal((await commit(joiner.idToken, [set("users", joiner.uid, { joinedShopName: s.name })])).status, 200);
});
