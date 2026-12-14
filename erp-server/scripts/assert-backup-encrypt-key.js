#!/usr/bin/env node
/**
 * Fail-closed check before openssl encrypt/decrypt of server backups.
 * Usage: node scripts/assert-backup-encrypt-key.js <keyFile> <backupDir>
 */
import fs from "node:fs";
import { validateBackupEncryptKey } from "../src/backupEncryptPolicy.js";

const keyPath = process.argv[2] || "";
const backupDir = process.argv[3] || "";

let exists = false;
let byteLength = 0;
try {
  const st = fs.statSync(keyPath);
  exists = st.isFile();
  byteLength = st.size;
} catch {
  exists = false;
}

const result = validateBackupEncryptKey({ keyPath, backupDir, exists, byteLength });
if (!result.ok) {
  console.error(result.message);
  process.exit(1);
}
process.exit(0);
