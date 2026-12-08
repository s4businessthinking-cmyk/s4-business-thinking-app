# License enforcement notes

## What ships now

- Offline ECDSA verify unchanged (existing keys still work).
- `POST /v1/license/activate` writes a durable activation row (device-bound, idempotent).
- `POST /v1/license/deactivate` releases a device slot (self or shop owner).
- `POST /v1/license/check` returns revocation + active device counts.
- Client `recordLicenseActivationOnline` calls activate after successful offline activation (skips cleanly when offline/unauthenticated).
- `S4_LICENSE_ENFORCE=1` denies `/v1/db/*` only when the shop has ledger rows that are all expired/revoked. Shops with **no** ledger row remain allowed (pilot compatibility).

## Private signing keys

- Remain **outside** the app bundle and this repository.
- Client holds only the public verification key already shipped.

## Enabling full enforcement safely

1. Deploy server with ledger tables (auto `CREATE TABLE IF NOT EXISTS`).
2. Let pilots activate so ledger fills.
3. Run a dry-run report of shops with no activation vs expired:
   - CLI: `cd erp-server && npm run license:dry-run`
   - API: `GET /v1/admin/license-dry-run` with `X-S4-Admin-Token`
4. Fix or renew every shop in `would_deny` before cutover.
5. Set `S4_LICENSE_ENFORCE=1` only after ops review.
6. Keep `S4_REVOKED_LICENSE_IDS` for emergency revoke.

Dry-run never turns enforce on.

## Production status (2026-12-07)

- `S4_LICENSE_ENFORCE=1` is **ON** on the live erp-server.
- Ops pilot ledger seeded for 3 shops → dry-run **entitled=3** (deny-path proven with temporary expire + restore).
- `S4_ADMIN_TOKEN` is set on VPS (`/etc/s4erp/admin-token.txt`); admin dry-run + activations APIs work.
- Customer in-app activation still uses signed `S4-LIC-v1` keys from `s4-license-generator` (see `LICENSE_OPS_RUNBOOK.md`).
- Real denial applies when a shop has ledger rows that are all expired/revoked.

## Payment

- Activation is **not** tied to a payment provider webhook.
- Paid renewals remain manual admin / signed key re-issue until a real provider is configured.

## Operator list API

- `GET /v1/admin/license-activations?limit=50`
- Requires `S4_ADMIN_TOKEN` (header `X-S4-Admin-Token` or Bearer).
- Disabled when the env var is empty.
- See `VENDOR_CRM_SOP.md`.
