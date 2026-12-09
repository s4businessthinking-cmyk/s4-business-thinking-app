# Bug and Risk Register

Living status also in `docs/production-readiness/RISK_REGISTER.md`. This file was stale Open through Dec-2026 harden; reconciled 8-Dec-2026 (Production Harden PH01).

| ID | Severity | Module | Summary | Evidence path | Impact | Status |
|---|---|---|---|---|---|---|
| SEC-001 | Critical | Backup | Restore bypasses allowed() | `erp-server/src/store.js` | Privilege escalation | **Mitigated** — owner-only restore + allowed() |
| SEC-002 | High | Backup | Export leaks secrets | `store.js` exportShop | Secret leakage | **Mitigated** — staff export redaction |
| LIC-001 | High | License | Online activation placeholder | `license.js` ledger | Weak commercial control | **Mitigated** — activation ledger + tests |
| LIC-002 | High | License | Data API ignores license | `http.js` assertShopEntitled | Piracy | **Mitigated (code)** — gate when `S4_LICENSE_ENFORCE=1`; cutover = ops |
| VAT-01 | High | Tax | Compliance claim risk | vat201 / marketing | Legal/reputation | Open (process) |
| P-EINV-01 | High | Tax | ASP-dependent e-invoice | `tax/uaeEInvoiceAsp.js` | Incomplete e-invoice | Open (ASP) |
| SEC-003 | Medium | Auth | Rate limit XFF spoof | `http.js` / TRUST_PROXY | Brute force | **Mitigated** |
| SEC-004 | Medium | Auth | Weak invite codes | `firebase-config.js` | Tenant join abuse | **Mitigated** — CSPRNG + TTL |
| SEC-005 | Medium | API | No general rate limits | `http.js` | Abuse | **Mitigated** (auth limits + proxy policy) |
| DR-01 | High | Ops | Server backup schedule not in repo | `backup.sh` / restore.sh | Data loss | **Mitigated (code)** — cron/offsite = ops |
| DR-03 | Medium | Backup | Unencrypted backup files | `erp-server/backup.sh` + `backupEncryptPolicy.js` | Data exposure | **Mitigated (optional)** — PH03; client `.s4backup` still gzip (owner folder/Drive) |
| P-OFF-01 | Medium | Offline | Multi-shop mixing | `reportFilters.isLive` | Wrong reports | **Mitigated** — PH02 list-aware filter |
| B-IMEI-01 | Medium | Serial | No cross-bill uniqueness | `erp-server/src/serialUniqueness.js` | Fraud/warranty | **Mitigated** — server reject + tests |
| PERF-01 | Medium | Perf | No load benchmarks | load:smoke only | Capacity unknown | Open (ops) |
| COM-CRM-01 | Medium/High | Commercial | No vendor CRM | `src/vendor-crm/` | Ops friction | **Mitigated** — Vendor Desk shipped |
| MOB-IDB | Medium | Mobile | IndexedDB eviction | sqliteDb + Capacitor WebView | Login/data loss perception | Mitigated partially by 1.0.108 session race fix |
| P-STOCK-01 | Low | Inventory | Dual stock services | stockManagementService | Maintainability | Open |
| B-HEALTH-01 | Low | Ops | Health without DB | `http.js` | False healthy | **Mitigated by design** — `/health` liveness; `/ready` pings DB |

## Recently fixed (context, not re-opened)

| Item | Version | Note |
|---|---|---|
| Mobile login restore ReferenceError + race | 1.0.108 | App boot setters + localOnly restore |
| Audit log EDIT counts | 1.0.108 | `auditActionKey` + capsSavedText action skip |
| Invoice search highlight | 1.0.108 | UI `#eff6ff` (cosmetic) |
| Production Harden Phase 1–4 | 2026-12-06 | See `docs/production-readiness/FINAL_REPORT.md` |
