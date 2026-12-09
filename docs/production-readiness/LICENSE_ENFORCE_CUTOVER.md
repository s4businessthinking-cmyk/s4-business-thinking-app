# License enforce cutover readiness (PH-OPS)

**Goal:** Decide when `S4_LICENSE_ENFORCE=1` is safe on production.

## What enforce does

When ON, `/v1/db/*` and backup restore call `assertShopEntitled`:
- shops with a live activation (`active` / `grace`) → allowed
- shops with ledger rows but none live → **denied**
- shops with **no** ledger row → still **allowed** (pilot compatibility `NO_SERVER_LICENSE_COMPAT`)

Dry-run does **not** turn enforce on:

```bash
cd erp-server
npm run license:dry-run
# or GET /v1/admin/license-dry-run with S4_ADMIN_TOKEN
```

## Local dry-run (8-Dec-2026)

| Metric | Value |
|---|---|
| enforce flag now | **OFF** |
| entitled | 0 |
| would_deny | **0** |
| no_ledger | 2 |

No shop would be denied on this local DB. Pilot shops without activations remain allowed even if enforce is ON.

## Cutover checklist (production)

1. Run dry-run against **production** DB; record `would_deny` shop list.
2. For every paying shop: ensure an activation ledger row exists and is live.
3. Fix or renew any `would_deny` shops before flipping the flag.
4. Deploy with `S4_LICENSE_ENFORCE=0` still; re-run dry-run after deploy.
5. Explicit owner approval → set `S4_LICENSE_ENFORCE=1` and restart.
6. Watch `/metrics` + support channel for `permission-denied` license messages.
7. Rollback: set `S4_LICENSE_ENFORCE=0` and restart (instant).

## Decision (this wave)

**Production enforce is ON** (`S4_LICENSE_ENFORCE=1` in VPS `.env` + `s4erp` container) — confirmed 8-Dec-2026.  
Pilot `no_ledger` shops remain allowed by design until activations are written. Rollback: set `0` and restart container.
