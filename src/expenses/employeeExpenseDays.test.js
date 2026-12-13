import test from "node:test";
import assert from "node:assert/strict";
import { employeeExpenseDays } from "./employeeExpenseDays.js";

const TYPES = ["salary", "advance", "overtime", "other"];
const row = (expenseDate, employeeId, category, amount, more = {}) => ({ expenseDate, employeeId, employeeName: employeeId.toUpperCase(), category, amount, status: "active", ...more });
const rows = [
  row("2026-12-05", "ali", "advance", 100),
  row("2026-12-05", "ali", "overtime", 25.5),
  row("2026-12-05", "babu", "advance", "1,000"),
  row("2026-12-03", "babu", "salary", 2000),
  row("2026-12-03", "babu", "phonebill", 40), // not an employee type: under Other
  row("2026-12-05", "ali", "salary", 999, { status: "cancelled" }),
  row("2026-12-06", "", "salary", 500), // not an employee expense
  row("", "ali", "salary", 7),
];

test("grouped by day (oldest first), then employee by name, amounts under each type", () => {
  const d = employeeExpenseDays(rows, { types: TYPES });
  assert.deepEqual(d.days.map((x) => [x.date, x.count, x.amount, x.byType]), [
    ["2026-12-03", 2, 2040, { salary: 2000, other: 40 }],
    ["2026-12-05", 3, 1125.5, { advance: 1100, overtime: 25.5 }],
  ]);
  assert.deepEqual(d.days[1].rows.map((r) => [r.name, r.count, r.amount, r.byType]), [
    ["ALI", 2, 125.5, { advance: 100, overtime: 25.5 }],
    ["BABU", 1, 1000, { advance: 1000 }],
  ]);
  // only the types used, in the given order
  assert.deepEqual(d.types, ["salary", "advance", "overtime", "other"]);
  assert.deepEqual(d.totals, { days: 2, count: 5, amount: 3165.5, byType: { advance: 1100, overtime: 25.5, salary: 2000, other: 40 } });
  // the days add up to the total
  assert.equal(d.days.reduce((t, x) => t + x.amount, 0), d.totals.amount);
});

test("names come from the employee master when given; nothing is an empty report", () => {
  const d = employeeExpenseDays([row("2026-12-05", "ali", "advance", 10)], { types: TYPES, nameOf: (id) => (id === "ali" ? "Ali Hasan" : "") });
  assert.equal(d.days[0].rows[0].name, "Ali Hasan");
  assert.deepEqual(d.types, ["advance"]);
  assert.deepEqual(employeeExpenseDays(null), { days: [], types: [], totals: { days: 0, count: 0, amount: 0, byType: {} } });
});
