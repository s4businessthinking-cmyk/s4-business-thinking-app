import test from "node:test";
import assert from "node:assert/strict";
import { accountGroupsReport, accountGroupsRows } from "./accountGroupsReport.js";
import { buildTrialBalance } from "./trialBalance.js";
import { buildGlobalLedger } from "../ledger/globalLedger.js";

const S = "s1";
const data = {
  salesInvoices: [{ id: "si1", shopId: S, status: "confirmed", invoiceNo: "SI-1", invoiceDate: "2026-10-01", customerId: "c1", customerName: "Al Noor", grandTotal: 100, totalVat: 0, amountPaid: 0, paymentMethod: "credit" }],
  purchaseInvoices: [],
  accountVouchers: [
    { id: "j1", shopId: S, status: "active", voucherType: "journal", voucherNo: "JV-1", voucherDate: "2026-10-08", lines: [{ account: "Office Rent", debit: 300 }, { account: "Cash in Hand", credit: 300 }] },
    { id: "j2", shopId: S, status: "active", voucherType: "journal", voucherNo: "JV-2", voucherDate: "2026-10-09", lines: [{ account: "Tea and Snacks", debit: 20 }, { account: "Cash in Hand", credit: 20 }] },
    { id: "j3", shopId: S, status: "active", voucherType: "journal", voucherNo: "JV-3", voucherDate: "2026-10-10", lines: [{ account: "Courier", debit: 15 }, { account: "Cash in Hand", credit: 15 }] },
  ],
};
// Indirect Expenses > Office; an empty, switched-off group on the asset side
const coaGroups = [
  { id: "g1", code: "50", nameEn: "Indirect Expenses", nameBn: "পরোক্ষ খরচ", nature: "expense" },
  { id: "g2", code: "51", nameEn: "Office", nature: "expense", parentId: "g1" },
  { id: "g3", nameEn: "Fixed Assets", nature: "asset", active: false },
];
const chart = [{ name: "Office Rent", groupId: "g2" }, { name: "Tea and Snacks", groupId: "g1" }];
const natureOf = (name) => (["office rent", "tea and snacks", "courier"].includes(String(name).toLowerCase()) ? "expense" : undefined);
const ledger = buildGlobalLedger(data, { shopId: S, customers: [{ id: "c1", customerName: "Al Noor" }], natureOf });
const tb = buildTrialBalance(ledger, { from: "2026-10-01", to: "2026-10-31", chart, coaGroups });

test("sides, then the shop's groups with their sub-groups folded in, loose accounts, empty groups kept", () => {
  const rep = accountGroupsReport(tb, coaGroups);
  const by = Object.fromEntries(rep.rows.map((r) => [r.id, r]));
  assert.deepEqual([by["s:customer"].accounts, by["s:customer"].closing, by["s:customer"].level], [1, 100, 0]);
  assert.deepEqual([by["s:money"].accounts, by["s:money"].cr, by["s:money"].closing], [1, 335, -335]);
  // the parent group holds its own account and the sub-group's
  assert.deepEqual([by["g:g1"].name, by["g:g1"].code, by["g:g1"].level, by["g:g1"].accounts, by["g:g1"].dr], ["Indirect Expenses", "50", 1, 2, 320]);
  assert.deepEqual([by["g:g2"].level, by["g:g2"].accounts, by["g:g2"].closing], [2, 1, 300]);
  assert.deepEqual([by["u:expense"].accounts, by["u:expense"].closing], [1, 15]);
  assert.deepEqual([by["s:expense"].accounts, by["s:expense"].closing], [3, 335]);
  // an empty group is listed with nothing in it, on a side that has no account
  assert.deepEqual([by["s:asset"].accounts, by["g:g3"].accounts, by["g:g3"].active, by["g:g3"].closing], [0, 0, false, 0]);
  assert.equal("u:customer" in by, false);
  assert.deepEqual([rep.groups, rep.empty], [3, 1]);
  // order: a side, its groups in tree order, then the loose accounts
  const ids = rep.rows.map((r) => r.id);
  assert.deepEqual(ids.slice(ids.indexOf("s:expense"), ids.indexOf("s:expense") + 4), ["s:expense", "g:g1", "g:g2", "u:expense"]);
});

test("the sides add up to the trial balance, and a side is its groups plus the loose accounts", () => {
  const rep = accountGroupsReport(tb, coaGroups);
  assert.equal(rep.totals.accounts, tb.accounts.length);
  assert.deepEqual([rep.totals.dr, rep.totals.cr, rep.totals.closing], [tb.totals.dr, tb.totals.cr, 0]);
  const by = Object.fromEntries(rep.rows.map((r) => [r.id, r]));
  assert.equal(by["g:g1"].closing + by["u:expense"].closing, by["s:expense"].closing);
  assert.equal(accountGroupsReport(tb, coaGroups, true).rows.find((r) => r.id === "g:g1").name, "পরোক্ষ খরচ");
  assert.deepEqual(accountGroupsReport(null), { rows: [], totals: { accounts: 0, opening: 0, dr: 0, cr: 0, closing: 0 }, groups: 0, empty: 0 });
});

test("rows for print and Excel: indented by level, inactive marked, total line", () => {
  const rows = accountGroupsRows(accountGroupsReport(tb, coaGroups));
  assert.deepEqual(rows[0], ["Level", "Group", "Code", "Accounts", "Opening", "Debit", "Credit", "Closing"]);
  assert.deepEqual(rows.find((r) => r[1].trim() === "Office"), ["2", "    Office", "51", "1", "", "300.00", "", "300.00 Dr"]);
  assert.equal(rows.some((r) => r[1] === "  Fixed Assets (inactive)"), true);
  assert.deepEqual(rows[rows.length - 1].slice(0, 4), ["", "Total", "", String(tb.accounts.length)]);
});
