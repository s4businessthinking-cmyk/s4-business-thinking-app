import test from "node:test";
import assert from "node:assert/strict";
import { journalLineSkipsPl, journalPlByAccount, journalPlTotal, partyNamesOf } from "./journalPl.js";

const S = "s1";
const day = "2026-06-15";
const jv = (lines, extra = {}) => ({
  id: "j1", shopId: S, status: "active", voucherType: "journal", voucherNo: "JV-1",
  voucherDate: day, lines, ...extra,
});

test("skips Opening Balance / VAT / Cash case-insensitively; keeps Office Rent and Bank Charges", () => {
  assert.equal(journalLineSkipsPl("OPENING BALANCE"), true);
  assert.equal(journalLineSkipsPl("Opening Balance"), true);
  assert.equal(journalLineSkipsPl("VAT Input"), true);
  assert.equal(journalLineSkipsPl("vat output"), true);
  assert.equal(journalLineSkipsPl("Cash in Hand"), true);
  assert.equal(journalLineSkipsPl("RAKBANK"), true);
  assert.equal(journalLineSkipsPl("ADCB"), true);
  assert.equal(journalLineSkipsPl("Sales"), true);
  assert.equal(journalLineSkipsPl("Purchase"), true);
  assert.equal(journalLineSkipsPl("Stock Adjustment"), true);
  assert.equal(journalLineSkipsPl("Office Rent"), false);
  assert.equal(journalLineSkipsPl("Bank Charges"), false);
});

test("partyNames and chart nature skip balance-sheet sides", () => {
  const parties = partyNamesOf([{ customerName: "Ahmed Trading" }], [{ vendorName: "Gulf Parts" }]);
  assert.equal(journalLineSkipsPl("Ahmed Trading", null, parties), true);
  assert.equal(journalLineSkipsPl("Gulf Parts", null, parties), true);
  assert.equal(journalLineSkipsPl("Office Rent", null, parties), false);
  const natureOf = (n) => (String(n).toLowerCase() === "loan - adcb" ? "liability" : "");
  assert.equal(journalLineSkipsPl("Loan - ADCB", natureOf), true);
  assert.equal(journalLineSkipsPl("Office Rent", natureOf), false);
});

test("journalPlByAccount only totals P&L lines", () => {
  const v = jv([
    { account: "Office Rent", debit: 500, credit: 0 },
    { account: "OPENING BALANCE", debit: 0, credit: 200 },
    { account: "VAT Input", debit: 50, credit: 0 },
    { account: "Cash in Hand", debit: 0, credit: 350 },
    { account: "Ahmed Trading", debit: 100, credit: 0 },
    { account: "Bank Charges", debit: 25, credit: 0 },
    { account: "RAKBANK", debit: 0, credit: 125 },
  ]);
  const parties = partyNamesOf([{ customerName: "Ahmed Trading" }], []);
  const map = journalPlByAccount([v], S, "2026-01-01", "2026-12-31", null, parties);
  assert.deepEqual([...map.entries()].sort(), [["Bank Charges", 25], ["Office Rent", 500]]);
  assert.equal(journalPlTotal(map), 525);
});
