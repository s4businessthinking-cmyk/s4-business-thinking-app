/**
 * Phase 5 — ERP transaction regression matrix.
 * Pure domain checks (ledger + stock + VAT + returns). No browser, no network.
 * Failures here mean accounting/stock invariants broke under document combinations.
 */
import assert from "node:assert/strict";
import test from "node:test";
import { buildGlobalLedger, balances } from "../ledger/globalLedger.js";
import { buildTrialBalance } from "../reports/trialBalance.js";
import { onHandAt, stockMovements } from "../reports/stockHub.js";
import { computeVat } from "../reports/taxDomain.js";
import { valueNoteTotals, validateValueNote, planPartyReturnSettlement } from "../returns/returnsDomain.js";

const SHOP = "matrix-shop-1";
const products = [
  { id: "p1", name: "Filter", unit: "Pcs", openingStock: 0 },
  { id: "p2", name: "Oil", unit: "Ltr", openingStock: 0 },
];
const vendors = [{ id: "v1", vendorName: "Gulf", trnNumber: "100000000000003" }];
const customers = [{ id: "c1", customerName: "Al Noor", trnNumber: "100000000000011" }];

const r2 = (v) => Math.round((Number(v) + Number.EPSILON) * 100) / 100;
const sumDrCr = (postings) => {
  const dr = postings.reduce((t, p) => t + p.dr, 0);
  const cr = postings.reduce((t, p) => t + p.cr, 0);
  return { dr: r2(dr), cr: r2(cr) };
};
const keyOf = (accounts, name) => [...accounts.values()].find((a) => a.name === name)?.key;
const stockOf = (rows) => onHandAt(products, stockMovements(products, rows, SHOP));

function pi({ id = "pi1", qty = 10, unitCost = 20, taxPerc = 5, paid = 0, status = "confirmed" } = {}) {
  const sub = qty * unitCost;
  const tax = r2(sub * (taxPerc / 100));
  const grand = r2(sub + tax);
  return {
    id, shopId: SHOP, status, invoiceNo: id.toUpperCase(), invoiceDate: "2026-11-01",
    vendorId: "v1", vendorName: "Gulf", vendorTrn: "100000000000003",
    grandTotal: grand, totalTax: tax, amountPaid: paid, paymentMethod: paid >= grand ? "cash" : "credit",
    items: [{ productId: "p1", name: "Filter", qty, unit: "Pcs", unitCost, discountPerc: 0, taxPerc, lineTotal: sub }],
  };
}

function si({ id = "si1", qty = 4, unitPrice = 50, vatPerc = 5, paid = null, status = "confirmed" } = {}) {
  const sub = qty * unitPrice;
  const vat = r2(sub * (vatPerc / 100));
  const grand = r2(sub + vat);
  const amountPaid = paid == null ? (status === "paid" ? grand : 0) : paid;
  return {
    id, shopId: SHOP, status, invoiceNo: id.toUpperCase(), invoiceDate: "2026-11-05",
    customerId: "c1", customerName: "Al Noor", customerTrn: "100000000000011",
    grandTotal: grand, totalVat: vat, amountPaid, paymentMethod: amountPaid >= grand ? "cash" : "credit",
    items: [{ productId: "p1", name: "Filter", qty, unit: "Pcs", unitPrice, discountPerc: 0, vatPerc, lineTotal: sub, vatAmt: vat }],
  };
}

test("matrix: PI then SI — books balance, stock net, trial balance zero", () => {
  const purchase = pi({ qty: 10, unitCost: 20, taxPerc: 5 });
  const sale = si({ qty: 4, unitPrice: 50, vatPerc: 5, status: "paid" });
  const data = { purchaseInvoices: [purchase], salesInvoices: [sale] };
  const ledger = buildGlobalLedger(data, { shopId: SHOP, vendors, customers });
  const { dr, cr } = sumDrCr(ledger.postings);
  assert.equal(dr, cr);
  assert.equal(buildTrialBalance(ledger, {}).difference, 0);

  const qty = stockOf(data);
  assert.equal(qty.get("p1"), 6);

  const bal = balances(ledger.postings);
  assert.equal(bal.get("v:v1"), -purchase.grandTotal);
  assert.equal(bal.get(keyOf(ledger.accounts, "Cash in Hand")), sale.grandTotal);
});

test("matrix: sales return restores stock and reduces customer due", () => {
  const sale = si({ qty: 5, unitPrice: 100, vatPerc: 5, status: "confirmed", paid: 0 });
  const ret = {
    id: "sr1", shopId: SHOP, status: "confirmed", returnNo: "SR-1", returnDate: "2026-11-08",
    invoiceId: sale.id, invoiceNo: sale.invoiceNo, partyId: "c1", partyName: "Al Noor",
    items: [{ productId: "p1", name: "Filter", qty: 2, unit: "Pcs", amount: 200, vatAmt: 10, lineIndex: 0 }],
    subtotal: 200, totalVat: 10, total: 210, appliedToInvoice: 210, refundAmount: 0,
  };
  const data = { salesInvoices: [sale], salesReturns: [ret] };
  const ledger = buildGlobalLedger(data, { shopId: SHOP, customers });
  assert.equal(sumDrCr(ledger.postings).dr, sumDrCr(ledger.postings).cr);
  assert.equal(balances(ledger.postings).get("c:c1"), r2(sale.grandTotal - 210));

  const productsWithOpen = [{ id: "p1", unit: "Pcs", openingStock: 5 }];
  const qty = onHandAt(productsWithOpen, stockMovements(productsWithOpen, data, SHOP));
  assert.equal(qty.get("p1"), 2, "sold 5 from opening 5, returned 2 -> on hand 2");
});

test("matrix: purchase return reduces stock and vendor payable", () => {
  const purchase = pi({ qty: 8, unitCost: 25, taxPerc: 5 });
  const ret = {
    id: "pr1", shopId: SHOP, status: "confirmed", returnNo: "PR-1", returnDate: "2026-11-06",
    invoiceId: purchase.id, invoiceNo: purchase.invoiceNo, partyId: "v1", partyName: "Gulf",
    items: [{ productId: "p1", name: "Filter", qty: 3, unit: "Pcs", amount: 75, vatAmt: 3.75, lineIndex: 0 }],
    subtotal: 75, totalVat: 3.75, total: 78.75, appliedToInvoice: 78.75, refundAmount: 0,
  };
  const data = { purchaseInvoices: [purchase], purchaseReturns: [ret] };
  const ledger = buildGlobalLedger(data, { shopId: SHOP, vendors });
  assert.equal(sumDrCr(ledger.postings).dr, sumDrCr(ledger.postings).cr);
  assert.equal(balances(ledger.postings).get("v:v1"), -r2(purchase.grandTotal - 78.75));
  assert.equal(stockOf(data).get("p1"), 5);
});

test("matrix: value note (credit note) adjusts money and VAT with no stock move", () => {
  const sale = si({ qty: 2, unitPrice: 100, vatPerc: 5, status: "confirmed", paid: 0 });
  const totals = valueNoteTotals({ amount: "20", vatPerc: 5 });
  assert.equal(validateValueNote(sale, totals.total, []), "");
  const note = {
    id: "vn1", shopId: SHOP, status: "confirmed", returnNo: "SR-VN1", returnDate: "2026-11-09",
    invoiceId: sale.id, invoiceNo: sale.invoiceNo, partyId: "c1", partyName: "Al Noor",
    noteType: "value", vatPerc: 5, items: [],
    subtotal: totals.subtotal, totalVat: totals.totalVat, total: totals.total,
    appliedToInvoice: totals.total, refundAmount: 0,
  };
  const data = { salesInvoices: [sale], salesReturns: [note] };
  const ledger = buildGlobalLedger(data, { shopId: SHOP, customers });
  assert.equal(buildTrialBalance(ledger, {}).difference, 0);
  assert.equal(balances(ledger.postings).get("c:c1"), r2(sale.grandTotal - totals.total));

  const productsWithOpen = [{ id: "p1", unit: "Pcs", openingStock: 10 }];
  const qty = onHandAt(productsWithOpen, stockMovements(productsWithOpen, data, SHOP));
  assert.equal(qty.get("p1"), 8, "value note must not restore stock (only the SI qty left the warehouse)");
});

test("matrix: stock adjustment out then in nets correctly; cancelled adjust ignored", () => {
  const purchase = pi({ qty: 10, unitCost: 10, taxPerc: 0 });
  const outAdj = {
    id: "sa1", shopId: SHOP, status: "confirmed", adjustDate: "2026-11-07",
    items: [{ productId: "p1", qty: 2, unit: "Pcs", direction: "out" }],
  };
  const inAdj = {
    id: "sa2", shopId: SHOP, status: "confirmed", adjustDate: "2026-11-08",
    items: [{ productId: "p1", qty: 1, unit: "Pcs", direction: "in" }],
  };
  const cancelled = {
    id: "sa3", shopId: SHOP, status: "cancelled", adjustDate: "2026-11-08",
    items: [{ productId: "p1", qty: 50, unit: "Pcs", direction: "out" }],
  };
  const data = {
    purchaseInvoices: [purchase],
    stockAdjustments: [outAdj, inAdj, cancelled],
  };
  assert.equal(stockOf(data).get("p1"), 9);
});

test("matrix: cancelled sale does not reduce stock or post AR", () => {
  const live = si({ id: "si-live", qty: 3, unitPrice: 40, vatPerc: 0, status: "confirmed", paid: 0 });
  const dead = si({ id: "si-dead", qty: 3, unitPrice: 40, vatPerc: 0, status: "cancelled", paid: 0 });
  const purchase = pi({ qty: 10, unitCost: 10, taxPerc: 0 });
  const data = { purchaseInvoices: [purchase], salesInvoices: [live, dead] };
  assert.equal(stockOf(data).get("p1"), 7);
  const ledger = buildGlobalLedger(data, { shopId: SHOP, vendors, customers });
  assert.equal(balances(ledger.postings).get("c:c1"), live.grandTotal);
  assert.equal(sumDrCr(ledger.postings).dr, sumDrCr(ledger.postings).cr);
});

test("matrix: VAT report output/input nets sales, purchases and returns in period", () => {
  const purchase = pi({ qty: 10, unitCost: 100, taxPerc: 5 });
  const sale = si({ qty: 2, unitPrice: 200, vatPerc: 5, status: "paid" });
  const salesRet = {
    id: "sr-vat", shopId: SHOP, status: "confirmed", returnNo: "SR-VAT", returnDate: "2026-11-10",
    invoiceId: sale.id, invoiceNo: sale.invoiceNo, partyId: "c1", partyName: "Al Noor",
    items: [{ productId: "p1", qty: 1, amount: 200, vatAmt: 10 }],
    subtotal: 200, totalVat: 10, total: 210, appliedToInvoice: 210, refundAmount: 0,
  };
  const vat = computeVat(
    {
      salesInvoices: [sale],
      purchaseInvoices: [purchase],
      extras: { salesReturns: [salesRet] },
    },
    { shopId: SHOP, from: "2026-11-01", to: "2026-11-30", customers, vendors }
  );
  assert.ok(vat);
  assert.equal(r2(vat.outputVat), r2(sale.totalVat - 10));
  assert.equal(r2(vat.inputVat), r2(purchase.totalTax));
  assert.equal(r2(vat.payable), r2(vat.outputVat - vat.inputVat));
});

test("matrix: return credit settlement allocates to oldest open bill first", () => {
  const source = {
    id: "paid1", vendorId: "v1", vendorName: "Gulf", status: "paid",
    grandTotal: 100, amountPaid: 100, invoiceDate: "2026-01-01",
  };
  const openOld = {
    id: "open1", vendorId: "v1", vendorName: "Gulf", status: "confirmed",
    grandTotal: 80, amountPaid: 0, invoiceDate: "2026-01-05",
  };
  const openNew = {
    id: "open2", vendorId: "v1", vendorName: "Gulf", status: "confirmed",
    grandTotal: 50, amountPaid: 0, invoiceDate: "2026-02-01",
  };
  const plan = planPartyReturnSettlement({
    sourceInvoice: source,
    returnTotal: 100,
    invoices: [source, openOld, openNew],
    partyIdKey: "vendorId",
    partyNameKey: "vendorName",
  });
  assert.equal(plan.appliedToInvoice, 100);
  assert.equal(plan.refundAmount, 0);
  assert.deepEqual(
    plan.appliedAllocations.map((a) => [a.invoiceId, a.amount]),
    [["open1", 80], ["open2", 20]]
  );
});

test("matrix: full commerce chain PI → SI → SR → SA keeps TB balanced and stock coherent", () => {
  const purchase = pi({ id: "pi-chain", qty: 20, unitCost: 15, taxPerc: 5 });
  const sale = si({ id: "si-chain", qty: 6, unitPrice: 40, vatPerc: 5, status: "partial", paid: 100 });
  const ret = {
    id: "sr-chain", shopId: SHOP, status: "confirmed", returnNo: "SR-CH", returnDate: "2026-11-12",
    invoiceId: sale.id, invoiceNo: sale.invoiceNo, partyId: "c1", partyName: "Al Noor",
    items: [{ productId: "p1", qty: 1, unit: "Pcs", amount: 40, vatAmt: 2, lineIndex: 0 }],
    subtotal: 40, totalVat: 2, total: 42, appliedToInvoice: 42, refundAmount: 0,
  };
  const adj = {
    id: "sa-chain", shopId: SHOP, status: "confirmed", adjustDate: "2026-11-13",
    items: [{ productId: "p1", qty: 1, unit: "Pcs", direction: "out" }],
  };
  const data = {
    purchaseInvoices: [purchase],
    salesInvoices: [sale],
    salesReturns: [ret],
    stockAdjustments: [adj],
  };
  const ledger = buildGlobalLedger(data, { shopId: SHOP, vendors, customers });
  assert.equal(buildTrialBalance(ledger, {}).difference, 0);
  assert.equal(sumDrCr(ledger.postings).dr, sumDrCr(ledger.postings).cr);
  // 20 purchased - 6 sold + 1 returned - 1 adjusted out = 14
  assert.equal(stockOf(data).get("p1"), 14);
});
