# Commercial / VAT claim accuracy

Use this sheet for sales copy, website, WhatsApp replies, and pitch decks. Anything not listed under **Allowed** must not be claimed.

## Allowed claims (supported by product today)

- Offline-first trading ERP for shops (sales, purchase, stock, returns, ledgers, reports).
- Multi-device sync via self-hosted `erp-server` (when configured).
- License activation with device limits; optional server-side entitlement checks (`S4_LICENSE_ENFORCE`).
- UAE VAT **reporting assist**: VAT figures, VAT201 box layout, CSV/print for portal typing.
- UAE e-invoice **XML build/validate** and optional send to the shop’s own ASP connection.
- Owner-controlled backup export/restore (restore is owner-only).

## Forbidden / over-claims (do not say)

| Do not say | Say instead |
|---|---|
| “FTA certified” / “UAE VAT compliant e-filing” | “VAT report assist for EmaraTax / portal entry; S4 does not file to the FTA” |
| “We submit e-invoices to the FTA” | “XML to the shop’s Accredited Service Provider (ASP); S4 does not talk to the FTA network” |
| “Built-in SaaS CRM for selling S4” | “Merchant customer/vendor masters in ERP; S4 sales pipeline uses external CRM” |
| “Payment gateway / self-serve checkout included” | “Licenses are issued by S4 ops; payment is outside the app today” |
| “Proven for 1000 concurrent users” | “Capacity not load-tested at that scale in this hardening pass” |
| “Commercial launch ready / full SaaS” | “Pilot / limited commercial with listed blockers (DR drill, enforce cutover, CRM)” |
| “Django CRM is live” | “Django CRM path is experimental; not the production shop runtime” |

## UI wording check (this pass)

Product tax/e-invoice panels already state that S4 does not file to the FTA. Keep that language. Do not soften it for marketing screenshots.

## VAT-01 process owner

Marketing and sales must clear tax wording against this file before publishing. Engineering does not certify tax law.
