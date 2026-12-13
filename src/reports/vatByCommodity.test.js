import test from "node:test";
import assert from "node:assert/strict";
import { commodityVat201Check, EXPENSE_KEY, NO_CODE_KEY, share, vatByCategory, vatByCommodity } from "./vatByCommodity.js";
import { computeVat } from "./taxDomain.js";
import { buildVat201 } from "./vat201.js";

const S = "s1";
const products = [
  { id: "p1", code: "F-1", name: "Oil Filter", commodityCode: "8421.23" },
  { id: "p2", code: "P-2", name: "Brake Pad", commodityCode: "8708.30" },
  { id: "p3", code: "B-3", name: "Bulb", commodityCode: "" },
];
const customers = [{ id: "c1", customerName: "Alpha", emirate: "Dubai", trnNumber: "100000000000003" }, { id: "c2", customerName: "Beta", emirate: "Sharjah" }];
const vendors = [{ id: "v1", vendorName: "Gulf", trnNumber: "100000000000011" }, { id: "v2", vendorName: "Cash Supplier" }];

// a sales line as the form saves it (5% unless said)
const sl = (productId, qty, price, vatPerc = 5) => { const net = qty * price; const vat = Math.round(net * vatPerc) / 100; return { productId, name: products.find((p) => p.id === productId).name, qty, unitPrice: price, vatPerc, vatAmt: vat, lineTotal: net + vat }; };
const pl = (productId, qty, cost, taxPerc = 5) => { const net = qty * cost; const tax = Math.round(net * taxPerc) / 100; return { productId, name: products.find((p) => p.id === productId).name, qty, unitCost: cost, taxPerc, taxAmt: tax, lineTotal: net + tax }; };

const data = {
  salesInvoices: [
    // a bill discount of 10 on 100 net: VAT shrinks in proportion (4.75 on 95), saved totals are the bill's
    { id: "SI-1", shopId: S, status: "paid", invoiceType: "tax", invoiceNo: "SI-1", invoiceDate: "2026-12-02", customerId: "c1", customerName: "Alpha", items: [sl("p1", 6, 10), sl("p2", 2, 20)], totalVat: 4.5, grandTotal: 94.5 },
    // a 0% line inside a VAT bill: it takes none of the bill's VAT
    { id: "SI-2", shopId: S, status: "paid", invoiceType: "tax", invoiceNo: "SI-2", invoiceDate: "2026-12-03", customerId: "c2", customerName: "Beta", items: [sl("p2", 1, 50), sl("p3", 3, 5, 0)], totalVat: 2.5, grandTotal: 67.5 },
    // cash sale (shop's Emirate), no VAT at all: box 4
    { id: "SI-3", shopId: S, status: "paid", invoiceType: "regular", invoiceNo: "SI-3", invoiceDate: "2026-12-04", customerName: "", items: [sl("p3", 2, 7, 0)], totalVat: 0, grandTotal: 14 },
    // left out: draft and another shop
    { id: "SI-D", shopId: S, status: "draft", invoiceNo: "SI-D", invoiceDate: "2026-12-04", items: [sl("p1", 1, 99)], totalVat: 4.95, grandTotal: 103.95 },
  ],
  purchaseInvoices: [
    { id: "PI-1", shopId: S, status: "paid", invoiceNo: "PI-1", invoiceDate: "2026-12-01", vendorId: "v1", vendorName: "Gulf", items: [pl("p1", 20, 4), pl("p2", 10, 9)], totalTax: 8.5, grandTotal: 178.5 },
    // supplier without a TRN: VAT not recoverable, kept out of box 9
    { id: "PI-2", shopId: S, status: "paid", invoiceNo: "PI-2", invoiceDate: "2026-12-02", vendorId: "v2", vendorName: "Cash Supplier", items: [pl("p3", 10, 2)], totalTax: 1, grandTotal: 21 },
  ],
  extras: {
    salesReturns: [{ id: "SR-1", shopId: S, status: "confirmed", returnNo: "SR-1", returnDate: "2026-12-05", invoiceId: "SI-1", partyId: "c1", partyName: "Alpha",
      items: [{ productId: "p1", name: "Oil Filter", qty: 1, amount: 10.5, vatAmt: 0.5 }], total: 10.5, totalVat: 0.5 }],
    purchaseReturns: [{ id: "PR-1", shopId: S, status: "confirmed", returnNo: "PR-1", returnDate: "2026-12-06", invoiceId: "PI-1", partyId: "v1", partyName: "Gulf",
      items: [{ productId: "p2", name: "Brake Pad", qty: 1, amount: 9.45, vatAmt: 0.45 }], total: 9.45, totalVat: 0.45 }],
  },
  expenses: [{ id: "EX-1", shopId: S, status: "paid", expenseNo: "EX-1", expenseDate: "2026-12-03", paidTo: "Landlord", amount: 1050, vatAmount: 50, supplierTrn: "100000000000029" }],
};
const DEC = { shopId: S, from: "2026-12-01", to: "2026-12-31", customers, vendors, defaultRegion: "Dubai" };

test("each code gets its lines' share; returns come off their code; expenses sit on their own row", () => {
  const vat = computeVat(data, DEC);
  const split = vatByCommodity(vat, data, { shopId: S, products });
  const row = (key) => split.rows.find((r) => r.key === key);
  // SI-1: 90 taxable shared 60:40 -> 54 / 36; VAT 4.5 shared by line VAT 3:2 -> 2.7 / 1.8; SR-1 takes 10 / 0.5 off the filter
  assert.deepEqual([row("8421.23").salesStd, row("8421.23").outputVat], [44, 2.2]);
  // brake pad: 36 (SI-1) + 50 (SI-2), VAT 1.8 + 2.5 (the 0% bulb line in SI-2 takes none)
  assert.deepEqual([row("8708.30").salesStd, row("8708.30").outputVat], [86, 4.3]);
  // the bulb has no code: 15 standard-rated (in a VAT bill) and 14 without VAT (SI-3); purchases from the no-TRN supplier
  assert.deepEqual([row(NO_CODE_KEY).salesStd, row(NO_CODE_KEY).salesNoVat, row(NO_CODE_KEY).outputVat, row(NO_CODE_KEY).purchNoTrn, row(NO_CODE_KEY).noTrnVat], [15, 14, 0, 20, 1]);
  // PI-1 170 taxable 80:90, VAT 4:4.5; PR-1 takes 9 / 0.45 off the pad
  assert.deepEqual([row("8421.23").purchStd, row("8421.23").inputVat, row("8708.30").purchStd, row("8708.30").inputVat], [80, 4, 81, 4.05]);
  assert.deepEqual([row(EXPENSE_KEY).purchStd, row(EXPENSE_KEY).inputVat], [1000, 50]);
  assert.deepEqual(row("8421.23").names, ["Oil Filter"]);
  assert.equal(split.rows[split.rows.length - 1].key, EXPENSE_KEY);
});

test("the commodity totals reconcile with every VAT201 box they feed, hand entries included", () => {
  const vat = computeVat(data, DEC);
  const split = vatByCommodity(vat, data, { shopId: S, products });
  // an import entered by hand (box 6) has no goods lines: it is in box 8 but not in the commodity split
  const entries = [{ id: "m1", box: "6", date: "2026-12-07", ref: "BOE-1", amount: 500, vat: 25 }];
  const ret = buildVat201(vat, { customers, shopEmirate: "Dubai", noVatBox: "4", entries });
  const check = commodityVat201Check(split, ret, "4");
  assert.equal(check.length, 6);
  check.forEach((c) => assert.equal(c.ok, true, `${c.label}: ${c.commodity} vs ${c.box}`));
  // and the numbers themselves
  const box = (id) => ret.boxes.find((b) => b.id === id);
  assert.deepEqual([split.totals.salesStd, split.totals.outputVat, split.totals.salesNoVat], [145, 6.5, 14]);
  assert.equal(r2(box("8").vat), 31.5);
  assert.deepEqual([split.totals.purchStd, split.totals.inputVat, box("9").amount, box("9").vat], [1161, 58.05, 1161, 58.05]);
  assert.equal(split.totals.outputVat, vat.outputVat);
  assert.equal(split.totals.inputVat, vat.inputVat);
  // a shop that files no-VAT sales as exempt: box 5 instead of 4
  const ret5 = buildVat201(vat, { customers, shopEmirate: "Dubai", noVatBox: "5", entries });
  assert.ok(commodityVat201Check(split, ret5, "5").every((c) => c.ok));
});

test("odd cents still add up exactly; no data, no rows", () => {
  const odd = { salesInvoices: [{ id: "SI-9", shopId: S, status: "paid", invoiceType: "tax", invoiceNo: "SI-9", invoiceDate: "2026-12-02", customerId: "c1", customerName: "Alpha",
    items: [sl("p1", 1, 3.33), sl("p2", 1, 3.33), sl("p1", 1, 3.34)], totalVat: 0.5, grandTotal: 10.5 }], purchaseInvoices: [], extras: {} };
  const vat = computeVat(odd, DEC);
  const split = vatByCommodity(vat, odd, { shopId: S, products });
  assert.equal(split.totals.salesStd, 10);
  assert.equal(split.totals.outputVat, 0.5);
  assert.ok(commodityVat201Check(split, buildVat201(vat, { customers, shopEmirate: "Dubai" })).every((c) => c.ok));
  assert.deepEqual(vatByCommodity(null, null).rows, []);
});

const r2 = (v) => Math.round(v * 100) / 100;

test("shares add up to the cent and round the closest way, also for returns", () => {
  assert.deepEqual(share(3, [3, 0.45]), [2.61, 0.39]);
  assert.deepEqual(share(-3, [3, 0.45]), [-2.61, -0.39]);
  assert.deepEqual(share(0.1, [1, 1, 1]), [0.04, 0.03, 0.03]);
  assert.deepEqual(share(1, [0, 0]), [0.5, 0.5]);
  assert.deepEqual(share(5, []), []);
});

test("G2: the same split by category reconciles with the VAT201 too", () => {
  const withCat = products.map((p) => ({ ...p, category: { p1: "Filters", p2: "Brakes" }[p.id] || "" }));
  const vat = computeVat(data, DEC);
  const split = vatByCategory(vat, data, { shopId: S, products: withCat });
  const row = (key) => split.rows.find((r) => r.key === key);
  assert.deepEqual([row("Filters").salesStd, row("Filters").outputVat, row("Filters").purchStd, row("Filters").inputVat], [44, 2.2, 80, 4]);
  assert.deepEqual([row("Brakes").salesStd, row("Brakes").outputVat, row("Brakes").purchStd, row("Brakes").inputVat], [86, 4.3, 81, 4.05]);
  assert.deepEqual([row(NO_CODE_KEY).salesStd, row(NO_CODE_KEY).salesNoVat, row(NO_CODE_KEY).noTrnVat], [15, 14, 1]);
  const ret = buildVat201(vat, { customers, shopEmirate: "Dubai", noVatBox: "4", entries: [{ id: "m1", box: "6", date: "2026-12-07", ref: "BOE-1", amount: 500, vat: 25 }] });
  commodityVat201Check(split, ret, "4").forEach((c) => assert.equal(c.ok, true, c.label));
  // the commodity and category splits are the same money, cut two ways
  const byCode = vatByCommodity(vat, data, { shopId: S, products: withCat });
  assert.deepEqual(split.totals, byCode.totals);
});
