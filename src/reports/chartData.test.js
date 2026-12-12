import test from "node:test";
import assert from "node:assert/strict";
import { chartSeries, fillPeriods, foldColumns, niceTicks } from "./chartData.js";
import { buildSalesAnalytics } from "./salesAnalytics.js";

test("nice ticks: 1 / 2 / 5 steps from zero, below zero when needed", () => {
  assert.deepEqual(niceTicks(0, 86), { min: 0, max: 100, step: 20, ticks: [0, 20, 40, 60, 80, 100] });
  assert.deepEqual(niceTicks(0, 7).ticks, [0, 2, 4, 6, 8]);
  assert.deepEqual(niceTicks(-30, 70).ticks, [-40, -20, 0, 20, 40, 60, 80]);
  assert.deepEqual(niceTicks(0, 0), { min: 0, max: 1, step: 1, ticks: [0, 1] });
  assert.deepEqual(niceTicks(0, 1234).ticks, [0, 500, 1000, 1500]);
});

test("columns fold to months, then years, past the limit", () => {
  const days = Array.from({ length: 70 }, (_, i) => ({ key: `2026-${String(1 + Math.floor(i / 28)).padStart(2, "0")}-${String(1 + (i % 28)).padStart(2, "0")}`, value: 1, count: 1 }));
  assert.deepEqual(foldColumns(days).map((r) => [r.key, r.value]), [["2026-01", 28], ["2026-02", 28], ["2026-03", 14]]);
  const months = Array.from({ length: 70 }, (_, i) => ({ key: `${2020 + Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, "0")}`, value: 2, count: 1 }));
  assert.deepEqual(foldColumns(months).map((r) => [r.key, r.count]), [["2020", 12], ["2021", 12], ["2022", 12], ["2023", 12], ["2024", 12], ["2025", 10]]);
});

test("series from the hub: trend = net after returns per period, top products and customers by net", () => {
  const S = "s1";
  const products = [{ id: "p1", code: "F-1", name: "Filter" }, { id: "p2", code: "P-2", name: "Pad" }];
  const inv = (id, date, cust, items) => ({ id, shopId: S, status: "paid", invoiceNo: id, invoiceDate: date, customerId: cust, customerName: cust, grandTotal: items.reduce((t, x) => t + x.lineTotal, 0), totalVat: 0, items });
  const a = buildSalesAnalytics({
    salesInvoices: [inv("SI-1", "2026-11-02", "c1", [{ productId: "p1", qty: 2, lineTotal: 20 }]), inv("SI-2", "2026-11-03", "c2", [{ productId: "p2", qty: 1, lineTotal: 50 }, { productId: "p1", qty: 1, lineTotal: 10 }])],
    salesReturns: [{ id: "r1", shopId: S, status: "confirmed", returnDate: "2026-11-03", invoiceId: "SI-2", total: 10, totalVat: 0, items: [{ productId: "p1", amount: 10 }] }], products,
  }, { shopId: S, from: "2026-11-01", to: "2026-11-30", today: "2026-11-30" });
  const c = chartSeries(a, { kind: "sales", top: 1 });
  assert.deepEqual(c.trend.map((r) => [r.key, r.value, r.count]), [["2026-11-02", 20, 1], ["2026-11-03", 50, 1]]);
  assert.equal(c.trend.reduce((t, r) => t + r.value, 0), a.kpi.netSales);
  assert.deepEqual(c.products.map((r) => [r.label, r.value, r.share]), [["P-2 Pad", 50, 62.5]]);
  assert.deepEqual(c.parties.map((r) => [r.label, r.value, r.count]), [["c2", 60, 1]]);
  assert.deepEqual(chartSeries(null), { trend: [], products: [], parties: [] });
});

test("the trend shows every day of the range, empty days at zero; months the same", () => {
  const rows = [{ key: "2026-12-11", value: 30, count: 1 }, { key: "2026-12-13", value: 6, count: 1 }];
  assert.deepEqual(fillPeriods(rows, "2026-12-10", "2026-12-13").map((r) => [r.key, r.value]), [["2026-12-10", 0], ["2026-12-11", 30], ["2026-12-12", 0], ["2026-12-13", 6]]);
  assert.deepEqual(fillPeriods(rows).map((r) => r.key), ["2026-12-11", "2026-12-12", "2026-12-13"]);
  assert.deepEqual(fillPeriods([{ key: "2026-11", value: 1, count: 1 }, { key: "2027-01", value: 2, count: 1 }], "2026-11-05", "2027-01-20").map((r) => r.key), ["2026-11", "2026-12", "2027-01"]);
  assert.deepEqual(fillPeriods([]), []);
});
