# Decision log

| Date | Decision | Rationale |
|---|---|---|
| 2026-12-06 | Keep React + erp-server shop runtime | Audit + architecture; no technical necessity for Django swap |
| 2026-12-06 | Restore is owner-only (not manageBackup) | Prevents privilege escalation via crafted archives |
| 2026-12-06 | Staff may still export business data with manageBackup | Operational need; secrets stripped |
| 2026-12-06 | Invite codes remain document IDs (not hash-only) | Lookup-by-code required before auth; entropy + expiry is practical fix without breaking join flow |
| 2026-12-06 | TRUST_PROXY default off | Never trust client XFF unless reverse proxy is known to overwrite it |
| 2026-12-06 | Backup encryption optional via env | Avoid breaking existing VPS dumps; enable when key file provisioned |
| 2026-12-06 | Do not deploy or touch production DB | User rule + mission constraints |
| 2026-12-06 | Vendor CRM stays external; no fake in-app CRM | Audit COM-CRM-01; Django CRM is experimental only |
| 2026-12-06 | Operator license list via `S4_ADMIN_TOKEN` | Thin secure admin read without building a CRM product |
| 2026-12-06 | Commercial claims sheet is source of truth for VAT/CRM/load wording | Prevent FTA / SaaS over-claims |
