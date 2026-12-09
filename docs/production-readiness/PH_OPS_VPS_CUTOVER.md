# PH-OPS VPS cutover — 8-Dec-2026

All three owner flips completed on production VPS (`104.223.14.202`).

## 1) Backup encrypt — **ON**

| Item | Value |
|---|---|
| Key | `/etc/s4erp/backup.key` (600, outside backup dir) |
| Script | `/www/s4erp/backup.sh` (default `S4_BACKUP_ENCRYPT=1`) |
| Assert | `/www/s4erp/assert-backup-encrypt-key.js` |
| Proof archive | `/www/backup/s4erp/s4erp-20261208-2004.sql.gz.enc` |
| Serve path | `/www/s4erp/serve-backup.sh` decrypts on `get` so Windows pull still receives plaintext `.sql.gz` |
| Restore | `/www/s4erp/restore.sh` accepts `.sql.gz` and `.sql.gz.enc` |

Windows pull smoke (same day): `name=s4erp-20261208-2004.sql.gz`, gzip magic OK (~9.4MB).

## 2) `S4_LICENSE_ENFORCE=1` — **already ON**

| Item | Value |
|---|---|
| `.env` | `S4_LICENSE_ENFORCE=1` |
| Container `s4erp` | env `S4_LICENSE_ENFORCE=1` |
| Health | `{"ok":true,"live":true}` after cutover checks |

No change required; confirmed live.

## 3) S3 / rclone cloud upload — **already ON + .enc**

| Item | Value |
|---|---|
| Cron | `10 3 * * * /usr/local/bin/s4-offsite-upload.sh` |
| Local second path | `/www/backup/s4erp-offsite/` |
| rclone remote | `s4erpminio:s4erp-backups/` |
| Proof object | `s4erp-20261208-2004.sql.gz.enc` listed on MinIO after upload |

## Cron (unchanged schedule)

```
0 3 * * * /www/s4erp/backup.sh >> /www/s4erp/backup.log 2>&1
10 3 * * * /usr/local/bin/s4-offsite-upload.sh >> /www/s4erp/backup.log 2>&1
```

## Rollback notes

- Encrypt off: set `S4_BACKUP_ENCRYPT=0` in the backup environment or edit `/www/s4erp/backup.sh` default; old plaintext dumps remain until pruned.
- Enforce off: set `S4_LICENSE_ENFORCE=0` in `.env` and recreate/restart `s4erp` container.
- Key loss: encrypted archives unrecoverable — keep `/etc/s4erp/backup.key` in a separate vault.
