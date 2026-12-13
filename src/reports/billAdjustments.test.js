import test from "node:test";
import assert from "node:assert/strict";
import { adjustmentReport, NO_REASON_KEY, purchaseBillAdjustments, salesBillAdjustments } from "./billAdjustments.js";
import { buildSalesAnalytics } from "./salesAnalytics.js";
import { buildPurchaseAnalytics } from "./purchaseAnalytics.js";

const S = "s1";
const r2 = (v) => Math.round((v + Number.EPSILON) * 100) / 100;
// the sales form's save rule (sales-invoice/salesInvoiceShared.js siCalcTotals, which node cannot load here):
// bill discount shrinks VAT in proportion; adjustment, round off, then loyalty redeem
const siCalcTotals = (items, _tax, x) => {
  const sub = items.reduce((t, it) => t + it.qty * it.unitPrice, 0), lineDisc = items.reduce((t, it) => t + it.discountAmt, 0);
  const lineVat = items.reduce((t, it) => t + it.vatAmt, 0), base = sub - lineDisc, billDisc = x.billDiscAmt || 0;
  const vat = r2(lineVat * (base > 0 ? (base - billDisc) / base : 1));
  const beforeRedeem = r2(r2(base) - r2(billDisc) + vat + r2(x.adjustment || 0) + r2(x.roundOff || 0));
  const loyaltyRedeem = x.loyaltyRedeem || 0;
  return { sub, disc: lineDisc + billDisc, billDisc, vat, adjustment: r2(x.adjustment || 0), roundOff: r2(x.roundOff || 0), loyaltyRedeem, grand: r2(beforeRedeem - loyaltyRedeem) };
};
// a sales bill saved the way the form saves it: totals from siCalcTotals
const saleBill = (id, date, salesman, lines, extra = {}) => {
  const items = lines.map(([productId, qty, unitPrice, discountFlat = 0, vatPerc = 5]) => {
    const disc = discountFlat, base = qty * unitPrice - disc, vat = (base * vatPerc) / 100;
    return { productId, qty, unitPrice, discountFlat, discountAmt: disc, vatPerc, vatAmt: vat, lineTotal: base + vat };
  });
  const t = siCalcTotals(items, true, extra);
  return { id, shopId: S, status: "paid", invoiceNo: id, invoiceDate: date, customerName: `C-${id}`, salesmanName: salesman, items,
    subtotal: t.sub, totalDiscount: t.disc, totalVat: t.vat, grandTotal: t.grand, billDiscount: t.billDisc, adjustment: t.adjustment, roundOff: t.roundOff,
    adjustmentReason: extra.adjustmentReason || "", loyaltyRedeemAmount: t.loyaltyRedeem, amountPaid: t.grand, balanceDue: 0 };
};
const products = [{ id: "p1", code: "F-1", name: "Filter" }, { id: "p2", code: "P-2", name: "Pad" }];

test("sales bill: the parts add up to the total the form saved", () => {
  const inv = saleBill("SI-1", "2026-12-01", "Rafiq", [["p1", 2, 50, 10], ["p2", 1, 100]], { billDiscAmt: 19, adjustment: -3.5, adjustmentReason: "Old customer", roundOff: 0.4, loyaltyRedeem: 5 });
  const x = salesBillAdjustments(inv);
  assert.deepEqual([x.subtotal, x.lineDisc, x.billDisc, x.discount, x.adjustment, x.reason, x.roundOff, x.redeem], [200, 10, 19, 29, -3.5, "Old customer", 0.4, 5]);
  assert.equal(Math.round((x.subtotal - x.discount + x.vat + x.adjustment + x.roundOff - x.redeem) * 100) / 100, x.total);
  // an older bill without billDiscount: the rest of the total discount
  assert.equal(salesBillAdjustments({ totalDiscount: 12, items: [{ discountAmt: 5 }] }).billDisc, 7);
  // a reason without an adjustment is not kept
  assert.equal(salesBillAdjustments({ adjustment: 0, adjustmentReason: "x" }).reason, "");
});

test("purchase bill: line discount and adjustment add up to the total", () => {
  // as purchase/purchaseShared.js piCalcTotals saves it: 10 x 4 less 10% = 36, VAT 5% = 1.80, adjustment +1.20 after VAT
  const items = [{ qty: 10, unitCost: 4, discountPerc: 10, taxPerc: 5 }];
  const t = { sub: 40, disc: 4, tax: 1.8, adjustment: 1.2, grand: 39 };
  const inv = { items: [{ ...items[0], discountAmt: t.disc, taxAmt: t.tax }], subtotal: t.sub, totalDiscount: t.disc, totalTax: t.tax, grandTotal: t.grand, adjustment: t.adjustment, adjustmentReason: "Freight" };
  const x = purchaseBillAdjustments(inv);
  assert.deepEqual([x.subtotal, x.lineDisc, x.billDisc, x.adjustment, x.reason, x.roundOff], [40, 4, 0, 1.2, "Freight", 0]);
  assert.equal(Math.round((x.subtotal - x.discount + x.vat + x.adjustment) * 100) / 100, x.total);
});

test("sales report from the hub: bills with something given, per salesman and per reason, filters apply", () => {
  const salesInvoices = [
    saleBill("SI-1", "2026-12-01", "Rafiq", [["p1", 2, 50, 10]], { billDiscAmt: 9, adjustment: -2, adjustmentReason: "Old customer" }),
    saleBill("SI-2", "2026-12-02", "Karim", [["p2", 1, 100]], { roundOff: -0.25 }),
    saleBill("SI-3", "2026-12-02", "Rafiq", [["p2", 1, 100]], {}),
    saleBill("SI-4", "2026-12-03", "Karim", [["p1", 1, 50]], { adjustment: 1.5 }),
  ];
  const a = buildSalesAnalytics({ salesInvoices, salesReturns: [], products }, { shopId: S, from: "2026-12-01", to: "2026-12-31", today: "2026-12-13" });
  const r = adjustmentReport(a.invoices, { kind: "sales" });
  assert.deepEqual(r.rows.map((x) => x.no), ["SI-4", "SI-2", "SI-1"]);
  assert.deepEqual([r.totals.bills, r.totals.adjusted, r.totals.lineDisc, r.totals.billDisc, r.totals.adjustment, r.totals.adjPlus, r.totals.adjMinus, r.totals.roundOff], [4, 3, 10, 9, -0.5, 1.5, 2, -0.25]);
  // the discounts of the period are the KPI's
  assert.equal(r.totals.discount, a.kpi.discount);
  assert.deepEqual(r.byPerson.map((p) => [p.key, p.bills, p.adjusted, p.discount, p.adjPlus, p.adjMinus, p.roundOff]), [["Rafiq", 2, 1, 19, 0, 2, 0], ["Karim", 2, 2, 0, 1.5, 0, -0.25]]);
  assert.deepEqual(r.byReason.map((x) => [x.key, x.count, x.adjustment]), [["Old customer", 1, -2], [NO_REASON_KEY, 1, 1.5]]);
  const karim = adjustmentReport(buildSalesAnalytics({ salesInvoices, salesReturns: [], products }, { shopId: S, from: "2026-12-01", to: "2026-12-31", today: "2026-12-13", salesman: "Karim" }).invoices);
  assert.deepEqual(karim.rows.map((x) => x.no), ["SI-4", "SI-2"]);
  assert.deepEqual(adjustmentReport([]).rows, []);
});

test("purchase report from the hub: per user, supplier bill no kept", () => {
  const bill = (id, user, adjustment, disc) => ({ id, shopId: S, status: "paid", invoiceNo: id, supplierInvoiceNo: `S-${id}`, invoiceDate: "2026-12-04", vendorName: "Gulf", createdByName: user,
    subtotal: 100, totalDiscount: disc, totalTax: 0, adjustment, grandTotal: 100 - disc + adjustment, items: [{ productId: "p1", qty: 10, unitCost: 10, discountAmt: disc, taxAmt: 0, lineTotal: 100 - disc }] });
  const a = buildPurchaseAnalytics({ purchaseInvoices: [bill("PI-1", "Owner", 0, 5), bill("PI-2", "Clerk", -1, 0), bill("PI-3", "Clerk", 0, 0)], purchaseReturns: [], products, vendors: [] },
    { shopId: S, from: "2026-12-01", to: "2026-12-31", today: "2026-12-13" });
  const r = adjustmentReport(a.invoices, { kind: "purchase" });
  assert.deepEqual(r.rows.map((x) => [x.no, x.supplierNo, x.by, x.discount, x.adjustment]), [["PI-2", "S-PI-2", "Clerk", 0, -1], ["PI-1", "S-PI-1", "Owner", 5, 0]]);
  assert.deepEqual(r.byPerson.map((p) => [p.key, p.bills, p.adjusted]), [["Owner", 1, 1], ["Clerk", 2, 1]]);
});
