# Disaster recovery runbook (server MySQL)

## Distinction

| Kind | What | Who |
|---|---|---|
| Client shop backup | `.s4backup` gzip JSON via app | Shop owner (restore); manageBackup may export |
| Server DB backup | `mysqldump` `.sql.gz` via `backup.sh` | Ops on VPS |

Do not confuse the two.

## Targets (must be validated — not marketing claims)

| Metric | Target | Validated? |
|---|---|---|
| RPO | <= 24h with daily cron | **Partial → Yes (ops path)** — VPS cron + Windows pull to second machine proven 8-Dec-2026 (`s4erp-20261208-0300.sql.gz`); cloud S3 still optional |
| RTO | <= 2h for full MySQL restore on same host | **Partial** — local disposable Docker drill re-passed 8-Dec-2026 (not VPS staging host) |

## Local disposable restore drill

```bash
cd erp-server
npm run drill:restore          # up → seed → dump → wipe → restore → verify → down -v
npm run drill:restore:keep     # leave MySQL on 127.0.0.1:3307 for follow-up checks
```

Evidence lands in `erp-server/drill-backups/DRILL_REPORT-*.json` (gitignored).  
This proves the dump/restore path; it does **not** replace a VPS staging drill with production-sized data.

## Daily backup (ops)

1. VPS cron dumps MySQL to `/www/backup/s4erp/s4erp-*.sql.gz` (currently `0 3 * * * /www/s4erp/backup.sh`).
2. Same-host second copy: `10 3 * * * /usr/local/bin/s4-offsite-local.sh` → `/www/backup/s4erp-offsite/` + `LAST_SUCCESS`.
3. **Remote off-site (different machine):** Windows task `S4 ERP Backup Pull` runs `S4-SERVER-BACKUP\pull-backup.ps1` daily (14:00). It pulls via the forced-command backup SSH key into `S4-SERVER-BACKUP\backups\` and mirrors to `%USERPROFILE%\S4-ERP-Backups` (Google Drive Desktop can sync that folder).
4. Optional encrypt / cloud uploader: `offsite-upload.example.sh` + `S4_BACKUP_OFFSITE_CMD` when S3/rclone credentials exist (rclone binary is on VPS; no remote configured yet).
5. Alert if `LAST_SUCCESS` age > 36h or pull-backup.log shows ERROR.

## Restore procedure (staging first)

1. Copy archive to staging host.
2. Confirm gzip (or decrypt then gzip).
3. Run `restore.sh /path/to/archive` — **aborts** if safety dump fails.
4. Verify `/health`, document counts, sample shop isolation, sample invoice totals, stock quantities.
5. Only then consider production with explicit approval.

## Rollback after a bad restore

The safety dump taken at step 1 of `restore.sh` is the undo path: restore that newer dump the same way.

## Key recovery / rotation

- Encryption key lives only in `S4_BACKUP_ENCRYPT_KEY_FILE` (AES-256-CBC + PBKDF2 200k; see `backupEncryptPolicy.js`).
- **Never** place the key file under `S4_BACKUP_DIR` — `assert-backup-encrypt-key.js` refuses that layout.
- Enable with `S4_BACKUP_ENCRYPT=1` and a key path such as `/etc/s4erp/backup.key` (chmod 600, root-only).
- `backup.sh` decrypt-verifies the new `.enc` before shredding the plaintext `.sql.gz`.
- Rotate: generate new key, re-encrypt retained archives offline, update env, keep old key until all retained archives re-encrypted.
- Losing the key makes encrypted archives unrecoverable — store key in a separate secrets vault.
