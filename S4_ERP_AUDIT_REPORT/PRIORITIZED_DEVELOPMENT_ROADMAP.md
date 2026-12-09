# Prioritized Development Roadmap (post-audit)

**Stop rule:** No implementation in this audit. Wait for explicit approval.

## P0 — Before expanding beyond controlled pilots

1. **SEC-001 / SEC-002** — Harden backup restore/export privileges and redaction.  
2. **DR-01 / DR-04** — Prove automated MySQL backup + quarterly restore drill.  
3. **LIC-001 / LIC-002** — Activation ledger + server entitlement on data APIs.  
4. **VAT messaging** — Ensure product/sales copy does not over-claim FTA filing.  
5. **Invite hardening** — CSPRNG + rate limit + authenticated redeem.

## P1 — Limited commercial launch

6. **LIC-003 / LIC-004** — Enforce max users / branches / devices.  
7. **COM-CRM-01** — Admin console or external CRM integration SOP.  
8. **IMEI uniqueness** shop-wide.  
9. **Offline persist()** + session durability mirror on APK.  
10. **PERF staging pack** — 50 and 100 concurrent user tests.  
11. **E-invoice** ASP certification path per country launch.

## P2 — Scale / polish

12. Full CI `npm test` + security scan gates.  
13. Encrypt backup files.  
14. Health check includes DB.  
15. Remove/merge dead stock services.  
16. Optional Django CRM promotion (only if product decision).  
17. Legal pack: ToS, Privacy, SLA, DPA published and linked.

## Explicitly do not do without unlock

- Rewrite to Django as primary shop runtime.  
- India GST Mode B.  
- 1:1 Tradeasy menu clone.  
- Destructive production experiments.
