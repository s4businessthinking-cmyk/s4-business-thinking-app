# Security Audit

**Method:** Static review of auth, authorization, backup, and HTTP surface. No destructive production testing. OWASP-aligned checklist.

## Strengths

| Control | Evidence |
|---|---|
| Password hashing (server) | scrypt in `erp-server/src/auth.js` |
| Password hashing (local) | PBKDF2-SHA256 150k in `src/auth/passwordService.js` |
| Local lockout | 5 fails / 15 min `localAuthService.js` |
| JWT HMAC + refresh hash store | `erp-server/src/auth.js` |
| Prod JWT_SECRET length check | `erp-server/src/config.js` |
| Shop-scoped `allowed()` on normal DB ops | `erp-server/src/rules.js`, `store.js` |
| Append-only auditLogs on normal path | `rules.js` |
| Caps on sensitive field uppercasing skip | `capsSavedText.js` (action/collection) |
| No Firebase SDK; self-hosted API | `src/backend/*` |

## Findings

### SEC-001 — Backup restore bypasses authorization rules  
- **Severity:** Critical  
- **Module:** Backup  
- **Condition:** After `canBackupShop`, restore writes via `putDoc` without `allowed()`.  
- **Path:** `erp-server/src/store.js` (`restoreShop`)  
- **Business impact:** Compromised/staff backup user can rewrite shop.  
- **Security impact:** Privilege escalation, audit destruction.  
- **Fix:** Validate every document; owner-only restore; protect auditLogs.  
- **Test:** Staff manageBackup restore with role=owner must fail.

### SEC-002 — Backup export leaks owner secrets  
- **Severity:** High  
- **Path:** `store.js` `exportShop`; secrets in settings (`shopSecrets.js`)  
- **Fix:** Redact; split secrets collection with owner-only export.

### SEC-003 — Login rate limit IP spoofable  
- **Severity:** Medium  
- **Path:** `http.js` X-Forwarded-For first hop; `auth.js` rate map  
- **Fix:** Trusted proxy hop; per-account lockout; cleanup map.

### SEC-004 — Invite code entropy / unauthenticated read  
- **Severity:** Medium  
- **Path:** `src/firebase-config.js` invite generator; `rules.js` invite read  
- **Fix:** CSPRNG longer codes; auth + rate limit on redeem.

### SEC-005 — No general API rate limits  
- **Severity:** Medium  
- **Path:** `http.js` routes for `/v1/db/*`, backup 300MB body  
- **Fix:** Gateway/nginx limits + app limits on auth/invite/backup.

### SEC-006 — License not enforced on data API  
- **Severity:** High (commercial)  
- **Path:** `/v1/db/*` vs device-only license gates  
- **Fix:** Server-side entitlement check for paid plans.

### SEC-007 — Offline storage eviction / no persist()  
- **Severity:** Medium (mobile data loss)  
- **Path:** sql.js → IndexedDB; no `navigator.storage.persist()`  
- **Fix:** Request persistent storage; native Preferences mirror for session.

### SEC-008 — CORS `*` possible if misconfigured  
- **Severity:** Low–Medium  
- **Path:** `config.js` CORS_ALLOWED_ORIGINS  
- **Fix:** Forbid `*` in production config validation.

## OWASP mapping (summary)

| OWASP area | Status |
|---|---|
| A01 Broken Access Control | Fail on backup restore/export; pass on normal shop APIs |
| A02 Cryptographic Failures | Pass passwords/JWT; backup files unencrypted |
| A03 Injection | Parameterized store layer + sanitize; continued review advised |
| A07 Auth Failures | Partial — lockout local only; rate limit spoofable |
| A09 Logging Failures | Audit log exists; restore can undermine it |

## Dependency vulnerabilities

Not run in this audit (`npm audit` not executed per “do not install/upgrade”). Recommend offline `npm audit` in CI next gated change window.
