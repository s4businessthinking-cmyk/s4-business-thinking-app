#!/usr/bin/env node
/**
 * Disposable MySQL backup → restore drill (local Docker).
 * Does NOT touch production. Uses docker-compose.drill.yml on port 3307.
 *
 * Usage:
 *   node scripts/staging-restore-drill.js
 *   node scripts/staging-restore-drill.js --keep   # leave MySQL up after
 */
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import mysql from "mysql2/promise";
import { createMysqlDb } from "../src/db/mysql.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const COMPOSE = path.join(ROOT, "docker-compose.drill.yml");
const BACKUP_DIR = path.join(ROOT, "drill-backups");
const keep = process.argv.includes("--keep");
const CONTAINER = "s4erp-mysql-drill";

const DB = {
  host: "127.0.0.1",
  port: 3307,
  user: "s4erp",
  password: "drill-pass-only",
  database: "s4erp_drill",
};

function run(cmd, args, opts = {}) {
  const r = spawnSync(cmd, args, {
    cwd: ROOT,
    encoding: "utf8",
    shell: false,
    ...opts,
  });
  if (r.status !== 0) {
    const err = (r.stderr || r.stdout || "").trim() || `${cmd} failed`;
    throw new Error(err);
  }
  return r;
}

function dockerCompose(...args) {
  return run("docker", ["compose", "-f", COMPOSE, ...args]);
}

async function waitHealthy(timeoutMs = 90000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    const r = spawnSync("docker", ["inspect", "-f", "{{.State.Health.Status}}", CONTAINER], {
      encoding: "utf8",
    });
    if ((r.stdout || "").trim() === "healthy") return;
    await new Promise((r) => setTimeout(r, 1500));
  }
  throw new Error("MySQL drill container did not become healthy in time");
}

async function seed(db) {
  const now = new Date().toISOString();
  await db.tx(async (w) => {
    await w.putDocs([
      {
        collection: "shops",
        id: "drill-shop-1",
        shopId: null,
        data: { ownerUid: "uid-drill", companyName: "Drill Shop", shopId: "drill-shop-1" },
        version: 1,
        createdAt: now,
        updatedAt: now,
      },
      {
        collection: "users",
        id: "uid-drill",
        shopId: "drill-shop-1",
        data: { shopId: "drill-shop-1", role: "owner", personName: "Drill Owner" },
        version: 1,
        createdAt: now,
        updatedAt: now,
      },
      {
        collection: "salesInvoices",
        id: "si-drill-1",
        shopId: "drill-shop-1",
        data: {
          shopId: "drill-shop-1",
          invoiceNumber: "SI-DRILL-1",
          status: "confirmed",
          grandTotal: 1500,
          balanceDue: 500,
        },
        version: 1,
        createdAt: now,
        updatedAt: now,
      },
      {
        collection: "products",
        id: "p-drill-1",
        shopId: "drill-shop-1",
        data: { shopId: "drill-shop-1", name: "Drill Item", stockOnHand: 7 },
        version: 1,
        createdAt: now,
        updatedAt: now,
      },
    ]);
  });
  await db.upsertLicenseActivation({
    id: "act-drill-1",
    licenseId: "lic-drill-1",
    shopId: "drill-shop-1",
    uid: "uid-drill",
    deviceId: "dev-drill",
    deviceFingerprint: "fp-drill",
    plan: "YEARLY",
    maxDevices: 2,
    maxUsers: 5,
    maxBranches: 2,
    status: "active",
    expiresAt: "2030-01-01T00:00:00.000Z",
    activatedAt: now,
    deactivatedAt: null,
    lastSeenAt: now,
    payloadFingerprint: "pf-drill",
    meta: { drill: true },
  });
}

async function counts(pool) {
  const q = async (sql) => {
    const [rows] = await pool.query(sql);
    return Number(rows[0].c);
  };
  return {
    documents: await q("SELECT COUNT(*) AS c FROM documents"),
    accounts: await q("SELECT COUNT(*) AS c FROM accounts"),
    license_activations: await q("SELECT COUNT(*) AS c FROM license_activations"),
    shops: await q("SELECT COUNT(*) AS c FROM documents WHERE collection = 'shops'"),
    salesInvoices: await q("SELECT COUNT(*) AS c FROM documents WHERE collection = 'salesInvoices'"),
  };
}

async function sampleInvoice(pool) {
  const [rows] = await pool.query(
    "SELECT data FROM documents WHERE collection = 'salesInvoices' AND id = 'si-drill-1' LIMIT 1"
  );
  if (!rows.length) return null;
  return JSON.parse(rows[0].data);
}

async function main() {
  const zlib = await import("node:zlib");
  const report = {
    ok: false,
    startedAt: new Date().toISOString(),
    steps: [],
  };
  const step = (name, detail) => {
    report.steps.push({ name, ...detail, at: new Date().toISOString() });
    console.log(`[drill] ${name}`, detail?.message || "");
  };

  console.log("S4 staging restore drill (disposable Docker MySQL on :3307)");
  dockerCompose("up", "-d");
  step("compose_up", { message: "mysql-drill started" });
  await waitHealthy();
  step("healthy", { message: "container healthy" });

  let db = await createMysqlDb(DB);
  await seed(db);
  step("seed", { message: "shops/users/invoice/product/license seeded" });

  const pool = await mysql.createPool({ ...DB, waitForConnections: true, connectionLimit: 4 });
  const before = await counts(pool);
  const invoiceBefore = await sampleInvoice(pool);
  step("baseline", { counts: before, invoiceGrandTotal: invoiceBefore?.grandTotal });

  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const archive = path.join(BACKUP_DIR, `s4erp-drill-${stamp}.sql.gz`);
  fs.mkdirSync(BACKUP_DIR, { recursive: true });
  {
    const r = spawnSync(
      "docker",
      [
        "exec",
        CONTAINER,
        "mysqldump",
        "-us4erp",
        "-pdrill-pass-only",
        "--single-transaction",
        "--routines",
        "--triggers",
        "--hex-blob",
        "--default-character-set=utf8mb4",
        "s4erp_drill",
      ],
      { encoding: "buffer", maxBuffer: 64 * 1024 * 1024 }
    );
    if (r.status !== 0) throw new Error((r.stderr || Buffer.from("mysqldump failed")).toString("utf8"));
    const sql = r.stdout;
    if (!sql.includes(Buffer.from("CREATE TABLE `documents`"))) {
      throw new Error("dump missing documents table");
    }
    fs.writeFileSync(archive, zlib.gzipSync(sql, { level: 9 }));
  }
  const bytes = fs.statSync(archive).size;
  step("backup", { message: archive, bytes });

  // Corrupt live data then restore
  await pool.query("DELETE FROM documents");
  await pool.query("DELETE FROM license_activations");
  const wiped = await counts(pool);
  if (wiped.documents !== 0) throw new Error("wipe failed");
  step("wipe", { message: "documents + license_activations cleared" });

  // Import dump (gunzip → mysql client stdin in container)
  const sqlBuf = zlib.gunzipSync(fs.readFileSync(archive));
  const imp = spawnSync(
    "docker",
    ["exec", "-i", CONTAINER, "mysql", "-us4erp", "-pdrill-pass-only", "s4erp_drill"],
    { input: sqlBuf, maxBuffer: 64 * 1024 * 1024 }
  );
  if (imp.status !== 0) {
    throw new Error((imp.stderr || Buffer.from("mysql import failed")).toString("utf8"));
  }
  step("restore", { message: "import completed" });

  const after = await counts(pool);
  const invoiceAfter = await sampleInvoice(pool);
  const match =
    after.documents === before.documents &&
    after.license_activations === before.license_activations &&
    after.salesInvoices === before.salesInvoices &&
    invoiceAfter?.grandTotal === invoiceBefore?.grandTotal &&
    invoiceAfter?.invoiceNumber === "SI-DRILL-1";

  if (!match) {
    throw new Error(`restore mismatch before=${JSON.stringify(before)} after=${JSON.stringify(after)}`);
  }
  step("verify", {
    message: "counts + sample invoice match",
    counts: after,
    invoiceGrandTotal: invoiceAfter?.grandTotal,
  });

  // Local "off-site" copy (second disk path simulation)
  const offsiteDir = path.join(BACKUP_DIR, "offsite-sim");
  fs.mkdirSync(offsiteDir, { recursive: true });
  const offsiteCopy = path.join(offsiteDir, path.basename(archive));
  fs.copyFileSync(archive, offsiteCopy);
  step("offsite_sim", { message: `copied to ${offsiteCopy}` });

  report.ok = true;
  report.before = before;
  report.after = after;
  report.archive = archive;
  report.offsiteCopy = offsiteCopy;
  report.rtoNote = "Measured wall clock for this local drill only — not production RTO.";
  report.finishedAt = new Date().toISOString();

  const reportPath = path.join(BACKUP_DIR, `DRILL_REPORT-${stamp}.json`);
  fs.writeFileSync(reportPath, `${JSON.stringify(report, null, 2)}\n`);
  console.log(JSON.stringify({ ok: true, reportPath, archive, before, after }, null, 2));

  await pool.end();
  await db.close();

  if (!keep) {
    dockerCompose("down", "-v");
    step("teardown", { message: "compose down -v" });
  } else {
    console.log("[drill] --keep: MySQL still on 127.0.0.1:3307 (s4erp/drill-pass-only / s4erp_drill)");
  }
}

main().catch(async (error) => {
  console.error("[drill] FAILED", error);
  try {
    if (!keep) dockerCompose("down", "-v");
  } catch {
    /* ignore */
  }
  process.exitCode = 1;
});
