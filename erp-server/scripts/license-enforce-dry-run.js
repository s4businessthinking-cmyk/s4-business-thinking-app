#!/usr/bin/env node
/**
 * Read-only report: shops that would be denied if S4_LICENSE_ENFORCE=1.
 * Does NOT enable enforcement. Uses the same DB config as the server (.env / env vars).
 *
 * Usage:
 *   node scripts/license-enforce-dry-run.js
 *   node scripts/license-enforce-dry-run.js --json
 */
import { config, assertConfig } from "../src/config.js";
import { openDb } from "../src/db/index.js";
import { buildLicenseEnforceDryRun, LICENSE_GRACE_MS_DEFAULT } from "../src/licensePolicy.js";

const asJson = process.argv.includes("--json");

async function main() {
  assertConfig(config);
  const db = await openDb(config);
  try {
    const revoked = new Set(
      String(config.revokedLicenseIds || "")
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean)
    );
    const graceMs = Number(config.licenseGraceMs || LICENSE_GRACE_MS_DEFAULT);
    const shops = await db.listDocs("shops");
    const activationsByShopId = new Map();
    for (const shop of shops) {
      const shopId = String(shop.id || "");
      if (!shopId) continue;
      activationsByShopId.set(shopId, await db.listActiveLicenseActivationsByShop(shopId));
    }
    const report = buildLicenseEnforceDryRun({
      shops,
      activationsByShopId,
      opts: { revokedIds: revoked, graceMs },
    });
    report.licenseEnforceCurrentlyOn = config.licenseEnforce === true;

    if (asJson) {
      process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
      return;
    }

    console.log("S4 license enforce dry-run (read-only)");
    console.log(`enforce flag now: ${report.licenseEnforceCurrentlyOn ? "ON" : "OFF"}`);
    console.log(`shops: entitled=${report.summary.entitled} would_deny=${report.summary.would_deny} no_ledger=${report.summary.no_ledger}`);
    console.log(report.note);
    for (const row of report.shops.filter((s) => s.wouldDeny)) {
      console.log(`  DENY  ${row.shopId}  ${row.companyName || ""}  reason=${row.reason}  license=${row.licenseId || "-"}`);
    }
    if (!report.enforceWouldDenyCount) {
      console.log("  (no shops would be denied)");
    }
  } finally {
    await db.close();
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
