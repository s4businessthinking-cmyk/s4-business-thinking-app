# Partners module gap check - 14-Dec-2026

Working note. The code was read, three faults were fixed, and the flow was clicked on a local test shop (erp-server
on 8710 with a scratch SQLite file, Vite on 5174). No production data was touched.

FULL = there and correct. PARTIAL = there with a limit. NO = not there. BUG = wrong before this check (fixed unless
it says otherwise).

## 1. Checklist

### Master

| Item | State | Note |
|---|---|---|
| Add / edit partner, types capital / working / both | FULL | `src/partners/PartnersTab.jsx`, fields in `partners.js` |
| Share %, loss % (blank = same as profit) | FULL | |
| Capital agreed | FULL | alert while the capital paid in is below it |
| Interest on capital, salary for a working partner | FULL | both are taken in the profit share (section 3), not as an expense |
| Bank, ID numbers and expiry, agreement, signing right, witnesses, nominee, emergency contact | FULL | |
| Left the partnership: date and reason | PARTIAL | status and date only; see Exit |
| Papers (photo / PDF, number, expiry) | FULL | `partnerDocs` |
| Share total | FULL | Save refuses a total over 100%; a total that is not 100% shows as a warning and an alert |
| Delete a partner | NO | by design: a partner is marked as left, never deleted |

### Money entries

| Item | State | Note |
|---|---|---|
| Capital in, capital out, drawing, paid to partner, profit added to capital | FULL | |
| Cash / bank transfer / cheque / card | FULL | a bounced or post-dated partner cheque was not looked at |
| Cancel | FULL | cancelled entries leave the accounts; written to the audit log |
| Edit an entry | NO | cancel and enter again |
| Period lock | PARTIAL | entries with a date are locked with the books; a profit share (dated at the period end) can still be saved or cancelled after the lock |
| Opening capital | PARTIAL | entered as "Capital brought in" on the opening date; the Opening hub has no partner line of its own |

### Profit and loss sharing

| Item | State | Note |
|---|---|---|
| Period (monthly / quarterly / half-yearly / yearly, first month, payout days, reserve %) | FULL | owner only |
| Profit taken from the accounts, or typed by hand | FULL | BUG fixed: section 2 (a) |
| Order: reserve, salaries, interest on capital, then share % | FULL | |
| Loss shared by loss % | FULL | BUG fixed: section 2 (b) |
| Joined or left inside the period: share for the days in | FULL | |
| Interest on capital | PARTIAL | on the capital at the start of the period; capital added inside the period earns from the next one |
| Salary of a money-only partner | BUG fixed | section 2 (c) |
| One period shared once (no overlap) | FULL | |
| Payout due date and reminder | FULL | |
| Reinvest (profit to capital) or pay out | FULL | |

### Books

| Item | State | Note |
|---|---|---|
| Capital, drawing, payout in the Global Ledger and Balance Sheet | FULL | one equity account per partner = capital + profit account |
| Capital and profit account as two lines on the Balance Sheet | PARTIAL | the split is on the partner statement only |
| Drawing is not an expense | FULL | never reaches the Profit and Loss |
| Partner took shop money for own use, entered in Expenses | FULL | saved as a drawing (owner only), the expense is cancelled |
| Shop bill paid from a partner's own pocket | FULL | cost of the shop, credited to the partner, shop cash unchanged |
| Partner salary / advance / bonus as an expense | FULL | blocked in Expenses |
| Cash Flow | FULL | partner money under "owner"; a partner-paid bill moves no cash |
| Profit share in the ledger | FULL | Dr Profit Distribution, Cr partner (BUG fixed for a loss) |

### Controls

| Item | State | Note |
|---|---|---|
| Owner PIN before the Partners page | FULL | clicked |
| Staff: view / add-edit / delete / print | FULL | server rules `partners`, `partnerEntries`, `partnerDocs`; server test "partners stay closed until the owner ticks view/manage" |
| Sharing rules and the partner name list | FULL | owner only (kept on the shop record) |
| Alerts: period not shared, payout due, overdrawn, share total, capital still to come, agreement ending, ID / paper expiring | FULL | |
| Alert wording after a loss | PARTIAL | says "has drawn more than their share" when the minus comes from a loss |

### Reports

| Item | State | Note |
|---|---|---|
| Partner statement (capital and profit account, running balances) | FULL | print, WhatsApp PDF |
| Partner profile print | FULL | |
| Excel of the statement or entries | FULL | added, section 6 |
| Print / Excel of a profit share (who got what for a period) | FULL | added, section 6 |
| Funds summary / dashboard | FULL | through the ledger |

### Exit

| Item | State | Note |
|---|---|---|
| Mark as left, share stops from that date | FULL | |
| Final settlement | FULL | Settlement page, section 6. No goodwill or revaluation |

## 2. Faults fixed

(a) Profit shared was not the Profit and Loss figure. The profit-sharing screen left journals out of the profit
(depreciation, exchange difference, typed expense or income journals) and did not pass the customer and supplier
lists. It now loads the same inputs as the Profit and Loss report (`PartnersTab.jsx`, `renderTabContent.jsx`).

(b) A loss share never reached the ledger. The ledger drops negative lines, so a period shared at a loss changed
the partner statement but not the partner's ledger account or the Balance Sheet; with a salary in the same period
the entry was one-sided. Each line now goes on its own side (`src/ledger/globalLedger.js`).

(c) A money-only partner still got a salary when one had been typed while the partner was a working one
(`partners.js`).

## 3. Worked by hand

Unit test `src/partners/partnerBooks.test.js`, partners Anis 60% and Babu 40%:

| Step | Anis capital / profit a/c | Babu capital / profit a/c |
|---|---|---|
| Capital 60,000 cash and 40,000 bank | 60,000 / 0 | 40,000 / 0 |
| Babu pays a 1,050 shop bill from his pocket | | 40,000 / 1,050 |
| Anis draws 2,000 | 60,000 / -2,000 | |
| January profit 14,000 shared | 60,000 / 6,400 | 40,000 / 6,650 |
| Babu paid 3,000; Anis moves 1,000 to capital | 61,000 / 5,400 | 40,000 / 3,650 |

Ledger account = capital + profit account for both (66,400 and 43,650). Balance sheet: assets 110,750 = VAT due
700 + equity 110,050. Further cases: a loss of 3,000 (-1,800 / -1,200), a salary with a loss left over, journals.

Clicked on the local test shop: capital 60,000 cash and 40,000 bank, rent 5,000 from shop cash, 1,000 paid from
Babu's pocket, Anis drew 2,000, no sales.

| Screen | Shown | By hand |
|---|---|---|
| Profit sharing, Oct - Dec 2026 | net loss -6,000; Babu -2,400, Anis -3,600 | 5,000 + 1,000; 40% and 60% |
| Statement Anis | capital 60,000, overdrawn 5,600 | -2,000 - 3,600 |
| Statement Babu | capital 40,000, overdrawn 1,400 | 1,000 - 2,400 |
| Balance Sheet 14/12/2026 (before the share date) | cash 53,000, bank 40,000; Anis 58,000, Babu 41,000, loss -6,000; balanced, agrees with P&L | 60,000 - 2,000; 40,000 + 1,000 |
| Balance Sheet 31/12/2026 | Anis 54,400, Babu 38,600, Profit Distribution 6,000, loss -6,000; total 93,000 | 60,000 - 5,600; 40,000 - 1,400 |
| Staff with no partner right | no Partners menu | |

## 4. Not checked

- A profit (not a loss) period, payout and reinvest were not clicked; they are in the unit test.
- Journals in the shared profit: unit test on the ledger only. The Profit and Loss module (`accountsCalc.js`) does
  not load under `node --test`, so its figure was compared on screen for the expense-only shop.
- Staff with "view" and with "add / edit" were not clicked; the server test covers them.
- Interest on capital, mid-period joiner and reserve: existing unit tests, not clicked.
- Entry dates: the date box did not take the scripted dates, so every clicked entry carries 14/12/2026.

## 5. Left for later

- Capital and profit account as two Balance Sheet lines.
- Lock a profit share with the books (today it can be saved or cancelled in a locked period).
- Interest on capital by the day for capital added inside a period.
- Alert text for a minus that comes from a loss.

## 6. Added after the check: settlement page, Excel and prints

Settlement (Partners -> Settlement): pick the partner, the leaving date and how the money is paid. The page shows
capital, the profit account, and what is paid:

1. an overdrawn profit account is taken out of the capital first (new entry kind "Overdrawn amount taken from
   capital", no cash moves),
2. profit still due is paid ("Paid to partner"),
3. the capital left is returned ("Capital withdrawn").

Save writes those entries with the note "Final settlement" and marks the partner as left. If the capital does not
cover the overdrawn amount the rest is shown as still owed by the partner; it is not written off. The page warns
when the profit of the period the leaving date falls in is not shared yet. Logic and tests:
`partnerSettlement`, `settlementEntries` in `src/partners/partners.js`.

Excel (CSV) and print: partner statement (Excel added), entries list (both), each saved profit share (both),
settlement sheet (both). All behind the "print partners" right.

Clicked on the local test shop: Anis capital 60,000, drew 2,000; Babu capital 40,000 in the bank.

| Step | Shown | By hand |
|---|---|---|
| Settlement page, Anis | capital 60,000; overdrawn -2,000; taken from capital -2,000; capital to return 58,000; total 58,000 | 60,000 - 2,000 |
| Save settlement | two entries, Anis marked as left, page says settled, Save disabled | |
| Statement Anis after | capital 0, profit account 0 | |
| Balance Sheet | cash 0, bank 40,000; Babu 40,000; balanced, agrees with P&L | 60,000 - 2,000 - 58,000 |
| Excel: settlement, statement, entries, profit share | file content read back: headings and the same figures as on screen | |

The four Print buttons were clicked in a second run (capital 60,000 and 40,000, Anis drew 2,000, profit 10,000
typed by hand for Oct - Dec 2026, both partners in for 18 of 92 days). The sheet each button builds was caught
before the print window and read on screen; the browser's own print dialog was not opened.

| Print | On the sheet |
|---|---|
| Entries | three entries with date, partner, type, method, amount |
| Profit share | net profit 10,000; Anis 60% for 20% of the period 1,173.91; Babu 782.61; total 1,956.52; 8,043.48 stays in the business; payout due 29/12/2026 |
| Statement, Anis | capital 60,000; profit account -2,000 + 1,173.91 = -826.09 |
| Settlement, Anis | taken from capital -826.09; capital to return 59,173.91; total 59,173.91; signature lines |

Not clicked: the case where the capital does not cover the overdrawn amount (unit test only) and a settlement in a
locked period.
After a partner leaves, the shares of those who stay no longer add up to 100%; the owner sets the new shares.
