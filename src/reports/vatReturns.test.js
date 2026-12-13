import test from "node:test";
import assert from "node:assert/strict";
import { vatReturnViews } from "./vatReturns.js";
import { computeVat } from "./taxDomain.js";
import { buildVat201 } from "./vat201.js";

const S = "s1";
const customers = [{ id: "c1", customerName: "Alpha", emirate: "Dubai" }, { id: "c2", customerName: "Beta", emirate: "Sharjah" }];
const vendors = [{ id: "v1", vendorName: "Gulf", trnNumber: "100000000000011" }, { id: "v2", vendorName: "Cash Supplier" }];
const line = (qty, price, vat) => ({ productId: "p1", name: "Filter", qty, unitPrice: price, vatAmt: vat, lineTotal: qty * price + vat });
const sale = (id, cust, net, vat) => ({ id, shopId: S, status: "paid", invoiceType: "tax", invoiceNo: id, invoiceDate: "2026-12-02", customerId: cust, customerName: cust ? customers.find((c) => c.id === cust).customerName : "",
  items: [line(1, net, vat)], totalVat: vat, grandTotal: net + vat });
const bill = (id, vend, net, tax) => ({ id, shopId: S, status: "paid", invoiceNo: id, invoiceDate: "2026-12-01", vendorId: vend, vendorName: vendors.find((v) => v.id === vend).vendorName,
  items: [{ productId: "p1", qty: 1, unitCost: net, taxAmt: tax, lineTotal: net + tax }], totalTax: tax, grandTotal: net + tax });
const ret = (id, invoiceId, party, partyId, total, vat, date = "2026-12-05") => ({ id, shopId: S, status: "confirmed", returnNo: id, returnDate: date, invoiceId, invoiceNo: invoiceId, partyId, partyName: party,
  items: [{ productId: "p1", qty: 1, amount: total, vatAmt: vat }], total, totalVat: vat });

const data = {
  salesInvoices: [sale("SI-1", "c1", 100, 5), sale("SI-2", "c2", 40, 2), sale("SI-3", null, 30, 0)],
  purchaseInvoices: [bill("PI-1", "v1", 200, 10), bill("PI-2", "v2", 50, 2.5)],
  extras: {
    salesReturns: [ret("SR-1", "SI-1", "Alpha", "c1", 21, 1), ret("SR-2", "SI-3", "", null, 10, 0), ret("SR-X", "SI-2", "Beta", "c2", 5, 0.25, "2026-11-30")],
    purchaseReturns: [ret("PR-1", "PI-1", "Gulf", "v1", 42, 2), ret("PR-2", "PI-2", "Cash Supplier", "v2", 10.5, 0.5)],
  },
};
const DEC = { shopId: S, from: "2026-12-01", to: "2026-12-31", customers, vendors, defaultRegion: "Dubai" };

test("sales returns: positive amounts, the VAT201 box each comes off, and bills less returns = output VAT", () => {
  const vat = computeVat(data, DEC);
  const ret201 = buildVat201(vat, { customers, shopEmirate: "Dubai", noVatBox: "4" });
  const v = vatReturnViews(vat, { ret: ret201, noVatBox: "4" });
  // SR-X is dated outside the period
  assert.deepEqual(v.sales.rows.map((r) => [r.no, r.ref, r.taxable, r.vat, r.total, r.box, r.emirate]), [["SR-1", "SI-1", 20, 1, 21, "1b", "Dubai"], ["SR-2", "SI-3", 10, 0, 10, "4", ""]]);
  assert.deepEqual(v.sales.totals, { taxable: 30, vat: 1, total: 31, count: 2 });
  assert.deepEqual([v.check.salesBillsVat, v.check.salesReturnsVat, v.check.outputVat, v.check.salesOk], [7, 1, 6, true]);
  // the box really is net of the return: Dubai 100 - 20, VAT 5 - 1; box 4: 30 - 10
  const box = (id) => ret201.boxes.find((b) => b.id === id);
  assert.deepEqual([box("1b").amount, box("1b").vat, box("4").amount], [80, 4, 20]);
});

test("purchase returns: off box 9; a return to a supplier without TRN is listed apart; bills less returns = recoverable VAT", () => {
  const vat = computeVat(data, DEC);
  const ret201 = buildVat201(vat, { customers, shopEmirate: "Dubai" });
  const v = vatReturnViews(vat, { ret: ret201 });
  assert.deepEqual(v.purchase.rows.map((r) => [r.no, r.ref, r.taxable, r.vat, r.box, r.std]), [["PR-1", "PI-1", 40, 2, "9", true]]);
  assert.deepEqual(v.purchase.noTrn.rows.map((r) => [r.no, r.vat]), [["PR-2", 0.5]]);
  assert.deepEqual([v.check.purchBillsVat, v.check.purchReturnsVat, v.check.inputVat, v.check.purchOk], [10, 2, 8, true]);
  assert.equal(ret201.boxes.find((b) => b.id === "9").vat, 8);
  // without a VAT201 (outside the UAE) the boxes are blank, the check still holds
  const plain = vatReturnViews(vat);
  assert.deepEqual([plain.sales.rows[0].box, plain.purchase.rows[0].box, plain.check.salesOk, plain.check.purchOk], ["", "", true, true]);
  assert.equal(vatReturnViews(null).check, null);
});
