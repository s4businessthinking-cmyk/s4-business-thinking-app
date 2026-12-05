import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { isMoneyAccountName } from "./moneyAccounts.js";
import { ledgerGroupOf } from "./globalLedger.js";

describe("money account names", () => {
  it("treats Cash, Bank - X, bare UAE banks and card rails as money", () => {
    assert.equal(isMoneyAccountName("Cash in Hand"), true);
    assert.equal(isMoneyAccountName("Bank"), true);
    assert.equal(isMoneyAccountName("Bank - ADCB"), true);
    assert.equal(isMoneyAccountName("ADCB"), true);
    assert.equal(isMoneyAccountName("RAKBANK"), true);
    assert.equal(isMoneyAccountName("Emirates NBD"), true);
    assert.equal(isMoneyAccountName("VISA"), true);
    assert.equal(isMoneyAccountName("ADCB - Current"), true);
  });

  it("does not treat sales, loans, furniture or Bank Charges/Interest as money", () => {
    assert.equal(isMoneyAccountName("Sales"), false);
    assert.equal(isMoneyAccountName("Purchase"), false);
    assert.equal(isMoneyAccountName("Loan - Rahman"), false);
    assert.equal(isMoneyAccountName("Furniture"), false);
    assert.equal(isMoneyAccountName("Opening Balance"), false);
    assert.equal(isMoneyAccountName("Bank Charges"), false);
    assert.equal(isMoneyAccountName("Bank Interest"), false);
    assert.equal(isMoneyAccountName("Bank Adjustment"), false);
  });

  it("ledgerGroupOf puts bare banks in money, not other", () => {
    assert.equal(ledgerGroupOf("RAKBANK"), "money");
    assert.equal(ledgerGroupOf("ADCB"), "money");
    assert.equal(ledgerGroupOf("VISA"), "money");
    assert.equal(ledgerGroupOf("Furniture"), "other");
    assert.equal(ledgerGroupOf("Bank Charges"), "expense");
    assert.equal(ledgerGroupOf("Bank Interest"), "income");
  });

  it("ledgerGroupOf matches FIXED engine names case-insensitively", () => {
    assert.equal(ledgerGroupOf("OPENING BALANCE"), "equity");
    assert.equal(ledgerGroupOf("opening balance"), "equity");
    assert.equal(ledgerGroupOf("Opening Balance"), "equity");
    assert.equal(ledgerGroupOf("vat input"), "tax");
    assert.equal(ledgerGroupOf("DISCOUNT ALLOWED"), "expense");
  });
});

