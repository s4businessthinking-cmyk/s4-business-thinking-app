# Vendor CRM (selling S4) — status and SOP

## Honest status (COM-CRM-01)

| Capability | Status |
|---|---|
| In-product lead / pipeline CRM for selling S4 | **Absent** in production shop UI |
| Django `erp/.../crm` + `src/erp-build` panels | **Experimental / DEV only** — not the merchant runtime |
| License activation ledger on `erp-server` | **Ships** (`license_activations` / events) |
| Operator read API | **Ships** — `GET /v1/admin/license-activations` when `S4_ADMIN_TOKEN` is set |
| Payment gateway / self-serve checkout | **Not implemented** (do not claim) |

Do **not** market “built-in SaaS CRM”. Merchant ERP CRM needs (customers/vendors in the shop) are unrelated.

## Approved interim sales process

1. Track leads/deals in an **external** CRM (HubSpot, Sheets, Pipedrive, etc.).
2. Issue signed license payloads with the **offline signing key** (keys stay off this repo).
3. Customer activates in the app; client calls `POST /v1/license/activate` when online.
4. Ops verifies activations:
   ```bash
   curl -fsS -H "X-S4-Admin-Token: $S4_ADMIN_TOKEN" \
     "https://<host>/v1/admin/license-activations?limit=50"
   ```
5. Revoke emergencies via `S4_REVOKED_LICENSE_IDS` (comma-separated) + redeploy/reload env.
6. Renewals: re-issue signed payload; customer re-activates (ledger upserts same device).

## Admin API notes

- Disabled when `S4_ADMIN_TOKEN` is empty (returns unavailable/unauthenticated).
- Token via `X-S4-Admin-Token` or `Authorization: Bearer <token>`.
- Returns entitlement summaries only (no payment card data — none stored).
- This is **ops tooling**, not a CRM product.

## When to build a real admin console

Only after product decision: separate S4-vendor admin app (auth, leads, tickets, license issue UI, invoices). Until then, external CRM + this ledger is the supported path.
