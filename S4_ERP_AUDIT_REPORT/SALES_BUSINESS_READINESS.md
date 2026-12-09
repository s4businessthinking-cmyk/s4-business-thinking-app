# Sales and Customer Management (S4 as a product)

This section audits whether **S4 Business Thinking the vendor** can run its own sales/support operations inside the shipped product.

## Result: NOT READY as in-app SaaS CRM

| Required module | Production app | Notes |
|---|---|---|
| Lead management | No | Django CRM + `erp-build` DEV only |
| Prospect / demo scheduling | No | |
| Sales pipeline | No | |
| Quotation for S4 licenses | No (shop quotations exist for merchants) | Different domain |
| Customer onboarding wizard for tenants | Partial | Shop setup wizard for merchants |
| Contracts | No | |
| Subscription admin console | Partial | License panels for device; no central SaaS admin |
| Payment tracking for S4 fees | No | |
| Renewal reminders (S4→customer) | No | Shop overdue reminders exist for merchants |
| Support tickets | No | |
| Communication history | No | |
| Feedback / NPS | No | |

## Implication

- **Pilot sales:** Use external CRM (HubSpot/Sheets) + manual license issuance.  
- **Scale SaaS:** Build separate Admin Console (or activate Django CRM behind auth) before public self-serve.

## Finding

- **ID:** COM-CRM-01  
- **Severity:** High for commercial scale; Medium for controlled pilots  
- **Evidence:** `erp/backend/django_app/apps/crm`, `src/erp-build/HrmCrmTestPanel.jsx`, production menus lack CRM  
- **Fix:** Separate admin product; do not conflate merchant ERP CRM needs with S4 vendor CRM
