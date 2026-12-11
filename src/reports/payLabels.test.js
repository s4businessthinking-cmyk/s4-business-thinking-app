import test from "node:test";
import assert from "node:assert/strict";
import { payMethodLabel } from "./payLabels.js";
import { SI_PAY } from "../sales-invoice/siPay.js";

test("payMethodLabel: the bill's own table first, in both languages", () => {
  assert.equal(payMethodLabel("bank", { table: SI_PAY }), "Bank Transfer");
  assert.equal(payMethodLabel("bank", { table: SI_PAY, bn: true }), "ব্যাংক ট্রান্সফার");
  assert.equal(payMethodLabel("credit", { table: SI_PAY }), "Credit");
  assert.equal(payMethodLabel("card", { table: SI_PAY, bn: true }), "কার্ড");
});

test("payMethodLabel: voucher-style and upper-cased keys from older bills, unknown keys readable, empty as a dash", () => {
  assert.equal(payMethodLabel("bank_transfer"), "Bank Transfer");
  assert.equal(payMethodLabel("CHEQUE"), "Cheque");
  assert.equal(payMethodLabel("mobile_wallet"), "Mobile wallet");
  assert.equal(payMethodLabel("  "), "-");
  assert.equal(payMethodLabel(null), "-");
  // a table entry without a Bangla name falls back to English
  assert.equal(payMethodLabel("upi", { table: { upi: { en: "UPI" } }, bn: true }), "UPI");
});
