# Production readiness — execution status

**Branch:** `production-readiness/hardening` (local; VPS erp-server deployed from packaged tarball)  
**Last updated:** 2026-12-06  
**Current phase:** Ops 1–5 executed with noted limits. Enforce remains OFF.

---

## Ops progress (one-by-one)

| # | Item | Status |
|---|---|---|
| 1 | Staging restore drill | **PASS** — prod dump `20261206-0300` restored into local Docker MySQL (docs **33206** / accounts **9** = dump point-in-time; live prod was 33415 at drill time). VPS host MySQL root unavailable for in-place `s4erp_staging`; prod DB **not** overwritten. |
| 2 | Off-site backup | **Partial PASS** — daily cron already dumping to `/www/backup/s4erp`; added `/usr/local/bin/s4-offsite-local.sh` + cron `10 3 * * *` second-path copy + `LAST_SUCCESS`. Real remote S3/rsync still not configured. |
| 3 | License dry-run (prod) | **PASS (compat)** — after deploy, `license_*` tables exist; **0** activations; **3** shops all `no_ledger`. `S4_LICENSE_ENFORCE=0` (left OFF — cutover after activations fill). |
| 4 | Load smoke (prod URL) | **PASS** — `https://erp.s4businessthinking.com` c=30 n=150 health/ready **150/150**. |
| 5 | Production deploy | **DONE (erp-server)** — hardening image rebuilt on VPS; `/health` shows `live`, `/ready` + `/metrics` live; enforce=0. Client desktop/APK release **not** republished. |

---

## Production safety notes

- Production MySQL `s4erp` was **never** dropped/restored.
- Pre-deploy src tarballs under `/www/s4erp/backups/pre-hardening-*`.
- Enforce **not** enabled: all shops still have no ledger rows; enabling would not lock them out (compat) but also would not protect until activations exist.

---

## Still open (optional / needs product decision)

1. Real remote off-site (S3/rclone/rsync to another host)  
2. Fill license activations for pilots → re-run dry-run → consider `S4_LICENSE_ENFORCE=1`  
3. Git merge/push of `production-readiness/hardening` to `main` (VPS got tarball deploy, not git merge)  
4. Client app release rebuild if UI security changes must ship to shops  

**Do not claim full commercial launch readiness** until remote off-site + license cutover policy are decided.
