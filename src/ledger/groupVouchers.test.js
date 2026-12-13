import test from "node:test";
import assert from "node:assert/strict";
import { accountGroupChoices } from "./groupVouchers.js";
import { buildGlobalLedger, combinedStatement, accountStatement } from "./globalLedger.js";

const S = "s1";
const data = {
  salesInvoices: [
    { id: "si1", shopId: S, status: "partial", invoiceNo: "SI-1", invoiceDate: "2026-10-01", customerId: "c1", customerName: "Al Noor", grandTotal: 105, totalVat: 5, amountPaid: 90, paymentMethod: "cash" },
    { id: "si2", shopId: S, status: "confirmed", invoiceNo: "SI-2", invoiceDate: "2026-10-03", customerId: "c2", customerName: "Beta", grandTotal: 40, totalVat: 0, amountPaid: 0, paymentMethod: "credit" },
  ],
  purchaseInvoices: [{ id: "pi1", shopId: S, status: "confirmed", invoiceNo: "PI-1", invoiceDate: "2026-10-02", vendorId: "v1", vendorName: "Gulf", grandTotal: 210, totalTax: 10, amountPaid: 0, paymentMethod: "credit" }],
  accountVouchers: [
    { id: "j1", shopId: S, status: "active", voucherType: "journal", voucherNo: "JV-1", voucherDate: "2026-10-08", lines: [{ account: "Office Rent", debit: 300 }, { account: "Cash in Hand", credit: 300 }] },
    { id: "j2", shopId: S, status: "active", voucherType: "journal", voucherNo: "JV-2", voucherDate: "2026-10-09", lines: [{ account: "Tea and Snacks", debit: 20 }, { account: "Cash in Hand", credit: 20 }] },
  ],
};
const opts = { shopId: S, customers: [{ id: "c1", customerName: "Al Noor" }, { id: "c2", customerName: "Beta" }], vendors: [{ id: "v1", vendorName: "Gulf" }] };
// the shop's own groups: Indirect Expenses > Office, and an empty one
const coaGroups = [
  { id: "g1", nameEn: "Indirect Expenses", nature: "expense" },
  { id: "g2", nameEn: "Office", nature: "expense", parentId: "g1" },
  { id: "g3", nameEn: "Fixed Assets", nature: "asset" },
];
const chart = [{ name: "Office Rent", groupId: "g2" }, { name: "Tea and Snacks", groupId: "g1" }];

test("ledger groups with their accounts, then the shop's groups with sub-groups folded in; empty groups left out", () => {
  const { accounts } = buildGlobalLedger(data, opts);
  const choices = accountGroupChoices(accounts, chart, coaGroups);
  const names = (c) => c.keys.map((k) => accounts.get(k).name);
  const by = Object.fromEntries(choices.map((c) => [c.id, c]));
  assert.deepEqual(names(by["ledger:customer"]), ["Al Noor", "Beta"]);
  assert.deepEqual(names(by["ledger:vendor"]), ["Gulf"]);
  assert.ok(names(by["ledger:money"]).includes("Cash in Hand"));
  // the parent group holds its own account and the sub-group's
  assert.deepEqual([by["coa:g1"].label, names(by["coa:g1"])], ["Indirect Expenses", ["Office Rent", "Tea and Snacks"]]);
  assert.deepEqual([by["coa:g2"].label, names(by["coa:g2"])], ["Indirect Expenses > Office", ["Office Rent"]]);
  assert.equal("coa:g3" in by, false);
  // ledger groups come first, in ledger order
  assert.deepEqual(choices.filter((c) => c.kind === "ledger").map((c) => c.id).slice(0, 3), ["ledger:customer", "ledger:vendor", "ledger:money"]);
  assert.equal(choices.findIndex((c) => c.kind === "coa") > choices.findIndex((c) => c.id === "ledger:money"), true);
  assert.equal(accountGroupChoices(accounts, chart, coaGroups, true).find((c) => c.id === "ledger:customer").label, "কাস্টমার");
  assert.deepEqual(accountGroupChoices(new Map()), []);
});

test("group vouchers: the group's statement is every account's lines, and its totals their sum", () => {
  const { accounts, postings } = buildGlobalLedger(data, opts);
  const cust = accountGroupChoices(accounts, chart, coaGroups).find((c) => c.id === "ledger:customer");
  const st = combinedStatement(postings, cust.keys, { from: "2026-10-01", to: "2026-10-31" });
  assert.deepEqual(st.lines.map((l) => [accounts.get(l.key).name, l.no, l.dr, l.cr]), [["Al Noor", "SI-1", 105, 0], ["Al Noor", "SI-1", 0, 90], ["Beta", "SI-2", 40, 0]]);
  assert.deepEqual([st.dr, st.cr, st.closing], [145, 90, 55]);
  const each = cust.keys.map((k) => accountStatement(postings, k, { from: "2026-10-01", to: "2026-10-31" }).closing);
  assert.equal(each.reduce((a, b) => a + b, 0), st.closing);
  // the shop's parent group: both expense accounts
  const exp = accountGroupChoices(accounts, chart, coaGroups).find((c) => c.id === "coa:g1");
  assert.deepEqual(combinedStatement(postings, exp.keys).lines.map((l) => [l.no, l.dr]), [["JV-1", 300], ["JV-2", 20]]);
});
