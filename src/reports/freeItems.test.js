import test from "node:test";
import assert from "node:assert/strict";
import { freeItemsReport } from "./freeItems.js";
import { buildSalesAnalytics } from "./salesAnalytics.js";
import { buildPurchaseAnalytics } from "./purchaseAnalytics.js";

const S = "s1";
const products = [{ id: "p1", code: "F-1", name: "Filter", averageCost: 3.2 }, { id: "p2", code: "P-2", name: "Pad", averageCost: 10 }];
const DEC = { shopId: S, from: "2026-12-01", to: "2026-12-31", today: "2026-12-13" };

// bills as the forms save them: a free line at price 0, no VAT, with the sale's cost stamped (costAtSale)
const sale = (id, cust, salesman, items) => ({ id, shopId: S, status: "paid", invoiceNo: id, invoiceDate: "2026-12-05", customerName: cust, salesmanName: salesman,
  grandTotal: items.reduce((t, it) => t + it.lineTotal, 0), totalVat: 0, items });
const paid = (productId, qty, price, cost) => ({ productId, qty, unitPrice: price, lineTotal: qty * price, vatAmt: 0, costAtSale: cost });
const free = (productId, qty, cost) => ({ productId, qty, unitPrice: 0, lineTotal: 0, vatAmt: 0, costAtSale: cost, free: true });

test("sales free items: only the free lines, valued at their cost; the margin still counts that cost", () => {
  const salesInvoices = [
    sale("SI-1", "Alpha", "Rafiq", [paid("p1", 2, 10, 3.2), free("p1", 1, 3.2)]),
    sale("SI-2", "Beta", "Karim", [paid("p2", 1, 30, 10), free("p1", 2, 3.2), free("p2", 1, 10)]),
  ];
  const a = buildSalesAnalytics({ salesInvoices, salesReturns: [], products }, DEC);
  const f = freeItemsReport(a, { kind: "sales" });
  assert.deepEqual(f.rows.map((r) => [r.no, r.name, r.baseQty, r.value]).sort(), [["SI-1", "Filter", 1, 3.2], ["SI-2", "Filter", 2, 6.4], ["SI-2", "Pad", 1, 10]]);
  assert.deepEqual(f.totals, { lines: 3, bills: 2, qty: 4, value: 19.6 });
  assert.deepEqual(f.byProduct.map((g) => [g.name, g.lines, g.bills, g.qty, g.value]), [["Pad", 1, 1, 1, 10], ["Filter", 2, 2, 3, 9.6]]);
  assert.deepEqual(f.byParty.map((g) => [g.name, g.value]), [["Beta", 16.4], ["Alpha", 3.2]]);
  assert.deepEqual(f.byPerson.map((g) => [g.name, g.qty]), [["Karim", 3], ["Rafiq", 1]]);
  // sales 50, cost of everything that went out (paid and free) 6.4 + 3.2 + 10 + 6.4 + 10 = 36
  assert.deepEqual([a.kpi.net, a.kpi.cost, a.kpi.margin], [50, 36, 14]);
  // the free lines carry no sales value
  assert.equal(a.lines.filter((l) => l.free).reduce((t, l) => t + l.net, 0), 0);
});

test("purchase free items: valued at the product's cost today; the hub's filters apply", () => {
  const bill = (id, user, items) => ({ id, shopId: S, status: "paid", invoiceNo: id, supplierInvoiceNo: `S-${id}`, invoiceDate: "2026-12-04", vendorName: "Gulf", createdByName: user,
    grandTotal: items.reduce((t, it) => t + it.lineTotal, 0), totalTax: 0, items });
  const purchaseInvoices = [
    bill("PI-1", "Owner", [{ productId: "p1", code: "F-1", name: "Filter", qty: 20, unitCost: 4, lineTotal: 80, taxAmt: 0 }, { productId: "p1", code: "F-1", name: "Filter", qty: 5, unitCost: 0, lineTotal: 0, taxAmt: 0, free: true }]),
    bill("PI-2", "Clerk", [{ productId: "p2", code: "P-2", name: "Pad", qty: 2, unitCost: 0, lineTotal: 0, taxAmt: 0, free: true }]),
  ];
  const a = buildPurchaseAnalytics({ purchaseInvoices, purchaseReturns: [], products, vendors: [] }, DEC);
  const f = freeItemsReport(a, { kind: "purchase", products });
  assert.deepEqual(f.rows.map((r) => [r.no, r.supplierNo, r.by, r.baseQty, r.value, r.estimated]).sort(), [["PI-1", "S-PI-1", "Owner", 5, 16, true], ["PI-2", "S-PI-2", "Clerk", 2, 20, true]]);
  assert.deepEqual(f.totals, { lines: 2, bills: 2, qty: 7, value: 36 });
  const onlyPad = freeItemsReport(buildPurchaseAnalytics({ purchaseInvoices, purchaseReturns: [], products, vendors: [] }, { ...DEC, item: "Pad" }), { kind: "purchase", products });
  assert.deepEqual(onlyPad.rows.map((r) => r.name), ["Pad"]);
  assert.deepEqual(freeItemsReport(null).rows, []);
});
