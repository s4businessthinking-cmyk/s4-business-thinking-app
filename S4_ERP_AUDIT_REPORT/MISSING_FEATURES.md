# Missing Features (relative to commercial ERP / SaaS checklist)

Absent from the **production React shop app** (`src/` + `erp-server`) unless noted.

## A. Commercial SaaS / S4 vendor operations

| Item | Status |
|---|---|
| Lead / prospect / demo pipeline for selling S4 | ABSENT (Django CRM only in DEV) |
| Support tickets inside product | ABSENT |
| Self-serve subscription checkout | ABSENT |
| Central license activation registry | ABSENT (placeholder) |
| Plan-based module gating (SKU modules) | ABSENT / incomplete |
| Automated renewal billing invoices for S4 customers | ABSENT |
| In-app SLA / status page | ABSENT |

## B. Tax / compliance automation

| Item | Status |
|---|---|
| FTA VAT return e-filing | ABSENT (reports assist only) |
| Certified ASP onboarding out-of-box | ABSENT (shop must configure) |
| India GST / e-way / TDS (explicitly out of roadmap) | ABSENT by lock |

## C. Inventory / manufacturing depth

| Item | Status |
|---|---|
| Cross-document IMEI uniqueness + check-digit | MISSING (partial registry only) |
| Full MRP / manufacturing BOM | Not primary product (trading ERP) |
| Advanced WMS (putaway, wave pick) | ABSENT (godown moves only) |

## D. Accounting depth

| Item | Status |
|---|---|
| Classic bank feed auto-import from all UAE banks | PARTIAL (import exists; not universal) |
| Separate payroll GL product | ABSENT (payroll posts expenses) |
| Full editable CoA as P0 | P2 demand-only per locked roadmap |

## E. Legal / policy pack (product distribution)

| Item | Status in repo |
|---|---|
| Terms of Service / Privacy / SLA as product artifacts | Not found as maintained legal pack in app root (ops/website may host separately — not verified as code) |

## F. Quality / ops

| Item | Status |
|---|---|
| Single `npm test` full suite gate in CI for every PR | PARTIAL (branch/e2e subsets; 162 tests exist locally) |
| Measured load tests 50–1000 users | ABSENT |
| Documented RPO/RTO with restore drill evidence | ABSENT in repo |

## Finding example

- **Finding ID:** M-CRM-01  
- **Module:** Sales business readiness (S4 vendor)  
- **Severity:** High (for SaaS scale); Medium (for manual pilot sales)  
- **Current condition:** No production lead/ticket UI.  
- **Evidence:** CRM only under `erp/backend/django_app/apps/crm` + `src/erp-build` DEV.  
- **Business impact:** Selling S4 relies on external CRM/spreadsheets.  
- **Recommended correction:** Build admin console or integrate external CRM; do not claim in-app CRM.  
- **Testing method:** Search production menus for Lead/Ticket — none.
