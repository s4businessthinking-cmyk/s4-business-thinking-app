# ERP transaction regression matrix (Phase 5)

**Command:** `npm run test:e2e:core` (includes `src/e2e/transactionMatrix.test.js`)  
**Last run:** 13/13 pass (2026-12-06)

| Case | Invariant checked |
|---|---|
| PI then SI | Dr=Cr, TB difference 0, stock net, vendor due + cash |
| Sales return | Stock restored, customer due reduced, books balance |
| Purchase return | Stock reduced, vendor payable reduced |
| Value note (credit) | Money/VAT adjust, **no** stock move |
| Stock adjust in/out | Net qty; cancelled adjust ignored |
| Cancelled SI | No stock/AR effect |
| VAT period report | output/input/payable after sales return |
| Return credit settlement | Oldest open bill first |
| Full chain PI→SI→SR→SA | TB balanced, stock coherent |

Existing focused suites (returnsPost, valueNote, stockMath, vat201, branch-transfer) remain the deeper unit coverage; this matrix guards cross-module regressions.
