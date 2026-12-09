# PH-OPS completion evidence — 8-Dec-2026

Production Harden ops slice completed in-repo with local proof. **Production flag flips still need explicit owner ask.**

## DR-04 — staging restore drill

| Item | Result |
|---|---|
| Command | `npm run drill:restore` |
| Host | Local Docker MySQL `:3307` (disposable) |
| Result | **PASS** `ok: true` |
| Report | `erp-server/drill-backups/DRILL_REPORT-2026-12-08T19-52-01-369Z.json` |
| Counts | documents 33210 → wipe → restore → 33210; license_activations 1; sample invoice match |
| Offsite step | `offsite-copy-local.js` copied archive under `drill-backups/offsite-sim/` |
| Encrypt step | Skipped on this Windows host (openssl not on PATH); PH03 policy tests cover key rules |

Does **not** replace a future VPS staging-host drill with operator approval.

## OPS-01 — off-site path

| Path | Status |
|---|---|
| VPS daily dump cron | Already documented in DR_RUNBOOK |
| Same-host second copy | Documented |
| Windows pull → `S4-SERVER-BACKUP\backups\` | **Live** — `s4erp-20261208-0300.sql.gz` (9.5MB) saved 8-Dec 14:00 |
| Mirror to `%USERPROFILE%\S4-ERP-Backups` | Configured in `pull-backup.ps1` (Drive can sync) |
| In-repo stand-in | `scripts/offsite-copy-local.js` + unit tests **PASS** |
| Proof copy | Latest VPS dump copied to `drill-backups/offsite-ops-proof/` |
| Cloud S3/rclone | Still optional — needs credentials; example script remains |

**Verdict:** Remote machine off-site via Windows pull is **operating**. Cloud uploader remains optional.

## License enforce cutover

| Item | Result |
|---|---|
| Local dry-run | enforce **OFF**; would_deny **0**; no_ledger 2 |
| Doc | `LICENSE_ENFORCE_CUTOVER.md` |
| Prod flip | **NOT done** — keep OFF until owner asks after prod dry-run |

## Remaining owner-only flips

**All three completed 8-Dec-2026 on VPS** — see `PH_OPS_VPS_CUTOVER.md`.

1. `S4_BACKUP_ENCRYPT=1` — ON (`/etc/s4erp/backup.key`, proof `.enc` + Windows pull decrypt)  
2. `S4_LICENSE_ENFORCE=1` — already ON in `.env` + container  
3. rclone MinIO (`s4erpminio`) — already ON; now uploads `.enc` too
