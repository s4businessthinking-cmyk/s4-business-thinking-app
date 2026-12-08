# Vendor CRM (selling S4) — status and SOP

## Honest status

| Capability | Status |
|---|---|
| S4 Vendor Desk (lead pipeline UI) | **Live** — `https://erp.s4businessthinking.com/?vendor-crm=1` |
| Operator admin APIs | **Live** — leads CRUD + license dry-run/activations |
| Issue signed `S4-LIC-v1` from desk | **Live** — needs Device ID + Fingerprint + plan |
| Auto sync install / trial / activate into desk | **Live** — device + trial days + license key/id + device count |
| Payment gateway / self-serve checkout | **Not implemented** |
| Windows Authenticode signing | **Not implemented** (needs purchased cert) |

## Open the desk

1. Open `https://erp.s4businessthinking.com/?vendor-crm=1`
2. Enter admin token from VPS `/etc/s4erp/admin-token.txt`
3. Track leads: Inquiry → Qualified → Demo → Proposal → Won / Lost
4. Set **Paid amount (AED)** + payment status on the lead
5. Paste customer **Device ID** + **Fingerprint** from their Settings → License
6. Click **Issue + auto-activate** → key is saved on the lead + server ledger
7. Customer PC must be **online** once: app calls `/v1/license/pull` and auto-activates — no WhatsApp key paste needed
8. Desk table shows **Paid**, **Plan/left**, **Devices**, license id / key / fingerprint
9. Auto feed:
   - Install + trial → lead with Device ID + Fingerprint + trial days
   - Shop create → company / phone / shopId merge
   - Desk issue OR customer activate → license id/key/days/device count on same lead

## Issue rules

- Plan must be Monthly / Yearly / Lifetime (not Undecided)
- Signing key lives only on VPS: `/etc/s4erp/license-signing.jwk` (mounted read-only into `s4erp`; must be readable by container `node` user)
- Issued key is stored on the lead (`license_key` + `license_expires_at`) so you can search/copy later from the desk

## API

All require `X-S4-Admin-Token`:

- `GET /v1/admin/vendor-leads`
- `POST /v1/admin/vendor-leads`
- `POST /v1/admin/vendor-leads/update`
- `POST /v1/admin/vendor-leads/delete`
- `POST /v1/admin/vendor-leads/issue-license`
- `GET /v1/admin/license-dry-run`
- `GET /v1/admin/license-activations?limit=50`

## Not included

- Stripe / card checkout  
- Code-signing certificate for Setup.exe  
- Separate multi-region S3 (PC + USB offsite is the chosen path)
