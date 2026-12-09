# Performance and Scalability Audit

## Measured in this audit

**No controlled load test was run** (forbidden against production; no staging load harness executed). Scores below are engineering estimates from architecture, not SLA guarantees.

## Architecture implications

| Factor | Observation | Implication |
|---|---|---|
| Offline-first | UI works without round-trip | Good perceived perf for data entry |
| Full sql.js export persist | Whole DB rewrite | Cost grows with shop size |
| Sync queue push | Sequential worker | Backlog under poor networks |
| Reports | Recompute ledger from all docs | Heavy all-time ranges on large shops |
| Realtime WS | Single shared connection | Fine for moderate concurrency |
| Login/network timeouts | 10s on license/trial (v1.0.108) | Avoids infinite hang |

## Target concurrency (checklist — not measured)

| Users | Expected readiness | Evidence basis |
|---:|---|---|
| 10 | Likely OK for pilots | Current design + existing shops |
| 50 | Plausible with MySQL tuning | Unmeasured |
| 100 | Needs staging load + indexing review | Unmeasured |
| 500–1000 | Not evidenced | Would need connection pool, query plans, CDN, possibly shard |

## Findings

| ID | Severity | Issue | Path | Fix |
|---|---|---|---|---|
| PERF-01 | Medium | No automated perf/load suite | CI | Add k6/Artillery against staging |
| PERF-02 | Medium | Report all-time scans | `globalLedger.js` consumers | Date bounds defaults; caching |
| PERF-03 | Medium | Full DB persist | `sqliteDb.js` | Native SQLite / incremental |
| PERF-04 | Low | Mobile IndexedDB eviction | WebView | Persist + native mirror |

## Recommendation

Do not market “1000 concurrent users” until staging benchmarks exist. For pilots, monitor VPS CPU/RAM/MySQL slow query log.
