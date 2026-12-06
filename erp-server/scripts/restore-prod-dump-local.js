#!/usr/bin/env node
/**
 * Restore a VPS mysqldump into local disposable drill MySQL and verify counts.
 * Does not touch production.
 *
 * Usage:
 *   node scripts/restore-prod-dump-local.js path/to/s4erp-YYYYMMDD.sql.gz
 */
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";
import mysql from "mysql2/promise";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const COMPOSE = path.join(ROOT, "docker-compose.drill.yml");
const CONTAINER = "s4erp-mysql-drill";
const dumpPath = process.argv[2];
const expectDocs = Number(process.env.EXPECT_DOCS || 33415);
const expectAcc = Number(process.env.EXPECT_ACCOUNTS || 9);

if (!dumpPath || !fs.existsSync(dumpPath)) {
  console.error("usage: node scripts/restore-prod-dump-local.js <dump.sql.gz>");
  process.exit(1);
}

function run(cmd, args, opts = {}) {
  const r = spawnSync(cmd, args, { cwd: ROOT, encoding: "utf8", ...opts });
  if (r.status !== 0) throw new Error((r.stderr || r.stdout || `${cmd} failed`).trim());
  return r;
}

async function waitHealthy() {
  for (let i = 0; i < 60; i += 1) {
    const r = spawnSync("docker", ["inspect", "-f", "{{.State.Health.Status}}", CONTAINER], {
      encoding: "utf8",
    });
    if ((r.stdout || "").trim() === "healthy") return;
    await new Promise((r) => setTimeout(r, 1500));
  }
  throw new Error("drill mysql not healthy");
}

async function main() {
  console.log("local prod-dump restore drill");
  run("docker", ["compose", "-f", COMPOSE, "up", "-d"]);
  await waitHealthy();

  // Recreate empty schema DB
  run("docker", [
    "exec",
    CONTAINER,
    "mysql",
    "-uroot",
    "-pdrill-root-only",
    "-e",
    "DROP DATABASE IF EXISTS s4erp_drill; CREATE DATABASE s4erp_drill CHARACTER SET utf8mb4 COLLATE utf8mb4_bin; GRANT ALL ON s4erp_drill.* TO 's4erp'@'%'; FLUSH PRIVILEGES;",
  ]);

  const sql = zlib.gunzipSync(fs.readFileSync(dumpPath));
  if (!sql.includes(Buffer.from("CREATE TABLE `documents`"))) {
    throw new Error("dump missing documents table");
  }
  console.log(`importing ${dumpPath} (${sql.length} sql bytes)...`);
  const imp = spawnSync(
    "docker",
    ["exec", "-i", CONTAINER, "mysql", "-uroot", "-pdrill-root-only", "s4erp_drill"],
    { input: sql, maxBuffer: 512 * 1024 * 1024 }
  );
  if (imp.status !== 0) {
    throw new Error((imp.stderr || Buffer.from("import failed")).toString("utf8"));
  }

  const pool = await mysql.createPool({
    host: "127.0.0.1",
    port: 3307,
    user: "s4erp",
    password: "drill-pass-only",
    database: "s4erp_drill",
  });
  const q = async (sqlText) => {
    const [rows] = await pool.query(sqlText);
    return Number(rows[0].c);
  };
  const documents = await q("SELECT COUNT(*) AS c FROM documents");
  const accounts = await q("SELECT COUNT(*) AS c FROM accounts");
  let shops = 0;
  try {
    shops = await q("SELECT COUNT(DISTINCT shop_id) AS c FROM documents WHERE shop_id IS NOT NULL");
  } catch {
    shops = -1;
  }
  await pool.end();

  const ok = documents === expectDocs && accounts === expectAcc;
  const report = {
    ok,
    documents,
    accounts,
    shops,
    expectDocs,
    expectAcc,
    dumpPath: path.resolve(dumpPath),
    productionUntouched: true,
  };
  console.log(JSON.stringify(report, null, 2));
  if (!ok) process.exitCode = 2;
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
