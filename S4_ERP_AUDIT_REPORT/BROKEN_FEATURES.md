# Broken Features / Defective Behaviours

“Broken” here means incorrect security behaviour, non-functional stubs exposed as product capability, or defects proven in code review. Not every missing menu is listed here (see MISSING_FEATURES).

| ID | Module | Severity | Current condition | Evidence | Business impact | Security impact | Recommended correction | Testing method |
|---|---|---|---|---|---|---|---|---|
| B-BACKUP-01 | Backup restore | Critical | **Mitigated** — owner-only restore; each doc through `allowed()`; append-only audit skip; restore audit event | `store.js` `restoreShop` | — | — | Keep regression tests green | `security-hardening.test.js` |
| B-BACKUP-02 | Backup export | High | **Mitigated** — non-owner export skips owner-only secret collections | `store.js` `exportShop` | — | — | Keep redaction tests | security-hardening |
| B-LIC-01 | License activation online | High | **Mitigated** — server activation ledger + enforce gate | `license.js` / `http.js` | — | — | Keep dry-run before policy changes | license tests |
| B-RATE-01 | Login rate limit | Medium | **Mitigated** — TRUST_PROXY opt-in; spoof ignored when off | `http.js` | — | — | Keep trustProxy default off | auth rate limit test |
| B-INVITE-01 | Invite codes | Medium | **Mitigated** — CSPRNG + TTL + redeem rules | `firebase-config.js` | — | — | Keep expiry test | invite expired test |
| B-IMEI-01 | Serial uniqueness | Medium | **Mitigated** — server `serialUniqueness.js` | `erp-server/src/serialUniqueness.js` | — | — | Keep duplicate IMEI test | serial test |
| B-HEALTH-01 | Health check | Low | **Mitigated by design** — `/health` liveness; `/ready` DB ping | `http.js` | — | — | Monitor `/ready` in prod | health test |

## Explicitly not claimed broken

- Core SI/PI/stock save paths appear implemented (not stub).  
- Server shop isolation on normal commit/get/query paths appears enforced.  
- Desktop one-run logout vs mobile keep-session is intentional (`sessionPerRun.js`).
