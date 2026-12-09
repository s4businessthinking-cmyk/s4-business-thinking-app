# License and Subscription Audit

## What exists

| Capability | Status | Path |
|---|---|---|
| Offline signed license payload (ECDSA P-256) | REAL | `src/auth/licenseService.js`, `licensePayloadRules.js` |
| Device fingerprint binding | REAL | license + `trialDeviceSeal.js` |
| Online revocation list check | REAL (list from env) | `erp-server/src/license.js` `/v1/license/check` |
| Trial resolve on server | REAL | `trialServerSync.js`, `erp-server` trial routes |
| Local access gate in UI | REAL | `getLocalAccessStatus`, MainApp license panel |
| Online activation audit write | PLACEHOLDER | `recordLicenseActivationOnline` |
| Unique customer/tenant/license IDs as SaaS objects | PARTIAL | licenseId in payload; no full CRM ledger |
| Monthly/yearly plan commerce | ABSENT | Manual/ops |
| User/branch limits enforcement | ABSENT | |
| Grace/suspend/reactivate workflows | PARTIAL | status fields / revoke list only |
| Payment history / renewal invoices for S4 | ABSENT | |

## Security / abuse

- Device-only enforcement: `/v1/db/*` does not require valid paid license.  
- Revocation depends on ops maintaining env list.  
- Placeholder online activation → weak anti-piracy audit trail.

## Findings

| ID | Severity | Issue | Fix |
|---|---|---|---|
| LIC-001 | High | Placeholder activation | Server activation table + signed ack |
| LIC-002 | High | No server entitlement on data API | Gate paid shops |
| LIC-003 | Medium | No maxUsers/maxBranches enforce | Encode in license + server check |
| LIC-004 | Medium | maxDevices not counted | Heartbeat / activation slots |
| LIC-005 | Low | Test helpers in client (`expireTrialForTest`) | Ensure DEV-only forever |

## Commercial posture

Fit for **manually licensed pilot customers**. Not fit for unattended self-serve SaaS storefront without LIC-001–004.
