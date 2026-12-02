import assert from "node:assert/strict";
import test from "node:test";
import { customerSettleLabel, hasCustomerSettle } from "./warrantyCustomerSettle.js";

const claim = {
  id: "w1", claimNo: "WC-0001", status: "sent",
  invoiceId: "si1", invoiceNo: "SI-1", customerName: "Ali",
};

test("customer settle labels", () => {
  assert.equal(customerSettleLabel("refund", false), "Refund to customer");
  assert.equal(customerSettleLabel("credit", true), "মূল বিল থেকে কেটে নিন");
  assert.equal(customerSettleLabel("", false), "No money");
});

test("old claims with customer money still read as settled", () => {
  assert.equal(hasCustomerSettle(claim), false);
  assert.equal(hasCustomerSettle({ ...claim, customerSettleKind: "refund", customerSettleAmount: 50 }), true);
  assert.equal(hasCustomerSettle({ ...claim, customerSettleKind: "credit", customerSettleAmount: 0 }), false);
});
