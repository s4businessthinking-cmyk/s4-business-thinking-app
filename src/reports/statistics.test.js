import test from "node:test";
import assert from "node:assert/strict";
import { buildStatistics, statisticsRows } from "./statistics.js";

const S = "s1";
const data = {
  customers: [
    { id: "c1", shopId: S, customerName: "Al Noor", status: "active", createdAt: "2026-11-02T09:00:00" },
    { id: "c2", shopId: S, customerName: "Beta", status: "inactive", createdAt: "2026-12-03T09:00:00" },
    { id: "c3", shopId: S, customerName: "Old name", mergedInto: "c1", createdAt: "2026-12-04T09:00:00" },
    { id: "c4", shopId: S, customerName: "Gone", isDeleted: true, createdAt: "2026-12-04T09:00:00" },
    { id: "c5", shopId: "other", customerName: "Other shop", createdAt: "2026-12-04T09:00:00" },
  ],
  vendors: [{ id: "v1", shopId: S, vendorName: "Gulf", createdAt: "2026-12-01T09:00:00" }],
  products: [{ id: "p1", name: "Oil Filter", createdAt: "2026-12-05T09:00:00" }, { id: "p2", name: "Old", status: "inactive", createdAt: "2025-01-01T09:00:00" }],
  salesInvoices: [
    { id: "si1", shopId: S, status: "paid", invoiceDate: "2026-12-05" },
    { id: "si2", shopId: S, status: "confirmed", invoiceDate: "2026-12-06" },
    { id: "si3", shopId: S, status: "draft", invoiceDate: "2026-12-06" },
    { id: "si4", shopId: S, status: "cancelled", invoiceDate: "2026-12-07" },
    { id: "si5", shopId: S, status: "paid", invoiceDate: "2026-11-30" },
    { id: "si6", shopId: S, status: "paid", invoiceDate: "2026-12-07", isDeleted: true },
  ],
  purchaseInvoices: [{ id: "pi1", shopId: S, status: "paid", invoiceDate: "2026-12-02" }],
  accountVouchers: [
    { id: "j1", shopId: S, status: "active", voucherType: "journal", voucherDate: "2026-12-08" },
    { id: "j2", shopId: S, status: "active", voucherType: "JOURNAL", voucherDate: "2026-12-09" },
    { id: "k1", shopId: S, status: "cancelled", voucherType: "contra", voucherDate: "2026-12-09" },
    { id: "m1", shopId: S, status: "active", voucherType: "memo", voucherDate: "2026-12-09" },
  ],
  // no date field of its own: counted on the day it was created
  quotations: [{ id: "q1", shopId: S, status: "active", createdAt: "2026-12-10T08:30:00" }],
  expenses: [{ id: "e1", shopId: S, status: "active", expenseDate: "2026-12-11" }],
};
const DEC = { shopId: S, from: "2026-12-01", to: "2026-12-31" };
const by = (list) => Object.fromEntries(list.map((r) => [r.key, r]));

test("masters: how many now, active / inactive, added in the period; deleted and other shops left out", () => {
  const m = by(buildStatistics(data, DEC).masters);
  assert.deepEqual(m.customers, { key: "customers", total: 3, active: 1, inactive: 2, added: 2 });
  assert.deepEqual(m.vendors, { key: "vendors", total: 1, active: 1, inactive: 0, added: 1 });
  // products carry no shopId: all counted
  assert.deepEqual(m.products, { key: "products", total: 2, active: 1, inactive: 1, added: 1 });
  assert.deepEqual(m.employees, { key: "employees", total: 0, active: 0, inactive: 0, added: 0 });
});

test("documents of the period: live, draft and cancelled; vouchers by kind; a missing list is zero", () => {
  const stats = buildStatistics(data, DEC);
  const d = by(stats.docs);
  assert.deepEqual(d.salesInvoices, { key: "salesInvoices", total: 4, live: 2, draft: 1, cancelled: 1 });
  assert.deepEqual([d.purchaseInvoices.total, d.journal.total, d.contra.cancelled, d.memo.live, d.quotations.total, d.expenses.total], [1, 2, 1, 1, 1, 1]);
  assert.deepEqual(d.salesReceipts, { key: "salesReceipts", total: 0, live: 0, draft: 0, cancelled: 0 });
  assert.deepEqual(stats.totals, { masters: 6, added: 4, docs: 11, live: 8, draft: 1, cancelled: 2 });
  assert.equal(stats.totals.live + stats.totals.draft + stats.totals.cancelled, stats.totals.docs);
  // all time: the November bill too
  assert.equal(by(buildStatistics(data, { shopId: S }).docs).salesInvoices.total, 5);
  assert.deepEqual(buildStatistics(null).totals, { masters: 0, added: 0, docs: 0, live: 0, draft: 0, cancelled: 0 });
});

test("rows for print and Excel: masters, a blank line, documents", () => {
  const rows = statisticsRows(buildStatistics(data, DEC));
  assert.deepEqual(rows[0], ["Masters", "Total now", "Active", "Inactive", "Added in the period"]);
  assert.deepEqual(rows[1], ["Customers", "3", "1", "2", "2"]);
  assert.deepEqual(rows[5], ["Total", "6", "", "", "4"]);
  assert.deepEqual(rows[6], []);
  assert.deepEqual(rows[8], ["Sales bills", "4", "2", "1", "1"]);
  assert.deepEqual(rows[rows.length - 1], ["Total", "11", "8", "1", "2"]);
});
