# Decision log

| Date | Decision | Rationale |
|---|---|---|
| 2026-12-06 | Keep React + erp-server shop runtime | Audit + architecture; no technical necessity for Django swap |
| 2026-12-06 | Restore is owner-only (not manageBackup) | Prevents privilege escalation via crafted archives |
| 2026-12-06 | Staff may still export business data with manageBackup | Operational need; secrets stripped |
| 2026-12-06 | Invite codes remain document IDs (not hash-only) | Lookup-by-code required before auth; entropy + expiry is practical fix without breaking join flow |
| 2026-12-06 | TRUST_PROXY default off | Never trust client XFF unless reverse proxy is known to overwrite it |
| 2026-12-06 | Backup encryption optional via env | Avoid breaking existing VPS dumps; enable when key file provisioned |
| 2026-12-08 | PH03: assert key outside backup dir + decrypt-verify before shred | Stolen backup folder must not include key; never delete plaintext dump on bad encrypt |
| 2026-12-08 | PH-OPS: keep `S4_LICENSE_ENFORCE=0` after dry-run | would_deny=0 locally but paying shops still on no_ledger compat; flip only on owner ask |
| 2026-12-08 | PH-OPS: treat Windows pull + Drive mirror as primary off-site | Already live; S3/rclone remains optional addon |
| 2026-12-06 | Do not deploy or touch production DB | User rule + mission constraints |
| 2026-12-06 | Vendor CRM stays external; no fake in-app CRM | Audit COM-CRM-01; Django CRM is experimental only |
| 2026-12-06 | Operator license list via `S4_ADMIN_TOKEN` | Thin secure admin read without building a CRM product |
| 2026-12-06 | Commercial claims sheet is source of truth for VAT/CRM/load wording | Prevent FTA / SaaS over-claims |
| 2026-12-09 | License suspend/revoke stored per licenseId in new `license_status` table, not on activation rows | Device heartbeats rewrite activation rows; a separate row cannot be undone by a client. Additive table: rollback = drop table, no other schema touched |
| 2026-12-09 | Revoke is terminal; reactivate only from suspended | Revoked keys may be leaked/charged back; renewal = new license ID |
| 2026-12-09 | Realtime entitlement cached 30 s per connection | Same gate as `/v1/db/*` without a DB hit per delta; suspension visible within 30 s |
| 2026-12-09 | Vendor Desk client sends admin token as `Authorization: Bearer` | Server already accepted it; works cross-origin in dev without widening CORS headers |
