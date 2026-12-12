import test from "node:test";
import assert from "node:assert/strict";
import { quoteListCsvRows, quoteListFileName, quoteOutcome, quoteState, quoteSummary } from "./qtList.js";

const TODAY = "2026-12-12";
const qt = (id, grandTotal, extra = {}) => ({ id, invoiceNo: id, invoiceDate: "2026-12-01", customerName: "Al Noor", status: "open", validUntil: "2026-12-20", grandTotal, ...extra });
const q1 = qt("QT-1", 100);
const q2 = qt("QT-2", 50, { validUntil: "2026-12-10" });
const q3 = qt("QT-3", 200, { status: "converted" });
const q4 = qt("QT-4", 80, { status: "cancelled" });
const q5 = qt("QT-5", 30, { status: "draft" });
const docs = {
  salesInvoices: [
    { id: "s1", invoiceNo: "SI-1", status: "paid", quotationId: "qt-3", grandTotal: 189 },
    { id: "s0", invoiceNo: "SI-0", status: "cancelled", quotationId: "QT-3", grandTotal: 200 },
  ],
  deliveryNotes: [],
};
const row = (q) => ({ quote: q, ...quoteOutcome(q, docs, TODAY) });

test("state: open, expired after valid-until, converted, cancelled, draft", () => {
  assert.deepEqual([q1, q2, q3, q4, q5].map((q) => quoteState(q, TODAY)), ["open", "expired", "converted", "cancelled", "draft"]);
  assert.equal(quoteState(qt("QT-6", 1, { validUntil: TODAY }), TODAY), "open");
  assert.equal(quoteState(qt("QT-7", 1, { validUntil: "" }), TODAY), "open");
});

test("outcome: days left / expired, what a converted quotation became", () => {
  assert.deepEqual(quoteOutcome(q1, docs, TODAY), { state: "open", daysLeft: 8, convertedTo: [], billedValue: 0, value: 100 });
  assert.equal(quoteOutcome(q2, docs, TODAY).daysLeft, -2);
  assert.deepEqual(quoteOutcome(q3, docs, TODAY), { state: "converted", daysLeft: null, convertedTo: [{ id: "s1", no: "SI-1" }], billedValue: 189, value: 200 });
});

test("summary and conversion rate leave drafts and cancelled out; CSV rows", () => {
  const rows = [q1, q2, q3, q4, q5].map(row);
  assert.deepEqual(quoteSummary(rows), { count: 5, open: { count: 1, value: 100 }, expired: { count: 1, value: 50 }, converted: { count: 1, value: 200, billedValue: 189 },
    drafts: 1, cancelled: 1, rate: 33.3, valueRate: 57.1 });
  assert.equal(quoteSummary([]).rate, null);
  const csv = quoteListCsvRows(rows);
  assert.equal(csv[0].join("|"), "Date|Quotation No|Customer|Valid Until|Days Left|Value|Converted To|Billed Value|Status");
  assert.deepEqual(csv[2], ["2026-12-01", "QT-2", "Al Noor", "2026-12-10", "-2", "50.00", "", "0.00", "Expired"]);
  assert.deepEqual(csv[3], ["2026-12-01", "QT-3", "Al Noor", "2026-12-20", "", "200.00", "SI-1", "189.00", "Converted"]);
  assert.deepEqual(csv.slice(6), [[], ["Summary", "Count", "Value"], ["Converted", "1", "200.00"], ["Open", "1", "100.00"], ["Expired", "1", "50.00"],
    ["Conversion rate", "33.3%", "57.1%"], ["Billed from converted", "", "189.00"], ["Drafts / cancelled", "1 / 1", ""]]);
  assert.equal(quoteListFileName("", "2026-12-31"), "quotations-start_2026-12-31.csv");
});
