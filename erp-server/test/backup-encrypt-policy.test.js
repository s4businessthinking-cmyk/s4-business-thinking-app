import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
  BACKUP_ENCRYPT,
  isKeyInsideBackupDir,
  validateBackupEncryptKey,
} from "../src/backupEncryptPolicy.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const assertScript = path.join(root, "scripts", "assert-backup-encrypt-key.js");

describe("backupEncryptPolicy (PH03 / DR-03)", () => {
  it("exports the openssl parameters used by backup.sh / restore.sh", () => {
    assert.equal(BACKUP_ENCRYPT.cipher, "aes-256-cbc");
    assert.equal(BACKUP_ENCRYPT.pbkdf2, true);
    assert.equal(BACKUP_ENCRYPT.iter, 200_000);
    assert.equal(BACKUP_ENCRYPT.minKeyBytes, 16);
  });

  it("rejects a key that lives inside the backup directory", () => {
    const backup = path.join(os.tmpdir(), "s4-backups-policy");
    const inside = path.join(backup, "backup.key");
    assert.equal(isKeyInsideBackupDir(inside, backup), true);
    assert.equal(
      validateBackupEncryptKey({
        keyPath: inside,
        backupDir: backup,
        exists: true,
        byteLength: 32,
      }).code,
      "KEY_INSIDE_BACKUP_DIR"
    );
  });

  it("allows a key outside the backup directory", () => {
    const backup = path.join(os.tmpdir(), "s4-backups-a");
    const key = path.join(os.tmpdir(), "s4-secrets", "backup.key");
    assert.equal(isKeyInsideBackupDir(key, backup), false);
    assert.deepEqual(
      validateBackupEncryptKey({
        keyPath: key,
        backupDir: backup,
        exists: true,
        byteLength: 32,
      }),
      { ok: true }
    );
  });

  it("rejects missing or short keys", () => {
    assert.equal(validateBackupEncryptKey({ keyPath: "", backupDir: "/b", exists: false, byteLength: 0 }).code, "KEY_MISSING");
    assert.equal(
      validateBackupEncryptKey({ keyPath: "/k", backupDir: "/b", exists: false, byteLength: 0 }).code,
      "KEY_NOT_FOUND"
    );
    assert.equal(
      validateBackupEncryptKey({ keyPath: "/k", backupDir: "/b", exists: true, byteLength: 8 }).code,
      "KEY_TOO_SHORT"
    );
  });
});

describe("assert-backup-encrypt-key.js CLI", () => {
  it("fails when the key is under the backup dir", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "s4-enc-cli-"));
    const backupDir = path.join(dir, "backups");
    fs.mkdirSync(backupDir);
    const keyPath = path.join(backupDir, "backup.key");
    fs.writeFileSync(keyPath, "0123456789abcdef0123456789abcdef");
    const res = spawnSync(process.execPath, [assertScript, keyPath, backupDir], { encoding: "utf8" });
    assert.notEqual(res.status, 0);
    assert.match(String(res.stderr || ""), /must not live inside/i);
  });

  it("passes for a key outside the backup dir", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "s4-enc-cli-"));
    const backupDir = path.join(dir, "backups");
    const secretDir = path.join(dir, "secrets");
    fs.mkdirSync(backupDir);
    fs.mkdirSync(secretDir);
    const keyPath = path.join(secretDir, "backup.key");
    fs.writeFileSync(keyPath, "0123456789abcdef0123456789abcdef");
    const res = spawnSync(process.execPath, [assertScript, keyPath, backupDir], { encoding: "utf8" });
    assert.equal(res.status, 0, res.stderr);
  });
});

function opensslAvailable() {
  const res = spawnSync("openssl", ["version"], { encoding: "utf8" });
  return res.status === 0;
}

describe("openssl AES-256-CBC PBKDF2 roundtrip (real crypto)", () => {
  it("encrypt then decrypt restores the gzip payload", { skip: !opensslAvailable() }, () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "s4-enc-rt-"));
    const keyPath = path.join(dir, "backup.key");
    const plain = path.join(dir, "dump.sql.gz");
    const enc = path.join(dir, "dump.sql.gz.enc");
    const dec = path.join(dir, "dump.sql.gz.out");
    // Fake gzip payload that still exercises the cipher (schema check is separate).
    const body = Buffer.from("CREATE TABLE `documents` (id INT);\n-- s4erp fixture\n");
    fs.writeFileSync(keyPath, "s4-test-backup-key-32b-minimum!!");
    fs.writeFileSync(plain, body);

    const encRes = spawnSync(
      "openssl",
      [
        "enc",
        `-${BACKUP_ENCRYPT.cipher}`,
        "-pbkdf2",
        "-iter",
        String(BACKUP_ENCRYPT.iter),
        "-salt",
        "-in",
        plain,
        "-out",
        enc,
        "-pass",
        `file:${keyPath}`,
      ],
      { encoding: "utf8" }
    );
    assert.equal(encRes.status, 0, encRes.stderr);

    const decRes = spawnSync(
      "openssl",
      [
        "enc",
        "-d",
        `-${BACKUP_ENCRYPT.cipher}`,
        "-pbkdf2",
        "-iter",
        String(BACKUP_ENCRYPT.iter),
        "-in",
        enc,
        "-out",
        dec,
        "-pass",
        `file:${keyPath}`,
      ],
      { encoding: "utf8" }
    );
    assert.equal(decRes.status, 0, decRes.stderr);
    assert.deepEqual(fs.readFileSync(dec), body);
  });
});
