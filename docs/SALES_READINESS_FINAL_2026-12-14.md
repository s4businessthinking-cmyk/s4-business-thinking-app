# Sales readiness - final check, 14-Dec-2026

Go / no-go note for the owner. Evidence is what was run or read on 14-Dec-2026 on the development PC and a local
test shop. Production was only read (public site and `/health`); nothing was written, pushed or deployed.

## 1. Verdict

READY WITH CONDITIONS.

- Not ready to sell on today's production: it runs v1.0.111 of 10-Dec and has none of the fixes listed in
  section 5, including the one that lets an expired shop be renewed.
- After the deploy and the checks in section 3: fit for supervised, paid pilots - customers the owner onboards
  and supports directly.
- Not fit for unattended mass sale (self sign-up, self payment, no support).

Nothing here says "certified", "FTA approved" or "100%".

## 2. Is it professional software?

Yes, with conditions.

For: wide and consistent trading ERP (sales, purchase, stock, returns, ledgers, VAT reports, partners, branch
transfer, analytics), offline-first with sync, licence control with audit, period lock, owner PIN, staff
permissions enforced on the server, 1,150 app and 92 server unit tests, honest wording about tax filing in the
product itself.

Against: on this one day the first deep check of four areas found faults that touch money or access - an expired
shop could not renew, staff invite sign-up never worked against the server, a loss share did not reach the ledger,
a one-line bill could print on two pages, the Print Settings window showed old values on reopening. Areas that
have not had the same check probably hold faults of the same kind. There is no click-through test suite; the
desktop, Android and installed-web builds of the current code have not been opened at all.

## 3. Blockers before the first paying customer

| # | Blocker | Why |
|---|---|---|
| A1 | Deploy the 139 local commits (server, web, Windows, Android) | section 5: the paid model does not work on production today |
| A2 | Right after the deploy, on production: one real sign-up with the emailed code, and one staff invite sign-up | the code store is new and its MySQL statements have only been run against SQLite; if it fails nobody can sign up |
| A3 | Renew the real expired shop from the Vendor Desk and see it open | the reason this work started; never done on production |
| A4 | Backup restore proof for the production database | listed as open in `production-readiness/FINAL_REPORT.md`; not re-checked today |
| A5 | One real print on each printer type that will be sold with (A4, and thermal 80 mm if offered) | thermal bills are no longer forced to A4: output changes, and no printer was used in any check |

## 4. Must be told to every customer

- E-invoice: S4 builds and checks the XML; sending needs the shop's own Accredited Service Provider. The ASP
  sandbox run has not been done. S4 does not file VAT or talk to the FTA.
- Licence: issued and renewed by S4 by hand after payment. No online payment, no self-service checkout.
- Each PC, phone and browser is its own device and needs its own key; clearing browser data makes a new device.
- A shop whose licence ends is locked at once on the device; renewal needs internet.
- Support is by the owner (WhatsApp / email). Capacity for many concurrent users has not been load-tested.
- Windows installer is not code-signed: Windows shows a warning on install.
- Backup files exported from the app are not encrypted.

## 5. Local only, not on production

Production: `https://erp.s4businessthinking.com`, bundle `index-CWQ707kp.js`, version string 1.0.111;
`origin/main` = `d812c9f` "Release v1.0.111" (10-Dec-2026). Markers of today's work looked for in the live
bundle: all absent. Local `main` is 139 commits ahead.

| Area | What customers do not have yet |
|---|---|
| Licence | expired shop can renew; Vendor Desk renew / issue fixes; suspended / revoked / expired lock screens; open app locks by itself; no fall-back to the trial; staff invite sign-up |
| Login / email | code survives a server restart; clear message when the mail fails; English error texts; password rule shown correctly; HTML mail |
| Partners | loss share in the ledger; shared profit equals the P&L; settlement page; Excel and prints |
| Print | no second page for a bill that fits; paper size honoured; voucher layout, currency, amount in words, TRN; DRAFT / CANCELLED stamp; two-column Print Settings; stale settings on reopen |
| UAE e-invoice | PINT AE 1.0.4 XML, received e-invoices, panel fixes |
| Reports and options | about 100 commits of reports, analytics, options and fixes since v1.0.111 (see `git log origin/main..main`) |
| Not committed at all | the new Facebook page link in `src/settings/SettingsPanels.jsx` is an unsaved edit on this PC |

Selling today without a deploy means selling the old faults.

## 6. Evidence from this check

| Check | Result |
|---|---|
| App unit tests | 1,150 pass, 0 fail |
| Server unit tests | 92 pass, 0 fail |
| Production web build (`vite build`, to a temp folder) | builds; 79 files, 22.5 MB to cache on first load |
| Sign-up with emailed code (local) | account created; mail "NNNNNN - S4 Business Thinking verification code" from "S4 Business Thinking" |
| Owner login | opens the shop |
| Sales invoice (clicked) | one line 150.00 + 5% = 157.50, saved as SI-0001 "Invoice confirmed" |
| Its print (caught before the print window) | one A4 sheet, figures and amount in words correct |
| Tax / VAT (clicked) | opens after the owner PIN; output VAT 7.50 on 150.00 from that bill |
| Browser errors during the smoke | none |
| Earlier today, same code base | licence lock and renew, OTP to Gmail (Inbox; SPF, DKIM, DMARC pass), partners with balance sheet, prints, Print Settings |

Not clicked in this check: receipt and payment voucher through the screens (their print was built and read
earlier today), the e-invoice tab (the test shop was not a UAE shop; it had its own run), the Vendor Desk screen,
purchase invoice, returns, stock, sync between two devices, the Windows / Android / installed-web builds.

## 7. Top risks

| # | Risk | Severity |
|---|---|---|
| 1 | Production is 139 commits behind; the deploy is large and untested as a whole | High |
| 2 | New code store on MySQL not run before the deploy: sign-up could stop | High |
| 3 | Areas never deep-checked (returns, stock, sync conflicts, branch transfer, payroll) may hold faults like those found today | High |
| 4 | Windows, Android and installed-web builds of this code never opened | High |
| 5 | Restore of a production backup not proven | High |
| 6 | E-invoice never sent through a real ASP | Medium (disclose) |
| 7 | Printing checked without any printer; thermal output changed | Medium |
| 8 | Licence and payment are manual: every renewal depends on the owner being reachable | Medium |
| 9 | One person supports all customers; no capacity test | Medium |
| 10 | First load downloads 22.5 MB; slow on weak mobile data | Low |

## 8. Next three actions, in order

1. Deploy: take a production backup and prove it restores, commit or drop the Facebook link edit, release server
   + web + Windows + Android, then do A2 on production the same hour.
2. Renew the real expired shop (A3) and print one real bill on each printer type (A5).
3. Start two or three supervised pilot customers with section 4 told to them in writing; in parallel run the ASP
   sandbox.

## 9. Split

- A, before selling: section 3.
- B, acceptable in a supervised pilot: section 4, risks 6 - 9, the PARTIAL rows of the partners and print notes.
- C, later: payment gateway, code signing, page numbers on vouchers and statements, Excel gaps, half-page paper,
  capacity test, click-through test suite.

## 10. Release v1.0.112 - done 14-Dec-2026 (owner's go)

| Step | Result |
|---|---|
| Facebook page link | committed `34c3b9c` |
| Version | 1.0.112 in `package.json` and `android/app/build.gradle`, commit `4ff2602`, tag `v1.0.112` |
| Production backup before the deploy | `s4erp-20261214-1909.sql.gz.enc` on the VPS (`/www/backup/s4erp/`), made with the server's `backup.sh`; copy on the office PC in `S4-SERVER-BACKUP\backups\` |
| Restore proof | that dump restored into a disposable local MySQL: 34,975 documents, 10 accounts, 5 shops - equal to production at that time. Production was not written |
| New server code on MySQL | run against the restored copy before the deploy: `mail_codes` table created; sign-up code, one-minute rule, wrong code, sign-up and login all worked |
| Tests | app 1,150 pass, server 92 pass (this PC) |
| Push | `main` `d812c9f..4ff2602`, 142 commits |
| GitHub "Publish Release" | success: Windows installer, APK, web bundle, `latest.yml` published as v1.0.112 |
| GitHub "Deploy VPS" | success: VPS repository at `4ff2602`, API container restarted |
| After the deploy | `/health` ok; `/ready` ok on the server itself; `mail_codes` table present; 34,975 documents and 10 accounts as before; live web bundle carries 1.0.112 and today's changes |
| Sign-up code from production | sent to the owner's test address; arrived in the Gmail Inbox with the new subject; a second request inside a minute was refused (429) |

Open after the release:

- A full sign-up and a staff invite sign-up on production were not done by the assistant (they need a password
  typed on the live site); the owner does them once.
- The real expired shop is not renewed yet: it needs the Vendor Desk login and the shop's device ID.
- GitHub "CI" fails on `main`, as it did before v1.0.111: two server tests need
  `erp-server/scripts/assert-backup-encrypt-key.js`, which exists on the office PC but is not in the repository
  (that folder is excluded in this PC's `.git/info/exclude`). The same tests pass on the office PC.
- The public address `/ready` returns the web page, not the API answer; the API's own `/ready` works on the server.
- Windows and Android builds were produced by the pipeline; nobody has opened them yet.

Rollback: web and API - check out tag `v1.0.111` on the VPS repository and run `erp-server/install.sh` and
`deploy-website.sh`; data - `restore.sh` with the dump named above (it takes its own safety dump first). The new
`mail_codes` table is harmless to the old code.
