import test from "node:test";
import assert from "node:assert/strict";
import { buildGlobalLedger, balances } from "../ledger/globalLedger.js";
import { buildBalanceSheet } from "../reports/balanceSheet.js";
import { buildCashFlow } from "../reports/cashFlow.js";
import { computeDistribution, partnerLedger } from "./partners.js";

// Two partners, 60 / 40. Every number below is worked by hand; the partner statement, the ledger, the balance sheet
// and the profit and loss must tell the same story.

const S = "s1";
const partners = [
  { id: "pa", shopId: S, name: "Anis", partnerType: "capital", sharePercent: 60, status: "active", joinDate: "2026-01-01" },
  { id: "pb", shopId: S, name: "Babu", partnerType: "working", sharePercent: 40, status: "active", joinDate: "2026-01-01" },
];
const sale = (id, date, net, vat) => ({ id, shopId: S, status: "paid", invoiceNo: id, invoiceDate: date, customerName: "Walk-in", grandTotal: net + vat, totalVat: vat, amountPaid: net + vat, paymentMethod: "cash", items: [] });
const expense = (id, date, net, vat, extra = {}) => ({ id, shopId: S, status: "active", expenseNo: id, expenseDate: date, category: "rent", amount: net + vat, vatAmount: vat, method: "cash", ...extra });
const entry = (id, kind, partnerId, amount, date, method = "cash") => ({ id, shopId: S, status: "active", kind, partnerId, partnerName: partners.find((p) => p.id === partnerId).name, amount, date, method });

const januaryDocs = {
  salesInvoices: [sale("SI-1", "2026-01-10", 20000, 1000)],
  purchaseInvoices: [],
  expenses: [
    expense("EX-1", "2026-01-15", 5000, 250),
    // Babu paid a shop bill from his own pocket: a cost of the shop, owed to Babu, no shop cash moves.
    expense("EX-2", "2026-01-20", 1000, 50, { method: "partner", paidByPartner: true, partnerId: "pb", partnerName: "Babu" }),
  ],
  receipts: [],
  payments: [],
};
const januaryEntries = [
  entry("c1", "capitalIn", "pa", 60000, "2026-01-01"),
  entry("c2", "capitalIn", "pb", 40000, "2026-01-01", "bank_transfer"),
  entry("d1", "drawing", "pa", 2000, "2026-01-25"),
];
const distributionEntry = (id, from, to, dist) => ({
  id, shopId: S, status: "active", kind: "distribution", label: `${from} - ${to}`, periodFrom: from, periodTo: to,
  allocations: dist.allocations.map((a) => ({ partnerId: a.partnerId, name: a.name, total: a.total })),
});
const ledgerOf = (docs, entries) => buildGlobalLedger({ ...docs, partnerEntries: entries }, { shopId: S, expenseLabel: () => "Rent" });
// Profit of a period as the books hold it: income less cost accounts (the Profit & Loss screen is checked by hand in
// docs/PARTNERS_GAP_2026-12-14.md; its module does not load under node --test).
const profitOf = (docs, from, to, entries = []) => {
  const ledger = ledgerOf(docs, entries);
  const isPl = (key) => ["income", "expense"].includes(ledger.accounts.get(key)?.group);
  return ledger.postings.filter((p) => isPl(p.key) && p.date >= from && p.date <= to).reduce((t, p) => t + p.cr - p.dr, 0);
};
const balanceOf = (ledger, key, to = "") => balances(ledger.postings, to).get(key) || 0;

test("drawing and capital stay out of the profit; a partner-paid bill is a cost", () => {
  // income 20,000 - rent 5,000 - partner-paid bill 1,000 = 14,000 (VAT on the bills is not a cost)
  assert.equal(profitOf(januaryDocs, "2026-01-01", "2026-01-31"), 14000);
  assert.equal(profitOf(januaryDocs, "2026-01-01", "2026-01-31", januaryEntries), 14000);
});

test("profit share, payout and reinvest: statement = ledger = balance sheet", () => {
  const dist = computeDistribution({ netProfit: profitOf(januaryDocs, "2026-01-01", "2026-01-31"), partners, entries: januaryEntries, from: "2026-01-01", to: "2026-01-31" });
  assert.deepEqual(dist.allocations.map((a) => [a.name, a.total]), [["Anis", 8400], ["Babu", 5600]]);
  assert.equal(dist.unallocated, 0);

  const entries = [
    ...januaryEntries,
    distributionEntry("ds1", "2026-01-01", "2026-01-31", dist),
    entry("p1", "payout", "pb", 3000, "2026-02-05", "bank_transfer"),
    { ...entry("r1", "reinvest", "pa", 1000, "2026-02-05"), method: "" },
  ];

  // Statements: capital and profit account kept apart.
  const a = partnerLedger("pa", entries, S, januaryDocs.expenses);
  const b = partnerLedger("pb", entries, S, januaryDocs.expenses);
  assert.deepEqual([a.capital, a.current], [61000, 5400]); // 60,000 + 1,000 reinvested | 8,400 - 2,000 drawn - 1,000 reinvested
  assert.deepEqual([b.capital, b.current], [40000, 3650]); // 40,000 | 1,050 bill paid + 5,600 share - 3,000 paid
  assert.equal(b.spentForShop, 1050);

  // Ledger: one account per partner = capital + profit account (credit balance shows negative).
  const ledger = ledgerOf(januaryDocs, entries);
  assert.equal(-balanceOf(ledger, "p:pa"), a.capital + a.current);
  assert.equal(-balanceOf(ledger, "p:pb"), b.capital + b.current);
  assert.equal(balanceOf(ledger, "a:cash in hand"), 60000 + 21000 - 5250 - 2000);
  assert.equal(balanceOf(ledger, "a:bank"), 40000 - 3000);
  assert.equal(balanceOf(ledger, "a:profit distribution"), 14000);
  // Every entry balances.
  assert.equal(ledger.postings.reduce((t, p) => t + p.dr - p.cr, 0), 0);

  // Balance sheet: assets 110,750 = VAT due 700 + equity 110,050 (partners 110,050; profit 14,000 less the 14,000 shared).
  const sheet = buildBalanceSheet({ accounts: ledger.accounts, bal: balances(ledger.postings) });
  assert.equal(sheet.difference, 0);
  assert.equal(sheet.totalAssets, 110750);
  assert.equal(sheet.totalLiabilities, 700);
  assert.equal(sheet.totalEquity, 110050);
  assert.equal(sheet.profit, 14000);
  const equity = Object.fromEntries(sheet.equity[0].lines.map((l) => [l.name, l.amount]));
  assert.equal(equity.Anis, 66400);
  assert.equal(equity.Babu, 43650);
  assert.equal(equity["Profit Distribution"], -14000);

  // Cash flow: the partner-paid bill moved no shop money; partner money sits under the owners.
  const flow = buildCashFlow(ledger.postings, ledger.accounts, { from: "2026-01-01", to: "2026-02-28" });
  assert.equal(flow.closing, 73750 + 37000);
});

test("a loss share comes off each partner in the ledger as well", () => {
  const docs = { ...januaryDocs, expenses: [...januaryDocs.expenses, expense("EX-3", "2026-02-10", 3000, 0)] };
  const jan = computeDistribution({ netProfit: 14000, partners, entries: januaryEntries, from: "2026-01-01", to: "2026-01-31" });
  const febLoss = profitOf(docs, "2026-02-01", "2026-02-28");
  assert.equal(febLoss, -3000);
  const feb = computeDistribution({ netProfit: febLoss, partners, entries: januaryEntries, from: "2026-02-01", to: "2026-02-28" });
  assert.deepEqual(feb.allocations.map((a) => [a.name, a.total]), [["Anis", -1800], ["Babu", -1200]]);

  const entries = [...januaryEntries, distributionEntry("ds1", "2026-01-01", "2026-01-31", jan), distributionEntry("ds2", "2026-02-01", "2026-02-28", feb)];
  const a = partnerLedger("pa", entries, S, docs.expenses);
  const b = partnerLedger("pb", entries, S, docs.expenses);
  assert.equal(a.current, 8400 - 2000 - 1800);
  assert.equal(b.current, 1050 + 5600 - 1200);

  const ledger = ledgerOf(docs, entries);
  assert.equal(-balanceOf(ledger, "p:pa"), a.capital + a.current);
  assert.equal(-balanceOf(ledger, "p:pb"), b.capital + b.current);
  assert.equal(balanceOf(ledger, "a:profit distribution"), 14000 - 3000);
  assert.equal(ledger.postings.reduce((t, p) => t + p.dr - p.cr, 0), 0);
  const sheet = buildBalanceSheet({ accounts: ledger.accounts, bal: balances(ledger.postings) });
  assert.equal(sheet.difference, 0);
});

test("salary to the working partner with a loss left for the other: the entry still balances", () => {
  const withSalary = [partners[0], { ...partners[1], monthlySalary: 5000 }];
  // profit 3,000: Babu's salary 5,000 leaves -2,000 to share: Anis -1,200, Babu 5,000 - 800 = 4,200
  const dist = computeDistribution({ netProfit: 3000, partners: withSalary, entries: januaryEntries, from: "2026-01-01", to: "2026-01-31" });
  assert.deepEqual(dist.allocations.map((a) => [a.name, a.total]), [["Anis", -1200], ["Babu", 4200]]);
  const entries = [...januaryEntries, distributionEntry("ds1", "2026-01-01", "2026-01-31", dist)];
  const ledger = ledgerOf({ salesInvoices: [], purchaseInvoices: [], expenses: [], receipts: [], payments: [] }, entries);
  assert.equal(ledger.postings.reduce((t, p) => t + p.dr - p.cr, 0), 0);
  assert.equal(-balanceOf(ledger, "p:pa"), 60000 - 2000 - 1200);
  assert.equal(-balanceOf(ledger, "p:pb"), 40000 + 4200);
  assert.equal(balanceOf(ledger, "a:profit distribution"), 3000);
});

test("a money-only partner gets no salary even when one is still stored on the profile", () => {
  const sleeping = [{ ...partners[0], monthlySalary: 4000 }, partners[1]];
  const dist = computeDistribution({ netProfit: 10000, partners: sleeping, entries: [], from: "2026-01-01", to: "2026-01-31" });
  assert.equal(dist.salaries, 0);
  assert.deepEqual(dist.allocations.map((a) => a.total), [6000, 4000]);
});

test("journal costs lower the profit that is shared", () => {
  const journal = { id: "j1", shopId: S, status: "active", voucherType: "journal", voucherNo: "JV-1", voucherDate: "2026-01-31", lines: [{ account: "Depreciation", debit: 400 }, { account: "Furniture", credit: 400 }] };
  assert.equal(profitOf({ ...januaryDocs, accountVouchers: [journal] }, "2026-01-01", "2026-01-31"), 13600);
});
