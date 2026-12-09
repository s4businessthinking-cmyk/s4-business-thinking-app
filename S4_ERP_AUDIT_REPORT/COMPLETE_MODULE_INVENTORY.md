# Complete Module Inventory

Status legend: **REAL** = business logic + persistence observed; **PARTIAL** = real but limited; **UI-DEV** = developer/test only; **ABSENT** = not in production app path.

| Domain | Module | Status | Primary paths |
|---|---|---|---|
| Admin | Company / shop profile | REAL | `offline/shopService.js`, `settings/*` |
| Admin | Country / currency / FY | REAL | shop record + reports FY helpers |
| Admin | Tax / VAT config | REAL | `reports/taxDomain.js`, settings tax |
| Admin | Branches / company files | REAL | `branch-transfer/*` |
| Admin | Warehouses / godowns | REAL | `inventory/GodownsPanel.jsx`, `stockLocations.js` |
| Admin | Users / roles / permissions | REAL | `team/*`, `permissionMatrix.js`, server `rules.js` |
| Admin | Period lock | REAL | `accounts/periodLock.js` |
| Admin | Document numbering | REAL | `sales-invoice/siNumbering.js` (+ PI equivalents) |
| Product | Product master | REAL | `product-master/*`, `products/useProductActions.js` |
| Product | Categories / brands / barcode | REAL | product master fields |
| Product | UOM / prices / VAT on item | REAL | product + invoice calc |
| Inventory | Stock from documents | REAL | `inventory/stockMath.js`, `stockFromInvoices.js` |
| Inventory | Stock adjust / convert / exchange | REAL | `returns/Stock*.jsx` |
| Inventory | Stock Hub / valuation / reorder | REAL | `reports/stockHub.js`, `stockValuation.js`, `reorder.js` |
| Inventory | Batch / expiry | REAL | `inventory/batchExpiry.js` |
| Inventory | Serial / IMEI registry | PARTIAL | `reports/serialRegistry.js` (no cross-bill unique enforce) |
| Purchase | Vendor master | REAL | `vendor-master/*` |
| Purchase | PO / PI / GRN / payments | REAL | `purchase/*` |
| Purchase | Purchase return | REAL | `returns/ReturnsTab.jsx` |
| Sales | Customer master | REAL | `customer-master/*` |
| Sales | Quotation / SO / DN / SI | REAL | `sales-invoice/*` (kind variants) |
| Sales | Counter / POS shift | REAL | `counter/CounterHub.jsx` |
| Sales | Receipts / PDC | REAL | `siReceiptActions.jsx`, `vouchers/PdcWindow.jsx` |
| Sales | Credit control | REAL | `shared/creditControl.js` |
| Returns | Sales/purchase return | REAL | `returns/*` |
| Returns | Warranty / guarantee | REAL | `returns/WarrantyClaimTab.jsx` |
| Accounting | CoA | REAL | `ledger/chartOfAccounts.js` |
| Accounting | Global ledger | REAL | `ledger/globalLedger.js` |
| Accounting | Journals / vouchers | REAL | `vouchers/*` |
| Accounting | Books / TB / P&L / BS / CF | REAL | `reports/*` |
| Accounting | Bank rec / fixed assets / year end | REAL | `accounts/*`, `reports/yearEnd.js` |
| Accounting | Cost centre / budget / ratios | REAL | `reports/CostCentreReport.jsx`, `BudgetReport.jsx`, `RatioAnalysisReport.jsx` |
| Tax | VAT reports / VAT201 layout / CSV | PARTIAL | `reports/TaxReport.jsx`, `vat201.js` (not FTA filed) |
| Tax | UAE e-invoice XML + ASP send | PARTIAL | `tax/uaeEInvoice*.js` (needs shop ASP) |
| Workshop | Job card | REAL | `jobcard/*` |
| HR | Employees / attendance / payroll expense | REAL | `employees/*` |
| Expenses | Expenses + cheques | REAL | `expenses/*` |
| Partners | Partners / drawings | REAL | `partners/*` |
| Security cheques | Lifecycle | REAL | `securityCheque/*` |
| Branch transfer | Transfer + intercompany GL | REAL | `branch-transfer/*` |
| Audit | Append-only audit log | REAL | `utils/auditLog.js`, `returns/AuditLogTab.jsx` |
| License | Offline license + trial | PARTIAL | `auth/licenseService.js`, `erp-server/src/license.js` |
| Backup | Local + server export/restore | PARTIAL | `src/backup/*`, `erp-server` backup routes |
| Print | Invoice/print design | REAL | `print/*` |
| i18n | BN/EN | REAL | `i18n/translations.js` |
| SaaS CRM (sell S4) | Leads / tickets | ABSENT in prod UI | Only `erp/.../crm` + `erp-build` DEV |
| Django ERP suite | Full A51 apps | UI-DEV | `erp/backend/...`, not shop runtime |

## Menu / reports tabs (production)

From `dashboard/menuGroups.js` Reports tabs: accounts, balanceSheet, trialBalance, booksHub, cashFlow, fundsSummary, ratioAnalysis, costCentres, budget, tallyExport, partyAging, overdueInterest, stockHub, reorderAlerts, salesAnalytics, purchaseAnalytics, serialRegistry, tax, auditLog.
