import assert from "node:assert/strict";
import test from "node:test";
import { hasVendorSettle, vendorSettleLabel } from "./warrantyVendorSettle.js";

const claim = {
  id: "w1", claimNo: "WC-0001", status: "replaced",
  vendorId: "v1", vendorName: "Amaron",
};

test("vendor settle labels", () => {
  assert.equal(vendorSettleLabel("receive", false), "Receive from company");
  assert.equal(vendorSettleLabel("debit", true), "কোম্পানির বিল থেকে কেটে নিন");
});

test("old claims with company money still read as settled", () => {
  assert.equal(hasVendorSettle(claim), false);
  assert.equal(hasVendorSettle({ ...claim, vendorSettleKind: "receive", vendorSettleAmount: 80 }), true);
  assert.equal(hasVendorSettle({ ...claim, vendorSettleKind: "debit", vendorSettleAmount: 0 }), false);
});
