# Known limitations (honest)

Last reviewed: 2026-12-09. Do not market around these without fixing or disclosing.

## Security / tenancy

- `/health` is **liveness only** (process up). Use `/ready` for database readiness. (B-HEALTH-01 by design.)
- License enforce allows shops with **no activation ledger row** (`NO_SERVER_LICENSE_COMPAT`) so pilots are not locked out. Paying shops should have ledger rows.
- Client `.s4backup` files remain gzip JSON (not AES). Server MySQL dumps can be `.enc` on VPS.
- Deeper multi-IndexedDB isolation on one device for many company files is only partially hardened (report filters + sync hold); prefer one active company file per device when possible.

## Backup / DR

- Local Docker restore drill proves dump/import path; it is **not** a full VPS staging-host RTO proof for every release.
- Cloud MinIO off-site is configured on the current VPS; other clouds need new credentials.
- Losing `/etc/s4erp/backup.key` makes encrypted archives unrecoverable.

## License / commercial

- No Stripe (or other) automated payment gateway. Activation is admin Vendor Desk / manual ledger, not “client said paid”.
- Windows Authenticode code signing certificate is a purchase/ops item, not in-repo.

## Product / tax

- VAT reports assist bookkeeping; they are **not** FTA e-filing or certified submission.
- UAE e-invoice ASP submission requires a configured ASP; XML generation alone is not a successful government send.
- India GST / Tally two-way sync / Mode B UI clone remain out of scope unless unlocked.

## Performance

- `load:smoke` and business load scripts are **smoke**, not capacity certification.
- No measured proof of 1,000 concurrent users on production hardware.

## Dual code paths

- Some stock helpers remain duplicated across modules (P-STOCK-01). Behavior is covered by matrix tests; consolidation is optional maintainability work.
