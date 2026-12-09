# Production readiness — execution status

**Last updated:** 2026-12-09 (continuation of Principal Architect mission)  
**Branch policy:** stayed on `main` with **all prior uncommitted work preserved** (no reset/clean/force-checkout).  
**Pilot verdict:** usable for supervised pilots with documented ops  
**Full commercial SaaS launch:** **not claimed**

---

## Phase progress (re-verified against code + executed tests)

| Phase | Status | Evidence this session |
|---|---|---|
| 0 Baseline | **Complete** | Git status preserved; audit reports present; docs refreshed |
| 1 Security | **Complete (prior + verified)** | `security-hardening.test.js` **11/11**; owner restore + export redaction in `store.js` |
| 2 Backup/DR | **Complete (ops proven)** | VPS encrypt ON; MinIO + Windows pull; local `drill:restore` previously PASS; scripts in repo |
| 3 License | **Complete (enforce ON)** | `assertShopEntitled` on `/v1/db/*`; VPS `S4_LICENSE_ENFORCE=1`; payment GW still external |
| 4 Tenant | **Complete enough** | blank shopId fail-closed test; P-OFF-01 filterLive; serial uniqueness |
| 5 ERP matrix | **Complete** | `npm run test:e2e:core` **13/13** |
| 6 Offline/perf | **Mostly** | prior persist/sync work; load:smoke needs running server (this session: no local API → fails expected) |
| 7 Monitoring/CI | **Complete** | `/health` `/ready` `/metrics`; health test passes |
| 8 Vendor CRM | **Complete (Vendor Desk)** | live in v1.0.110; CRM tests in erp-server suite |
| 9 Commercial claims | **Complete (docs)** | `COMMERCIAL_CLAIMS.md` + `KNOWN_LIMITATIONS.md` |
| 10 Handover | **Updated** | `GO_LIVE_CHECKLIST.md`, `KNOWN_LIMITATIONS.md`, this file |

---

## Tests executed 2026-12-09 (this environment)

| Command | Result |
|---|---|
| `cd erp-server && npm test` | **68 pass**, 1 skip, 0 fail |
| `cd erp-server && node --test test/security-hardening.test.js` | **11/11 pass** |
| `npm run test:e2e:core` | **13/13 pass** |
| `node --test` reportFilters + tradeasyShortcuts + syncQueuePolicy | **39 pass** |
| `npm run build` (Vite) | **pass** (dist emitted) |
| `erp-server npm run load:smoke` | **fail** — no local server on :8710 (expected); not a product defect |

---

## Implemented in recent sessions (still uncommitted on disk)

- PH02 multi-shop `isLive` / `filterLive`
- PH03 backup encrypt policy + VPS cutover scripts evidence
- PH-OPS VPS encrypt / enforce / MinIO proof docs
- Tradeasy menu shortcuts (`tradeasyShortcuts.js`)
- P1-13 DN/GRN filters, P2-18/19 loyalty redeem + Bulk SMS (earlier in same dirty tree)

**Not done this session:** git commit, git push, production deploy, payment gateway, Authenticode cert purchase.

---

## External / approval blockers

| Item | Why blocked |
|---|---|
| Stripe / card payment auto-activate | Needs provider account + webhook secrets |
| Windows code signing | Certificate purchase |
| Claim “1000 concurrent users” | Needs measured staging load on target hardware |
| FTA / ASP “certified live” | Needs ASP credentials + legal review |
| Destructive prod DB restore | Explicit human approval only |

---

## Next exact tasks (if continuing)

1. User-asked **commit** of the dirty tree (P1/P2/PH/shortcuts/docs) when requested.  
2. Optional: run `load:smoke` / `load:business` against a started local or staging erp-server.  
3. Optional: consolidate dual stock helpers (P-STOCK-01) behind matrix tests.  
4. Do **not** flip additional prod flags without ask.

---

## Truthful launch verdict

**Supervised pilot:** YES, with backup/license/Vendor Desk ops as documented.  
**Unattended mass SaaS self-serve + payment:** NO until payment provider + broader load proof + legal pack.

---

## Addendum 2026-12-09 (Claude Code session `s4-workspace-b8`) — license lifecycle + realtime gate

Defects found by code inspection and fixed:

| ID | Defect | Fix | Proof |
|---|---|---|---|
| LIC-03 | No persistent suspend/revoke; env list needs restart; any DB status would be rewritten to `active` by the next heartbeat | New `license_status` table (sqlite + mysql, `CREATE TABLE IF NOT EXISTS`); `POST /v1/admin/license-status`, `GET /v1/admin/license-events`; activate + pull refuse suspended/revoked; new `suspended` state in `licensePolicy.js` | `erp-server/test/license-lifecycle.test.js` 4/4 (incl. restart persistence), `licensePolicy.test.js` 7/7 |
| LIC-04 | WebSocket `/v1/realtime` skipped `assertShopEntitled` | `realtime.js` gates `sub` and delta delivery (30 s cache per connection) | Lifecycle test fails with the gate removed, passes with it |
| UI | Operator had no control surface | Vendor Desk lead window: **License control** (reason required, status pill, history); client sends `Authorization: Bearer` | Browser QA on local erp-server: suspend -> pill `suspended` -> reactivate; audit trail `admin_suspend`, `admin_reactivate` |
| TEST | `restoreLocalAuthSession.test.js` stub missing `INVITE_CODE_TTL_MS` | Stub export added | 3/3 |

Load (Phase 6), local, i5-2400 4C/4T, 7.9 GB, Node 24.15, sqlite in-memory, generator in the same process,
mix = health/ready/query/get/license-check + confirmed sales-invoice commit:

| Concurrency | Requests | OK | rps | p50 | p95 | p99 | max |
|---|---|---|---|---|---|---|---|
| 50 | 3000 | 3000 | 435 | 90 ms | 261 ms | 482 ms | 617 ms |
| 100 | 3000 | 3000 | 233.5 | 407 ms | 943 ms | 1524 ms | 1882 ms |

Not a capacity certificate (shared process, sqlite, single tenant). Staging run on prod-like hardware still open.

Migration / rollback: additive table only. Rollback = deploy previous erp-server, then optionally
`DROP TABLE license_status;` (no other table references it). Existing signed licenses and activation rows unchanged.

Found during QA (owner action): `.env.local` sets `VITE_S4_API_URL` to production, so `npm run dev` talks to prod.
Two local QA login attempts with a dummy token reached the prod admin API and were rejected (401); no data read or written.
Production admin token sits in plain text in `s4-license-generator/VENDOR-DESK.txt` beside `production-private.jwk`.
