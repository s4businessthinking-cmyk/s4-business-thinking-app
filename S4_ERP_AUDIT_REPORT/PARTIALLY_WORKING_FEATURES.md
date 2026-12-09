# Partially Working Features

| ID | Module | Severity | Condition | Evidence | Impact | Recommendation |
|---|---|---|---|---|---|---|
| P-VAT-01 | UAE VAT | High | VAT computed, VAT201 boxes laid out, CSV export; **not filed to FTA** | `reports/vat201.js`, `Vat201Panel.jsx` comments / UI | Shops still need manual FTA filing | Label product as “VAT report assist”, not “compliant e-file” |
| P-EINV-01 | UAE e-Invoice | High | UBL XML build + ASP HTTP send only if shop configures ASP | `tax/uaeEInvoice.js`, `uaeEInvoiceAsp.js` | Without ASP credentials, e-invoice incomplete | Document supported ASPs; certify against MoF/ASP docs |
| P-LIC-01 | License online | High | Offline verify works; online activation audit placeholder | `licenseService.js` `recordLicenseActivationOnline` → `ONLINE_LICENSE_AUDIT_NOT_CONNECTED_YET` | Cannot centrally prove activations | Implement activation ledger on server |
| P-LIC-02 | Plan limits | Medium | `maxDevices` in payload rules but not counted; no user/branch caps | `licensePayloadRules.js`; grep shows no enforcer | Over-use vs sold plan | Enforce on server + client |
| P-SER-01 | Serial/IMEI | Medium | Registry report exists; uniqueness only within one bill | `serialRules.js`, `serialRegistry.js` | Same IMEI can appear on two invoices | Cross-document uniqueness + optional check digit |
| P-BAK-01 | Backup | Medium | Client gzip backup + server export/restore exist; restore privilege too broad; server cron/`backup.sh` missing from repo | `backupService.js`, `erp-server/src/store.js` restore, `restore.sh` | Ops risk / privilege risk | See SECURITY_AUDIT |
| P-OFF-01 | Multi-shop on one device | Medium | Offline lists not centrally shop-filtered; callers filter; empty shopId can leak via `isLive` | `offlineRepository.js`, `reportFilters.js` | Report mixing on shared device | Centralize shop filter; reject blank shopId |
| P-HEALTH-01 | Ops health | Low | `/health` does not check DB | `erp-server/src/http.js` | False healthy under DB outage | Add DB ping |
| P-DJANGO-01 | Future ERP | Low | Django CRM/HRM apps exist but not production shop path | `erp/backend/.../crm`, `src/erp-build` DEV only | Confusion if marketed as live | Keep clearly “experimental” |
| P-STOCK-01 | Stock ledger dual path | Low | Live qty from `stockMath`; residual `stockManagementService` path | imports in `spare-parts-app.jsx` | Maintenance confusion | Deprecate unused path after confirm |
