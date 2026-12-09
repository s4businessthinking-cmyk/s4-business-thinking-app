# Multi-Tenant Audit

## Model

- **Tenant ≈ Shop** (`shopId` on documents and user profile).  
- Users belong to one shop via `users.shopId` / local user `shopId`.  
- Branch/company-file modes extend shop model (`branch-transfer/*`).

## Isolation results

| Path | Result | Evidence |
|---|---|---|
| Server get/query/commit | PASS (shopId must match) | `rules.js`, `store.js` |
| Realtime | PASS (same allowed check) | `realtime.js` |
| Backup restore | FAIL / Critical | bypasses allowed |
| Backup export | FAIL / High for secrets | full dump |
| Client offline multi-shop device | WARN / Medium | caller-filtered lists; blank shopId leniency |

## Cross-tenant leakage scenarios

1. **Normal API:** Blocked by `sameShop*` helpers.  
2. **Stolen JWT of shop A:** Can access shop A only.  
3. **Staff with manageBackup:** Can export secrets / restore privilege — **cross-role**, same tenant, still severe.  
4. **Invite guess:** Join attack on tenant membership (Medium).  
5. **Shared phone APK with two company files:** Possible report mixing if shopId missing (Medium).

## Scalability of tenancy

- Document-per-shop model scales with MySQL + per-shop sync.  
- No evidence of shard-by-tenant strategy; suitable for controlled pilot volume, not proven for thousands of heavy tenants without ops sizing.

## Verdict

**Server multi-tenant isolation is fundamentally sound for day-to-day APIs, but backup privileges and invite strength prevent a clean “enterprise SaaS isolation” claim.**
