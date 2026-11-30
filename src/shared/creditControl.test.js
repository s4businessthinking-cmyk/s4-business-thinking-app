import test from "node:test";
import assert from "node:assert/strict";
import { creditControlCheck, creditIncrease, outstandingOf, overdueBills } from "./creditControl.js";

const bills = [
  { invoiceNo: "SI-1", status: "confirmed", balanceDue: 300, dueDate: "2026-11-20" },
  { invoiceNo: "SI-2", status: "partial", balanceDue: 200, dueDate: "2026-12-10" },
  { invoiceNo: "SI-3", status: "confirmed", balanceDue: 0, dueDate: "2026-11-01" },
  { invoiceNo: "SI-4", status: "cancelled", balanceDue: 500, dueDate: "2026-11-01" },
  { invoiceNo: "SI-5", status: "draft", balanceDue: 500, dueDate: "2026-11-01" },
  { invoiceNo: "SI-6", status: "confirmed", balanceDue: 50, dueDate: "" },
];

test("overdue: live bills still owing past their due date only", () => {
  assert.deepEqual(overdueBills(bills, "2026-11-30").map((b) => b.invoiceNo), ["SI-1"]);
  assert.deepEqual(overdueBills(bills, "2026-11-20"), []);
  assert.deepEqual(overdueBills(bills, ""), []);
});

test("outstanding counts live bills only", () => {
  assert.equal(outstandingOf(bills), 550);
});

test("within limit and nothing overdue: save", () => {
  assert.equal(creditControlCheck({ limit: 1000, outstanding: 550, billDue: 450 }).action, "ok");
  assert.equal(creditControlCheck({ limit: 0, outstanding: 99999, billDue: 1 }).action, "ok");
});

test("over the limit: staff without permission blocked, with permission confirm", () => {
  const blocked = creditControlCheck({ limit: 1000, outstanding: 550, billDue: 451 });
  assert.equal(blocked.overLimit, true);
  assert.equal(blocked.after, 1001);
  assert.equal(blocked.action, "block");
  assert.equal(creditControlCheck({ limit: 1000, outstanding: 550, billDue: 451, canOverride: true }).action, "confirm");
});

test("overdue bills alone also need the permission", () => {
  const overdue = overdueBills(bills, "2026-11-30");
  assert.equal(creditControlCheck({ limit: 0, outstanding: 550, billDue: 10, overdue }).action, "block");
  assert.equal(creditControlCheck({ limit: 0, outstanding: 550, billDue: 10, overdue, canOverride: true }).action, "confirm");
});

test("an edit adds new credit only when it raises what the bill owes", () => {
  const saved = { status: "confirmed", balanceDue: 400 };
  assert.equal(creditIncrease(saved, 300), -100);
  assert.equal(creditIncrease(saved, 400), 0);
  assert.equal(creditIncrease(saved, 450), 50);
  assert.equal(creditIncrease({ status: "draft", balanceDue: 400 }, 400), 400);
  assert.equal(creditIncrease({ status: "cancelled", balanceDue: 400 }, 100), 100);
  assert.equal(creditIncrease(null, 250), 250);
});
