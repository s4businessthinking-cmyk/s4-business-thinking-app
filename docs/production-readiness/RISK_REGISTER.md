# Risk register (living)

| ID | Severity | Area | Status | Mitigation |
|---|---|---|---|---|
| SEC-001 | Critical | Restore privilege escalation via manageBackup | **Mitigated** | Owner-only restore + tests |
| SEC-002 | Critical | Restore bypassed `allowed()` / period lock | **Mitigated** | Pre-apply validation; fail closed |
| SEC-003 | High | Staff export of secrets | **Mitigated** | Export redaction + scope flag |
| SEC-004 | High | Weak invite entropy | **Mitigated** | CSPRNG + expiry |
| SEC-005 | High | XFF spoofing rate-limit bypass | **Mitigated** | TRUST_PROXY opt-in |
| DR-01 | High | No in-repo server backup script | **Mitigated (code)** | `backup.sh` added; cron/offsite ops pending |
| DR-02 | High | Restore continued without safety dump | **Mitigated** | Fail-closed `restore.sh` |
| DR-03 | Medium | Backups unencrypted at rest | **Mitigated (VPS ON)** | `/etc/s4erp/backup.key`; daily `.enc`; serve decrypt for pull |
| DR-04 | Medium | No staging restore drill | **Mitigated (local)** | `npm run drill:restore` PASS 8-Dec-2026; VPS staging host still optional |
| LIC-01 | High | Online activation placeholder risk | **Mitigated** | Activation ledger + tests |
| LIC-02 | Medium | maxBranches not enforced | **Mitigated** | `assertCanAddBranch` + security-hardening test |
| MT-01 | High | Tenant isolation gaps | **Mitigated (app reports)** | server fail-closed + PH02 list-aware blank shopId; deeper multi-IDB optional |
| P-OFF-01 | Medium | Multi-shop report mixing via blank shopId | **Mitigated (PH02)** | `filterLive` / `isLiveInList` across reports + ledger |
| OPS-01 | Medium | Off-site backup not configured | **Mitigated** | Windows pull + Drive mirror + MinIO rclone (`s4erpminio`) live |
| B-HEALTH-01 | Low | `/health` without DB | **Mitigated by design** | Use `/ready` for DB; liveness stays process-only |
| LIC-03 | High | Suspend/revoke only via env list + restart; a DB-level status would be overwritten by the next device heartbeat (`activateLicense` upserts `status: active`) | **Mitigated (9-Dec)** | `license_status` table + `POST /v1/admin/license-status`; activate/pull refuse suspended/revoked; `test/license-lifecycle.test.js` |
| LIC-04 | High | Realtime WebSocket listeners skipped `assertShopEntitled`: with enforce ON a suspended/revoked/expired shop still streamed data | **Mitigated (9-Dec)** | `realtime.js` gates `sub` + delta delivery (30 s cache); test fails without the gate |
| OPS-02 | Medium | `.env.local` points `npm run dev` at the production API; local QA traffic can reach prod | **Mitigated (9-Dec)** | `.env.local` default = `http://127.0.0.1:8710`; `.env.local.example` documents prod override |
| SEC-006 | Medium | Production admin token stored in plain text in `s4-license-generator/VENDOR-DESK.txt` next to `production-private.jwk` (outside git) | **Partially mitigated (9-Dec)** | Token moved to `%USERPROFILE%\.s4erp\secrets\` + ACL lock; jwk ACL locked; **VPS token rotate still pending** — see `SECRETS_HYGIENE.md` |
| PERF-01 | Medium | Local c=100 p95 943 ms (c=50: 261 ms) on i5-2400 with generator in-process; prod hardware not measured at c=50/100 | **Open** | Staging run with separate load generator before any concurrency claim |
