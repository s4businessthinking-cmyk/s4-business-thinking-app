# Feature-preservation checklist

Use before large refactors and at Phase 10. Mark only after evidence (automated test or manual UAT). Status at Phase 0 baseline: inventory from code + audit (`WORKING_FEATURES.md` / `COMPLETE_MODULE_INVENTORY.md`).

| Area | Feature | Baseline present? | Post-change verify |
|---|---|---|---|
| Inventory | Products CRUD | Yes | |
| Inventory | Warehouses / godowns | Yes | |
| Inventory | Stock from documents | Yes | |
| Inventory | Stock adjust / transfer | Yes | |
| Inventory | Serial / IMEI registry | Partial | |
| Vendors | Vendor master | Yes | |
| Purchasing | PO / PI / GRN / payments | Yes | |
| Purchasing | Purchase return | Yes | |
| Sales | Customer master | Yes | |
| Sales | Quotation / SO / DN / SI | Yes | |
| Sales | POS / counter shift | Yes | |
| Sales | Receipts / PDC | Yes | |
| Sales | Credit / debit (value) notes | Yes | |
| Sales | Sales return | Yes | |
| Accounting | CoA / journals / vouchers | Yes | |
| Accounting | Ledgers / TB / P&L / BS / CF | Yes | |
| Accounting | Period lock | Yes | |
| Accounting | Opening balances | Yes | |
| Tax | VAT reports (assistive) | Partial | Never claim FTA e-filing without proof |
| Branches | Branch company files / transfer | Yes | |
| Staff | Users / permissions / invites | Yes | |
| HR | Employees / attendance | Yes | |
| Expenses | Expenses / cheques | Yes | |
| Workshop | Job cards | Yes | |
| Audit | Audit log viewer + writers | Yes | |
| Backup | Client export + server restore | Yes (hardened) | |
| Offline | sql.js + sync queue | Yes | |
| Print | Invoice / PDF | Yes | |
| License | Offline ECDSA + trial | Yes | |
| Platforms | Electron / Capacitor / PWA | Yes | |

**Phase 1 change impact:** Backup restore/export ACL and invite entropy only. Core commerce paths untouched. Regression: `test:e2e:core` + `test:branch` + `erp-server` tests green after change.
