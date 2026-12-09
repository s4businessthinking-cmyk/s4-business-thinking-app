# Working Features (evidence of real implementation)

Criteria: persistence via `offlineRepository` / server rules, non-stub UI, and/or automated tests. Live UAT of every shop workflow was **not** re-executed in this audit; items marked WORKING are code-complete with supporting tests or clear save paths.

## Core commerce

| Feature | Evidence |
|---|---|
| Sales invoice create/edit/cancel/delete | `sales-invoice/siSaveActions.js`, desktop form, audit calls |
| Purchase invoice + payments | `purchase/piInvoiceActions.js`, `usePiPaymentActions.js` |
| Quotations / delivery / sales orders | Same SI engine, tab kinds in `renderTabContent.jsx` |
| Customer / vendor masters | `customer-master/*`, `vendor-master/*` |
| Product master CRUD | `products/useProductActions.js` |
| Stock adjustments / transfers | `returns/StockAdjustmentTab.jsx`, `inventory/GodownsPanel.jsx` |
| Sales/purchase returns | `returns/ReturnsTab.jsx`, `returnsPost.js` |
| Document-driven on-hand stock | `inventory/stockMath.js` + tests |

## Accounting & reports

| Feature | Evidence |
|---|---|
| Double-entry style postings from documents | `ledger/globalLedger.js` (+ many `*.test.js`) |
| P&L, Balance Sheet, Trial Balance, Cash Flow, Books | `reports/ProfitLossReport.jsx`, `balanceSheet.js`, `cashFlow.js`, `booksHub.js` |
| Party ageing / overdue interest | `vouchers/PartyLedgerWindow.jsx`, `reports/OverdueInterestReport.jsx` |
| Bank reconciliation | `accounts/BankRecTab.jsx` |
| Opening balances hub | `accounts/OpeningHub.jsx` |
| Chart of accounts UI | `ledger/ChartOfAccountsScreen.jsx` |
| Audit log viewer + writers | `utils/auditLog.js`, ~40 call sites |

## Platform

| Feature | Evidence |
|---|---|
| Offline SQLite + sync queue | `offline/sqliteDb.js`, `firebaseSyncWorker.js` |
| Local + server auth bridge | `auth/localAuthBootstrap.js`, `erp-server/src/auth.js` |
| RBAC permissions | `team/permissionMatrix.js`, `erp-server/src/rules.js` |
| Mobile session keep until Logout | `sessionPerRun.js`, `mobileRuntime.js`, v1.0.108 boot fix |
| License offline ECDSA verify | `licenseService.js` |
| Trial server resolve + timeout | `trialServerSync.js`, server `/v1/trial/resolve` |
| Release to GitHub + VPS | workflows + v1.0.108 deploy success (ops evidence from this workspace session) |
| Branch transfer workflow | `branch-transfer/branchTransferService.js` + 16 tests |
| Job cards | `jobcard/*` |
| Employees / attendance / payroll-as-expense | `employees/*` |
| Print / PDF / xlsx tooling present | `print/*`, deps `jspdf`, `xlsx` |

## Finding template (example)

- **Finding ID:** WF-001  
- **Module:** Sales  
- **Severity:** Info  
- **Current condition:** Sales invoice save path writes `salesInvoices` and updates stock via document math.  
- **Evidence / path:** `src/sales-invoice/siSaveActions.js`  
- **Business impact:** Core revenue recording available for pilot shops.  
- **Recommended correction:** Continue live UAT checklist per shop (not a code defect).  
- **Testing method:** Create SI in test shop → verify stock/ledger reports.
