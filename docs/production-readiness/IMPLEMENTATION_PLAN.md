# Implementation plan

Work proceeds in locked phase order. Shop runtime stays on React + `erp-server` (no Django swap).

| Phase | Goal | Exit criteria |
|---|---|---|
| 0 | Baseline + docs + preserve features | Tests recorded; checklist exists |
| 1 | Security: restore/export/invite/proxy/rate limits | Regression tests green |
| 2 | Server backup/DR scripts + runbook | Scripts in repo; drill when staging available |
| 3 | License/activation/entitlements server-side | Activation ledger + API enforcement |
| 4 | Tenant isolation | Cross-shop denial tests |
| 5 | Accounting/stock reliability | Transaction matrix + invariants |
| 6 | Offline + performance | Sync safety + measured load |
| 7 | Monitoring / CI / release quality | Health split + CI evidence |
| 8 | Vendor CRM (S4-side) | Secure admin area or documented blocker |
| 9 | Commercial / VAT claim accuracy | Docs without false certifications |
| 10 | Final validation + handover | FINAL_REPORT with real evidence |

## Non-goals

- Rewriting the ERP for aesthetics
- Fake payment gateways
- Production deploy without explicit approval
