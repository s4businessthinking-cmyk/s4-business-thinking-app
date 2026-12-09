# Database Audit

## Technologies

| Environment | Engine | Evidence |
|---|---|---|
| Client offline | sql.js (SQLite WASM) in IndexedDB | `src/offline/sqliteDb.js` DB name `s4_business_thinking_offline_sqlite_v1` |
| Server production | MySQL via `mysql2` | `erp-server/src/db/mysql.js`, `config.js` |
| Server development | SQLite file | `erp-server/src/db/sqlite.js`, `./data/s4erp.sqlite` |
| Experimental | Django/Postgres path | `erp/infrastructure/docker` (not primary) |

## Schema style

- Document store: collections of JSON documents (`documents` table pattern on server).  
- Client tables: `local_records`, `sync_queue`, `offline_sessions`, `local_users`, `app_meta` (+ migrations in `schemaMigration.js`).  
- No classic normalized ERP tables for SI/PI lines on server — lines live inside document JSON.

## Integrity & transactions

| Topic | Finding |
|---|---|
| Period lock | Enforced on client writes (`offlineRepository` + `periodLock.js`); server also period-aware in rules |
| Append-only audit | Server denies update/delete on `auditLogs` in normal path |
| Multi-shop same doc id | Server namespaces per shop (`store.js`) |
| Client persist durability | `writeDbBytes` historically resolved on request success (review persist oncomplete still recommended) |
| Accounting | Reports recompute; not a separate immutable posting table |

## Indexing / performance

- Client: indexes on collection/dirty/sync status in `sqliteDb.js` `initSchema`.  
- Server: depends on MySQL indexes in store implementation — full EXPLAIN audit not run.  
- Risk: large shops downloading full collections; cloud pull policies exist (`cloudPullPolicy.js`).

## Findings

| ID | Severity | Issue | Path | Fix |
|---|---|---|---|---|
| DB-01 | Medium | Full DB export on every persist can be heavy | `sqliteDb.js` persist | Incremental or native store long-term |
| DB-02 | Medium | Offline multi-shop rows co-resident | `offlineRepository` list | Hard shopId filter |
| DB-03 | Low | `/health` ignores DB | `http.js` | DB ping |
| DB-04 | Info | Dual stock conceptual models | `stockMath` vs `stockManagementService` | Consolidate |

## Migrations

- Client: `auth/schemaMigration.js` for local auth tables.  
- Server/Django: Alembic/Django migrations under `erp/` are for experimental stack — do not apply to production shop DB without separate approval.
