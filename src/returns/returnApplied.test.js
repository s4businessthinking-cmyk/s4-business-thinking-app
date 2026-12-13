import test from "node:test";
import assert from "node:assert/strict";
import { billMoney, isAdvanceRefund, isValueNote, sumApplied } from "./returnApplied.js";
import { isAdvanceRefund as domainIsAdvance } from "./returnsDomain.js";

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

test("billMoney: a credit bill with a return taken off it has no money received", () => {
  const inv = { id: "si2", amountPaid: 9, balanceDue: 36 };
  assert.deepEqual(billMoney(inv, [{ invoiceId: "si2", appliedToInvoice: 9 }]), { paid: 0, credit: 9, balance: 36 });
  // a receipt of 10 later: amountPaid 19 -> 10 money, 9 credit
  assert.deepEqual(billMoney({ ...inv, amountPaid: 19, balanceDue: 26 }, [{ invoiceId: "si2", appliedToInvoice: 9 }]), { paid: 10, credit: 9, balance: 26 });
  assert.deepEqual(billMoney({ id: "c", amountPaid: 30, balanceDue: 0 }, []), { paid: 30, credit: 0, balance: 0 });
});

test("isValueNote: a value note saved in capitals by an earlier build still counts; a goods return does not", () => {
  assert.deepEqual([isValueNote({ noteType: "value" }), isValueNote({ noteType: "VALUE" }), isValueNote({ items: [] }), isValueNote(null)], [true, true, false, false]);
});

test("isAdvanceRefund: an advance saved in capitals by an earlier build still counts; other modes do not", () => {
  assert.deepEqual(["advance", "ADVANCE", "Advance"].map((refundMode) => isAdvanceRefund({ refundMode })), [true, true, true]);
  assert.deepEqual([isAdvanceRefund({ refundMode: "paid" }), isAdvanceRefund({ refundMode: "PAID" }), isAdvanceRefund({}), isAdvanceRefund(null)], [false, false, false, false]);
  assert.equal(domainIsAdvance, isAdvanceRefund);
});
