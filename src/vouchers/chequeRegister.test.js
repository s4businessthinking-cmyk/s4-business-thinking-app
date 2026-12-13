import test from "node:test";
import assert from "node:assert/strict";
import { chequeCalendar, chequeRegister, chequeRegisterRows, chequeRows } from "./chequeRegister.js";

const S = "s1";
const data = {
  receipts: [
    { id: "r1", shopId: S, status: "active", method: "cheque", receiptNo: "RV-0001", receiptDate: "2026-12-01", customerName: "Al Noor", chequeNo: "100", chequeBank: "ADCB", chequeDate: "2026-12-10", totalAmount: 500 },
    { id: "r2", shopId: S, status: "active", method: "cheque", receiptNo: "RV-0002", receiptDate: "2026-12-02", customerName: "Beta", chequeNo: "101", chequeBank: "ENBD", chequeDate: "2026-12-20", totalAmount: 300, chequeStatus: "cleared", clearedAt: "2026-12-21T00:00:00.000Z" },
    // bounced: the voucher is cancelled by the bounce and stays in the register
    { id: "r3", shopId: S, status: "cancelled", method: "cheque", receiptNo: "RV-0003", receiptDate: "2026-12-03", customerName: "Gamma", chequeNo: "102", chequeBank: "ADCB", chequeDate: "2026-12-10", totalAmount: 70, chequeStatus: "bounced", bouncedAt: "2026-12-11T00:00:00.000Z" },
    { id: "r4", shopId: S, status: "cancelled", method: "cheque", receiptNo: "RV-0004", receiptDate: "2026-12-03", customerName: "Cancelled", chequeNo: "103", chequeDate: "2026-12-10", totalAmount: 999 },
    { id: "r5", shopId: S, status: "active", method: "cash", receiptNo: "RV-0005", receiptDate: "2026-12-03", customerName: "Cash", totalAmount: 50 },
    { id: "r6", shopId: "other", status: "active", method: "cheque", receiptNo: "RV-9", receiptDate: "2026-12-03", chequeDate: "2026-12-10", totalAmount: 1 },
  ],
  payments: [
    { id: "p1", shopId: S, status: "active", method: "cheque", paymentNo: "PV-0001", paymentDate: "2026-12-04", vendorName: "Gulf", chequeNo: "900", chequeBank: "ADCB", chequeDate: "2026-12-15", totalAmount: 1000, chequeAmount: 800 },
  ],
  expenses: [
    { id: "e1", shopId: S, status: "active", method: "cheque", expenseNo: "EXP-0001", expenseDate: "2026-12-05", paidTo: "Landlord", chequeNo: "901", chequeBank: "ADCB", chequeDate: "2027-01-01", amount: "2,500", chequeStatus: "pending" },
    { id: "e2", shopId: S, status: "cancelled", method: "cheque", expenseNo: "EXP-0002", expenseDate: "2026-12-05", chequeDate: "2026-12-06", amount: 5 },
  ],
};
const TODAY = "2026-12-13";

test("every cheque: received and issued, expenses too, bounced kept, cancelled and other shops left out", () => {
  const rows = chequeRows(data, S);
  assert.deepEqual(rows.map((r) => [r.no, r.dir, r.source, r.chequeDate, r.amount, r.status, r.postDate]), [
    ["RV-0001", "received", "receipt", "2026-12-10", 500, "pending", ""],
    ["RV-0002", "received", "receipt", "2026-12-20", 300, "cleared", "2026-12-21"],
    ["RV-0003", "received", "receipt", "2026-12-10", 70, "bounced", "2026-12-11"],
    ["PV-0001", "issued", "payment", "2026-12-15", 800, "pending", ""],
    ["EXP-0001", "issued", "expense", "2027-01-01", 2500, "pending", ""],
  ]);
});

test("register: by cheque date, overdue marked, totals per side and state; filters", () => {
  const reg = chequeRegister(chequeRows(data, S), { today: TODAY });
  assert.deepEqual(reg.rows.map((r) => [r.no, r.overdue]), [["RV-0001", true], ["RV-0003", false], ["PV-0001", false], ["RV-0002", false], ["EXP-0001", false]]);
  // a bounced cheque is counted, never in the amount
  assert.deepEqual(reg.totals.received, { count: 3, amount: 800, pending: 500, pendingCount: 1, cleared: 300, clearedCount: 1, bounced: 70, bouncedCount: 1, overdue: 500, overdueCount: 1 });
  assert.deepEqual([reg.totals.issued.count, reg.totals.issued.amount, reg.totals.issued.pending], [2, 3300, 3300]);
  assert.deepEqual(reg.banks, ["ADCB", "ENBD"]);
  assert.deepEqual(chequeRegister(chequeRows(data, S), { dir: "issued", to: "2026-12-31" }).rows.map((r) => r.no), ["PV-0001"]);
  assert.deepEqual(chequeRegister(chequeRows(data, S), { status: "pending", bank: "ADCB", from: "2026-12-11" }).rows.map((r) => r.no), ["PV-0001", "EXP-0001"]);
  assert.deepEqual(chequeRegister(null).rows, []);
});

test("calendar: a month of cheque dates, money in and out per day, bounced listed but not in the money", () => {
  const reg = chequeRegister(chequeRows(data, S), { today: TODAY });
  const cal = chequeCalendar(reg.rows, "2026-12", { today: TODAY });
  const d = (n) => cal.days[n - 1];
  assert.deepEqual([d(10).inCount, d(10).inAmount, d(10).pendingCount, d(10).overdueCount, d(10).rows.length, d(10).isPast], [1, 500, 1, 1, 2, true]);
  assert.deepEqual([d(15).outCount, d(15).outAmount, d(15).isPast], [1, 800, false]);
  assert.deepEqual([d(20).inAmount, d(20).pendingCount, d(13).isToday], [300, 0, true]);
  assert.deepEqual(cal.totals, { inCount: 2, inAmount: 800, outCount: 1, outAmount: 800, overdueCount: 1 });
  assert.equal(cal.max, 800);
  // 1 December 2026 is a Tuesday: one blank before it in a Monday-first week
  assert.deepEqual([cal.weeks[0][0], cal.weeks[0][1].date, cal.weeks.every((w) => w.length === 7), cal.days.length], [null, 1, true, 31]);
  // the rent cheque is next month
  assert.equal(chequeCalendar(reg.rows, "2027-01", { today: TODAY }).days[0].outAmount, 2500);
});

test("rows for print and Excel", () => {
  const rows = chequeRegisterRows(chequeRegister(chequeRows(data, S), { today: TODAY }));
  assert.deepEqual(rows[1], ["10/12/2026", "Received", "RV-0001", "01/12/2026", "Al Noor", "ADCB", "100", "500.00", "Due", ""]);
  assert.deepEqual(rows[5], ["01/01/2027", "Issued (expense)", "EXP-0001", "05/12/2026", "Landlord", "ADCB", "901", "2500.00", "Pending", ""]);
  assert.deepEqual(rows[6].slice(0, 3).concat(rows[6][7]), ["Total received", "", "3 cheque(s)", "800.00"]);
  assert.equal(rows[7][7], "3300.00");
});
