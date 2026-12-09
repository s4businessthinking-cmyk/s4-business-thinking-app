# Go-live checklist (supervised pilot)

Use before enabling a new paying shop or flipping a production flag. Mark only with evidence.

## Pre-flight (code / staging)

- [ ] `erp-server` `npm test` green on the release commit
- [ ] `npm run test:e2e:core` green (transaction matrix)
- [ ] `npm run test:branch` green if branch transfer is sold
- [ ] Client `npm run build` succeeds for the release channel (web/desktop/android as applicable)
- [ ] Staging restore drill: `npm run drill:restore` PASS (or VPS staging restore documented)
- [ ] License dry-run on target DB: `would_deny=0` for shops that must stay online
- [ ] Feature-preservation checklist spot-check: SI, PI, stock, receipt, return, VAT report, backup export

## Production ops

- [ ] MySQL backup cron running; `LAST_SUCCESS` age &lt; 36h
- [ ] Off-site path verified (Windows pull and/or MinIO `s4erpminio`)
- [ ] Backup encrypt ON if required (`/etc/s4erp/backup.key` outside backup dir)
- [ ] `S4_LICENSE_ENFORCE` matches product decision (currently ON on VPS)
- [ ] `/health` (liveness) and `/ready` (DB) both monitored
- [ ] Admin token stored outside git; Vendor Desk access limited to S4 staff

## Shop onboarding

- [ ] Company / tax / TRN settings
- [ ] Owner + staff roles; invite codes issued with expiry
- [ ] Opening balances / stock opening if migrating
- [ ] License activated and visible in Vendor Desk / activation ledger
- [ ] Owner export folder / Drive backup explained
- [ ] Training: SI/PI, returns, books, restore contact path

## Explicit non-claims at go-live

- [ ] No “FTA e-filing certified” / “ASP live” wording unless ASP credentials proven
- [ ] No “1000 concurrent users” claim without measured load on that hardware
- [ ] Stripe / online payment not offered unless provider wired and tested

## Sign-off

| Role | Name | Date | Notes |
|---|---|---|---|
| Engineering | | | Release SHA: |
| Ops | | | Backup / ready checks: |
| Commercial | | | Claims reviewed: |
