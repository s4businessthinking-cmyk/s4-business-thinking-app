# Backup and Recovery Audit

## Client

| Item | Status | Path |
|---|---|---|
| Manual/local gzip backup | REAL | `src/backup/backupService.js` |
| Auto backup interval | REAL | 4h desktop/web, 6h mobile |
| Encryption at rest of backup file | ABSENT | gzip JSON |
| Backup before logout (owner) | REAL | `backupOnExit.js` |
| Unit tests for helpers | REAL | `backupLocal.test.js` |

## Server

| Item | Status | Path |
|---|---|---|
| Shop export/restore API | REAL | `/v1/backup/*` via `store.js` |
| Privilege model | BROKEN for least privilege | SEC-001/002 |
| `restore.sh` full DB import | PRESENT | `erp-server/restore.sh` |
| `backup.sh` referenced by restore | NOT IN REPO | `restore.sh` calls it |
| Scheduled VPS dumps in repo | ABSENT | Ops may exist outside git — unverified |
| Continue if safety dump fails | RISK | `restore.sh` continues |

## RPO / RTO

| Metric | Documented? | Estimated |
|---|---|---|
| RPO | No formal doc | Client: up to auto interval; Server: unknown without cron evidence |
| RTO | No formal doc | Depends on dump size + Docker import; untested drill |

## Findings

| ID | Severity | Issue | Fix |
|---|---|---|---|
| DR-01 | High | No in-repo proof of automated off-site DB backup | Add cron + off-site + runbook |
| DR-02 | High | Restore privilege model unsafe | Owner-only + allowed() |
| DR-03 | Medium | Backup files unencrypted | Encrypt with owner secret |
| DR-04 | Medium | No restore drill evidence | Quarterly restore to staging |
| DR-05 | Medium | Safety dump failure non-blocking | Fail closed |

## Data loss risk statement

**Permanent loss risk is Medium–High** if: (a) only device IndexedDB exists and is evicted, and (b) server backups are not verified. Pilots must enable cloud sync + owner export discipline.
