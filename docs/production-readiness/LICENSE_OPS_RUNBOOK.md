# License ops runbook (how you issue and check)

## Who does what

| Role | Action |
|---|---|
| You (vendor) | Generate signed key on PC with `s4-license-generator` |
| Customer | App → Settings → License → paste key → Activate |
| Server | Stores activation ledger; with `S4_LICENSE_ENFORCE=1` denies expired/revoked shops that have ledger rows |

## Issue a key (your PC)

Folder: `S:\S4-WORKSPACE\s4-license-generator`

1. Ask customer to open **Settings → License** and send:
   - Company name
   - Mobile
   - Device ID
   - Device fingerprint
2. Run `generate-license-menu.bat` (or `generate-customer-license.mjs` with the same fields).
3. Send the printed `S4-LIC-v1...` key only to that customer/device.
4. Keep `license-records.json` / `.csv` private (contains full keys).

Plans: `MONTHLY` (30d), `YEARLY` (365d), `LIFETIME`.

## Check server status (ops)

Admin token lives on VPS only: `/etc/s4erp/admin-token.txt`  
(Do not commit; do not paste into chat/logs.)

From VPS (or any machine that can reach the API):

```bash
TOKEN=$(tr -d '\r\n' </etc/s4erp/admin-token.txt)
curl -fsS -H "X-S4-Admin-Token: $TOKEN" \
  https://erp.s4businessthinking.com/v1/admin/license-dry-run
curl -fsS -H "X-S4-Admin-Token: $TOKEN" \
  "https://erp.s4businessthinking.com/v1/admin/license-activations?limit=50"
```

Dry-run categories:

- `entitled` — live license; access OK
- `would_deny` — ledger exists but expired/revoked; renew or fix before customer is locked
- `no_ledger` — no server row yet; still allowed (pilot compat) until they activate online

## Emergency revoke

Set `S4_REVOKED_LICENSE_IDS=id1,id2` in erp-server `.env`, recreate container:

```bash
cd /www/s4erp/s4-business-thinking-app/erp-server
docker compose up -d --force-recreate s4erp
```

## Pilot shops note (2026-12-07)

Ops seeded server ledger rows (`S4-PILOT-…`) so enforce is meaningful for the three live shops.  
That is **not** a substitute for customer signed keys in the desktop/Android app.  
For real renewals, still use the generator + in-app Activate.

## Not included

- Payment gateway / auto-issue after pay
- In-app S4 sales CRM
- Self-serve checkout
