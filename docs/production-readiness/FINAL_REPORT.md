# FINAL_REPORT — production-readiness / hardening

**Date:** 2026-12-06 (updated 2026-12-09)  
**Branch:** `main` + local uncommitted harden/shortcut work  
**Verdict:** **Supervised pilot OK.** Critical security gaps mitigated with tests; VPS backup encrypt + MinIO + license enforce ON; Vendor Desk live. **NOT** unattended mass SaaS / payment self-serve without external providers. See `EXECUTION_STATUS.md`, `GO_LIVE_CHECKLIST.md`, `KNOWN_LIMITATIONS.md`.

---

## Scorecard (honest)

| Area | Score | Notes |
|---|---|---|
| Security (restore/export/invite/proxy) | 8.5 | Owner restore, redacted export, invite expiry, TRUST_PROXY opt-in |
| Backup / DR (code) | 7.0 | Scripts + fail-closed restore; **staging drill blocked** |
| License / entitlements | 7.5 | Ledger + device/user/branch limits; enforce opt-in; no payment GW |
| Tenant isolation | 8.0 | shopId fail-closed, serial uniqueness, sync hold other-shop |
| Accounting / stock | 8.0 | Transaction matrix 13/13 core e2e |
| Offline persist | 7.5 | Quota/unavailable classification + flush events |
| Monitoring / CI | 8.0 | /health /ready /metrics, X-Request-Id, GitHub CI workflow |
| Vendor CRM | 3.0 | Documented blocker + admin license list API; no in-app CRM |
| Commercial claims | 8.0 | Allowed/forbidden claims documented; tax UI already cautious |
| Load / capacity | 2.0 | Not measured this pass |

**Overall for full commercial SaaS launch:** ~6.0 / 10  
**Overall for supervised pilot (known blockers):** ~7.5 / 10

---

## Test evidence (this hardening track)

| Suite | Result |
|---|---|
| `erp-server` `npm test` | **52/52** |
| `npm run load:smoke` (local, c=20, n=200) | **200/200 ok**; p95≈65ms — not capacity cert |
| `npm run license:dry-run` (local sqlite) | entitled=0 would_deny=0 no_ledger=2 |
| `npm run test:e2e:core` | **13/13** (earlier) |
| Local disposable MySQL restore drill | **PASS** |
| Prod-sized dump → local Docker restore | **PASS** (33206 docs / 9 accounts from 2026-12-06 03:00 dump) |
| VPS offsite-local cron + LAST_SUCCESS | **PASS** (same-host second path; not cloud) |
| Prod license dry-run after deploy | **PASS** 3 shops no_ledger, 0 activations; enforce OFF |
| Prod public load smoke c=30 n=150 | **PASS** |
| Production erp-server deploy (hardening) | **DONE** 2026-12-06; enforce=0 |
| Cloud off-site / license enforce cutover | **Done (8-Dec)** — encrypt ON; enforce ON; MinIO rclone + Windows pull live (`PH_OPS_VPS_CUTOVER.md`) |
| Git merge hardening → main | **Open** |

---

## What was delivered (Phases 0–10)

0. Baseline docs under `docs/production-readiness/`  
1. Restore/export ACL, invite hardening, TRUST_PROXY, rate limits  
2. `backup.sh` / fail-closed `restore.sh` / DR runbook (ops pending)  
3. License activation ledger + optional enforce  
4. Tenant isolation hardening (shopId, branches, serials, sync hold)  
5. ERP transaction regression matrix  
6. Offline persist error codes + unload flush  
7. Health/ready/metrics, X-Request-Id, `.github/workflows/ci.yml`  
8. Vendor CRM SOP + token-gated `GET /v1/admin/license-activations`  
9. `COMMERCIAL_CLAIMS.md` (no false FTA/CRM/load claims)  
10. This FINAL_REPORT  

---

## Ops-prep tooling added (still not cutover)

- `npm run license:dry-run` / `GET /v1/admin/license-dry-run` — preview who `S4_LICENSE_ENFORCE=1` would deny  
- `npm run load:smoke` — local concurrency smoke (latency/error rate; **not** capacity certification)

## Remaining blockers before “commercial launch”

1. Staging restore drill with disposable MySQL + documented RTO/RPO  
2. Off-site backup cron with real credentials (not example script only)  
3. Run dry-run on **staging/prod DB**, fix `would_deny`, then approve enforce cutover  
4. Load test at intended concurrency on staging (local smoke ≠ proof)  
5. Real vendor admin/CRM product decision (or keep external CRM forever)  
6. Payment provider (if self-serve is a launch requirement)  
7. Explicit production deploy approval  

---

## Do not claim

- FTA e-filing / certified VAT compliance  
- Built-in S4 sales CRM  
- Proven 1000-user capacity  
- Full commercial SaaS launch readiness  

See `COMMERCIAL_CLAIMS.md` and `VENDOR_CRM_SOP.md`.
