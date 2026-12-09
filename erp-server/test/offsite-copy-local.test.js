import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const script = path.join(root, "scripts", "offsite-copy-local.js");

describe("offsite-copy-local.js (OPS-01 local stand-in)", () => {
  it("copies the archive into S4_BACKUP_OFFSITE_DIR", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "s4-offsite-"));
    const src = path.join(dir, "s4erp-20261208-0300.sql.gz");
    const destDir = path.join(dir, "offsite");
    fs.writeFileSync(src, "gzip-fixture");
    const res = spawnSync(process.execPath, [script, src], {
      encoding: "utf8",
      env: { ...process.env, S4_BACKUP_OFFSITE_DIR: destDir },
    });
    assert.equal(res.status, 0, res.stderr);
    const dest = path.join(destDir, path.basename(src));
    assert.equal(fs.existsSync(dest), true);
    assert.equal(fs.readFileSync(dest, "utf8"), "gzip-fixture");
    assert.match(String(res.stdout || ""), /offsite-local ok/i);
  });

  it("fails closed without dest dir or missing source", () => {
    const missingSrc = spawnSync(process.execPath, [script, path.join(os.tmpdir(), "no-such-archive.gz")], {
      encoding: "utf8",
      env: { ...process.env, S4_BACKUP_OFFSITE_DIR: path.join(os.tmpdir(), "x") },
    });
    assert.notEqual(missingSrc.status, 0);

    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "s4-offsite-"));
    const src = path.join(dir, "a.sql.gz");
    fs.writeFileSync(src, "x");
    const noDest = spawnSync(process.execPath, [script, src], {
      encoding: "utf8",
      env: { ...process.env, S4_BACKUP_OFFSITE_DIR: "" },
    });
    assert.notEqual(noDest.status, 0);
    assert.match(String(noDest.stderr || ""), /S4_BACKUP_OFFSITE_DIR/);
  });
});
