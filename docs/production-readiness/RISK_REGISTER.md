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
| DR-03 | Medium | Backups unencrypted at rest | **Partial** | Optional AES encrypt; key outside backup dir |
| DR-04 | Medium | No staging restore drill | **Open / blocked** | Needs disposable MySQL |
| LIC-01 | High | Online activation placeholder risk | **Mitigated** | Activation ledger + tests |
| LIC-02 | Medium | maxBranches not enforced | **Open** | Phase 4 leftover |
| MT-01 | High | Tenant isolation gaps | **Partial** | blank shopId + existing suite; offline queue next |
| OPS-01 | Medium | Off-site backup not configured | **Open** | Operator sets `S4_BACKUP_OFFSITE_CMD` |
