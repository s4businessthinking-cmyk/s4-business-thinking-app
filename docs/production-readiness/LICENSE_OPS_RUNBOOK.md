# License ops runbook (how you issue and check)

## Who does what

| Role | Action |
|---|---|
| You (vendor) | Generate signed key on PC with `s4-license-generator` |
| Customer | App → Settings → License → paste key → Activate |
| Server | Stores activation ledger; with `S4_LICENSE_ENFORCE=1` denies expired/revoked shops that have ledger rows |

## Issue a key by hand (your PC)

Use this when the Vendor Desk cannot be reached. For a website shop answer cloud = yes, otherwise sync is off.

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

## Renew an expired shop (5 steps)

Open the Vendor Desk (`/?vendor-crm=1`, admin token).

1. Ask the customer for the **Device ID** and **Device fingerprint** shown on their lock screen (or Settings ->
   License). Every browser, PC and phone is its own device.
2. Search the shop on the desk and open the lead. If the Device ID on the lead is not the one the customer sent,
   paste the customer's Device ID and fingerprint and press **Save changes**.
3. Press **Renew / add days** (the device already has a licence) or **Issue key** (first licence, a new device, or
   after a revoke). Type the days and the reason (invoice number). The green line confirms the new end date.
4. The customer opens the app with internet on, logs in, and presses **Check for my license**. No key to type.
   If that is not possible, send the key (it is copied; "Copy key") and they paste it under License key.
5. Open the lead again: status must be active with the right days and Server must be `entitled`.

Renew keeps the days still left (expired: counted from today). "Issue new key" on a running licence starts again
from today. Each action is written in the licence history with its reason (`vendor_desk_issue`,
`vendor_desk_renew`, `vendor_desk_replaced`).

What each state needs:

| Desk shows | Customer sees | Do this |
|---|---|---|
| Trial ended / No license | Free trial expired | Issue key |
| Expired | License expired | Renew / add days |
| Suspended | License suspended | License control -> Reactivate |
| Revoked | License revoked | Issue key (new licence id; reactivate is refused) |
| Active, but the customer is locked | This license is not for this device | The customer is on another device: step 2, then Issue key |

Reactivate only undoes a suspend. It does nothing for an expired licence.

## Suspend / reactivate / revoke (no restart)

Vendor Desk: open the lead, section **License control**, write the reason, press Suspend / Reactivate / Revoke.
The reason and the action are stored in `license_events` (`admin_suspend`, `admin_reactivate`, `admin_revoke`).

API (operator token only):

```bash
curl -X POST https://erp.s4businessthinking.com/v1/admin/license-status \
  -H "Authorization: Bearer $S4_ADMIN_TOKEN" -H "Content-Type: application/json" \
  -d '{"licenseId":"S4-...","action":"suspend","reason":"Invoice INV-12 overdue"}'
curl "https://erp.s4businessthinking.com/v1/admin/license-events?licenseId=S4-..." \
  -H "Authorization: Bearer $S4_ADMIN_TOKEN"
```

Rules:

| From | suspend | reactivate | revoke |
|---|---|---|---|
| active | suspended | refused (412) | revoked |
| suspended | refused (412) | active | revoked |
| revoked | refused | refused | refused |

Effect with `S4_LICENSE_ENFORCE=1`: `/v1/db/*`, backup export/restore and realtime listeners return
`permission-denied` for that shop (realtime re-checks at most every 30 s per connection). Device
heartbeat / re-activate is refused while suspended or revoked, and `/v1/license/pull` does not hand out the key.
The app asks the server about its licence at most every 30 minutes while online (at once with "Check for my
license"): suspended and revoked then lock the app with their own message, and a reactivation opens it again.
A device that stays offline runs on until it is online again or the signed key ends. Revoked is final: issue a
new key for a new license ID.

## Remove one junk / seed device (keep shop)

```bash
curl -X POST https://erp.s4businessthinking.com/v1/admin/license-deactivate-device \
  -H "Authorization: Bearer $S4_ADMIN_TOKEN" -H "Content-Type: application/json" \
  -d '{"licenseId":"…","deviceId":"ops-pilot-seed","reason":"remove pilot seed device"}'
```

Sets that activation `status=deactivated` (no longer in Shop device list). Does not revoke other devices on the shop.

## Emergency revoke (env list, legacy)

Still supported. Prefer the API above (no restart, audited).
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
