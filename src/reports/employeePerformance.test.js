import test from "node:test";
import assert from "node:assert/strict";
import { buildSalesAnalytics } from "./salesAnalytics.js";
import { collectionEntries, employeeCollection } from "./employeeCollection.js";
import { employeePerformance } from "./employeePerformance.js";

const S = "s1";
const products = [{ id: "p1", code: "F-1", name: "Filter", unit: "Pcs" }];
const line = (qty, rate, costAtSale) => ({ productId: "p1", code: "F-1", name: "Filter", qty, unitFactor: 1, lineTotal: qty * rate, vatAmt: 0, costAtSale });
const bill = (id, salesmanName, items, extra = {}) => {
  const total = items.reduce((t, it) => t + it.lineTotal, 0);
  return { id, invoiceNo: id, shopId: S, status: "paid", invoiceDate: "2026-11-05", customerName: "Al Noor", salesmanName, paymentMethod: "cash", items, grandTotal: total, totalVat: 0, amountPaid: total, balanceDue: 0, ...extra };
};
const salesInvoices = [
  bill("SI-1", "Rahim", [line(3, 10, 6)]),
  bill("SI-2", "Rahim", [line(5, 10, 6)], { paymentMethod: "credit", status: "partial", amountPaid: 29, balanceDue: 16 }),
  bill("SI-3", "Karim", [line(2, 10, 7)]),
];
// one piece back from SI-2, taken off the bill (sold at cost 6)
const salesReturns = [{ id: "sr1", shopId: S, status: "confirmed", returnDate: "2026-11-06", invoiceId: "SI-2", partyName: "Al Noor", total: 10, totalVat: 0, appliedToInvoice: 9,
  items: [{ productId: "p1", qty: 1, unitFactor: 1, amount: 10, vatAmt: 0, costAtSale: 6 }] }];
// Owner took a receipt for Rahim's bill without selling anything
const receipts = [{ id: "r2", shopId: S, status: "active", receiptNo: "RCT-2", receiptDate: "2026-11-08", customerName: "Al Noor", method: "bank_transfer", totalAmount: 20, createdByName: "Owner", allocations: [{ invoiceId: "SI-2", amount: 20 }] }];
const NOV = { shopId: S, from: "2026-11-01", to: "2026-11-30", today: "2026-11-30" };

const build = (f = NOV) => {
  const a = buildSalesAnalytics({ salesInvoices, salesReturns, products }, f);
  const coll = employeeCollection(collectionEntries({ salesInvoices, receipts, salesReturns }, f));
  return { a, perf: employeePerformance(a, coll) };
};

test("per employee: net sales after returns, margin at the sold cost, money collected; columns add up to the KPIs", () => {
  const { a, perf } = build();
  // Rahim: 30 + 50 - 10 back = 70 net; cost 18 + 30 - 6 = 42 -> margin 28 (40%); money: SI-1 30 cash (SI-2's 29 = 9 return credit + 20 Owner's receipt), due 16
  // Karim: 20 net, cost 14 -> margin 6 (30%), 20 cash; Owner: sold nothing, took 20 by bank
  assert.deepEqual(perf.rows.map((r) => [r.name, r.bills, r.netSales, r.cost, r.margin, r.marginPct, r.collected, r.cash, r.bank, r.due, r.share]), [
    ["Rahim", 2, 70, 42, 28, 40, 30, 30, 0, 16, 77.78],
    ["Karim", 1, 20, 14, 6, 30, 20, 20, 0, 0, 22.22],
    ["Owner", 0, 0, 0, 0, null, 20, 0, 20, 0, 0],
  ]);
  assert.deepEqual([perf.totals.netSales, perf.totals.cost, perf.totals.margin, perf.totals.collected, perf.totals.due], [a.kpi.netSales, a.kpi.cost, a.kpi.margin, 70, a.kpi.balance]);
  assert.equal(perf.totals.marginPct, a.kpi.marginPct);
});

test("salesman filter, product filter (no due), empty data", () => {
  const { perf } = build({ ...NOV, salesman: "Karim" });
  assert.deepEqual(perf.rows.map((r) => [r.name, r.netSales, r.collected]), [["Karim", 20, 20]]);
  const byItem = build({ ...NOV, item: "F-1" }).perf;
  assert.equal(byItem.rows[0].due, null);
  assert.equal(byItem.totals.due, null);
  const none = employeePerformance(buildSalesAnalytics({ salesInvoices: [], salesReturns: [], products }, NOV), employeeCollection([]));
  assert.deepEqual([none.rows, none.totals.netSales, none.totals.collected, none.totals.marginPct], [[], 0, 0, null]);
});
