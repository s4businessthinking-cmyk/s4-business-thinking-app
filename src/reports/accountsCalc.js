import { computeStockMap, addAdjustments, addWarrantyClaims } from "../inventory/stockFromInvoices";
import { adjustmentDay, warrantyStockDay } from "../inventory/stockMovements.js";
import { itemBaseQty } from "../inventory/unitConversion";
import { expenseCategoryLabel } from "../expenses/ExpensesTab.jsx";
import { journalPlByAccount, journalPlTotal, partyNamesOf } from "./journalPl.js";
import { averageCosts } from "./averageCost.js";
import { fifoPeriod, fifoRun } from "./stockValuation.js";
import { n, dayOf, inRange, filterLive, liveSalesOf, livePurchasesOf, liveReturnsOf, r2 } from "./reportFilters.js";
import { hasConvertCost } from "../returns/stockConvert.js";
import { isBranchTransferOut } from "../ledger/stockLedger.js";
import { isAdvanceRefund, sumApplied } from "../returns/returnApplied.js";
import { purchaseAdjustOutsideCost } from "../settings/optionRules.js";

export { r2 } from "./reportFilters.js";

/**
 * Stock gained or lost outside buying and selling, at the same average cost the stock value uses, so profit moves
 * with the closing stock on the balance sheet. Adjustments (damage, loss, count difference, exchange, convert) count on
 * their adjust date; a warranty unit replaced by the company counts on its replaced day (the day the balance sheet adds it).
 * Goods sent to a branch's own company file are a transfer, not a loss: left out (ledger/stockLedger.js).
 * -> { adjustLoss: value taken out less value put in, warrantyGain, adjustCount, warrantyCount }
 */
export function stockEffects(extras, { products = [], shopId, from, to, avg }) {
  const productById = new Map((products || []).filter((p) => p?.id).map((p) => [p.id, p]));
  const adjIn = (extras?.stockAdjustments || []).filter((a) => !isBranchTransferOut(a) && inRange(adjustmentDay(a), from, to));
  const wcIn = (extras?.warrantyClaims || []).filter((c) => inRange(warrantyStockDay(c), from, to));
  const adj = new Map(), wc = new Map();
  addAdjustments(adjIn.filter((a) => !hasConvertCost(a)), shopId, adj, productById);
  addWarrantyClaims(wcIn, shopId, wc, productById);
  const value = (m, costOf = (id) => avg.get(id) || 0) => { let t = 0; m.forEach((q, id) => { if (productById.has(id)) t += q * costOf(id); }); return t; };
  const convertValue = adjIn.filter(hasConvertCost).reduce((t, a) => {
    const moved = new Map();
    addAdjustments([a], shopId, moved, productById);
    // Taken out at the average (what the closing stock loses), put in at the saved cost (what averageCosts adds).
    const inCost = new Map(a.items.filter((it) => it.direction === "in").map((it) => [it.productId, Number(it.unitCost)]));
    return t + value(moved, (id) => (inCost.has(id) ? inCost.get(id) : avg.get(id) || 0));
  }, 0);
  const counted = (list, status) => list.filter((d) => d && !d.isDeleted && !d.deleted && d.status === status && (!shopId || !d.shopId || d.shopId === shopId)).length;
  return { adjustLoss: r2(-(value(adj) + convertValue)), warrantyGain: r2(value(wc)), adjustCount: counted(adjIn, "confirmed"), warrantyCount: counted(wcIn, "replaced") };
}

// natureOf: chart-of-accounts nature of custom accounts (ledger/accountNature.js), so journal P&L follows the shop's groups
// method: stock valuation, "average" (default) or "fifo" (stockValuation.js) - cost of goods sold, write-offs and stock value
// fifoShared: a FIFO run of the whole shop (group view): this data's own sales / returns take their cost from it
export function computeAccounts(data, { products = [], shopId, from, to, bn, natureOf = null, method = "average", fifoShared = null, customers = [], vendors = [], partyNames = null } = {}) {
  if (!data) return null;
  const liveSales = liveSalesOf(data.salesInvoices, shopId);
  const sales = liveSales.filter((inv) => inv.source !== "openingBalance");
  const livePurchases = livePurchasesOf(data.purchaseInvoices, shopId);
  const purchases = livePurchases.filter((inv) => inv.source !== "openingBalance");
  const receipts = filterLive(data.receipts, shopId, (r) => r.status !== "cancelled");
  const payments = filterLive(data.payments, shopId, (p) => p.status !== "cancelled");
  const productById = new Map(products.map((p) => [p.id, p]));
  const salesRet = liveReturnsOf(data.extras?.salesReturns, shopId);
  const purchRet = liveReturnsOf(data.extras?.purchaseReturns, shopId);
  const avg = averageCosts(products, purchases, to, purchRet, data.extras?.stockAdjustments, shopId);

  const salesIn = sales.filter((inv) => inRange(dayOf(inv.invoiceDate), from, to));
  const purchIn = purchases.filter((inv) => inRange(dayOf(inv.invoiceDate), from, to));

  const salesRetIn = salesRet.filter((r) => inRange(dayOf(r.returnDate), from, to));
  const purchRetIn = purchRet.filter((r) => inRange(dayOf(r.returnDate), from, to));
  const salesReturnTotal = salesRetIn.reduce((t, r) => t + n(r.total), 0);
  const salesReturnVat = salesRetIn.reduce((t, r) => t + n(r.totalVat), 0);
  const purchReturnTotal = purchRetIn.reduce((t, r) => t + n(r.total), 0);
  const purchReturnVat = purchRetIn.reduce((t, r) => t + n(r.totalVat), 0);

  const grossSales = salesIn.reduce((t, inv) => t + n(inv.grandTotal), 0);
  const vatOut = salesIn.reduce((t, inv) => t + n(inv.totalVat), 0) - salesReturnVat;
  const netSales = grossSales - salesReturnTotal - vatOut;
  let cogs = 0;
  let unpriced = 0;
  const fifo = method === "fifo" ? fifoShared || fifoRun(products, data, { shopId, upTo: to }) : null;
  const ownDocs = fifoShared ? new Set([...sales.map((inv) => inv.id), ...salesRet.map((r) => r.id)]) : null;
  const fifoPl = fifo ? fifoPeriod(ownDocs ? { ...fifo, issues: fifo.issues.filter((x) => (x.kind === "sale" || x.kind === "salesReturn" ? ownDocs.has(x.docId) : x.kind !== "shortfall")) } : fifo, { from, to }) : null;
  if (fifo) {
    cogs = fifoPl.cogs;
    unpriced = fifo.issues.filter((x) => x.kind === "sale" && inRange(x.date, from, to) && !(x.value > 0)).length;
  } else {
    salesIn.forEach((inv) => (inv.items || []).forEach((it) => {
      if (!it?.productId) return;
      const cost = avg.get(it.productId) || 0;
      if (!cost) unpriced += 1;
      cogs += itemBaseQty(it, productById.get(it.productId)) * cost;
    }));
    salesRetIn.forEach((r) => (r.items || []).forEach((it) => {
      if (!it?.productId) return;
      cogs -= itemBaseQty(it, productById.get(it.productId)) * (avg.get(it.productId) || 0);
    }));
  }
  const grossProfit = netSales - cogs;
  const effects = stockEffects(data.extras, { products, shopId, from, to, avg });
  const { adjustCount, warrantyCount } = effects;
  const adjustLoss = fifo ? r2(fifoPl.adjustLoss) : effects.adjustLoss;
  const warrantyGain = fifo ? r2(fifoPl.warrantyGain) : effects.warrantyGain;

  const grossPurch = purchIn.reduce((t, inv) => t + n(inv.grandTotal), 0);
  // Adjustment on purchase bills (freight, loading ... added, or an amount deducted) that is not in the lines' cost:
  // its own P&L line, as the ledger books it in purchases (optionRules.js purchaseAdjustOutsideCost). + = a cost.
  const purchAdjustBills = purchIn.filter((inv) => Math.abs(purchaseAdjustOutsideCost(inv)) >= 0.005);
  const purchaseAdjust = r2(purchAdjustBills.reduce((t, inv) => t + purchaseAdjustOutsideCost(inv), 0));
  const vatIn = purchIn.reduce((t, inv) => t + n(inv.totalTax), 0) - purchReturnVat;

  const allocSum = (vouchers, id) => vouchers.filter((v) => !v.isRefund).reduce((t, v) => t + (v.allocations || []).filter((a) => a.invoiceId === id).reduce((x, a) => x + n(a.amount), 0), 0);
  // fxSettledAed: closed by an exchange loss journal, not cash (reports/salesForex.js)
  // sumApplied: same as ledger — appliedAllocations (cross-bill) else source appliedToInvoice
  const cashOnSales = salesIn.reduce((t, inv) => t + Math.max(0, n(inv.amountPaid) - allocSum(receipts, inv.id) - sumApplied(salesRet, inv.id) - n(inv.fxSettledAed)), 0);
  // Refund vouchers are not customer receipts — refundsPaid/Received come from returns.
  // Cash in = net received (total less receipt discount); discount is a separate P&L expense (Discount Allowed).
  const receiptsPeriod = receipts.filter((r) => !r.isRefund && inRange(dayOf(r.receiptDate || r.createdAt), from, to));
  const receiptCashOf = (r) => (r.chequeAmount != null ? n(r.chequeAmount) : Math.max(0, n(r.totalAmount) - n(r.discountAmount)));
  const receiptsIn = receiptsPeriod.reduce((t, r) => t + receiptCashOf(r), 0);
  const customerDiscount = receiptsPeriod.reduce((t, r) => t + Math.max(0, n(r.totalAmount) - receiptCashOf(r)), 0);
  const cashOnPurch = purchIn.reduce((t, inv) => t + Math.max(0, n(inv.amountPaid) - allocSum(payments, inv.id) - sumApplied(purchRet, inv.id)), 0);
  // A refund kept as an advance (refundMode "advance") moved no money. One paid out later (refundPaidDate, set with its
  // voucher by returnsPost.js payReturnAdvance) counts on its voucher's date, or the payout date if that voucher is gone;
  // every other refund counts on the return date, as before.
  const paidLater = (r) => !!r.refundPaidDate && !isAdvanceRefund(r);
  const refundsOf = (retIn, allRet, vouchers, dateKey) => {
    const byId = new Map(vouchers.map((v) => [v.id, v]));
    const paidOutDay = (r) => dayOf(byId.get(r.refundVoucherId)?.[dateKey] || r.refundPaidDate);
    return retIn.filter((r) => !isAdvanceRefund(r) && !paidLater(r)).reduce((t, r) => t + n(r.refundAmount), 0)
      + allRet.filter((r) => paidLater(r) && inRange(paidOutDay(r), from, to)).reduce((t, r) => t + n(r.refundAmount), 0);
  };
  const refundsPaid = refundsOf(salesRetIn, salesRet, receipts, "receiptDate");
  const refundsReceived = refundsOf(purchRetIn, purchRet, payments, "paymentDate");
  const paymentsIn = payments.filter((p) => !p.isRefund && inRange(dayOf(p.paymentDate || p.createdAt), from, to));
  const paymentCashOf = (p) => (p.chequeAmount != null ? n(p.chequeAmount) : Math.max(0, n(p.totalAmount) - n(p.discountAmount)));
  const paymentsOut = paymentsIn.reduce((t, p) => t + paymentCashOf(p), 0);
  const vendorDiscount = paymentsIn.reduce((t, p) => t + Math.max(0, n(p.totalAmount) - paymentCashOf(p)), 0);

  const expensesIn = filterLive(data.expenses, shopId, (e) => e.status !== "cancelled" && inRange(dayOf(e.expenseDate), from, to));
  // VAT on an expense bill is claimed back in the VAT return, so only the amount without it is a cost.
  const expenseCost = (e) => n(e.amount) - Math.max(0, n(e.vatAmount));
  const journalVouchers = filterLive(data.accountVouchers || data.extras?.accountVouchers, shopId);
  const parties = partyNamesOf(customers.length ? customers : data.customers, vendors.length ? vendors : data.vendors, partyNames);
  const journalPl = journalPlByAccount(journalVouchers, shopId, from, to, natureOf, parties);
  const journalExpenseTotal = journalPlTotal(journalPl);

  const expenseTotal = r2(expensesIn.reduce((t, e) => t + expenseCost(e), 0) + journalExpenseTotal);
  // Bounced cheques and partner-pocket payments do not reduce shop cash.
  const expensePaid = expensesIn.filter((e) => !(e.method === "cheque" && e.chequeStatus === "bounced") && e.method !== "partner")
    .reduce((t, e) => t + n(e.amount), 0);
  const expenseMap = new Map();
  expensesIn.forEach((e) => { const k = expenseCategoryLabel(e, bn); expenseMap.set(k, (expenseMap.get(k) || 0) + expenseCost(e)); });
  journalPl.forEach((amt, ac) => { expenseMap.set(ac, r2((expenseMap.get(ac) || 0) + amt)); });
  const expenseByCat = [...expenseMap.entries()].sort((a, b) => b[1] - a[1]);

  const receivable = liveSales.reduce((t, inv) => t + Math.max(0, n(inv.balanceDue)), 0);
  const payable = livePurchases.reduce((t, inv) => t + Math.max(0, n(inv.balanceDue)), 0);
  const stock = computeStockMap(products, data.purchaseInvoices, data.salesInvoices, shopId, data.deliveryNotes, data.extras);
  let stockValue = 0;
  const unit = fifo ? fifo.unitCost : avg;
  stock.forEach((q, id) => { if (q > 0) stockValue += q * (unit.get(id) || 0); });

  return {
    count: salesIn.length, purchCount: purchIn.length, grossSales, vatOut, netSales, cogs, grossProfit,
    margin: netSales > 0 ? (grossProfit / netSales) * 100 : 0, unpriced,
    grossPurch, vatIn, netPurch: grossPurch - purchReturnTotal - vatIn, vatPayable: vatOut - vatIn,
    salesReturnTotal, salesReturnCount: salesRetIn.length, purchReturnTotal, purchReturnCount: purchRetIn.length,
    moneyIn: cashOnSales + receiptsIn + refundsReceived, cashOnSales, receiptsIn, refundsReceived,
    moneyOut: cashOnPurch + paymentsOut + expensePaid + refundsPaid, cashOnPurch, paymentsOut, refundsPaid, expensePaid,
    receivable, payable, stockValue,
    expenseTotal, expenseByCat, expenseCount: expensesIn.length, journalExpenseTotal, vendorDiscount, customerDiscount,
    stockAdjustLoss: adjustLoss, stockAdjustCount: adjustCount, warrantyStockGain: warrantyGain, warrantyStockCount: warrantyCount,
    purchaseAdjust, purchaseAdjustCount: purchAdjustBills.length,
    netProfit: grossProfit + vendorDiscount - customerDiscount - expenseTotal - adjustLoss + warrantyGain - purchaseAdjust,
  };
}
