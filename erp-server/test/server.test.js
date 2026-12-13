import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import WebSocket from "ws";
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
  sendMail: async (message) => { sentMail.push(message); },
};
const sentMail = [];

async function api(path, body, token) {
  const res = await fetch(`${base}${path}`, {
    method: body === undefined ? "GET" : "POST",
    headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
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

const commit = (token, writes, preconditions) => api("/v1/db/commit", { writes, preconditions }, token);
const set = (collection, id, data, merge = false) => ({ op: "set", collection, id, data, merge });

let owner;
let sales;
let outsider;

before(async () => {
  app = await startServer(cfg);
  base = `http://127.0.0.1:${app.port}`;

  owner = await signup("Owner@Shop.com", "secret11");
  sales = await signup("sales@shop.com", "secret22");
  outsider = await signup("x@other.com", "secret33");

  assert.equal((await commit(owner.idToken, [
    set("users", owner.uid, { shopId: "shop1", role: "owner", personName: "Owner" }),
    set("shops", "shop1", { ownerUid: owner.uid, companyName: "S4 Parts" }),
  ])).status, 200);
  assert.equal((await commit(owner.idToken, [set("inviteCodes", "JOIN1", { shopId: "shop1", used: false })])).status, 200);
  assert.equal((await commit(sales.idToken, [set("inviteCodes", "JOIN1", { shopId: "shop1", used: true, usedBy: sales.uid })])).status, 200);
  assert.equal((await commit(sales.idToken, [set("users", sales.uid, { shopId: "shop1", role: "salesman", inviteCode: "JOIN1" })])).status, 200);
  assert.equal((await commit(outsider.idToken, [set("users", outsider.uid, { shopId: "shop2", role: "owner" })])).status, 200);
});

after(async () => {
  await app.close();
});

test("auth: login, wrong password, refresh, duplicate email", async () => {
  const ok = await api("/v1/auth/login", { email: "owner@shop.com", password: "secret11" });
  assert.equal(ok.status, 200);
  assert.equal(ok.uid, owner.uid);

  const bad = await api("/v1/auth/login", { email: "owner@shop.com", password: "nope00" });
  assert.equal(bad.status, 401);
  assert.equal(bad.error.message, "auth/invalid-credential");

  const refreshed = await api("/v1/auth/refresh", { refreshToken: ok.refreshToken });
  assert.equal(refreshed.status, 200);
  assert.ok(refreshed.idToken);

  assert.equal((await api("/v1/auth/signup-code", { email: "owner@shop.com" })).status, 409, "no code for a taken email");

  const noCode = await api("/v1/auth/signup", { email: "new@shop.com", password: "secret99" });
  assert.equal(noCode.status, 400);
  assert.equal(noCode.error.message, "auth/email-code-expired");
  assert.equal((await api("/v1/auth/signup-code", { email: "new@shop.com" })).status, 200);
  const realCode = lastCode();
  assert.equal(sentMail.at(-1).to, "new@shop.com");
  const wrongCode = await api("/v1/auth/signup", { email: "new@shop.com", password: "secret99", code: realCode === "000000" ? "111111" : "000000" });
  assert.equal(wrongCode.error.message, "auth/invalid-email-code");
  assert.equal((await api("/v1/auth/signup", { email: "new@shop.com", password: "secret99", code: realCode })).status, 200);

  const usernameOnly = await api("/v1/auth/signup", { email: "rahim.shop1@s4local.app", password: "secret99" });
  assert.equal(usernameOnly.status, 200, "placeholder addresses cannot receive a code");

  const byOwner = await api("/v1/auth/signup", { email: "staff@shop.com", password: "secret99" }, owner.idToken);
  assert.equal(byOwner.status, 200, "an owner adding staff needs no code");
  const byStaff = await api("/v1/auth/signup", { email: "staff2@shop.com", password: "secret99" }, sales.idToken);
  assert.equal(byStaff.status, 400, "staff cannot skip the code");

  const noToken = await commit(undefined, [set("products", "p0", { shopId: "shop1", name: "x" })]);
  assert.equal(noToken.status, 401);
});

test("owner PIN reset: emailed code, owner only, wrong code and resend limits", async () => {
  assert.equal((await api("/v1/pin/request-code", {}, sales.idToken)).status, 403, "staff cannot reset the owner PIN");
  assert.equal((await api("/v1/pin/request-code", {})).status, 401);

  const sent = await api("/v1/pin/request-code", {}, owner.idToken);
  assert.equal(sent.status, 200);
  assert.equal(sent.email, "ow***@shop.com");
  assert.equal(sentMail.at(-1).to, "owner@shop.com");
  const code = lastCode();

  assert.equal((await api("/v1/pin/request-code", {}, owner.idToken)).status, 429, "one code per minute");
  const wrong = code === "000000" ? "111111" : "000000";
  assert.equal((await api("/v1/pin/verify-code", { code: wrong }, owner.idToken)).status, 400);
  assert.equal((await api("/v1/pin/verify-code", { code }, owner.idToken)).status, 200);
  assert.equal((await api("/v1/pin/verify-code", { code }, owner.idToken)).status, 404, "a code works once");
});

test("users: no self-promotion, no joining a shop without an invite", async () => {
  const promote = await commit(sales.idToken, [set("users", sales.uid, { role: "owner" }, true)]);
  assert.equal(promote.status, 403);
  const grant = await commit(sales.idToken, [set("users", sales.uid, { permissions: { printCheques: true } }, true)]);
  assert.equal(grant.status, 403);
  assert.equal((await commit(sales.idToken, [set("users", sales.uid, { personName: "Ali" }, true)])).status, 200);
  assert.equal((await commit(owner.idToken, [set("users", sales.uid, { permissions: { printCheques: true } }, true)])).status, 200);

  const intruder = await signup("intruder@x.com", "secret44");
  const join = await commit(intruder.idToken, [set("users", intruder.uid, { shopId: "shop1", role: "salesman" })]);
  assert.equal(join.status, 403);
  const reuse = await commit(intruder.idToken, [set("users", intruder.uid, { shopId: "shop1", role: "salesman", inviteCode: "JOIN1" })]);
  assert.equal(reuse.status, 403);
  const hijack = await commit(intruder.idToken, [set("users", intruder.uid, { shopId: "shop1", role: "owner" })]);
  assert.equal(hijack.status, 403);

  // Nor claim, as owner, a branch company file id of a shop they do not own before its owner creates it.
  const preclaim = await commit(intruder.idToken, [set("users", intruder.uid, { shopId: "shop1-bf-later", role: "owner" })]);
  assert.equal(preclaim.status, 403);
  assert.equal((await commit(intruder.idToken, [set("users", intruder.uid, { shopId: "nobody-bf-b1", role: "owner" })])).status, 403);
  assert.equal(await app.db.getDoc("users", intruder.uid), null);

  // A new business's own shop (a random id) is still claimed by its first owner.
  const home = "9b2d4f6a-3c5e-4a7b-8d9f-1e2a3b4c5d6e";
  assert.equal((await commit(intruder.idToken, [
    set("users", intruder.uid, { shopId: home, role: "owner", personName: "New Owner" }),
    set("shops", home, { ownerUid: intruder.uid, companyName: "New Parts" }),
  ])).status, 200);
  assert.equal((await app.db.getDoc("users", intruder.uid)).data.shopId, home);
});

test("users: only the owner reads a teammate's permission profile", async () => {
  assert.equal((await commit(owner.idToken, [set("users", sales.uid, { permissions: { printSales: true }, defaults: { startTab: "sales" } }, true)])).status, 200);
  assert.equal((await commit(owner.idToken, [set("users", owner.uid, { defaults: { startTab: "dashboard" } }, true)])).status, 200);
  const q = { collection: "users", filters: [["shopId", "==", "shop1"]] };

  const ownerView = await api("/v1/db/query", q, owner.idToken);
  const salesAsOwnerSees = ownerView.docs.find((d) => d.id === sales.uid).data;
  assert.equal(salesAsOwnerSees.permissions.printSales, true);
  assert.equal(salesAsOwnerSees.defaults.startTab, "sales");

  const staffView = await api("/v1/db/query", q, sales.idToken);
  const self = staffView.docs.find((d) => d.id === sales.uid).data;
  assert.equal(self.permissions.printSales, true, "own profile stays whole for the session");
  const ownerAsStaffSees = staffView.docs.find((d) => d.id === owner.uid).data;
  assert.equal(ownerAsStaffSees.personName, "Owner", "names stay for salesman pickers");
  assert.equal(ownerAsStaffSees.defaults, undefined);
  assert.equal((await api("/v1/db/get", { collection: "users", id: owner.uid }, sales.idToken)).doc.data.defaults, undefined);

  const ws = await openSocket(sales.idToken);
  ws.ws.send(JSON.stringify({ t: "sub", id: "u1", q }));
  await ws.next((m) => m.t === "snap");
  assert.equal((await commit(owner.idToken, [set("users", owner.uid, { defaults: { startTab: "accounts" }, permissions: { x: true } }, true)])).status, 200);
  const chg = (await ws.next((m) => m.t === "chg")).changes.find((c) => c.id === owner.uid);
  assert.equal(chg.data.personName, "Owner");
  assert.equal(chg.data.defaults, undefined);
  assert.equal(chg.data.permissions, undefined);
  ws.ws.close();
});

test("stockBalances: the server keeps stock on hand for staff who cannot read every bill", async () => {
  assert.equal((await commit(owner.idToken, [
    set("products", "sb-p1", { shopId: "shop1", name: "Brake Pad", openingStock: 10, unit: "Pcs", unitPrices: [{ unit: "Box", factor: 12 }] }),
    set("purchaseInvoices", "sb-pi1", { shopId: "shop1", invoiceNo: "PI-SB1", status: "confirmed", items: [{ productId: "sb-p1", qty: 1, unit: "Box" }] }),
    set("purchaseInvoices", "sb-pi2", { shopId: "shop1", invoiceNo: "PI-SB2", status: "draft", items: [{ productId: "sb-p1", qty: 50 }] }),
  ])).status, 200);
  assert.equal((await commit(owner.idToken, [set("users", sales.uid, { permissions: { viewProducts: true, manageSales: true } }, true)])).status, 200);

  const balanceOf = async (token) => {
    const res = await api("/v1/db/query", { collection: "stockBalances", filters: [["shopId", "==", "shop1"]] }, token);
    return res.docs.find((d) => d.id === "sb-p1")?.data.qty;
  };
  assert.equal(await balanceOf(sales.idToken), 22, "opening 10 + 1 Box of 12; drafts do not count");

  const si = { shopId: "shop1", invoiceNo: "SI-SB1", status: "confirmed", grandTotal: 30, amountPaid: 0, balanceDue: 30, createdBy: sales.uid, items: [{ productId: "sb-p1", qty: 3 }] };
  assert.equal((await commit(sales.idToken, [set("salesInvoices", "sb-si1", si)])).status, 200);
  assert.equal(await balanceOf(sales.idToken), 19, "balance is current when the push returns");

  assert.equal((await commit(owner.idToken, [{ op: "update", collection: "purchaseInvoices", id: "sb-pi2", data: { status: "confirmed" } }])).status, 200);
  assert.equal(await balanceOf(sales.idToken), 69, "a purchase the salesman cannot read still counts");

  assert.equal((await commit(sales.idToken, [set("stockBalances", "sb-p1", { shopId: "shop1", productId: "sb-p1", qty: 999 })])).status, 403);
  assert.equal((await commit(owner.idToken, [set("stockBalances", "sb-p1", { shopId: "shop1", productId: "sb-p1", qty: 999 })])).status, 403, "server-kept only");
  assert.equal((await api("/v1/db/query", { collection: "stockBalances", filters: [["shopId", "==", "shop1"]] }, outsider.idToken)).docs.length, 0);

  assert.equal((await commit(owner.idToken, [
    { op: "delete", collection: "salesInvoices", id: "sb-si1" },
    { op: "delete", collection: "purchaseInvoices", id: "sb-pi1" },
    { op: "delete", collection: "purchaseInvoices", id: "sb-pi2" },
    { op: "delete", collection: "products", id: "sb-p1" },
  ])).status, 200);
  assert.equal(await balanceOf(owner.idToken), undefined, "a removed product loses its balance");
});

test("shop secrets: before any secret is saved the owner reads 'no document', everyone else is refused", async () => {
  const first = await api("/v1/db/get", { collection: "settings", id: "integrations-shop1" }, owner.idToken);
  assert.deepEqual([first.status, first.doc ?? null], [200, null]);
  assert.equal((await api("/v1/db/get", { collection: "settings", id: "integrations-shop1" }, sales.idToken)).status, 403);
  // another shop's id, and an id that names no shop
  assert.equal((await api("/v1/db/get", { collection: "settings", id: "integrations-shop2" }, owner.idToken)).status, 403);
  assert.equal((await api("/v1/db/get", { collection: "settings", id: "integrations-" }, owner.idToken)).status, 403);
  assert.equal((await api("/v1/db/get", { collection: "settings", id: "something-else" }, owner.idToken)).status, 403);
});

test("shop secrets: kept in the owner-only settings document, never on the shop record", async () => {
  const legacySave = {
    taxSettings: { eInvoiceAsp: { provider: "custom", displayName: "My ASP", apiBaseUrl: "https://asp.example", apiKey: "k-123", clientSecret: "" } },
    overdueReminders: { enabled: true, smsProvider: { url: "https://sms.example/send", token: "t-1" } },
  };
  assert.equal((await commit(owner.idToken, [set("shops", "shop1", legacySave, true)])).status, 200);

  for (const token of [owner.idToken, sales.idToken]) {
    const shop = (await api("/v1/db/get", { collection: "shops", id: "shop1" }, token)).doc.data;
    assert.ok(!JSON.stringify(shop).includes("k-123") && !JSON.stringify(shop).includes("t-1"), "no secret on the shop record");
    assert.equal(shop.taxSettings.eInvoiceAsp.displayName, "My ASP");
    assert.ok(shop.taxSettings.eInvoiceAsp.sharedState, "staff still see the ASP state");
    assert.equal(shop.overdueReminders.enabled, true);
  }
  const secretsId = "integrations-shop1";
  const stored = (await api("/v1/db/get", { collection: "settings", id: secretsId }, owner.idToken)).doc.data;
  assert.equal(stored.eInvoiceAsp.apiKey, "k-123");
  assert.equal(stored.overdueReminders.smsProvider.token, "t-1");
  assert.equal((await api("/v1/db/get", { collection: "settings", id: secretsId }, sales.idToken)).status, 403);
  assert.equal((await api("/v1/db/query", { collection: "settings", filters: [["shopId", "==", "shop1"]] }, sales.idToken)).docs.length, 0);

  // A blank from an older app does not wipe the stored token; staff cannot plant a provider.
  assert.equal((await commit(owner.idToken, [set("shops", "shop1", { overdueReminders: { smsProvider: { url: "", token: "" } } }, true)])).status, 200);
  await commit(sales.idToken, [set("shops", "shop1", { overdueReminders: { smsProvider: { url: "https://evil.example", token: "x" } } }, true)]);
  const after = (await app.db.getDoc("settings", secretsId)).data;
  assert.equal(after.overdueReminders.smsProvider.url, "https://sms.example/send");
  assert.equal(after.overdueReminders.smsProvider.token, "t-1");
  assert.ok(!JSON.stringify((await app.db.getDoc("shops", "shop1")).data).includes("evil.example"));

  // The owner's own app writes the settings document directly.
  assert.equal((await commit(owner.idToken, [set("settings", secretsId, { shopId: "shop1", overdueReminders: { smsProvider: { url: "", token: "" } } }, true)])).status, 200);
  assert.equal((await commit(sales.idToken, [set("settings", secretsId, { shopId: "shop1", overdueReminders: { smsProvider: { url: "https://evil.example", token: "x" } } }, true)])).status, 403);

  // Records saved before the move are cleaned at start-up.
  const now = new Date().toISOString();
  await app.db.tx(async (t) => t.putDoc({ collection: "shops", id: "shop9", shopId: "shop9", data: { companyName: "Old", overdueReminders: { emailProvider: { url: "https://mail.example", token: "m-9" } } }, version: 1, createdAt: now, updatedAt: now }));
  assert.equal(await app.store.moveLegacyShopSecrets(), 1);
  assert.equal((await app.db.getDoc("shops", "shop9")).data.overdueReminders.emailProvider, undefined);
  assert.equal((await app.db.getDoc("settings", "integrations-shop9")).data.overdueReminders.emailProvider.token, "m-9");
  assert.equal(await app.store.moveLegacyShopSecrets(), 0);
});

test("shop secrets: the owner keeps them for a branch company file too; its members and strangers cannot", async () => {
  assert.equal((await commit(owner.idToken, [set("shops", "shopB", { ownerUid: owner.uid, companyName: "Branch B", isBranchCompanyFile: true })])).status, 200);

  const id = "integrations-shopB";
  const secret = { shopId: "shopB", eInvoiceAsp: { apiKey: "kb-1", clientSecret: "" }, overdueReminders: { smsProvider: { url: "https://sms.b.example", token: "tb-1" } } };
  assert.equal((await commit(owner.idToken, [set("settings", id, secret)])).status, 200, "owner writes the branch file's secrets");
  assert.equal((await api("/v1/db/get", { collection: "settings", id }, owner.idToken)).doc.data.eInvoiceAsp.apiKey, "kb-1");
  const ownerList = await api("/v1/db/query", { collection: "settings", filters: [["shopId", "==", "shopB"]] }, owner.idToken);
  assert.equal(ownerList.docs.length, 1, "the owner's pull of the branch file brings it");
  assert.equal((await commit(owner.idToken, [set("settings", id, { shopId: "shopB", overdueReminders: { smsProvider: { url: "https://sms.b.example", token: "tb-2" } } }, true)])).status, 200);

  const denied = async (who) => {
    assert.equal((await api("/v1/db/get", { collection: "settings", id }, who.idToken)).status, 403);
    assert.equal((await api("/v1/db/query", { collection: "settings", filters: [["shopId", "==", "shopB"]] }, who.idToken)).docs.length, 0);
    assert.equal((await commit(who.idToken, [set("settings", id, { shopId: "shopB", overdueReminders: { smsProvider: { url: "https://evil.example", token: "x" } } }, true)])).status, 403);
  };
  await denied(sales);
  await denied(outsider);
  assert.equal((await commit(outsider.idToken, [set("settings", "integrations-shopX", { shopId: "shopB" })])).status, 403, "a stranger cannot start one either");

  // A member of the branch file (the shop2 owner moved in for this check, put back after).
  const outsiderRow = await app.db.getDoc("users", outsider.uid);
  const putUser = (data) => app.db.tx(async (t) => t.putDoc({ ...outsiderRow, data, version: outsiderRow.version + 1, shopId: data.shopId }));
  await putUser({ shopId: "shopB", role: "salesman", permissions: { manageSales: true } });
  const memberB = outsider;
  try {
    await denied(memberB);

    // Secrets saved on the branch file's shop record by its owner move to its settings document; a member's are dropped.
    assert.equal((await commit(owner.idToken, [set("shops", "shopB", { taxSettings: { eInvoiceAsp: { provider: "custom", displayName: "B ASP", apiKey: "kb-3" } } }, true)])).status, 200);
    await commit(memberB.idToken, [set("shops", "shopB", { overdueReminders: { smsProvider: { url: "https://evil.example", token: "x" } } }, true)]);
  } finally {
    await putUser(outsiderRow.data);
  }
  const stored = (await app.db.getDoc("settings", id)).data;
  assert.equal(stored.eInvoiceAsp.apiKey, "kb-3");
  assert.equal(stored.overdueReminders.smsProvider.token, "tb-2");
  assert.ok(!JSON.stringify((await app.db.getDoc("shops", "shopB")).data).match(/kb-3|evil\.example/), "no secret on the branch shop record");
});

test("masters stay in their shop: an update cannot move a product, customer or vendor to another shop", async () => {
  assert.equal((await commit(owner.idToken, [
    set("products", "mv-p1", { shopId: "shop1", name: "Oil Filter" }),
    set("customers", "mv-c1", { shopId: "shop1", customerName: "Ali" }),
    set("vendors", "mv-v1", { shopId: "shop1", vendorName: "Gulf Parts" }),
  ])).status, 200);
  for (const [collection, id] of [["products", "mv-p1"], ["customers", "mv-c1"], ["vendors", "mv-v1"]]) {
    assert.equal((await commit(owner.idToken, [{ op: "update", collection, id, data: { shopId: "shop1-bf-b1" } }])).status, 403, `${collection} cannot change shop`);
    assert.equal((await commit(owner.idToken, [set(collection, id, { shopId: "shop1-bf-b1" }, true)])).status, 403, `${collection} merge cannot change shop`);
    assert.equal((await commit(owner.idToken, [{ op: "update", collection, id, data: { note: "same shop" } }])).status, 200, `${collection} same-shop update`);
    assert.equal((await app.db.getDoc(collection, id)).data.shopId, "shop1");
  }
  assert.equal((await commit(owner.idToken, [
    { op: "delete", collection: "products", id: "mv-p1" },
    { op: "delete", collection: "customers", id: "mv-c1" },
    { op: "delete", collection: "vendors", id: "mv-v1" },
  ])).status, 200);
});

test("branch company file: the owner of its shop record works there as owner; others follow their own rules", async () => {
  assert.equal((await commit(owner.idToken, [set("shops", "shopC", { ownerUid: owner.uid, companyName: "Branch C", isBranchCompanyFile: true, parentShopId: "shop1" })])).status, 200);
  const si = (id, createdBy, extra = {}) => ({ shopId: "shopC", invoiceNo: id.toUpperCase(), status: "confirmed", grandTotal: 50, amountPaid: 0, balanceDue: 50, createdBy, items: [{ productId: "shopC__p1", qty: 1 }], ...extra });

  // The owner creates, updates and reads in the branch file (sync from the owner's device succeeds).
  assert.equal((await commit(owner.idToken, [
    set("products", "shopC__p1", { shopId: "shopC", name: "Oil Filter", sourceProductId: "p1" }),
    set("customers", "shopC__c1", { shopId: "shopC", customerName: "Ali", sourcePartyId: "c1" }),
    set("salesInvoices", "c-si1", si("c-si1", owner.uid)),
    set("accountVouchers", "c-jv1", { shopId: "shopC", voucherType: "journal", date: "2030-01-05", lines: [], createdBy: owner.uid }),
  ])).status, 200);
  assert.equal((await commit(owner.idToken, [{ op: "update", collection: "salesInvoices", id: "c-si1", data: { status: "cancelled" } }])).status, 200, "owner-only cancel works there");
  assert.equal((await api("/v1/db/query", { collection: "salesInvoices", filters: [["shopId", "==", "shopC"]] }, owner.idToken)).docs.length, 1);
  assert.equal((await api("/v1/db/get", { collection: "shops", id: "shopC" }, owner.idToken)).doc.data.companyName, "Branch C");

  // A member of the home shop who is not the record's owner gets nothing there.
  assert.equal((await commit(sales.idToken, [set("salesInvoices", "c-si2", si("c-si2", sales.uid))])).status, 403);
  assert.equal((await api("/v1/db/query", { collection: "salesInvoices", filters: [["shopId", "==", "shopC"]] }, sales.idToken)).docs.length, 0);
  assert.equal((await api("/v1/db/query", { collection: "salesInvoices", filters: [["shopId", "==", "shopC"]] }, outsider.idToken)).docs.length, 0, "a stranger reads nothing");
  assert.equal((await commit(outsider.idToken, [set("salesInvoices", "c-si3", si("c-si3", outsider.uid))])).status, 403, "an owner of another shop is not the owner here");

  // A member of the branch file follows the normal staff rules (the shop2 owner is moved in for this check, put back after).
  const row = await app.db.getDoc("users", outsider.uid);
  const putUser = (data) => app.db.tx(async (t) => t.putDoc({ ...row, data, version: row.version + 1, shopId: data.shopId }));
  await putUser({ shopId: "shopC", role: "salesman", permissions: { manageSales: true, viewAllSalesInvoices: true } });
  try {
    assert.equal((await commit(outsider.idToken, [set("salesInvoices", "c-si4", si("c-si4", outsider.uid))])).status, 200, "staff sells in their branch");
    assert.equal((await commit(outsider.idToken, [{ op: "update", collection: "salesInvoices", id: "c-si4", data: { status: "cancelled" } }])).status, 403, "cancel still needs cancelInvoices");
    const pulled = await api("/v1/db/query", { collection: "salesInvoices", filters: [["shopId", "==", "shopC"]] }, outsider.idToken);
    assert.ok(pulled.docs.some((d) => d.id === "c-si1"), "the branch device pulls the owner's bill");
    assert.equal((await api("/v1/db/get", { collection: "settings", id: "integrations-shopC" }, outsider.idToken)).status, 403, "staff never read settings");
  } finally {
    await putUser(row.data);
  }
});

test("shops: only the owner of a shop creates its branch company file id; other new shops are unchanged", async () => {
  const shopsGet = async (id) => (await app.db.getDoc("shops", id))?.data;

  // Staff of shop1 and the owner of another shop cannot take shop1's branch file id first.
  assert.equal((await commit(sales.idToken, [set("shops", "shop1-bf-br1", { ownerUid: sales.uid, isBranchCompanyFile: true })])).status, 403);
  assert.equal((await commit(outsider.idToken, [set("shops", "shop1-bf-br1", { ownerUid: outsider.uid, isBranchCompanyFile: true })])).status, 403);
  assert.equal(await shopsGet("shop1-bf-br1"), undefined);

  // The owner of shop1 creates it, and a branch file of that branch file.
  assert.equal((await commit(owner.idToken, [set("shops", "shop1-bf-br1", { ownerUid: owner.uid, parentShopId: "shop1", isBranchCompanyFile: true })])).status, 200);
  assert.equal((await shopsGet("shop1-bf-br1")).ownerUid, owner.uid);
  assert.equal((await commit(owner.idToken, [set("shops", "shop1-bf-br1-bf-br2", { ownerUid: owner.uid, isBranchCompanyFile: true })])).status, 200);
  assert.equal((await commit(outsider.idToken, [set("shops", "shop1-bf-br1-bf-br3", { ownerUid: outsider.uid })])).status, 403);

  // Nor can anyone use a parent that does not exist, or no parent at all.
  assert.equal((await commit(outsider.idToken, [set("shops", "nobody-bf-br1", { ownerUid: outsider.uid })])).status, 403);
  assert.equal((await commit(outsider.idToken, [set("shops", "-bf-br1", { ownerUid: outsider.uid })])).status, 403);

  // A new business's own shop (a random id) is created as before.
  const fresh = "5f0c2a9e-1b7d-4c3e-9a21-7d4e8b6f0c11";
  assert.equal((await commit(outsider.idToken, [set("shops", fresh, { ownerUid: outsider.uid, companyName: "Other Parts" })])).status, 200);
  assert.equal((await shopsGet(fresh)).ownerUid, outsider.uid);
});

test("products: shop members write and read; other shop cannot", async () => {
  assert.equal((await commit(owner.idToken, [set("products", "p1", { shopId: "shop1", name: "Brake Pad", code: "BP1" })])).status, 200);
  assert.equal((await commit(sales.idToken, [set("products", "p2", { shopId: "shop1", name: "Air Filter" })])).status, 403, "products need manageProducts");
  assert.equal((await commit(owner.idToken, [set("users", sales.uid, { permissions: { manageProducts: true } }, true)])).status, 200);
  assert.equal((await commit(sales.idToken, [set("products", "p2", { shopId: "shop1", name: "Air Filter" })])).status, 200);
  assert.equal((await commit(sales.idToken, [set("products", "p3", { shopId: "shop1", code: "NO-NAME" })])).status, 200);

  const list = await api("/v1/db/query", { collection: "products", filters: [["shopId", "==", "shop1"]], orderBy: [["name", "asc"]] }, sales.idToken);
  assert.deepEqual(list.docs.map((d) => d.id), ["p2", "p1"], "orderBy drops docs without the field, like Firestore");

  const spy = await api("/v1/db/query", { collection: "products", filters: [["shopId", "==", "shop1"]] }, outsider.idToken);
  assert.equal(spy.docs.length, 0);
  const spyGet = await api("/v1/db/get", { collection: "products", id: "p1" }, outsider.idToken);
  assert.equal(spyGet.status, 403);

  const wrongShop = await commit(outsider.idToken, [set("products", "p9", { shopId: "shop1", name: "Fake" })]);
  assert.equal(wrongShop.status, 403);

  const unscoped = await api("/v1/db/query", { collection: "products" }, owner.idToken);
  assert.equal(unscoped.status, 400);
});

test("products: bulk sync without productCatalogEpoch when maintenance epoch is 0", async () => {
  assert.equal(
    (await commit(owner.idToken, [
      set("productMaintenance", "shop1", { shopId: "shop1", active: false, catalogEpoch: 0 }),
    ])).status,
    200
  );
  assert.equal(
    (await commit(owner.idToken, [set("products", "bulk1", { shopId: "shop1", name: "Bulk Item", code: "B1" })])).status,
    200
  );
});

test("products: two shops can hold the same product id without overwriting each other", async () => {
  const other = outsider;
  assert.equal((await commit(owner.idToken, [set("products", "same-1", { shopId: "shop1", name: "Shop1 Pad" })])).status, 200);
  assert.equal((await commit(other.idToken, [set("products", "same-1", { shopId: "shop2", name: "ShopC Pad" }, true)])).status, 200);
  assert.equal((await commit(other.idToken, [set("products", "same-1", { shopId: "shop2", name: "ShopC Pad v2" }, true)])).status, 200);

  const mine = await api("/v1/db/query", { collection: "products", filters: [["shopId", "==", "shop2"]] }, other.idToken);
  assert.deepEqual(mine.docs.map((d) => [d.id, d.data.name]), [["same-1", "ShopC Pad v2"]]);
  assert.equal((await api("/v1/db/get", { collection: "products", id: "same-1" }, other.idToken)).doc.data.name, "ShopC Pad v2");
  assert.equal((await api("/v1/db/get", { collection: "products", id: "same-1" }, owner.idToken)).doc.data.name, "Shop1 Pad");

  const theirs = await api("/v1/db/query", { collection: "products", filters: [["shopId", "==", "shop1"]] }, owner.idToken);
  assert.equal(theirs.docs.find((d) => d.id === "same-1").data.name, "Shop1 Pad");

  assert.equal((await commit(other.idToken, [{ op: "delete", collection: "products", id: "same-1" }])).status, 200);
  assert.equal((await api("/v1/db/get", { collection: "products", id: "same-1" }, owner.idToken)).doc.data.name, "Shop1 Pad");
  const afterDelete = await api("/v1/db/query", { collection: "products", filters: [["shopId", "==", "shop2"]] }, other.idToken);
  assert.equal(afterDelete.docs.length, 0);
});

test("rules: a username entry cannot be taken over by another account", async () => {
  const entry = { username: "rahim", shopId: "shop1", authEmail: "owner@shop.com", firebaseUid: owner.uid };
  assert.equal((await commit(owner.idToken, [set("staffLoginIndex", "rahim", entry)])).status, 200);
  const hijack = await commit(outsider.idToken, [set("staffLoginIndex", "rahim", { ...entry, shopId: "shop2", firebaseUid: outsider.uid })]);
  assert.equal(hijack.status, 403);
  const lookup = await api("/v1/db/get", { collection: "staffLoginIndex", id: "rahim" });
  assert.equal(lookup.doc.data.firebaseUid, owner.uid);
});

test("rules: salesman may only touch payment fields of a purchase invoice", async () => {
  assert.equal((await commit(owner.idToken, [set("purchaseInvoices", "pi1", { shopId: "shop1", invoiceNo: "PI-1", grandTotal: 100, amountPaid: 0, balanceDue: 100, status: "confirmed", createdBy: owner.uid })])).status, 200);

  const pay = await commit(sales.idToken, [{ op: "update", collection: "purchaseInvoices", id: "pi1", data: { amountPaid: 40, balanceDue: 60, status: "partial", updatedBy: sales.uid } }]);
  assert.equal(pay.status, 200);

  const tamper = await commit(sales.idToken, [{ op: "update", collection: "purchaseInvoices", id: "pi1", data: { grandTotal: 1 } }]);
  assert.equal(tamper.status, 403);

  const del = await commit(sales.idToken, [{ op: "delete", collection: "purchaseInvoices", id: "pi1" }]);
  assert.equal(del.status, 403);

  const doc = await api("/v1/db/get", { collection: "purchaseInvoices", id: "pi1" }, owner.idToken);
  assert.equal(doc.doc.data.amountPaid, 40);
  assert.equal(doc.doc.data.grandTotal, 100);
});

test("batch is all-or-nothing", async () => {
  const res = await commit(sales.idToken, [
    set("customers", "c1", { shopId: "shop1", customerName: "Ali" }),
    set("purchaseInvoices", "pi2", { shopId: "shop1", invoiceNo: "PI-2", createdBy: owner.uid }),
  ]);
  assert.equal(res.status, 403);
  const customers = await api("/v1/db/query", { collection: "customers", filters: [["shopId", "==", "shop1"]] }, owner.idToken);
  assert.deepEqual(customers.docs, []);
});

test("field ops, merge and transactions", async () => {
  await commit(owner.idToken, [set("shops", "shop1", { lastSISerial: 5, meta: { a: 1, b: 2 } }, true)]);
  const r1 = await commit(sales.idToken, [{ op: "update", collection: "shops", id: "shop1", data: { lastSISerial: { __s4op: "increment", n: 1 } } }]);
  assert.equal(r1.status, 200);
  const shop = (await api("/v1/db/get", { collection: "shops", id: "shop1" }, owner.idToken)).doc;
  assert.equal(shop.data.lastSISerial, 6);
  assert.equal(shop.data.companyName, "S4 Parts", "merge keeps other fields");

  await commit(owner.idToken, [set("shops", "shop1", { meta: { b: { __s4op: "delete" } }, stamp: { __s4op: "serverTimestamp" } }, true)]);
  const shop2 = (await api("/v1/db/get", { collection: "shops", id: "shop1" }, owner.idToken)).doc;
  assert.deepEqual(shop2.data.meta, { a: 1 });
  assert.match(shop2.data.stamp, /^\d{4}-\d{2}-\d{2}T/);

  const stale = await commit(owner.idToken, [{ op: "update", collection: "shops", id: "shop1", data: { lastSISerial: 7 } }], [{ collection: "shops", id: "shop1", version: shop.version }]);
  assert.equal(stale.status, 409);
  const fresh = await commit(owner.idToken, [{ op: "update", collection: "shops", id: "shop1", data: { lastSISerial: 7 } }], [{ collection: "shops", id: "shop1", version: shop2.version }]);
  assert.equal(fresh.status, 200);

  const tamper = await commit(sales.idToken, [{ op: "update", collection: "shops", id: "shop1", data: { companyName: "Hacked" } }]);
  assert.equal(tamper.status, 403);
});

function openSocket(token) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`ws://127.0.0.1:${app.port}/v1/realtime`);
    const inbox = [];
    const waiters = [];
    ws.on("message", (raw) => {
      const msg = JSON.parse(String(raw));
      const i = waiters.findIndex((w) => w.match(msg));
      if (i >= 0) waiters.splice(i, 1)[0].resolve(msg);
      else inbox.push(msg);
    });
    ws.on("error", reject);
    ws.on("open", () => ws.send(JSON.stringify({ t: "auth", token })));
    const next = (match, ms = 2000) => {
      const i = inbox.findIndex(match);
      if (i >= 0) return Promise.resolve(inbox.splice(i, 1)[0]);
      return new Promise((res, rej) => {
        const w = { match, resolve: res };
        waiters.push(w);
        setTimeout(() => {
          const k = waiters.indexOf(w);
          if (k >= 0) {
            waiters.splice(k, 1);
            rej(new Error("timeout"));
          }
        }, ms);
      });
    };
    next((m) => m.t === "ready").then(() => resolve({ ws, next, inbox }), reject);
  });
}

test("realtime: snapshot then added/modified/removed deltas, scoped per shop", async () => {
  const ownerWs = await openSocket(owner.idToken);
  const spyWs = await openSocket(outsider.idToken);

  ownerWs.ws.send(JSON.stringify({ t: "sub", id: "s1", q: { collection: "vendors", filters: [["shopId", "==", "shop1"]], orderBy: [["vendorName", "asc"]] } }));
  spyWs.ws.send(JSON.stringify({ t: "sub", id: "s1", q: { collection: "vendors", filters: [["shopId", "==", "shop1"]] } }));
  assert.deepEqual((await ownerWs.next((m) => m.t === "snap")).docs, []);
  await spyWs.next((m) => m.t === "snap");

  await commit(owner.idToken, [set("vendors", "v1", { shopId: "shop1", vendorName: "Al Futtaim" })]);
  const added = await ownerWs.next((m) => m.t === "chg");
  assert.equal(added.changes[0].type, "added");
  assert.equal(added.changes[0].data.vendorName, "Al Futtaim");

  await commit(owner.idToken, [{ op: "update", collection: "vendors", id: "v1", data: { phone: "050" } }]);
  assert.equal((await ownerWs.next((m) => m.t === "chg")).changes[0].type, "modified");

  await commit(owner.idToken, [{ op: "delete", collection: "vendors", id: "v1" }]);
  assert.equal((await ownerWs.next((m) => m.t === "chg")).changes[0].type, "removed");

  await assert.rejects(spyWs.next((m) => m.t === "chg", 300), /timeout/);

  ownerWs.ws.close();
  spyWs.ws.close();
});

test("backup: owner exports and restores own shop only", async () => {
  await commit(owner.idToken, [
    set("customers", "bc1", { shopId: "shop1", customerName: "Backup Customer", phone: "1" }),
    set("salesInvoices", "bsi1", { shopId: "shop1", invoiceNo: "SI-B1", grandTotal: 50, createdBy: owner.uid }),
  ]);
  await commit(outsider.idToken, [set("customers", "oc1", { shopId: "shop2", customerName: "Other Shop" })]);

  const backup = await api("/v1/backup/export", { shopId: "shop1" }, owner.idToken);
  assert.equal(backup.status, 200);
  assert.equal(backup.format, "s4-shop-backup");
  assert.ok(backup.collections.shops.length === 1 && backup.collections.customers.some((d) => d.id === "bc1"));
  assert.ok(!JSON.stringify(backup).includes("Other Shop"), "export must not leak other shops");

  assert.equal((await api("/v1/backup/export", { shopId: "shop1" }, sales.idToken)).status, 403);
  assert.equal((await api("/v1/backup/export", { shopId: "shop1" }, outsider.idToken)).status, 403);

  await commit(owner.idToken, [
    { op: "update", collection: "customers", id: "bc1", data: { phone: "changed" } },
    { op: "delete", collection: "salesInvoices", id: "bsi1" },
    set("customers", "bc2", { shopId: "shop1", customerName: "Added After Backup" }),
  ]);

  const { status, format, version, shopId, collections } = backup;
  assert.equal(status, 200);
  const file = { format, version, shopId, collections };
  file.collections.customers.push({ id: "oc1", data: { shopId: "shop1", customerName: "Hijack" } });
  file.collections.customers.push({ id: "x9", data: { shopId: "shop2", customerName: "Inject" } });

  assert.equal((await api("/v1/backup/restore", { backup: file }, outsider.idToken)).status, 403);
  assert.equal((await api("/v1/backup/restore", { backup: file }, sales.idToken)).status, 403);

  const gz = (await import("node:zlib")).gzipSync(JSON.stringify({ backup: file }));
  const res = await fetch(`${base}/v1/backup/restore`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "Content-Encoding": "gzip", Authorization: `Bearer ${owner.idToken}` },
    body: gz,
  });
  const result = await res.json();
  assert.equal(res.status, 200);
  assert.equal(result.restored, 3, "oc1 is restored as shop1's own copy; shop2's oc1 is untouched");
  assert.equal(result.skipped, 1);

  const after = await api("/v1/db/query", { collection: "customers", filters: [["shopId", "==", "shop1"]] }, owner.idToken);
  const byId = Object.fromEntries(after.docs.map((d) => [d.id, d.data]));
  assert.equal(byId.bc1.phone, "1");
  assert.ok(byId.bc2, "documents created after the backup are kept");
  assert.equal((await api("/v1/db/get", { collection: "salesInvoices", id: "bsi1" }, owner.idToken)).doc.data.invoiceNo, "SI-B1");
  assert.equal((await api("/v1/db/get", { collection: "customers", id: "oc1" }, outsider.idToken)).doc.data.customerName, "Other Shop");
  const shop2 = await api("/v1/db/query", { collection: "customers", filters: [["shopId", "==", "shop2"]] }, outsider.idToken);
  assert.deepEqual(shop2.docs.map((d) => d.id), ["oc1"]);
  assert.ok(!after.docs.some((d) => d.id === "x9"));

  assert.equal((await api("/v1/backup/restore", { backup: { format: "nope" } }, owner.idToken)).status, 400);
  assert.equal((await commit(owner.idToken, [set("users", sales.uid, { permissions: { manageBackup: true } }, true)])).status, 200);
  const staffExport = await api("/v1/backup/export", { shopId: "shop1" }, sales.idToken);
  assert.equal(staffExport.status, 200);
  assert.equal(staffExport.exportScope, "staff");
  assert.ok(!staffExport.collections?.settings, "staff export must omit settings/secrets");
  assert.ok(!staffExport.collections?.ownerPinSecrets, "staff export must omit owner PIN secrets");
  // manageBackup must never escalate to restore
  assert.equal((await api("/v1/backup/restore", { backup: file }, sales.idToken)).status, 403);
  assert.ok(result.auditId, "owner restore must emit an audit event id");
  const restoreAudit = await api("/v1/db/get", { collection: "auditLogs", id: result.auditId }, owner.idToken);
  assert.equal(restoreAudit.doc?.data?.action, "restore");
  assert.equal((await commit(owner.idToken, [set("users", sales.uid, { permissions: { manageBackup: false } }, true)])).status, 200);
});

test("backup: restore rejects period-locked document overwrite and leaves data unchanged", async () => {
  assert.equal(
    (await commit(owner.idToken, [
      set("salesInvoices", "plock1", {
        shopId: "shop1",
        invoiceNo: "SI-PLOCK",
        invoiceDate: "2020-01-15",
        grandTotal: 10,
        status: "confirmed",
        createdBy: owner.uid,
      }),
      { op: "update", collection: "shops", id: "shop1", data: { periodLock: { lockDate: "2024-12-31" } } },
    ])).status,
    200
  );
  const before = await api("/v1/db/get", { collection: "salesInvoices", id: "plock1" }, owner.idToken);
  const blocked = await api(
    "/v1/backup/restore",
    {
      backup: {
        format: "s4-shop-backup",
        version: 1,
        shopId: "shop1",
        collections: {
          salesInvoices: [
            {
              id: "plock1",
              data: {
                shopId: "shop1",
                invoiceNo: "SI-PLOCK",
                invoiceDate: "2020-01-15",
                grandTotal: 999,
                status: "confirmed",
                createdBy: owner.uid,
              },
            },
          ],
        },
      },
    },
    owner.idToken
  );
  assert.equal(blocked.status, 403);
  const after = await api("/v1/db/get", { collection: "salesInvoices", id: "plock1" }, owner.idToken);
  assert.equal(after.doc.data.grandTotal, before.doc.data.grandTotal);
  // Clear lock so later suite tests are not blocked.
  assert.equal(
    (await commit(owner.idToken, [{ op: "update", collection: "shops", id: "shop1", data: { periodLock: null } }])).status,
    200
  );
});

test("backup: restore skips rewriting existing auditLogs (append-only)", async () => {
  const auditId = "audit-preserve-1";
  assert.equal(
    (await commit(owner.idToken, [
      set("auditLogs", auditId, {
        shopId: "shop1",
        action: "create",
        collection: "customers",
        docId: "c1",
        byUid: owner.uid,
        createdAt: "2024-01-01T00:00:00.000Z",
      }),
    ])).status,
    200
  );
  const restore = await api(
    "/v1/backup/restore",
    {
      backup: {
        format: "s4-shop-backup",
        version: 1,
        shopId: "shop1",
        collections: {
          auditLogs: [
            {
              id: auditId,
              data: {
                shopId: "shop1",
                action: "tampered",
                collection: "customers",
                docId: "c1",
                byUid: "attacker",
                createdAt: "2024-01-01T00:00:00.000Z",
              },
            },
          ],
        },
      },
    },
    owner.idToken
  );
  assert.equal(restore.status, 200);
  assert.ok(restore.skipped >= 1);
  const kept = await api("/v1/db/get", { collection: "auditLogs", id: auditId }, owner.idToken);
  assert.equal(kept.doc.data.action, "create");
  assert.equal(kept.doc.data.byUid, owner.uid);
});

test("realtime: rejects bad token", async () => {
  const ws = new WebSocket(`ws://127.0.0.1:${app.port}/v1/realtime`);
  const code = await new Promise((resolve) => {
    ws.on("open", () => ws.send(JSON.stringify({ t: "auth", token: "bogus" })));
    ws.on("close", (c) => resolve(c));
  });
  assert.equal(code, 4401);
});

test("rules: sales bills, receipts and customers follow the staff permissions", async () => {
  const si = { shopId: "shop1", invoiceNo: "SI-R1", grandTotal: 100, amountPaid: 0, balanceDue: 100, status: "confirmed", createdBy: sales.uid };
  assert.equal((await commit(sales.idToken, [set("salesInvoices", "rsi1", si)])).status, 200);
  assert.equal((await commit(sales.idToken, [{ op: "update", collection: "salesInvoices", id: "rsi1", data: { note: "fixed" } }])).status, 200);
  assert.equal((await commit(sales.idToken, [{ op: "update", collection: "salesInvoices", id: "rsi1", data: { amountPaid: 500 } }])).status, 403, "paid above the bill total");
  assert.equal((await commit(sales.idToken, [{ op: "update", collection: "salesInvoices", id: "rsi1", data: { status: "cancelled" } }])).status, 403, "cancel needs cancelInvoices");
  assert.equal((await commit(sales.idToken, [{ op: "delete", collection: "salesInvoices", id: "rsi1" }])).status, 403, "only drafts are deleted");

  assert.equal((await commit(owner.idToken, [set("salesInvoices", "rsi2", { ...si, invoiceNo: "SI-R2", createdBy: owner.uid })])).status, 200);
  assert.equal((await commit(sales.idToken, [{ op: "update", collection: "salesInvoices", id: "rsi2", data: { status: "cancelled", updatedBy: sales.uid } }])).status, 403, "payment fields cannot cancel");
  assert.equal((await commit(sales.idToken, [{ op: "update", collection: "salesInvoices", id: "rsi2", data: { amountPaid: 40, balanceDue: 60, status: "partial", _offline_updated_at: "x", _cloud_synced_at: "y" } }])).status, 200);

  const receipt = { shopId: "shop1", receiptNo: "RC-1", customerName: "Ali", method: "cheque", totalAmount: 40, allocations: [{ invoiceId: "rsi2", amount: 40 }], status: "active", chequeStatus: "pending", createdBy: sales.uid };
  assert.equal((await commit(sales.idToken, [set("salesReceipts", "rr1", receipt)])).status, 200);
  assert.equal((await commit(sales.idToken, [{ op: "update", collection: "salesReceipts", id: "rr1", data: { chequeStatus: "cleared" } }])).status, 200);
  assert.equal((await commit(sales.idToken, [{ op: "update", collection: "salesReceipts", id: "rr1", data: { chequeStatus: "bounced", status: "cancelled" } }])).status, 403);
  assert.equal((await commit(sales.idToken, [{ op: "update", collection: "salesReceipts", id: "rr1", data: { chequeDate: "2030-01-01" } }])).status, 403, "postpone needs managePdc");

  assert.equal((await commit(owner.idToken, [set("users", sales.uid, { permissions: { cancelInvoices: true, manageCustomers: false } }, true)])).status, 200);
  assert.equal((await commit(sales.idToken, [{ op: "update", collection: "salesReceipts", id: "rr1", data: { chequeStatus: "bounced", status: "cancelled" } }])).status, 200);
  assert.equal((await commit(sales.idToken, [{ op: "update", collection: "salesInvoices", id: "rsi1", data: { status: "cancelled" } }])).status, 200);

  assert.equal((await commit(owner.idToken, [set("customers", "rc1", { shopId: "shop1", customerName: "Del Me" })])).status, 200);
  assert.equal((await commit(sales.idToken, [{ op: "delete", collection: "customers", id: "rc1" }])).status, 403);
  assert.equal((await commit(owner.idToken, [set("users", sales.uid, { permissions: { manageCustomers: true } }, true)])).status, 200);
  assert.equal((await commit(sales.idToken, [{ op: "delete", collection: "customers", id: "rc1" }])).status, 403, "manageCustomers does not delete");
  assert.equal((await commit(owner.idToken, [set("users", sales.uid, { permissions: { deleteCustomers: true } }, true)])).status, 200);
  assert.equal((await commit(sales.idToken, [{ op: "delete", collection: "customers", id: "rc1" }])).status, 200);

  assert.equal((await commit(sales.idToken, [set("purchaseInvoices", "rpi1", { shopId: "shop1", invoiceNo: "PI-R1", status: "confirmed", createdBy: sales.uid })])).status, 403, "purchase needs managePurchase");
  assert.equal((await commit(owner.idToken, [set("users", sales.uid, { permissions: { managePurchase: true } }, true)])).status, 200);
  assert.equal((await commit(sales.idToken, [set("purchaseInvoices", "rpi1", { shopId: "shop1", invoiceNo: "PI-R1", status: "confirmed", createdBy: sales.uid })])).status, 200);
  assert.equal((await commit(sales.idToken, [{ op: "update", collection: "purchaseInvoices", id: "rpi1", data: { note: "edit" } }])).status, 200);
  assert.equal((await commit(sales.idToken, [{ op: "update", collection: "purchaseInvoices", id: "rpi1", data: { status: "cancelled" } }])).status, 403);
  assert.equal((await commit(owner.idToken, [set("users", sales.uid, { permissions: { managePurchase: true, deletePurchase: true } }, true)])).status, 200);
  assert.equal((await commit(sales.idToken, [{ op: "update", collection: "purchaseInvoices", id: "rpi1", data: { status: "cancelled" } }])).status, 200);
});

test("rules: partners stay closed until the owner ticks view/manage", async () => {
  assert.equal((await commit(owner.idToken, [set("partners", "pt1", { shopId: "shop1", name: "Karim", sharePercent: 40 })])).status, 200);
  assert.equal((await commit(owner.idToken, [set("partnerEntries", "pe1", { shopId: "shop1", kind: "capitalIn", partnerId: "pt1", amount: 5000 })])).status, 200);
  assert.equal((await commit(sales.idToken, [set("partners", "pt2", { shopId: "shop1", name: "Me", sharePercent: 99 })])).status, 403);
  assert.equal((await commit(sales.idToken, [{ op: "update", collection: "partnerEntries", id: "pe1", data: { amount: 1 } }])).status, 403);
  assert.equal((await api("/v1/db/get", { collection: "partners", id: "pt1" }, sales.idToken)).status, 403);
  assert.equal((await api("/v1/db/query", { collection: "partnerEntries", filters: [["shopId", "==", "shop1"]] }, sales.idToken)).docs.length, 0);
  assert.equal((await api("/v1/db/query", { collection: "partnerEntries", filters: [["shopId", "==", "shop1"]] }, owner.idToken)).docs.length, 1);
  assert.equal((await commit(owner.idToken, [set("users", sales.uid, { permissions: { viewPartners: true } }, true)])).status, 200);
  assert.equal((await api("/v1/db/get", { collection: "partners", id: "pt1" }, sales.idToken)).status, 200);
  assert.equal((await commit(sales.idToken, [{ op: "update", collection: "partnerEntries", id: "pe1", data: { amount: 1 } }])).status, 403, "view does not write");
  assert.equal((await commit(owner.idToken, [set("users", sales.uid, { permissions: { viewPartners: true, managePartners: true } }, true)])).status, 200);
  assert.equal((await commit(sales.idToken, [set("partners", "pt2", { shopId: "shop1", name: "Me", sharePercent: 10 })])).status, 200);
  assert.equal((await commit(owner.idToken, [{ op: "update", collection: "partnerEntries", id: "pe1", data: { status: "cancelled" } }])).status, 200);
  assert.equal((await commit(outsider.idToken, [set("partners", "pt3", { shopId: "shop1", name: "X" })])).status, 403);
  assert.equal((await commit(owner.idToken, [set("partnerDocs", "pd1", { shopId: "shop1", partnerId: "pt1", label: "ID", file: "data:image/png;base64,AA" })])).status, 200);
  assert.equal((await api("/v1/db/get", { collection: "partnerDocs", id: "pd1" }, sales.idToken)).status, 200);
  assert.equal((await commit(sales.idToken, [{ op: "delete", collection: "partnerDocs", id: "pd1" }])).status, 200);
  assert.equal((await commit(owner.idToken, [set("users", sales.uid, { permissions: {} }, true)])).status, 200);
});

test("rules: the accounting period lock blocks old-dated changes", async () => {
  const lock = (lockDate) => commit(owner.idToken, [set("shops", "shop1", { periodLock: { lockDate } }, true)]);
  const exp = (id, expenseDate, extra = {}) => set("expenses", id, { shopId: "shop1", expenseDate, amount: 50, category: "rent", status: "active", createdBy: owner.uid, ...extra });
  assert.equal((await commit(owner.idToken, [exp("plx1", "2025-12-20")])).status, 200);
  assert.equal((await lock("2025-12-31")).status, 200);
  try {
    assert.equal((await commit(owner.idToken, [exp("plx2", "2025-12-30")])).status, 403, "new entry in a closed period");
    assert.equal((await commit(owner.idToken, [exp("plx3", "2026-01-02")])).status, 200);
    assert.equal((await commit(owner.idToken, [{ op: "update", collection: "expenses", id: "plx1", data: { amount: 10 } }])).status, 403, "edit in a closed period");
    assert.equal((await commit(owner.idToken, [{ op: "update", collection: "expenses", id: "plx1", data: { status: "cancelled" } }])).status, 403, "cancel in a closed period");
    assert.equal((await commit(owner.idToken, [{ op: "update", collection: "expenses", id: "plx3", data: { expenseDate: "2025-12-01" } }])).status, 403, "moving into a closed period");
    assert.equal((await commit(owner.idToken, [{ op: "delete", collection: "expenses", id: "plx1" }])).status, 403);
    assert.equal((await commit(owner.idToken, [{ op: "update", collection: "expenses", id: "plx1", data: { note: "checked" } }])).status, 200, "harmless notes stay open");
  } finally {
    assert.equal((await lock("")).status, 200);
  }
  assert.equal((await commit(owner.idToken, [{ op: "update", collection: "expenses", id: "plx1", data: { amount: 10 } }])).status, 200);
});

test("rules: a value note (credit note for money only) needs no items and stays within the bill", async () => {
  assert.equal((await commit(owner.idToken, [set("users", sales.uid, { permissions: { manageReturns: true } }, true)])).status, 200);
  const bill = { shopId: "shop1", invoiceNo: "SI-V1", grandTotal: 105, totalVat: 5, amountPaid: 0, balanceDue: 105, status: "confirmed", createdBy: owner.uid, items: [{ name: "Oil", qty: 1, unitPrice: 100 }] };
  assert.equal((await commit(owner.idToken, [set("salesInvoices", "vsi1", bill)])).status, 200);
  const note = (id, extra) => set("salesReturns", id, { shopId: "shop1", returnNo: `SR-${id}`, invoiceId: "vsi1", status: "confirmed", noteType: "value", items: [], total: 21, totalVat: 1, subtotal: 20, createdBy: sales.uid, ...extra });
  assert.equal((await commit(sales.idToken, [note("vn1", {})])).status, 200);
  assert.equal((await commit(sales.idToken, [note("vn2", { total: 90 })])).status, 403, "more than the bill less the first note");
  assert.equal((await commit(sales.idToken, [note("vn3", { items: [{ lineIndex: 0, qty: 1 }] })])).status, 403, "a value note carries no goods");
  assert.equal((await commit(sales.idToken, [note("vn4", { total: 84 })])).status, 200, "up to what is left");
  assert.equal((await commit(sales.idToken, [{ op: "update", collection: "salesReturns", id: "vn1", data: { status: "cancelled" } }])).status, 200);
  assert.equal((await commit(sales.idToken, [set("salesReturns", "gr1", { shopId: "shop1", returnNo: "SR-G1", invoiceId: "vsi1", status: "confirmed", items: [], total: 5, createdBy: sales.uid })])).status, 403, "a goods return still needs items");
});

test("rules: counter shifts — sellers open and close their shift, a closed shift is the owner's to change", async () => {
  assert.equal((await commit(owner.idToken, [set("users", sales.uid, { permissions: { manageSales: true } }, true)])).status, 200);
  const shift = { shopId: "shop1", status: "open", openingCash: 100, openedBy: sales.uid, openedAt: "2026-11-20T09:00:00.000Z", createdBy: sales.uid };
  assert.equal((await commit(sales.idToken, [set("counterShifts", "cs0", { ...shift, openedBy: owner.uid })])).status, 403, "opener must be the caller");
  assert.equal((await commit(sales.idToken, [set("counterShifts", "cs0", { ...shift, status: "closed" })])).status, 403, "a shift starts open");
  assert.equal((await commit(sales.idToken, [set("counterShifts", "cs1", shift)])).status, 200);
  assert.equal((await commit(outsider.idToken, [{ op: "update", collection: "counterShifts", id: "cs1", data: { status: "closed" } }])).status, 403);
  assert.equal((await commit(sales.idToken, [{ op: "update", collection: "counterShifts", id: "cs1", data: { status: "closed", closingCash: 95, closedBy: sales.uid } }])).status, 200);
  assert.equal((await commit(sales.idToken, [{ op: "update", collection: "counterShifts", id: "cs1", data: { closingCash: 100 } }])).status, 403, "closed is final for staff");
  assert.equal((await commit(sales.idToken, [{ op: "delete", collection: "counterShifts", id: "cs1" }])).status, 403);
  assert.equal((await commit(owner.idToken, [{ op: "update", collection: "counterShifts", id: "cs1", data: { note: "checked" } }])).status, 200);
  assert.equal((await commit(owner.idToken, [set("users", sales.uid, { permissions: { manageSales: false } }, true)])).status, 200);
  assert.equal((await commit(sales.idToken, [set("counterShifts", "cs2", shift)])).status, 403, "needs manageSales");
  assert.equal((await api("/v1/db/get", { collection: "counterShifts", id: "cs1" }, sales.idToken)).status, 403);
  assert.equal((await commit(owner.idToken, [set("users", sales.uid, { permissions: { manageSales: true } }, true)])).status, 200);
  assert.equal((await commit(owner.idToken, [{ op: "delete", collection: "counterShifts", id: "cs1" }])).status, 200);
});

test("rules: location moves — stock staff record and cancel their own, the owner corrects", async () => {
  assert.equal((await commit(owner.idToken, [set("users", sales.uid, { permissions: { stockAdjust: true } }, true)])).status, 200);
  const mv = { shopId: "shop1", moveNo: "LT-0001", moveDate: "2026-11-20", fromId: "main", toId: "g1", lines: [{ productId: "p1", qty: 2 }], status: "active", createdBy: sales.uid };
  assert.equal((await commit(sales.idToken, [set("locationMoves", "lm0", { ...mv, createdBy: owner.uid })])).status, 403, "recorded as the caller");
  assert.equal((await commit(sales.idToken, [set("locationMoves", "lm0", { ...mv, status: "cancelled" })])).status, 403, "a move starts active");
  assert.equal((await commit(sales.idToken, [set("locationMoves", "lm1", mv)])).status, 200);
  assert.equal((await commit(outsider.idToken, [{ op: "update", collection: "locationMoves", id: "lm1", data: { status: "cancelled" } }])).status, 403);
  assert.equal((await commit(sales.idToken, [{ op: "update", collection: "locationMoves", id: "lm1", data: { lines: [{ productId: "p1", qty: 5 }] } }])).status, 403, "staff cannot change a move");
  assert.equal((await commit(sales.idToken, [{ op: "update", collection: "locationMoves", id: "lm1", data: { status: "cancelled", cancelledBy: sales.uid } }])).status, 200);
  assert.equal((await commit(sales.idToken, [{ op: "delete", collection: "locationMoves", id: "lm1" }])).status, 403);
  assert.equal((await commit(owner.idToken, [{ op: "update", collection: "locationMoves", id: "lm1", data: { note: "checked" } }])).status, 200);
  assert.equal((await commit(owner.idToken, [set("users", sales.uid, { permissions: { stockAdjust: false } }, true)])).status, 200);
  assert.equal((await commit(sales.idToken, [set("locationMoves", "lm2", mv)])).status, 403, "needs stockAdjust");
  assert.equal((await api("/v1/db/get", { collection: "locationMoves", id: "lm1" }, sales.idToken)).status, 403);
  assert.equal((await commit(owner.idToken, [{ op: "delete", collection: "locationMoves", id: "lm1" }])).status, 200);
});

test("rules: reminders — private ones stay with their writer, assignees may tick them off", async () => {
  const rem = (id, extra) => set("reminders", id, { shopId: "shop1", title: "Rent", dueDate: "2026-10-07", status: "open", createdBy: owner.uid, ...extra });
  assert.equal((await commit(owner.idToken, [rem("rm1", { assignedTo: sales.uid })])).status, 200);
  assert.equal((await commit(owner.idToken, [rem("rm2", { private: true })])).status, 200);
  assert.equal((await commit(sales.idToken, [rem("rm3", {})])).status, 403, "createdBy must be the caller");
  assert.equal((await commit(sales.idToken, [rem("rm3", { createdBy: sales.uid })])).status, 200);
  assert.equal((await api("/v1/db/get", { collection: "reminders", id: "rm2" }, sales.idToken)).status, 403);
  const listed = await api("/v1/db/query", { collection: "reminders", filters: [["shopId", "==", "shop1"]] }, sales.idToken);
  assert.deepEqual(listed.docs.map((d) => d.id).sort(), ["rm1", "rm3"]);
  assert.equal((await commit(sales.idToken, [{ op: "update", collection: "reminders", id: "rm1", data: { status: "done", doneBy: sales.uid } }])).status, 200);
  assert.equal((await commit(sales.idToken, [{ op: "update", collection: "reminders", id: "rm1", data: { title: "Changed" } }])).status, 403);
  assert.equal((await commit(sales.idToken, [{ op: "delete", collection: "reminders", id: "rm1" }])).status, 403);
  assert.equal((await commit(owner.idToken, [{ op: "delete", collection: "reminders", id: "rm3" }])).status, 200);
});

test("rules: vendors, returns, stock adjustments, audit log and master lists follow the staff permissions", async () => {
  const none = { managePurchase: false, manageVendors: false, manageReturns: false, stockAdjust: false, manageProducts: false };
  const perms = (p) => commit(owner.idToken, [set("users", sales.uid, { permissions: { ...none, ...p } }, true)]);
  const upd = (collection, id, data) => ({ op: "update", collection, id, data });

  assert.equal((await perms({})).status, 200);
  assert.equal((await commit(sales.idToken, [set("vendors", "rv1", { shopId: "shop1", vendorName: "No Perm" })])).status, 403, "vendor create needs a permission");
  assert.equal((await perms({ managePurchase: true })).status, 200);
  assert.equal((await commit(sales.idToken, [set("vendors", "rv1", { shopId: "shop1", vendorName: "From Purchase" })])).status, 200);
  assert.equal((await commit(sales.idToken, [upd("vendors", "rv1", { phone: "1" })])).status, 403, "vendor edit needs manageVendors");
  assert.equal((await perms({ manageVendors: true })).status, 200);
  assert.equal((await commit(sales.idToken, [upd("vendors", "rv1", { phone: "1" })])).status, 200);
  assert.equal((await commit(sales.idToken, [{ op: "delete", collection: "vendors", id: "rv1" }])).status, 403, "only the owner deletes vendors");

  assert.equal((await commit(owner.idToken, [
    set("salesInvoices", "rsi2", { shopId: "shop1", invoiceNo: "SI-R", status: "confirmed", grandTotal: 10, amountPaid: 0, items: [{ name: "Bolt", qty: 2, lineTotal: 10 }] }),
    set("purchaseInvoices", "rpi2", { shopId: "shop1", invoiceNo: "PI-R", status: "confirmed", grandTotal: 10, amountPaid: 0, items: [{ name: "Bolt", qty: 2, lineTotal: 10 }] }),
  ])).status, 200);
  const sr = { shopId: "shop1", returnNo: "SR-0001", invoiceId: "rsi2", total: 10, status: "confirmed", createdBy: sales.uid, items: [{ lineIndex: 0, qty: 1, name: "Bolt" }] };
  assert.equal((await commit(sales.idToken, [set("salesReturns", "rsr1", sr)])).status, 403, "returns need manageReturns");
  assert.equal((await perms({ manageReturns: true })).status, 200);
  assert.equal((await commit(sales.idToken, [set("salesReturns", "rsr1", { ...sr, createdBy: owner.uid })])).status, 403, "createdBy must be the caller");
  assert.equal((await commit(sales.idToken, [set("salesReturns", "rsr1", sr)])).status, 200);
  assert.equal((await commit(sales.idToken, [set("salesReceipts", "rr-ref", {
    shopId: "shop1", receiptNo: "RCT-REF", customerName: "Ali", method: "cash", totalAmount: 5,
    allocations: [], status: "active", isRefund: true, returnId: "rsr1", createdBy: sales.uid,
  })])).status, 200, "refund voucher empty alloc + returnId allowed");
  assert.equal((await commit(sales.idToken, [set("salesReceipts", "rr-empty", {
    shopId: "shop1", receiptNo: "RCT-EMPTY", customerName: "Ali", method: "cash", totalAmount: 5,
    allocations: [], status: "active", createdBy: sales.uid,
  })])).status, 403, "empty alloc without isRefund blocked");
  assert.equal((await commit(sales.idToken, [set("salesReturns", "rsr-over", { ...sr, returnNo: "SR-OVER", items: [{ lineIndex: 0, qty: 99, name: "Bolt" }] })])).status, 403, "over-qty blocked");
  assert.equal((await commit(sales.idToken, [set("salesReturns", "rsr-cum", { ...sr, returnNo: "SR-CUM", items: [{ lineIndex: 0, qty: 2, name: "Bolt" }] })])).status, 403, "cumulative over-return blocked");
  assert.equal((await commit(sales.idToken, [set("purchaseReturns", "rpr1", { ...sr, returnNo: "PR-0001", invoiceId: "rpi2" })])).status, 200);
  assert.equal((await commit(owner.idToken, [set("salesReturns", "rsr2", { ...sr, returnNo: "SR-0002", createdBy: owner.uid })])).status, 200);
  assert.equal((await commit(sales.idToken, [upd("salesReturns", "rsr1", { ...sr, items: [{ lineIndex: 0, qty: 2, name: "Bolt" }], total: 10 })])).status, 403, "edit cannot take qty already used by another live return");
  assert.equal((await commit(sales.idToken, [upd("salesReturns", "rsr2", { status: "cancelled" })])).status, 403, "staff cancel only their own returns");
  assert.equal((await commit(sales.idToken, [upd("salesReturns", "rsr1", { status: "cancelled" })])).status, 200);
  assert.equal((await commit(sales.idToken, [{ op: "delete", collection: "salesReturns", id: "rsr1" }])).status, 403);
  assert.equal((await commit(owner.idToken, [{ op: "delete", collection: "salesReturns", id: "rsr1" }])).status, 200);

  const sa = { shopId: "shop1", adjustNo: "SA-0001", status: "confirmed", items: [], createdBy: sales.uid };
  assert.equal((await commit(sales.idToken, [set("stockAdjustments", "rsa1", sa)])).status, 403, "adjustments need stockAdjust");
  assert.equal((await perms({ stockAdjust: true })).status, 200);
  assert.equal((await commit(sales.idToken, [set("stockAdjustments", "rsa1", sa)])).status, 200);
  assert.equal((await commit(sales.idToken, [{ op: "update", collection: "shops", id: "shop1", data: { lastSASerial: 1 } }])).status, 200);

  const jv = { shopId: "shop1", voucherType: "journal", voucherNo: "JV-0001", totalAmount: 10, status: "active", lines: [], createdBy: sales.uid };
  assert.equal((await commit(sales.idToken, [set("accountVouchers", "rjv1", jv)])).status, 403, "journal needs accountVouchers");
  assert.equal((await perms({ accountVouchers: true })).status, 200);
  assert.equal((await commit(sales.idToken, [set("accountVouchers", "rjv1", jv)])).status, 200);
  assert.equal((await commit(owner.idToken, [set("accountVouchers", "rjv2", { ...jv, voucherNo: "JV-0002", createdBy: owner.uid })])).status, 200);
  assert.equal((await commit(sales.idToken, [upd("accountVouchers", "rjv2", { status: "cancelled" })])).status, 403, "staff cancel only their own vouchers");
  assert.equal((await commit(sales.idToken, [upd("accountVouchers", "rjv1", { status: "cancelled" })])).status, 200);
  assert.equal((await commit(sales.idToken, [{ op: "update", collection: "shops", id: "shop1", data: { lastJVSerial: 1, lastCVSerial: 1 } }])).status, 200);

  const log = { shopId: "shop1", action: "cancel", collection: "salesReturns", byUid: sales.uid };
  assert.equal((await commit(sales.idToken, [set("auditLogs", "ra1", { ...log, byUid: owner.uid })])).status, 403, "cannot log as someone else");
  assert.equal((await commit(sales.idToken, [set("auditLogs", "ra1", log)])).status, 200);
  assert.equal((await commit(sales.idToken, [upd("auditLogs", "ra1", { note: "x" })])).status, 403);
  assert.equal((await commit(owner.idToken, [{ op: "delete", collection: "auditLogs", id: "ra1" }])).status, 403, "audit entries are permanent");
  assert.equal((await api("/v1/db/get", { collection: "auditLogs", id: "ra1" }, sales.idToken)).status, 403, "audit is closed without the tick");
  assert.equal((await commit(owner.idToken, [set("users", sales.uid, { permissions: { viewAuditLog: true } }, true)])).status, 200);
  assert.equal((await api("/v1/db/get", { collection: "auditLogs", id: "ra1" }, sales.idToken)).status, 200);
  assert.equal((await api("/v1/db/get", { collection: "auditLogs", id: "ra1" }, owner.idToken)).status, 200);
  assert.equal((await perms({})).status, 200);

  const ml = { shopId: "shop1", kind: "units", records: [{ id: 1, symbol: "Pcs" }], updatedAt: "2026-01-01T00:00:00Z" };
  assert.equal((await commit(sales.idToken, [set("masterLists", "shop1_units", ml)])).status, 403, "lists need manageProducts");
  assert.equal((await commit(owner.idToken, [set("masterLists", "shop1_units", ml)])).status, 200);
  assert.equal((await perms({ manageProducts: true })).status, 200);
  assert.equal((await commit(sales.idToken, [upd("masterLists", "shop1_units", { updatedAt: "2026-01-02T00:00:00Z" })])).status, 200);
});

test("rules: a salesman bills the delivered goods of their own order only", async () => {
  assert.equal((await commit(owner.idToken, [set("users", sales.uid, { permissions: { managePurchase: false, setStatus: false, markDelivery: false } }, true)])).status, 200);
  assert.equal((await commit(sales.idToken, [set("orders", "ro-own", { shopId: "shop1", createdBy: sales.uid, items: [] })])).status, 200);
  assert.equal((await commit(owner.idToken, [set("orders", "ro-other", { shopId: "shop1", createdBy: owner.uid, items: [] })])).status, 200);
  const pi = { shopId: "shop1", invoiceNo: "PI-0900", status: "confirmed", source: "salesmanOrder", createdBy: sales.uid };
  assert.equal((await commit(sales.idToken, [set("purchaseInvoices", "rpo1", { ...pi, sourceOrderId: "ro-other" })])).status, 403, "someone else's order");
  assert.equal((await commit(sales.idToken, [set("purchaseInvoices", "rpo1", { ...pi, sourceOrderId: "missing" })])).status, 403, "unknown order");
  assert.equal((await commit(sales.idToken, [set("purchaseInvoices", "rpo1", { ...pi, sourceOrderId: "ro-own" })])).status, 200);
});

test("rules: security cheques need the permission to read/write, and only the owner closes them out", async () => {
  const perms = (p) => commit(owner.idToken, [set("users", sales.uid, { permissions: { manageSecurityCheques: false, ...p } }, true)]);
  const upd = (collection, id, data) => ({ op: "update", collection, id, data });
  const sc = { shopId: "shop1", partyType: "vendor", direction: "give", party: "Gulf Auto Parts", chequeNo: "771208", bank: "ADCB", amount: 10000, status: "held", handoverDate: "2026-01-01", lastTxn: "2026-01-01" };

  assert.equal((await perms({})).status, 200);
  assert.equal((await commit(sales.idToken, [set("securityCheques", "sc1", sc)])).status, 403, "create needs manageSecurityCheques");
  assert.equal((await api("/v1/db/get", { collection: "securityCheques", id: "sc1" }, sales.idToken)).status, 403, "unknown doc, but also unauthorised to read");

  assert.equal((await perms({ manageSecurityCheques: true })).status, 200);
  assert.equal((await commit(sales.idToken, [set("securityCheques", "sc1", sc)])).status, 200);
  assert.equal((await api("/v1/db/get", { collection: "securityCheques", id: "sc1" }, sales.idToken)).status, 200);
  assert.equal((await api("/v1/db/get", { collection: "securityCheques", id: "sc1" }, outsider.idToken)).status, 403, "another shop cannot read it");

  assert.equal((await commit(sales.idToken, [upd("securityCheques", "sc1", { closureRequested: true })])).status, 200, "staff may request closure");
  assert.equal((await commit(sales.idToken, [upd("securityCheques", "sc1", { closureApproved: true })])).status, 403, "staff cannot approve closure");
  assert.equal((await commit(sales.idToken, [upd("securityCheques", "sc1", { status: "returned" })])).status, 403, "staff cannot mark it returned");
  assert.equal((await commit(owner.idToken, [upd("securityCheques", "sc1", { closureApproved: true, closureApprovedBy: owner.uid })])).status, 200);
  assert.equal((await commit(owner.idToken, [upd("securityCheques", "sc1", { status: "returned", returnedBy: owner.uid })])).status, 200);

  assert.equal((await perms({})).status, 200);
  assert.equal((await commit(sales.idToken, [{ op: "delete", collection: "securityCheques", id: "sc1" }])).status, 403, "only the owner deletes");
  assert.equal((await commit(owner.idToken, [{ op: "delete", collection: "securityCheques", id: "sc1" }])).status, 200);
});

test("rules: manageSecurityCheques lets staff read purchase/sales invoices (for the invoice-link picker) but not write them", async () => {
  assert.equal((await commit(owner.idToken, [
    set("purchaseInvoices", "scpi1", { shopId: "shop1", invoiceNo: "PI-SC1", status: "confirmed", balanceDue: 50, createdBy: owner.uid }),
    set("salesInvoices", "scsi1", { shopId: "shop1", invoiceNo: "SI-SC1", status: "confirmed", balanceDue: 40, createdBy: owner.uid }),
  ])).status, 200);

  assert.equal((await commit(owner.idToken, [set("users", sales.uid, { permissions: { manageSecurityCheques: true, managePurchase: false, manageSales: false } }, true)])).status, 200);

  assert.equal((await api("/v1/db/get", { collection: "purchaseInvoices", id: "scpi1" }, sales.idToken)).status, 200, "manageSecurityCheques alone can read purchase invoices");
  assert.equal((await api("/v1/db/get", { collection: "salesInvoices", id: "scsi1" }, sales.idToken)).status, 200, "manageSecurityCheques alone can read sales invoices");
  // invoiceNo isn't one of the payment-only fields every shop member may already patch (amountPaid/balanceDue/status),
  // so this isolates the view-permission change from that separate, pre-existing write path.
  assert.equal((await commit(sales.idToken, [{ op: "update", collection: "purchaseInvoices", id: "scpi1", data: { invoiceNo: "changed" } }])).status, 403, "read access does not grant general write");
  assert.equal((await commit(sales.idToken, [{ op: "update", collection: "salesInvoices", id: "scsi1", data: { invoiceNo: "changed" } }])).status, 403, "read access does not grant general write");

  assert.equal((await commit(owner.idToken, [set("users", sales.uid, { permissions: { manageSecurityCheques: false } }, true)])).status, 200);
  assert.equal((await api("/v1/db/get", { collection: "purchaseInvoices", id: "scpi1" }, sales.idToken)).status, 403, "without any of the view permissions, read is denied again");
});

test("trial: one demo per device fingerprint; resolve does not reset", async () => {
  const fp = "a".repeat(64);
  const id = "11111111-1111-4111-8111-111111111111";

  const first = await api("/v1/trial/resolve", { deviceId: id, deviceFingerprint: fp, trialDays: 7 });
  assert.equal(first.ok, true);
  assert.equal(first.reused, false);
  assert.equal(first.status, "TRIAL_ACTIVE");
  assert.equal(first.trialDays, 7);

  const lookup = await api("/v1/trial/lookup", { deviceFingerprint: fp });
  assert.equal(lookup.ok, true);
  assert.equal(lookup.found, true);
  assert.equal(lookup.trialEndsAt, first.trialEndsAt);

  const second = await api("/v1/trial/resolve", { deviceId: id, deviceFingerprint: fp, trialDays: 15 });
  assert.equal(second.ok, true);
  assert.equal(second.reused, true);
  assert.equal(second.trialEndsAt, first.trialEndsAt, "second resolve must not extend trial");

  assert.equal((await api("/v1/trial/resolve", { deviceId: "other-id", deviceFingerprint: fp })).reason, "DEVICE_MISMATCH");
});
