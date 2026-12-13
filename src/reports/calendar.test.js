import test from "node:test";
import assert from "node:assert/strict";
import { calendarMonths, daysIn, monthGrid, nextMonth, prevMonth } from "./calendar.js";
import { buildSalesAnalytics } from "./salesAnalytics.js";
import { buildPurchaseAnalytics } from "./purchaseAnalytics.js";

test("months of the range; month steps and lengths", () => {
  assert.deepEqual(calendarMonths("2026-11-20", "2027-01-05"), ["2026-11", "2026-12", "2027-01"]);
  assert.deepEqual(calendarMonths("", "", [{ period: "2026-10-03" }], "2026-12-13"), ["2026-10", "2026-11", "2026-12"]);
  assert.deepEqual(calendarMonths("", "", [], "2026-12-13"), ["2026-12"]);
  assert.deepEqual([nextMonth("2026-12"), prevMonth("2026-01")], ["2027-01", "2025-12"]);
  assert.deepEqual([daysIn("2026-02"), daysIn("2028-02"), daysIn("2026-12")], [28, 29, 31]);
});

test("grid: Monday first, blanks around the month, out-of-range days not in the totals", () => {
  const byDay = [
    { period: "2026-12-01", count: 1, amount: 105, vat: 5, net: 100, returns: 0, returnsVat: 0, netSales: 100 },
    { period: "2026-12-12", count: 2, amount: 50, vat: 0, net: 50, returns: 21, returnsVat: 1, netSales: 30 },
  ];
  const g = monthGrid("2026-12", byDay, { from: "2026-12-02", to: "2026-12-31", today: "2026-12-12" });
  // 1 Dec 2026 is a Tuesday: one blank Monday, then 31 days, padded to whole weeks
  assert.equal(g.weeks[0][0], null);
  assert.equal(g.weeks[0][1].day, "2026-12-01");
  assert.equal(g.weeks.length, 5);
  assert.ok(g.weeks.every((w) => w.length === 7));
  assert.equal(g.days.length, 31);
  assert.equal(g.days[0].inRange, false);
  assert.equal(g.days[11].isToday, true);
  assert.deepEqual([g.days[11].count, g.days[11].amount, g.days[11].returns, g.days[11].after], [2, 50, 21, 30]);
  assert.deepEqual(g.totals, { count: 2, amount: 50, vat: 0, net: 50, returns: 21, returnsVat: 1, after: 30, activeDays: 1 });
  assert.equal(g.max, 50);
});

test("from the hubs: days follow every filter and add up to the KPI, also when the period unit is months", () => {
  const S = "s1";
  const inv = (id, date, method, total) => ({ id, shopId: S, status: "paid", invoiceNo: id, invoiceDate: date, customerName: "A", paymentMethod: method, grandTotal: total, totalVat: 0,
    items: [{ productId: "p1", qty: 1, lineTotal: total }] });
  const data = {
    salesInvoices: [inv("SI-1", "2026-11-02", "cash", 20), inv("SI-2", "2026-11-02", "card", 30), inv("SI-3", "2026-11-25", "cash", 10)],
    salesReturns: [{ id: "r1", shopId: S, status: "confirmed", returnDate: "2026-11-25", invoiceId: "SI-1", total: 5, totalVat: 0, items: [{ productId: "p1", amount: 5 }] }],
    products: [{ id: "p1", code: "F-1", name: "Filter" }],
  };
  // a year: byPeriod is by month, byDay stays by day
  const a = buildSalesAnalytics(data, { shopId: S, from: "2026-01-01", to: "2026-12-31", today: "2026-12-13" });
  assert.equal(a.byPeriod[0].period, "2026-11");
  const g = monthGrid("2026-11", a.byDay, { from: "2026-01-01", to: "2026-12-31" });
  assert.deepEqual([g.days[1].count, g.days[1].amount, g.days[24].count, g.days[24].returns, g.days[24].after], [2, 50, 1, 5, 5]);
  assert.equal(g.totals.after, a.kpi.netSales);
  const cash = buildSalesAnalytics(data, { shopId: S, from: "2026-11-01", to: "2026-11-30", today: "2026-12-13", method: "cash" });
  assert.deepEqual(cash.byDay.map((r) => [r.period, r.count, r.amount, r.returns]), [["2026-11-02", 1, 20, 0], ["2026-11-25", 1, 10, 5]]);

  const p = buildPurchaseAnalytics({ purchaseInvoices: [{ id: "PI-1", shopId: S, status: "paid", invoiceNo: "PI-1", invoiceDate: "2026-11-04", vendorName: "Gulf", grandTotal: 70, totalTax: 0,
    items: [{ productId: "p1", qty: 10, lineTotal: 70 }] }], purchaseReturns: [], products: data.products, vendors: [] }, { shopId: S, from: "2026-11-01", to: "2026-11-30", today: "2026-12-13" });
  const pg = monthGrid("2026-11", p.byDay, { from: "2026-11-01", to: "2026-11-30" });
  assert.deepEqual([pg.days[3].count, pg.days[3].after, pg.totals.after], [1, 70, p.kpi.netPurchases]);
});
