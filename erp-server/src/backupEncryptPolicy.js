/**
 * DR-03 / PH03 — server backup-at-rest encrypt policy (openssl AES-256-CBC + PBKDF2).
 * Pure helpers so shell wrappers and unit tests share one rule set.
 */
import path from "node:path";

/** Must match backup.sh / restore.sh openssl flags. */
export const BACKUP_ENCRYPT = Object.freeze({
  cipher: "aes-256-cbc",
  pbkdf2: true,
  iter: 200_000,
  minKeyBytes: 16,
});

/**
 * True when keyFile resolves inside backupDir (including the backupDir path itself).
 * Keys must live outside the backup tree so a stolen dump folder does not include the key.
 */
export function isKeyInsideBackupDir(keyFile, backupDir) {
  const keyAbs = path.resolve(String(keyFile || ""));
  const backupAbs = path.resolve(String(backupDir || ""));
  if (!keyFile || !backupDir) return false;
  const rel = path.relative(backupAbs, keyAbs);
  return rel === "" || (!rel.startsWith("..") && !path.isAbsolute(rel));
}

/**
 * @param {{ keyPath: string, backupDir: string, exists: boolean, byteLength: number }} input
 * @returns {{ ok: true } | { ok: false, code: string, message: string }}
 */
export function validateBackupEncryptKey({ keyPath, backupDir, exists, byteLength }) {
  const key = String(keyPath || "").trim();
  if (!key) {
    return { ok: false, code: "KEY_MISSING", message: "S4_BACKUP_ENCRYPT_KEY_FILE is not set" };
  }
  if (!exists) {
    return { ok: false, code: "KEY_NOT_FOUND", message: `encryption key file not found: ${key}` };
  }
  const n = Number(byteLength);
  if (!Number.isFinite(n) || n < BACKUP_ENCRYPT.minKeyBytes) {
    return {
      ok: false,
      code: "KEY_TOO_SHORT",
      message: `encryption key file too short (need >= ${BACKUP_ENCRYPT.minKeyBytes} bytes)`,
    };
  }
  const backup = String(backupDir || "").trim();
  if (backup && isKeyInsideBackupDir(key, backup)) {
    return {
      ok: false,
      code: "KEY_INSIDE_BACKUP_DIR",
      message: `S4_BACKUP_ENCRYPT_KEY_FILE must not live inside the backup directory (${path.resolve(backup)})`,
    };
  }
  return { ok: true };
}
