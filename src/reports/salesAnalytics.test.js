import test from "node:test";
import assert from "node:assert/strict";
import { billMoney, buildSalesAnalytics, marginOf, payStatus, sortMarginRows } from "./salesAnalytics.js";
import { r2 } from "./reportFilters.js";

const S = "s1";
const products = [
  { id: "p1", code: "F-100", name: "Oil Filter", brand: "Bosch", category: "Filters", unit: "Pcs", unitPrices: [{ unit: "Box", factor: 10 }] },
  { id: "p2", code: "B-200", name: "Brake Pad", brand: "TRW", category: "Brakes", unit: "Pcs" },
];
const it = (productId, qty, lineTotal, vatAmt, extra = {}) => ({ productId, qty, lineTotal, vatAmt, code: products.find((p) => p.id === productId)?.code, name: products.find((p) => p.id === productId)?.name, ...extra });
const salesInvoices = [
  // 100 + 5 VAT, cash, paid
  { id: "a", shopId: S, status: "paid", invoiceNo: "SI-1", invoiceDate: "2026-11-02", invoiceType: "tax", customerId: "c1", customerName: "Al Noor", paymentMethod: "cash", salesmanName: "Rafiq",
    grandTotal: 105, totalVat: 5, totalDiscount: 10, amountPaid: 105, balanceDue: 0, items: [it("p1", 2, 63, 3, { brand: "Bosch" }), it("p2", 1, 42, 2, { brand: "TRW" })] },
  // bill discount: lines say 300 net but the bill nets 270 + 13.5 VAT
  { id: "b", shopId: S, status: "partial", invoiceNo: "SI-2", invoiceDate: "2026-11-15", invoiceType: "tax", customerId: "c2", customerName: "Star Garage", paymentMethod: "credit", salesmanName: "Karim",
    grandTotal: 283.5, totalVat: 13.5, totalDiscount: 30, amountPaid: 100, balanceDue: 183.5, items: [it("p1", 1, 315, 15, { unit: "Box", unitFactor: 10, brand: "Bosch" })] },
  { id: "c", shopId: S, status: "confirmed", invoiceNo: "SI-3", invoiceDate: "2026-10-20", invoiceType: "regular", customerId: "c1", customerName: "Al Noor", paymentMethod: "credit", createdByName: "Owner",
    grandTotal: 50, totalVat: 0, amountPaid: 0, balanceDue: 50, items: [it("p2", 1, 50, 0)] },
  { id: "d", shopId: S, status: "draft", invoiceNo: "SI-D", invoiceDate: "2026-11-03", customerName: "Al Noor", grandTotal: 999, totalVat: 0, items: [it("p1", 9, 999, 0)] },
  { id: "x", shopId: S, status: "cancelled", invoiceNo: "SI-X", invoiceDate: "2026-11-03", customerName: "Al Noor", grandTotal: 999, totalVat: 0, items: [it("p1", 9, 999, 0)] },
  { id: "q", shopId: S, status: "confirmed", docKind: "quotation", invoiceNo: "QT-1", invoiceDate: "2026-11-03", grandTotal: 999, totalVat: 0, items: [] },
  { id: "dn", shopId: S, status: "confirmed", invoiceType: "delivery", invoiceNo: "DN-1", invoiceDate: "2026-11-03", grandTotal: 999, totalVat: 0, items: [] },
  { id: "ob", shopId: S, status: "confirmed", source: "openingBalance", invoiceNo: "OB-1", invoiceDate: "2026-11-01", grandTotal: 999, totalVat: 0, items: [] },
];
const salesReturns = [
  { id: "r1", shopId: S, status: "confirmed", returnDate: "2026-11-20", partyName: "Al Noor", total: 31.5, totalVat: 1.5, items: [{ productId: "p1", code: "F-100", name: "Oil Filter", brand: "Bosch", amount: 31.5, vatAmt: 1.5 }] },
  { id: "r2", shopId: S, status: "cancelled", returnDate: "2026-11-20", partyName: "Al Noor", total: 500, totalVat: 0, items: [] },
];
const data = { salesInvoices, salesReturns, products };
const NOV = { shopId: S, from: "2026-11-01", to: "2026-11-30", today: "2026-11-30" };

test("only live bills count; net sales follows the P&L rule", () => {
  const a = buildSalesAnalytics(data, NOV);
  assert.deepEqual(a.invoices.map((i) => i.no), ["SI-2", "SI-1"]);
  assert.equal(a.kpi.count, 2);
  assert.equal(a.kpi.gross, 388.5);
  assert.equal(a.kpi.vat, 18.5);
  assert.equal(a.kpi.net, 370);
  assert.equal(a.kpi.discount, 40);
  assert.equal(a.kpi.avgBill, 194.25);
  assert.equal(a.kpi.paid, 205);
  assert.equal(a.kpi.balance, 183.5);
  assert.equal(a.kpi.returnsTotal, 31.5);
  assert.equal(a.kpi.returnsCount, 1);
  // 388.5 - 31.5 - (18.5 - 1.5)
  assert.equal(a.kpi.netSales, 340);
});

test("product amounts share the bill net, so they add up to the bills", () => {
  const a = buildSalesAnalytics(data, NOV);
  const p1 = a.byProduct.find((p) => p.productId === "p1");
  const p2 = a.byProduct.find((p) => p.productId === "p2");
  // SI-1: 100 net over lines 60 / 40; SI-2: 270 on its one line
  assert.equal(p1.net, 330);
  assert.equal(p2.net, 40);
  assert.equal(p1.net + p2.net, a.kpi.net);
  // 2 Pcs + 1 Box of 10
  assert.equal(p1.qty, 12);
  assert.equal(a.kpi.qty, 13);
  assert.deepEqual(a.byBrand.map((b) => [b.key, b.net]), [["Bosch", 330], ["TRW", 40]]);
  assert.deepEqual(a.byCategory.map((c) => c.key), ["Filters", "Brakes"]);
});

test("breakdowns: customer, method, salesman, period", () => {
  const a = buildSalesAnalytics(data, NOV);
  assert.deepEqual(a.byCustomer.map((c) => [c.name, c.amount, c.balance]), [["Star Garage", 283.5, 183.5], ["Al Noor", 105, 0]]);
  assert.deepEqual(a.byMethod.map((m) => [m.key, m.count]), [["credit", 1], ["cash", 1]]);
  // the return r1 has no bill, so it sits on a "-" row with no bills of its own (the rows still add up to the KPIs)
  assert.deepEqual(a.bySalesman.map((m) => [m.key, m.count, m.returns]), [["Karim", 1, 0], ["Rafiq", 1, 0], ["-", 0, 31.5]]);
  assert.equal(a.unit, "day");
  // the day of the return gets its own row (returns only)
  assert.deepEqual(a.byPeriod.map((r) => [r.period, r.amount, r.returns]), [["2026-11-02", 105, 0], ["2026-11-15", 283.5, 0], ["2026-11-20", 0, 31.5]]);
  // all time: first bill 20 Oct; more than about two months to today goes by month
  assert.equal(buildSalesAnalytics(data, { shopId: S, today: "2026-11-30" }).unit, "day");
  const all = buildSalesAnalytics(data, { shopId: S, today: "2027-01-31" });
  assert.equal(all.unit, "month");
  assert.deepEqual(all.byPeriod.map((r) => [r.period, r.count]), [["2026-10", 1], ["2026-11", 2]]);
  assert.equal(all.bySalesman.find((s) => s.key === "Owner").count, 1);
});

test("filters: customer, product, method, salesman, type, status", () => {
  assert.deepEqual(buildSalesAnalytics(data, { ...NOV, customer: "star" }).invoices.map((i) => i.no), ["SI-2"]);
  assert.deepEqual(buildSalesAnalytics(data, { ...NOV, method: "cash" }).invoices.map((i) => i.no), ["SI-1"]);
  assert.deepEqual(buildSalesAnalytics(data, { ...NOV, salesman: "Karim" }).invoices.map((i) => i.no), ["SI-2"]);
  assert.deepEqual(buildSalesAnalytics(data, { shopId: S, type: "regular" }).invoices.map((i) => i.no), ["SI-3"]);
  assert.deepEqual(buildSalesAnalytics(data, { ...NOV, status: "partial" }).invoices.map((i) => i.no), ["SI-2"]);
  // product filter: only Brake Pad's share of SI-1 (40 net + 2 VAT)
  const trw = buildSalesAnalytics(data, { ...NOV, brand: "TRW" });
  assert.equal(trw.kpi.count, 1);
  assert.equal(trw.kpi.gross, 42);
  assert.equal(trw.kpi.net, 40);
  assert.equal(trw.kpi.discount, null);
  assert.equal(trw.kpi.returnsTotal, 0);
  const filters = buildSalesAnalytics(data, { ...NOV, item: "filter" });
  assert.equal(filters.kpi.returnsTotal, 31.5);
  assert.equal(filters.kpi.net, 330);
});

test("filter choices come from live bills only", () => {
  const a = buildSalesAnalytics(data, NOV);
  assert.deepEqual(a.options.methods, ["cash", "credit"]);
  assert.deepEqual(a.options.types, ["regular", "tax"]);
  assert.deepEqual(a.options.categories, ["Brakes", "Filters"]);
  assert.equal(payStatus({ status: "confirmed" }), "unpaid");
});

test("returns follow their bill: bill-level filters and the bill's customer decide whether a return counts", () => {
  // r3 is against SI-1 (cash, Rafiq, tax invoice, paid) and its party name differs from the bill's customer
  const r3 = { id: "r3", shopId: S, status: "confirmed", returnDate: "2026-11-21", invoiceId: "a", partyName: "Noor Auto", total: 21, totalVat: 1, items: [{ productId: "p2", code: "B-200", name: "Brake Pad", brand: "TRW", amount: 21, vatAmt: 1 }] };
  const d2 = { ...data, salesReturns: [...salesReturns, r3] };
  const base = buildSalesAnalytics(d2, NOV);
  assert.equal(base.kpi.returnsTotal, 52.5);
  // salesman / method / type / status come from the bill; r1 has no bill so it drops out once a bill filter is set
  const rafiq = buildSalesAnalytics(d2, { ...NOV, salesman: "Rafiq" });
  assert.deepEqual([rafiq.kpi.returnsTotal, rafiq.kpi.returnsCount], [21, 1]);
  assert.equal(rafiq.kpi.netSales, 105 - 21 - (5 - 1));
  assert.deepEqual([buildSalesAnalytics(d2, { ...NOV, salesman: "Karim" }).kpi.returnsTotal, buildSalesAnalytics(d2, { ...NOV, method: "credit" }).kpi.returnsTotal], [0, 0]);
  assert.equal(buildSalesAnalytics(d2, { ...NOV, method: "cash" }).kpi.returnsTotal, 21);
  assert.equal(buildSalesAnalytics(d2, { ...NOV, type: "tax" }).kpi.returnsTotal, 21);
  assert.equal(buildSalesAnalytics(d2, { ...NOV, status: "paid" }).kpi.returnsTotal, 21);
  // customer: the bill's customer (Al Noor) or the return's own party name both match
  assert.equal(buildSalesAnalytics(d2, { ...NOV, customer: "al noor" }).kpi.returnsTotal, 52.5);
  assert.equal(buildSalesAnalytics(d2, { ...NOV, customer: "noor auto" }).kpi.returnsTotal, 21);
  assert.equal(buildSalesAnalytics(d2, { ...NOV, customer: "star" }).kpi.returnsTotal, 0);
  // product filter still works line by line on top
  assert.equal(buildSalesAnalytics(d2, { ...NOV, salesman: "Rafiq", brand: "Bosch" }).kpi.returnsTotal, 0);
  // a cancelled bill's return does not borrow a filter match
  const lost = { ...r3, id: "r4", invoiceId: "x" };
  assert.equal(buildSalesAnalytics({ ...data, salesReturns: [lost] }, { ...NOV, salesman: "Rafiq" }).kpi.returnsTotal, 0);
});

test("the period rows add up to the KPIs, returns included, under any filter", () => {
  const r3 = { id: "r3", shopId: S, status: "confirmed", returnDate: "2026-11-21", invoiceId: "a", partyName: "Al Noor", total: 21, totalVat: 1, items: [{ productId: "p2", code: "B-200", name: "Brake Pad", brand: "TRW", amount: 21, vatAmt: 1 }] };
  const d2 = { ...data, salesReturns: [...salesReturns, r3] };
  [NOV, { ...NOV, salesman: "Rafiq" }, { ...NOV, brand: "TRW" }, { ...NOV, customer: "al noor" }, { shopId: S, today: "2027-01-31" }].forEach((f) => {
    const a = buildSalesAnalytics(d2, f);
    const sum = (k) => Math.round(a.byPeriod.reduce((t, r) => t + r[k], 0) * 100) / 100;
    assert.deepEqual([sum("amount"), sum("vat"), sum("net"), sum("returns"), sum("returnsVat"), sum("netSales")], [a.kpi.gross, a.kpi.vat, a.kpi.net, a.kpi.returnsTotal, a.kpi.returnsVat, a.kpi.netSales], JSON.stringify(f));
    assert.equal(a.invoices.reduce((t, r) => t + r.amount, 0).toFixed(2), a.kpi.gross.toFixed(2));
  });
});

test("margin: cost saved at sale, old lines estimated at today's cost, returns take their cost back", () => {
  const prods = [
    { id: "p1", code: "F-100", name: "Oil Filter", brand: "Bosch", unit: "Pcs", averageCost: 4, unitPrices: [{ unit: "Box", factor: 10 }] },
    { id: "p2", code: "B-200", name: "Brake Pad", brand: "TRW", unit: "Pcs", landingCost: 15 },
    { id: "p3", code: "Z-1", name: "No Cost", brand: "TRW", unit: "Pcs" },
  ];
  const line = (productId, qty, lineTotal, vatAmt, extra = {}) => ({ productId, qty, lineTotal, vatAmt, name: prods.find((p) => p.id === productId)?.name, brand: prods.find((p) => p.id === productId)?.brand, ...extra });
  const bills = [
    // net 100 shared 60 / 40; p1 saved at 5, p2 saved before costs were stored -> today's 15, estimated
    { id: "m1", shopId: S, status: "paid", invoiceNo: "M-1", invoiceDate: "2026-11-02", customerName: "A", grandTotal: 105, totalVat: 5, items: [line("p1", 2, 63, 3, { costAtSale: 5 }), line("p2", 1, 42, 2)] },
    // one Box of 10 at 3 a piece
    { id: "m2", shopId: S, status: "confirmed", invoiceNo: "M-2", invoiceDate: "2026-11-05", customerName: "B", grandTotal: 283.5, totalVat: 13.5, items: [line("p1", 1, 315, 15, { unit: "Box", unitFactor: 10, costAtSale: 3 })] },
    // sold below cost, plus a service line that has no cost
    { id: "m3", shopId: S, status: "paid", invoiceNo: "M-3", invoiceDate: "2026-11-06", customerName: "C", grandTotal: 30, totalVat: 0, items: [line("p2", 1, 10, 0, { costAtSale: 12 }), { name: "Labour", isService: true, qty: 1, lineTotal: 20, vatAmt: 0 }] },
    { id: "mx", shopId: S, status: "cancelled", invoiceNo: "M-X", invoiceDate: "2026-11-06", grandTotal: 50, totalVat: 0, items: [line("p1", 1, 50, 0, { costAtSale: 1 })] },
    { id: "md", shopId: S, status: "draft", invoiceNo: "M-D", invoiceDate: "2026-11-06", grandTotal: 50, totalVat: 0, items: [line("p1", 1, 50, 0, { costAtSale: 1 })] },
    { id: "mo", shopId: "other", status: "paid", invoiceNo: "O-1", invoiceDate: "2026-11-06", grandTotal: 50, totalVat: 0, items: [line("p1", 1, 50, 0, { costAtSale: 1 })] },
  ];
  const rets = [{ id: "mr", shopId: S, status: "confirmed", returnDate: "2026-11-07", invoiceId: "m2", partyName: "B", total: 31.5, totalVat: 1.5, items: [{ productId: "p1", name: "Oil Filter", brand: "Bosch", qty: 1, unit: "Pcs", unitFactor: 1, amount: 31.5, vatAmt: 1.5, costAtSale: 3 }] }];
  const a = buildSalesAnalytics({ salesInvoices: bills, salesReturns: rets, products: prods }, NOV);
  const bill = (no) => a.invoices.find((i) => i.no === no);
  assert.deepEqual([bill("M-1").net, bill("M-1").cost, bill("M-1").margin, bill("M-1").marginPct, bill("M-1").estimated], [100, 25, 75, 75, true]);
  assert.deepEqual([bill("M-2").cost, bill("M-2").margin, bill("M-2").marginPct, bill("M-2").estimated], [30, 240, 88.89, false]);
  assert.deepEqual([bill("M-3").net, bill("M-3").cost, bill("M-3").margin, bill("M-3").marginPct], [30, 12, 18, 60]);
  assert.equal(a.invoices.length, 3);
  // net sales 418.5 - 31.5 - (18.5 - 1.5) = 370; cost 67 sold - 3 returned = 64; 306 / 370 = 82.70%
  assert.deepEqual([a.kpi.netSales, a.kpi.salesCost, a.kpi.returnsCost, a.kpi.cost, a.kpi.margin, a.kpi.marginPct, a.kpi.estimatedLines, a.kpi.unknownLines], [370, 67, 3, 64, 306, 82.7, 1, 0]);
  const p1 = a.byProduct.find((p) => p.productId === "p1"), p2 = a.byProduct.find((p) => p.productId === "p2");
  assert.deepEqual([p1.qty, p1.net, p1.cost, p1.margin, p1.estimated], [12, 330, 40, 290, false]);
  // M-3's 30 net is shared with the service line by line net (10 of 30)
  assert.deepEqual([p2.net, p2.cost, p2.margin, p2.estimated], [50, 27, 23, true]);
  // a product filter keeps only the matching lines' cost
  const trw = buildSalesAnalytics({ salesInvoices: bills, salesReturns: rets, products: prods }, { ...NOV, brand: "TRW" });
  assert.equal(trw.kpi.cost, 27);
  assert.equal(trw.kpi.returnsCost, 0);
  // a product with no cost at all is flagged, never guessed
  const none = buildSalesAnalytics({ salesInvoices: [{ ...bills[2], id: "n1", items: [line("p3", 1, 10, 0)] }], salesReturns: [], products: prods }, NOV);
  assert.deepEqual([none.kpi.cost, none.kpi.unknownLines, none.invoices[0].unknown], [0, 1, true]);
  // empty data
  const empty = buildSalesAnalytics({ salesInvoices: [], salesReturns: [], products: [] }, NOV);
  assert.deepEqual([empty.kpi.cost, empty.kpi.margin, empty.kpi.marginPct], [0, 0, null]);
});

test("marginOf: rounding and a zero net", () => {
  assert.deepEqual(marginOf(100, 66.666), { cost: 66.67, margin: 33.33, marginPct: 33.33 });
  assert.deepEqual(marginOf(0, 5), { cost: 5, margin: -5, marginPct: null });
  assert.deepEqual(marginOf(10, 12), { cost: 12, margin: -2, marginPct: -20 });
});

test("product margin: brand / category filters keep their products only, sort orders do not mutate", () => {
  const prods = [
    { id: "p1", code: "F-100", name: "Oil Filter", brand: "Bosch", category: "Filters", unit: "Pcs", averageCost: 4 },
    { id: "p2", code: "B-200", name: "Brake Pad", brand: "TRW", category: "Brakes", unit: "Pcs", averageCost: 30 },
  ];
  const bills = [
    { id: "k1", shopId: S, status: "paid", invoiceNo: "K-1", invoiceDate: "2026-11-02", customerName: "A", grandTotal: 60, totalVat: 0,
      items: [{ productId: "p1", qty: 5, lineTotal: 40, vatAmt: 0, brand: "Bosch", costAtSale: 4 }, { productId: "p2", qty: 1, lineTotal: 20, vatAmt: 0, brand: "TRW", costAtSale: 30 }] },
  ];
  const a = buildSalesAnalytics({ salesInvoices: bills, salesReturns: [], products: prods }, NOV);
  const m = (id) => a.byProduct.find((p) => p.productId === id);
  assert.deepEqual([m("p1").cost, m("p1").margin, m("p1").marginPct], [20, 20, 50]);
  assert.deepEqual([m("p2").cost, m("p2").margin, m("p2").marginPct], [30, -10, -50]);
  const brakes = buildSalesAnalytics({ salesInvoices: bills, salesReturns: [], products: prods }, { ...NOV, category: "Brakes" });
  assert.deepEqual(brakes.byProduct.map((p) => p.productId), ["p2"]);
  assert.deepEqual([brakes.kpi.net, brakes.kpi.cost, brakes.kpi.margin], [20, 30, -10]);
  const rows = [{ id: 1, margin: 5, marginPct: 10 }, { id: 2, margin: -3, marginPct: null }, { id: 3, margin: 9, marginPct: -2 }];
  assert.deepEqual(sortMarginRows(rows, "high").map((r) => r.id), [3, 1, 2]);
  assert.deepEqual(sortMarginRows(rows, "margin").map((r) => r.id), [2, 1, 3]);
  assert.deepEqual(sortMarginRows(rows, "pct").map((r) => r.id), [3, 1, 2]);
  assert.deepEqual(sortMarginRows(rows, "").map((r) => r.id), [1, 2, 3]);
  assert.deepEqual(rows.map((r) => r.id), [1, 2, 3]);
  assert.deepEqual(sortMarginRows(null, "high"), []);
});

test("margin KPIs tie to the bill rows: cost = bills' cost - returns' cost, margin = net sales - cost, under any filter", () => {
  const prods = [{ id: "p1", brand: "Bosch", unit: "Pcs", averageCost: 4 }, { id: "p2", brand: "TRW", unit: "Pcs", landingCost: 15 }];
  const L = (productId, qty, lineTotal, vatAmt, extra = {}) => ({ productId, qty, lineTotal, vatAmt, brand: prods.find((p) => p.id === productId).brand, ...extra });
  const bills = [
    { id: "t1", shopId: S, status: "paid", invoiceNo: "T-1", invoiceDate: "2026-11-03", customerName: "A", salesmanName: "Rafiq", paymentMethod: "cash", grandTotal: 105, totalVat: 5, items: [L("p1", 3, 63, 3, { costAtSale: 5 }), L("p2", 1, 42, 2)] },
    { id: "t2", shopId: S, status: "confirmed", invoiceNo: "T-2", invoiceDate: "2026-11-09", customerName: "B", salesmanName: "Karim", paymentMethod: "credit", grandTotal: 42, totalVat: 2, items: [L("p2", 2, 42, 2, { costAtSale: 16 })] },
  ];
  const rets = [{ id: "tr", shopId: S, status: "confirmed", returnDate: "2026-11-10", invoiceId: "t2", partyName: "B", total: 21, totalVat: 1, items: [{ productId: "p2", brand: "TRW", qty: 1, unitFactor: 1, amount: 21, vatAmt: 1, costAtSale: 16 }] }];
  [NOV, { ...NOV, brand: "TRW" }, { ...NOV, salesman: "Karim" }, { ...NOV, method: "cash" }].forEach((f) => {
    const a = buildSalesAnalytics({ salesInvoices: bills, salesReturns: rets, products: prods }, f);
    const billsCost = a.invoices.reduce((t, r) => t + r.cost, 0);
    assert.equal(a.kpi.salesCost.toFixed(2), billsCost.toFixed(2), JSON.stringify(f));
    assert.equal(a.kpi.cost.toFixed(2), (billsCost - a.kpi.returnsCost).toFixed(2), JSON.stringify(f));
    assert.equal(a.kpi.margin.toFixed(2), (a.kpi.netSales - a.kpi.cost).toFixed(2), JSON.stringify(f));
  });
});

test("employee rows: bills, VAT, discount, paid, due, returns on their bills, net sales; rows add up to the KPIs", () => {
  const r3 = { id: "r3", shopId: S, status: "confirmed", returnDate: "2026-11-21", invoiceId: "a", partyName: "Al Noor", total: 21, totalVat: 1, items: [{ productId: "p2", code: "B-200", name: "Brake Pad", brand: "TRW", amount: 21, vatAmt: 1 }] };
  const a = buildSalesAnalytics({ ...data, salesReturns: [...salesReturns, r3] }, NOV);
  const rafiq = a.bySalesman.find((s) => s.key === "Rafiq");
  // SI-1: 105 with 5 VAT, 10 discount, paid; r3 (21 with 1 VAT) is against SI-1
  assert.deepEqual([rafiq.count, rafiq.amount, rafiq.vat, rafiq.net, rafiq.discount, rafiq.paid, rafiq.balance, rafiq.returns, rafiq.returnsVat, rafiq.returnsCount, rafiq.netSales, rafiq.avgBill],
    [1, 105, 5, 100, 10, 105, 0, 21, 1, 1, 80, 105]);
  const karim = a.bySalesman.find((s) => s.key === "Karim");
  assert.deepEqual([karim.count, karim.amount, karim.balance, karim.paid, karim.netSales], [1, 283.5, 183.5, 100, 270]);
  const sum = (k) => Math.round(a.bySalesman.reduce((t, r) => t + r[k], 0) * 100) / 100;
  assert.deepEqual([sum("count"), sum("amount"), sum("vat"), sum("returns"), sum("netSales")], [a.kpi.count, a.kpi.gross, a.kpi.vat, a.kpi.returnsTotal, a.kpi.netSales]);
  // under a product filter the bill money (discount, paid, due) is not shown
  const trw = buildSalesAnalytics({ ...data, salesReturns: [...salesReturns, r3] }, { ...NOV, brand: "TRW" }).bySalesman.find((s) => s.key === "Rafiq");
  assert.deepEqual([trw.discount, trw.paid, trw.balance, trw.amount, trw.returns], [null, null, null, 42, 21]);
});

test("paid is real money: return credit and FX write-off set against a bill are not cash; amount - credit - paid = due", () => {
  const bills = [
    // Rahim: 45 on credit, then 9 came back and was taken off the bill (amountPaid 9 is that credit, not cash)
    { id: "r1", shopId: S, status: "partial", invoiceNo: "SI-2", invoiceDate: "2026-11-11", salesmanName: "Rahim", customerName: "C", paymentMethod: "credit", grandTotal: 45, totalVat: 0, amountPaid: 9, balanceDue: 36, items: [{ productId: "p1", qty: 5, lineTotal: 45, vatAmt: 0 }] },
    { id: "o1", shopId: S, status: "paid", invoiceNo: "SI-1", invoiceDate: "2026-11-11", salesmanName: "Owner", customerName: "W", paymentMethod: "cash", grandTotal: 30, totalVat: 0, amountPaid: 30, balanceDue: 0, items: [{ productId: "p1", qty: 3, lineTotal: 30, vatAmt: 0 }] },
  ];
  const rets = [{ id: "sr1", shopId: S, status: "confirmed", returnDate: "2026-11-11", invoiceId: "r1", partyName: "C", total: 9, totalVat: 0, appliedToInvoice: 9, items: [{ productId: "p1", qty: 1, amount: 9, vatAmt: 0 }] }];
  const a = buildSalesAnalytics({ salesInvoices: bills, salesReturns: rets, products }, NOV);
  const row = (k) => a.bySalesman.find((r) => r.key === k);
  assert.deepEqual([row("Rahim").paid, row("Rahim").credit, row("Rahim").balance, row("Rahim").netSales], [0, 9, 36, 36]);
  assert.deepEqual([row("Owner").paid, row("Owner").credit, row("Owner").balance], [30, 0, 0]);
  assert.deepEqual([a.kpi.paid, a.kpi.credit, a.kpi.balance, a.kpi.netSales], [30, 9, 36, 66]);
  const si2 = a.invoices.find((i) => i.no === "SI-2");
  assert.deepEqual([si2.paid, si2.credit, si2.balance], [0, 9, 36]);
  a.bySalesman.filter((r) => r.count).forEach((r) => assert.equal(r2(r.amount - r.credit - r.paid), r.balance, r.key));
});

test("billMoney: credit from another bill's return (advance), FX write-off, never more than paid", () => {
  const inv = { id: "b", amountPaid: 50, balanceDue: 10, fxSettledAed: 2 };
  const advance = [{ id: "x", invoiceId: "other", appliedAllocations: [{ invoiceId: "b", amount: 15 }, { invoiceId: "c", amount: 5 }] }];
  assert.deepEqual(billMoney(inv, advance), { paid: 33, credit: 17, balance: 10 });
  assert.deepEqual(billMoney({ id: "b", amountPaid: 4, balanceDue: 0 }, [{ invoiceId: "b", appliedToInvoice: 9 }]), { paid: 0, credit: 4, balance: 0 });
  assert.deepEqual(billMoney({ id: "b", amountPaid: 20, balanceDue: 5 }, []), { paid: 20, credit: 0, balance: 5 });
});

test("item register: every line with its share of the bill, adding up to the bills under any filter", () => {
  const sum = (list, k) => Math.round(list.reduce((t, l) => t + l[k], 0) * 100) / 100;
  const a = buildSalesAnalytics(data, NOV);
  assert.deepEqual(a.lines.map((l) => [l.no, l.code, l.qty, l.unit, l.baseQty, l.net, l.vat, l.total]), [
    ["SI-2", "F-100", 1, "Box", 10, 270, 13.5, 283.5],
    ["SI-1", "F-100", 2, "Pcs", 2, 60, 3, 63],
    ["SI-1", "B-200", 1, "Pcs", 1, 40, 2, 42],
  ]);
  assert.deepEqual([sum(a.lines, "net"), sum(a.lines, "vat"), sum(a.lines, "total")], [a.kpi.net, a.kpi.vat, a.kpi.gross]);
  const f = buildSalesAnalytics(data, { ...NOV, item: "brake" });
  assert.deepEqual([f.lines.length, sum(f.lines, "total"), f.kpi.gross], [1, 42, 42]);
  // a 0% line carries no VAT; the rounding goes to the bill's last line
  const odd = { ...data, salesInvoices: [{ id: "z", shopId: S, status: "paid", invoiceNo: "SI-9", invoiceDate: "2026-11-09", grandTotal: 100.01, totalVat: 0.01,
    items: [it("p1", 1, 33.34, 0.01), it("p2", 1, 33.33, 0), it("p2", 1, 33.33, 0)] }], salesReturns: [] };
  const o = buildSalesAnalytics(odd, NOV);
  assert.deepEqual(o.lines.map((l) => [l.net, l.vat]).sort(), [[33.33, 0.01], [33.33, 0], [33.34, 0]].sort());
  assert.deepEqual([sum(o.lines, "net"), sum(o.lines, "vat")], [100, 0.01]);
});

test("product group: from the product master, its own rows in the group view and a line filter", () => {
  const grouped = products.map((p) => (p.id === "p1" ? { ...p, productGroup: "Engine" } : p));
  const a = buildSalesAnalytics({ ...data, products: grouped }, NOV);
  assert.deepEqual(a.options.groups, ["Engine"]);
  // SI-1 filter 60 + SI-2 270 under Engine; the pad has no group
  assert.deepEqual(a.byGroup.map((g) => [g.key, g.qty, g.net]), [["Engine", 12, 330], ["-", 1, 40]]);
  assert.deepEqual(a.lines.map((l) => l.group), ["Engine", "Engine", ""]);
  const f = buildSalesAnalytics({ ...data, products: grouped }, { ...NOV, productGroup: "Engine" });
  assert.equal(f.lineFilter, true);
  assert.deepEqual([f.kpi.net, f.kpi.count, f.lines.length], [330, 2, 2]);
  // the filter return line is in the group
  assert.equal(f.kpi.returnsTotal, 31.5);
  assert.equal(buildSalesAnalytics({ ...data, products: grouped }, { ...NOV, productGroup: "Body" }).kpi.count, 0);
});

test("location wise: the bill's godown (main when it has none), returns under their bill's, a bill-level filter", () => {
  const godown = { ...data, salesInvoices: salesInvoices.map((i) => (i.id === "b" ? { ...i, locationId: "g1", locationName: "Godown 1" } : i)),
    salesReturns: [...salesReturns, { id: "r3", shopId: S, status: "confirmed", returnDate: "2026-11-21", invoiceId: "b", partyName: "Star Garage", total: 21, totalVat: 1,
      items: [{ productId: "p1", code: "F-100", name: "Oil Filter", amount: 21, vatAmt: 1 }] }] };
  const a = buildSalesAnalytics(godown, NOV);
  assert.deepEqual(a.options.locations, ["g1", "main"]);
  // g1: SI-2 270 less the 20 returned on it; main: SI-1 100 less the 30 of a return without a bill
  assert.deepEqual(a.byLocation.map((l) => [l.key, l.savedName, l.count, l.qty, l.net, l.returns, l.returnsVat, l.netSales]),
    [["g1", "Godown 1", 1, 10, 270, 21, 1, 250], ["main", "", 1, 3, 100, 31.5, 1.5, 70]]);
  assert.equal(a.byLocation.reduce((t, l) => t + l.netSales, 0), a.kpi.netSales);
  assert.deepEqual(a.byLocationProduct.map((r) => [r.locationId, r.code, r.qty, r.net]), [["g1", "F-100", 10, 270], ["main", "F-100", 2, 60], ["main", "B-200", 1, 40]]);
  const f = buildSalesAnalytics(godown, { ...NOV, location: "g1" });
  assert.deepEqual([f.kpi.count, f.kpi.net, f.kpi.returnsTotal, f.kpi.netSales], [1, 270, 21, 250]);
  assert.deepEqual(buildSalesAnalytics(godown, { ...NOV, location: "main" }).invoices.map((i) => i.no), ["SI-1"]);
});

test("area performance: the customer master's area, returns under their bill's customer, an area filter", () => {
  const customers = [{ id: "c1", customerName: "Al Noor", area: "Deira", city: "Dubai" }, { id: "c2", customerName: "Star Garage", city: "Sharjah" }];
  const a = buildSalesAnalytics({ ...data, customers }, NOV);
  assert.deepEqual(a.options.areas, [{ key: "deira", name: "Deira" }, { key: "sharjah", name: "Sharjah" }]);
  // the return has no bill and no customer id: it falls under no area
  assert.deepEqual(a.byArea.map((r) => [r.key, r.name, r.customers, r.count, r.net, r.returns, r.netSales]),
    [["sharjah", "Sharjah", 1, 1, 270, 0, 270], ["deira", "Deira", 1, 1, 100, 0, 100], ["-", "", 0, 0, 0, 31.5, -30]]);
  assert.equal(a.byArea.reduce((t, r) => t + r.netSales, 0), a.kpi.netSales);
  const f = buildSalesAnalytics({ ...data, customers }, { ...NOV, area: "deira" });
  assert.deepEqual([f.kpi.count, f.kpi.net, f.kpi.returnsTotal], [1, 100, 0]);
});
