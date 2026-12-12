import test from "node:test";
import assert from "node:assert/strict";
import { buildAbstract, foldPeriods, OTHERS_KEY, topWithOthers } from "./abstract.js";
import { buildSalesAnalytics } from "./salesAnalytics.js";
import { buildPurchaseAnalytics } from "./purchaseAnalytics.js";

const S = "s1";
const products = [
  { id: "p1", code: "F-1", name: "Filter", unit: "Pcs", averageCost: 4 },
  { id: "p2", code: "P-2", name: "Pad", unit: "Pcs", averageCost: 10 },
  { id: "p3", code: "B-3", name: "Bulb", unit: "Pcs", averageCost: 1 },
];
const line = (productId, qty, lineTotal) => ({ productId, qty, lineTotal, vatAmt: 0, code: products.find((p) => p.id === productId).code, name: products.find((p) => p.id === productId).name });
const bill = (id, date, cust, method, salesman, items, extra = {}) => {
  const total = items.reduce((t, it) => t + it.lineTotal, 0);
  return { id, shopId: S, status: "paid", invoiceNo: id, invoiceDate: date, customerId: cust, customerName: cust.toUpperCase(), paymentMethod: method, salesmanName: salesman,
    grandTotal: total, totalVat: 0, amountPaid: total, balanceDue: 0, items, ...extra };
};
const salesInvoices = [
  bill("SI-1", "2026-11-02", "c1", "cash", "Rafiq", [line("p1", 2, 20), line("p3", 5, 10)]),
  bill("SI-2", "2026-11-03", "c2", "card", "Karim", [line("p2", 2, 40), line("p1", 1, 10)]),
  bill("SI-3", "2026-11-03", "c3", "cash", "Rafiq", [line("p3", 3, 6)]),
];
const customers = [{ id: "c1", area: "Deira" }, { id: "c2", city: "Sharjah" }];
const NOV = { shopId: S, from: "2026-11-01", to: "2026-11-30", today: "2026-11-30" };

test("periods fold to months, then years, when there are too many", () => {
  const days = Array.from({ length: 20 }, (_, i) => ({ period: `2026-0${1 + (i % 3)}-${String(10 + i).padStart(2, "0")}`, count: 1, net: 10 }));
  assert.deepEqual(foldPeriods(days).map((r) => [r.key, r.count, r.net]), [["2026-01", 7, 70], ["2026-02", 7, 70], ["2026-03", 6, 60]]);
  const months = Array.from({ length: 14 }, (_, i) => ({ period: `${2025 + Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, "0")}`, count: 1, net: 1 }));
  assert.deepEqual(foldPeriods(months).map((r) => [r.key, r.count]), [["2025", 12], ["2026", 2]]);
  assert.deepEqual(foldPeriods([{ period: "2026-11-02", count: 1, net: 5 }]).map((r) => r.key), ["2026-11-02"]);
});

test("top rows with the rest in one others row; shares of the section", () => {
  const rows = topWithOthers([{ key: "a", net: 50, count: 1 }, { key: "b", net: 30, count: 2 }, { key: "c", net: 15, count: 1 }, { key: "d", net: 5, count: 1 }], 2);
  assert.deepEqual(rows.map((r) => [r.key, r.net, r.share]), [["a", 50, 50], ["b", 30, 30], [OTHERS_KEY, 20, 20]]);
  assert.equal(rows[2].others, 2);
  assert.equal(rows[2].count, 2);
});

test("sales abstract: totals from the KPIs, every section adds up to the bills' net", () => {
  const a = buildSalesAnalytics({ salesInvoices, salesReturns: [], products, customers }, NOV);
  const ab = buildAbstract(a, { kind: "sales", top: 2, canSeeCost: true });
  const t = Object.fromEntries(ab.totals.map((x) => [x.key, x.value]));
  assert.deepEqual([t.bills, t.gross, t.net, t.netSales, t.qty, t.cost, t.margin], [3, 86, 86, 86, 13, 40, 46]);
  assert.deepEqual(ab.sections.map((s) => s.key), ["method", "period", "product", "party", "user", "area"]);
  ab.sections.forEach((s) => assert.equal(Math.round(s.rows.reduce((x, r) => x + r.net, 0) * 100) / 100, 86, s.key));
  const prod = ab.sections.find((s) => s.key === "product").rows;
  assert.deepEqual(prod.map((r) => [r.key === OTHERS_KEY ? "others" : r.name, r.qty, r.net]), [["P-2 Pad", 2, 40], ["F-1 Filter", 3, 30], ["others", 8, 16]]);
  assert.deepEqual(ab.sections.find((s) => s.key === "period").rows.map((r) => [r.key, r.count, r.net]), [["2026-11-02", 1, 30], ["2026-11-03", 2, 56]]);
  // no cost without the permission
  assert.equal(buildAbstract(a, { kind: "sales" }).totals.some((x) => x.key === "cost"), false);
});

test("purchase abstract: suppliers and users, no cost lines; one location is not a section", () => {
  const purchaseInvoices = [{ id: "PI-1", shopId: S, status: "paid", invoiceNo: "PI-1", invoiceDate: "2026-11-04", vendorId: "v1", vendorName: "Gulf", paymentMethod: "cash", createdByName: "Owner",
    grandTotal: 70, totalTax: 0, amountPaid: 70, balanceDue: 0, items: [{ productId: "p1", qty: 10, lineTotal: 30, taxAmt: 0 }, { productId: "p2", qty: 4, lineTotal: 40, taxAmt: 0 }] }];
  const a = buildPurchaseAnalytics({ purchaseInvoices, purchaseReturns: [], products, vendors: [] }, NOV);
  const ab = buildAbstract(a, { kind: "purchase", canSeeCost: true });
  assert.deepEqual(ab.sections.map((s) => s.key), ["method", "period", "product", "party", "user"]);
  assert.equal(ab.totals.find((x) => x.key === "netPurchases").value, 70);
  assert.equal(ab.totals.some((x) => x.key === "cost"), false);
  assert.deepEqual(ab.sections.find((s) => s.key === "party").rows.map((r) => [r.name, r.net, r.share]), [["Gulf", 70, 100]]);
  assert.deepEqual(buildAbstract(null), { totals: [], sections: [] });
});
