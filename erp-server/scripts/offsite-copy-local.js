#!/usr/bin/env node
/**
 * Local stand-in for S4_BACKUP_OFFSITE_CMD when cloud credentials are not available.
 * Copies the archive to a second directory (simulates off-site retention path).
 *
 * Install on VPS only after replacing with real rsync/S3/rclone script.
 * Usage as offsite cmd:
 *   S4_BACKUP_OFFSITE_CMD="node /path/to/offsite-copy-local.js"
 *   S4_BACKUP_OFFSITE_DIR=/secure/offsite/s4erp
 */
import fs from "node:fs";
import path from "node:path";

const src = process.argv[2];
const destDir = process.env.S4_BACKUP_OFFSITE_DIR || "";

if (!src || !fs.existsSync(src)) {
  console.error("usage: offsite-copy-local.js /path/to/archive.sql.gz");
  process.exit(1);
}
if (!destDir) {
  console.error("set S4_BACKUP_OFFSITE_DIR to the destination directory");
  process.exit(1);
}

fs.mkdirSync(destDir, { recursive: true });
const dest = path.join(destDir, path.basename(src));
fs.copyFileSync(src, dest);
try {
  fs.chmodSync(dest, 0o600);
} catch {
  /* windows may ignore */
}
console.log(`offsite-local ok: ${dest}`);
