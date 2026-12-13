import test from "node:test";
import assert from "node:assert/strict";
import { consolidatedTrade, isInterCompanyPurchase } from "./consolidatedTrade.js";
import { buildSalesAnalytics } from "./salesAnalytics.js";

const HQ = "hq1", BR = "br1";
const files = [{ shopId: HQ, label: "ZZ Co (HQ)", kind: "hq" }, { shopId: BR, label: "ZZ Branch", kind: "branch" }];
const sale = (id, shopId, date, total, vat = 0) => ({ id, shopId, status: "paid", invoiceNo: id, invoiceDate: date, customerName: "A", grandTotal: total, totalVat: vat,
  items: [{ productId: "p1", qty: 1, lineTotal: total, vatAmt: vat }] });
const bill = (id, shopId, date, total, extra = {}) => ({ id, shopId, status: "paid", invoiceNo: id, invoiceDate: date, vendorName: "Gulf", grandTotal: total, totalTax: 0,
  items: [{ productId: "p1", qty: 1, lineTotal: total, taxAmt: 0 }], ...extra });
const data = {
  salesInvoices: [sale("SI-1", HQ, "2026-12-02", 105, 5), sale("SI-2", BR, "2026-12-03", 50), sale("SI-3", BR, "2026-11-30", 999), sale("SI-4", "other", "2026-12-03", 70)],
  salesReturns: [{ id: "SR-1", shopId: BR, status: "confirmed", returnDate: "2026-12-04", invoiceId: "SI-2", total: 10, totalVat: 0, items: [{ productId: "p1", amount: 10 }] }],
  purchaseInvoices: [
    bill("PI-1", HQ, "2026-12-01", 200),
    // HQ sent stock to the branch: the branch file books it as an inter-company purchase
    bill("PI-IC-1", BR, "2026-12-02", 60, { interCompanyIn: true, sourceType: "inter_company_in" }),
    bill("PI-2", BR, "2026-12-03", 30),
    bill("PI-T", BR, "2026-12-03", 999, { internalTransfer: true }),
  ],
  purchaseReturns: [{ id: "PR-1", shopId: BR, status: "confirmed", returnDate: "2026-12-05", invoiceId: "PI-IC-1", total: 6, totalVat: 0, items: [{ productId: "p1", amount: 6 }] }],
};
const DEC = { from: "2026-12-01", to: "2026-12-31", today: "2026-12-13", products: [{ id: "p1", code: "F-1", name: "Filter" }] };

test("sales: one row per company file, the group is their sum, each row equals the file's own analytics", () => {
  const c = consolidatedTrade(data, files, DEC);
  assert.deepEqual(c.sales.rows.map((r) => [r.label, r.bills, r.gross, r.vat, r.returns, r.netSales]), [["ZZ Co (HQ)", 1, 105, 5, 0, 100], ["ZZ Branch", 1, 50, 0, 10, 40]]);
  assert.deepEqual([c.sales.totals.bills, c.sales.totals.gross, c.sales.totals.netSales], [2, 155, 140]);
  assert.deepEqual(c.sales.rows.map((r) => r.share), [71.43, 28.57]);
  const own = buildSalesAnalytics({ salesInvoices: data.salesInvoices, salesReturns: data.salesReturns, products: DEC.products }, { shopId: BR, ...DEC });
  assert.equal(c.sales.rows[1].netSales, own.kpi.netSales);
});

test("purchase: the inter-company receipt is shown and left out of the group's outside purchases", () => {
  const c = consolidatedTrade(data, files, DEC);
  const br = c.purchase.rows[1];
  // branch: 60 inter-company + 30 outside, less the 6 sent back against the inter-company bill; the internal transfer bill is not a purchase
  assert.deepEqual([br.bills, br.gross, br.returns, br.netPurchases, br.icBills, br.interCompany, br.outside], [2, 90, 6, 84, 1, 54, 30]);
  assert.deepEqual([c.purchase.totals.netPurchases, c.purchase.totals.interCompany, c.purchase.totals.outside], [284, 54, 230]);
  assert.deepEqual(c.purchase.rows.map((r) => r.share), [86.96, 13.04]);
  assert.equal(isInterCompanyPurchase({ sourceType: "inter_company_in" }), true);
  assert.equal(isInterCompanyPurchase({ sourceType: "purchase" }), false);
});

test("no files, no rows", () => {
  const c = consolidatedTrade(data, [], DEC);
  assert.deepEqual([c.sales.rows, c.purchase.rows, c.sales.totals.netSales, c.purchase.totals.outside], [[], [], 0, 0]);
});
