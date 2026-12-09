import test from "node:test";
import assert from "node:assert/strict";
import {
  classifyShopForEnforce,
  buildLicenseEnforceDryRun,
  entitlementOf,
  nextLicenseAdminStatus,
} from "../src/licensePolicy.js";

const graceMs = 7 * 24 * 60 * 60 * 1000;
const now = Date.parse("2026-12-06T12:00:00.000Z");

test("classifyShopForEnforce: no ledger stays allowed", () => {
  const r = classifyShopForEnforce([], { graceMs, now });
  assert.equal(r.category, "no_ledger");
  assert.equal(r.wouldDeny, false);
});

test("classifyShopForEnforce: expired active row would deny", () => {
  const r = classifyShopForEnforce(
    [
      {
        licenseId: "lic-1",
        shopId: "shop1",
        deviceId: "d1",
        status: "active",
        expiresAt: "2020-01-01T00:00:00.000Z",
      },
    ],
    { graceMs, now }
  );
  assert.equal(r.category, "would_deny");
  assert.equal(r.wouldDeny, true);
  assert.equal(r.reason, "expired");
});

test("classifyShopForEnforce: live entitlement", () => {
  const r = classifyShopForEnforce(
    [
      {
        licenseId: "lic-2",
        shopId: "shop1",
        deviceId: "d1",
        status: "active",
        expiresAt: "2030-01-01T00:00:00.000Z",
      },
    ],
    { graceMs, now }
  );
  assert.equal(r.category, "entitled");
  assert.equal(r.wouldDeny, false);
});

test("entitlementOf: revoked id wins", () => {
  const e = entitlementOf(
    { licenseId: "bad", status: "active", expiresAt: "2030-01-01T00:00:00.000Z" },
    { revokedIds: new Set(["bad"]), graceMs, now }
  );
  assert.equal(e.state, "revoked");
});

test("buildLicenseEnforceDryRun aggregates shops", () => {
  const report = buildLicenseEnforceDryRun({
    shops: [
      { id: "a", data: { companyName: "A" } },
      { id: "b", data: { companyName: "B" } },
      { id: "c", data: { companyName: "C" } },
    ],
    activationsByShopId: new Map([
      [
        "a",
        [{ licenseId: "l1", shopId: "a", deviceId: "d", status: "active", expiresAt: "2030-01-01T00:00:00.000Z" }],
      ],
      [
        "b",
        [{ licenseId: "l2", shopId: "b", deviceId: "d", status: "active", expiresAt: "2020-01-01T00:00:00.000Z" }],
      ],
    ]),
    opts: { graceMs, now },
  });
  assert.equal(report.summary.entitled, 1);
  assert.equal(report.summary.would_deny, 1);
  assert.equal(report.summary.no_ledger, 1);
  assert.equal(report.enforceWouldDenyCount, 1);
});

test("entitlementOf: operator suspend overrides active row; revoke beats suspend", () => {
  const row = { licenseId: "L1", status: "active", expiresAt: "2030-01-01T00:00:00.000Z" };
  assert.equal(entitlementOf(row, { licenseStatuses: new Map([["L1", "suspended"]]), graceMs, now }).state, "suspended");
  assert.equal(entitlementOf(row, { licenseStatuses: new Map([["L1", "revoked"]]), graceMs, now }).state, "revoked");
  assert.equal(entitlementOf(row, { licenseStatuses: new Map([["L2", "suspended"]]), graceMs, now }).state, "active");
  const suspendedExpired = { licenseId: "L1", status: "active", expiresAt: "2026-01-01T00:00:00.000Z" };
  assert.equal(
    classifyShopForEnforce([suspendedExpired], { licenseStatuses: new Map([["L1", "suspended"]]), graceMs, now }).reason,
    "suspended"
  );
});

test("nextLicenseAdminStatus: allowed operator transitions", () => {
  assert.equal(nextLicenseAdminStatus(null, "suspend"), "suspended");
  assert.equal(nextLicenseAdminStatus("active", "revoke"), "revoked");
  assert.equal(nextLicenseAdminStatus("suspended", "reactivate"), "active");
  assert.equal(nextLicenseAdminStatus("suspended", "revoke"), "revoked");
  assert.equal(nextLicenseAdminStatus("active", "reactivate"), null);
  assert.equal(nextLicenseAdminStatus("suspended", "suspend"), null);
  assert.equal(nextLicenseAdminStatus("revoked", "reactivate"), null);
  assert.equal(nextLicenseAdminStatus("revoked", "suspend"), null);
  assert.equal(nextLicenseAdminStatus("active", "delete"), null);
});
