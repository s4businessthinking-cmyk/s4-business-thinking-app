import test from "node:test";
import assert from "node:assert/strict";
import { sumApplied } from "./returnApplied.js";

test("sumApplied prefers appliedAllocations over source invoiceId", () => {
  const rets = [
    {
      id: "pr1", invoiceId: "pi1", appliedToInvoice: 84,
      appliedAllocations: [{ invoiceId: "pi2", amount: 50 }, { invoiceId: "pi3", amount: 34 }],
    },
  ];
  assert.equal(sumApplied(rets, "pi1"), 0);
  assert.equal(sumApplied(rets, "pi2"), 50);
  assert.equal(sumApplied(rets, "pi3"), 34);
});

test("sumApplied falls back to appliedToInvoice on source bill", () => {
  const rets = [{ id: "sr1", invoiceId: "si1", appliedToInvoice: 25, appliedAllocations: [] }];
  assert.equal(sumApplied(rets, "si1"), 25);
  assert.equal(sumApplied(rets, "si2"), 0);
});
