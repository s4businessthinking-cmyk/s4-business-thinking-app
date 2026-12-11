import test from "node:test";
import assert from "node:assert/strict";
import { buildSalesAnalytics } from "./salesAnalytics.js";
import { customerProductMatrix, employeeProductMatrix, OTHER_COLUMN } from "./customerMatrix.js";

const S = "s1";
const products = [
  { id: "p1", code: "F-1", name: "Filter", brand: "Bosch", unit: "Pcs", unitPrices: [{ unit: "Box", factor: 10 }] },
  { id: "p2", code: "B-2", name: "Brake Pad", brand: "TRW", unit: "Pcs" },
  { id: "p3", code: "O-3", name: "Oil", brand: "Mobil", unit: "Ltr" },
];
const line = (productId, qty, lineTotal, extra = {}) => ({ productId, qty, lineTotal, vatAmt: 0, code: products.find((p) => p.id === productId).code, name: products.find((p) => p.id === productId).name, brand: products.find((p) => p.id === productId).brand, ...extra });
const bill = (id, customerId, customerName, date, items, extra = {}) => {
  const total = items.reduce((t, it) => t + it.lineTotal, 0);
  return { id, shopId: S, status: "paid", invoiceNo: id, invoiceDate: date, customerId, customerName, items, grandTotal: total, totalVat: 0, amountPaid: total, balanceDue: 0, ...extra };
};
const salesInvoices = [
  bill("a", "c1", "Star", "2026-11-02", [line("p1", 2, 20), line("p2", 1, 50)]),
  // a 10% bill discount: lines say 100 but the bill nets 90 -> Filter Box 54, Oil 36
  bill("b", "c1", "Star", "2026-11-05", [line("p1", 1, 60, { unit: "Box", unitFactor: 10 }), line("p3", 4, 40)], { grandTotal: 90, amountPaid: 90 }),
  bill("c", "c2", "Noor", "2026-11-06", [line("p2", 2, 100)]),
  bill("d", null, "Walk In", "2026-11-07", [line("p3", 1, 10)]),
  bill("x", "c2", "Noor", "2026-11-08", [line("p1", 9, 900)], { status: "cancelled" }),
  bill("o", "c2", "Noor", "2026-11-08", [line("p1", 9, 900)], { shopId: "s2" }),
];
const NOV = { shopId: S, from: "2026-11-01", to: "2026-11-30", today: "2026-11-30" };
const a = buildSalesAnalytics({ salesInvoices, salesReturns: [], products }, NOV);

test("cells: base qty and net per customer and product; rows and columns add up to the analytics views", () => {
  const m = customerProductMatrix(a, { maxCols: 0 });
  assert.deepEqual(m.columns.map((c) => c.code), ["B-2", "F-1", "O-3"]);
  const star = m.rows.find((r) => r.name === "Star");
  // Filter: 2 Pcs (20) + 1 Box = 10 Pcs (54); Brake 1 (50); Oil 4 (36)
  assert.deepEqual(star.cells.map((c) => [c.qty, c.net]), [[1, 50], [12, 74], [4, 36]]);
  assert.deepEqual([star.qty, star.net], [17, 160]);
  assert.deepEqual(m.rows.map((r) => [r.name, r.net]), [["Star", 160], ["Noor", 100], ["Walk In", 10]]);
  assert.equal(m.totals.net, a.kpi.net);
  m.columns.forEach((c, i) => assert.equal(m.totals.cells[i].net, a.byProduct.find((p) => p.key === c.key).net));
  m.rows.forEach((r) => assert.equal(r.net, a.byCustomer.find((c) => c.key === r.key).net));
  assert.equal(m.hidden, 0);
});

test("only the biggest products get a column; the rest are summed into one other column", () => {
  const m = customerProductMatrix(a, { maxCols: 2 });
  assert.deepEqual(m.columns.map((c) => c.key), ["p2", "p1", OTHER_COLUMN]);
  assert.equal(m.hidden, 1);
  assert.deepEqual([m.columns[2].qty, m.columns[2].net], [5, 46]);
  const walk = m.rows.find((r) => r.name === "Walk In");
  assert.deepEqual(walk.cells.map((c) => c.net), [0, 0, 10]);
  assert.equal(m.totals.net, a.kpi.net);
});

test("filters of the screen apply; empty data gives an empty matrix", () => {
  const trw = customerProductMatrix(buildSalesAnalytics({ salesInvoices, salesReturns: [], products }, { ...NOV, brand: "TRW" }), { maxCols: 0 });
  assert.deepEqual(trw.columns.map((c) => c.code), ["B-2"]);
  assert.deepEqual(trw.rows.map((r) => [r.name, r.net]), [["Noor", 100], ["Star", 50]]);
  const none = customerProductMatrix(buildSalesAnalytics({ salesInvoices: [], salesReturns: [], products }, NOV));
  assert.deepEqual([none.columns, none.rows, none.totals.net, none.hidden], [[], [], 0, 0]);
  assert.deepEqual(customerProductMatrix(null).rows, []);
});

test("employee x product: each salesman's cells add up to their net; a returns-only row has no cells", () => {
  const bills = salesInvoices.map((b, i) => ({ ...b, salesmanName: i % 2 ? "Karim" : "Rafiq" }));
  const rets = [{ id: "r0", shopId: S, status: "confirmed", returnDate: "2026-11-09", partyName: "X", total: 5, totalVat: 0, items: [] }];
  const an = buildSalesAnalytics({ salesInvoices: bills, salesReturns: rets, products }, NOV);
  const m = employeeProductMatrix(an, { maxCols: 0 });
  // bills a (Rafiq) and c (Rafiq) and b (Karim), d (Karim): Rafiq 70 + 100, Karim 90 + 10
  assert.deepEqual(m.rows.map((r) => [r.name, r.net]), [["Rafiq", 170], ["Karim", 100]]);
  m.rows.forEach((r) => assert.equal(r.net, an.bySalesman.find((s) => s.key === r.key).net, r.key));
  assert.equal(m.totals.net, an.kpi.net);
  const rafiq = m.rows.find((r) => r.name === "Rafiq");
  assert.deepEqual(rafiq.cells.map((c) => [c.qty, c.net]), [[3, 150], [2, 20], [0, 0]]);
  assert.equal(m.rows.some((r) => r.key === "-"), false);
});
