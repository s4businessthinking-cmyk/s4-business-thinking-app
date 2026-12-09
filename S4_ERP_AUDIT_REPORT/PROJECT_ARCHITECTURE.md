# Project Architecture

## Stack (as implemented)

```
[ Electron EXE | Capacitor APK | PWA Browser ]
              |  Vite + React 18 (src/)
              |  sql.js offline DB -> IndexedDB
              |  Firebase-shaped client shim (src/backend/*)
              v
     erp-server (Node, port 8710)
       Auth JWT + MySQL (prod) / SQLite (dev)
       REST /v1/* + WebSocket /v1/realtime
              v
     https://erp.s4businessthinking.com  (aaPanel/nginx reverse proxy)
```

**Parallel (not primary product path):** Django `erp/` + Docker — migration/experiment; `src/erp-build` is DEV dashboard only (`buildStages.js`).

## Key entry points

| Layer | Path |
|---|---|
| Web entry | `src/main.jsx` → `src/spare-parts-app.jsx` |
| Tab routing | `src/app/renderTabContent.jsx`, `src/dashboard/menuGroups.js` |
| Offline DB | `src/offline/sqliteDb.js`, `offlineRepository.js` |
| Sync | `src/offline/firebaseSyncWorker.js`, `cloudPullService.js` |
| API base | `src/backend/config.js` → production host |
| Server | `erp-server/src/index.js`, `app.js`, `http.js` |
| Auth rules | `erp-server/src/rules.js`, `auth.js` |
| Deploy | `.github/workflows/release.yml`, `deploy-vps.yml`, `erp-server/vps-update.sh` |

## Data model style

- Document collections (Firestore-like) keyed by `shopId` + document id.  
- Client persists all shop work offline first; server is source of truth when online.  
- Accounting reports recompute from documents via `src/ledger/globalLedger.js` (not a separate GL table of postings).

## Packaging

- Desktop: Electron + electron-builder → GitHub Releases.  
- Android: Capacitor → signed APK + Capgo bundle zip.  
- Website: static `dist` / deploy script on VPS.

## Architecture diagram (logical)

```mermaid
flowchart TB
  subgraph clients [Clients]
    EXE[Electron]
    APK[Capacitor APK]
    PWA[PWA / Browser]
  end
  subgraph device [On device]
    UI[React UI]
    SQL[sql.js + IndexedDB]
    Q[sync_queue]
  end
  subgraph cloud [VPS]
    API[erp-server]
    DB[(MySQL)]
    WS[WebSocket realtime]
  end
  EXE --> UI
  APK --> UI
  PWA --> UI
  UI --> SQL
  SQL --> Q
  Q -->|HTTPS /v1/db| API
  UI -->|Auth JWT| API
  API --> DB
  API --> WS
  WS --> UI
```

## Explicit non-claims

- Not a classic PostgreSQL/Redis/Celery monolith.  
- Django multi-app layout under `erp/` is **not** what production shops run today for day-to-day ERP.
