# Deploy prep checklist (no deploy until explicit go)

Do **not** run production deploy from this checklist until the owner says so in chat.

## Pre-flight (code track — done)

- [x] Security harden (restore/export/invite/proxy)
- [x] License ledger + dry-run tooling
- [x] CI workflow present
- [x] Local MySQL restore drill (`npm run drill:restore`)
- [x] Local load smoke tooling

## Completed 2026-12-06 (owner: “ekta ekta sob koro”)

- [x] Prod-sized dump restore into disposable MySQL (local Docker)
- [x] Same-host offsite copy cron + `LAST_SUCCESS`
- [x] License dry-run on prod (all `no_ledger`; enforce left **0**)
- [x] Public health/ready smoke
- [x] erp-server hardening deployed to VPS (tarball → docker rebuild)

## Still open

- [ ] Cloud/remote off-site (S3/rclone/rsync other host)
- [ ] Pilot activations → then decide `S4_LICENSE_ENFORCE=1`
- [ ] Merge `production-readiness/hardening` to `main` in git
- [ ] Client release if shops must get UI-side changes

## Rollback

- Pre-deploy archives: `/www/s4erp/backups/pre-hardening-*`
- Daily dumps: `/www/backup/s4erp/s4erp-*.sql.gz`
