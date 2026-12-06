# Baseline report (Phase 0)

**Date:** 2026-12-06  
**App version:** 1.0.108  
**Branch:** `production-readiness/hardening`  
**Stack verified:** React 18 + Vite clients (Electron / Capacitor / PWA), sql.js/IndexedDB offline, Node `erp-server`, JWT auth, MySQL (prod) / SQLite (dev), REST `/v1/*` + WebSocket, `shopId` tenancy. Django under `erp/` is **not** the shop runtime.

## Environment

- OS: Windows 10 (dev workstation)
- Node: as required by `erp-server` engines (>=22.13)
- DB for tests: SQLite `:memory:`
- Production MySQL / VPS: **not accessed**

## Commands and results

| Command | Exit | Summary |
|---|---|---|
| `erp-server` `npm test` | 0 | 38 pass / 0 fail |
| `npm run test:e2e:core` | 0 | 4 pass |
| `npm run test:branch` | 0 | 73 pass |
| Full Vite production build | Not run in this slice | Deferred |
| Lint / tsc | No dedicated root lint script | N/A |

## Audit cross-check (high priority)

| Report finding | Code verification | Action |
|---|---|---|
| SEC restore ACL / putDoc bypass | Confirmed in prior `restoreShop` | Fixed Phase 1 |
| Export secrets to manageBackup | Confirmed via full collections dump | Fixed Phase 1 (staff redaction) |
| Invite `Math.random` | Confirmed `firebase-config.js` | Fixed Phase 1 |
| XFF trust by default | `trustProxy: !== "0"` | Fixed Phase 1 (opt-in) |
| Missing `backup.sh` | Confirmed absent | Added Phase 2 |
| `restore.sh` continues on safety fail | Confirmed | Fixed Phase 2 |

## Limitations recorded

- No production credential use.
- No claim of FTA certification, 1000-user capacity, or commercial launch readiness.
- Off-site backup not active until operator configures `S4_BACKUP_OFFSITE_CMD`.
