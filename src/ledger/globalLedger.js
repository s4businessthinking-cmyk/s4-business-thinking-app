// Global ledger: double-entry postings worked out from every saved document (bills, vouchers, returns, expenses,
// journal / contra, partner money, bank entries). Nothing is written; each account's statement is read from these.
// Follows the same rules as the P&L (accountsCalc) and bank reconciliation (bankRec):
// - a bill's own payment is amountPaid less what receipts / payments and returns settled on it;
// - payment method cash -> "Cash in Hand", transfer / card / cheque -> "Bank", credit -> no money moves;
// - VAT goes to "VAT Output" (sales) / "VAT Input" (purchases, expenses); an expense's cost is its amount less VAT.
// Like the party ledger: every bill counts except cancelled / draft, and a bill or voucher without a party id goes to
// the customer / supplier of that name.

import { CASH_ACCOUNT, isMemoVoucher } from "../vouchers/accountVoucherDomain.js";
import { branchCashAccountName } from "../branch-transfer/branchCashAccounts.js";
import { dueToHqAccountName } from "../branch-transfer/interCompanyAccounts.js";
import { branchOfDoc, MAIN_BRANCH } from "../reports/groupView.js";
import { n, r2, dayOf, filterLive, isLiveInList, liveReturnsOf } from "../reports/reportFilters.js";
import { GOODS_IN_TRANSIT_ACCOUNT, STOCK_ADJUSTMENT_ACCOUNT, WARRANTY_STOCK_ACCOUNT, stockLedgerEntries } from "./stockLedger.js";
import { isMoneyAccountName } from "./moneyAccounts.js";
import { isAdvanceRefund, sumApplied } from "../returns/returnApplied.js";

export const GROUPS = [
  { id: "customer", bn: "কাস্টমার", en: "Customers" },
  { id: "vendor", bn: "সাপ্লায়ার", en: "Suppliers" },
  { id: "money", bn: "ক্যাশ ও ব্যাংক", en: "Cash & Bank" },
  { id: "income", bn: "আয়", en: "Income" },
  { id: "expense", bn: "খরচ ও ক্রয়", en: "Purchases & Expenses" },
  { id: "tax", bn: "ভ্যাট", en: "VAT" },
  { id: "equity", bn: "মূলধন ও পার্টনার", en: "Capital & Partners" },
  // asset / liability: only through a chart-of-accounts group (accountNature.js); they keep their side whatever the balance
  { id: "asset", bn: "সম্পদ", en: "Assets" },
  { id: "liability", bn: "দেনা ও ঋণ", en: "Liabilities & Loans" },
  { id: "other", bn: "অন্যান্য", en: "Other" },
];

const BANK = "Bank";
export const FIXED = {
  [CASH_ACCOUNT]: "money", [BANK]: "money", Sales: "income", "Discount Received": "income", "Purchase Return": "expense", "Bank Interest": "income",
  Purchase: "expense", "Sales Return": "income", "Discount Allowed": "expense", "Bank Charges": "expense",
  "VAT Output": "tax", "VAT Input": "tax", Capital: "equity", Drawings: "equity", "Opening Balance": "equity", "Profit Distribution": "equity",
  "Bounced Cheques (unpaid)": "other", "Bank Adjustment": "other",
  // fixed asset register (src/accounts/fixedAssets.js)
  Depreciation: "expense", "Gain on Asset Disposal": "income", "Loss on Asset Disposal": "expense",
  // foreign currency bills (src/reports/forex.js)
  "Exchange Gain": "income", "Exchange Loss": "expense",
  // stock written off / found and warranty replacements, moved out of / into Purchase (src/ledger/stockLedger.js)
  [STOCK_ADJUSTMENT_ACCOUNT]: "expense", [WARRANTY_STOCK_ACCOUNT]: "income",
  // goods sent to a branch's own company file until it receives them (src/ledger/stockLedger.js)
  [GOODS_IN_TRANSIT_ACCOUNT]: "asset",
  // interest on overdue customer / supplier bills (src/accounts/overdueInterest.js)
  "Interest Received": "income", "Interest Paid": "expense",
};
const lc = (v) => String(v || "").trim().toLowerCase();
const FIXED_BY_LC = new Map(Object.entries(FIXED).map(([name, group]) => [lc(name), { name, group }]));
/** Case-insensitive FIXED engine account: { name, group } or null. */
export const fixedOf = (name) => FIXED_BY_LC.get(lc(name)) || null;
const BANK_METHODS = new Set(["bank", "bank_transfer", "card", "cheque"]);
/** Group a named account gets in the ledger: fixed system, Cash/Bank (incl. bare UAE bank / card names), else other. */
export const ledgerGroupOf = (name) => fixedOf(name)?.group || (isMoneyAccountName(name) ? "money" : "other");
export { isMoneyAccountName };
const live = (d, shopId, list) => isLiveInList(d, shopId, list) && d.status !== "cancelled" && d.status !== "draft";
const liveSales = (list, shopId) => filterLive(list, shopId, (inv) => inv.status !== "cancelled" && inv.status !== "draft" && inv.docKind !== "quotation" && inv.invoiceType !== "delivery");
const livePurchases = (list, shopId) => filterLive(list, shopId, (inv) => inv.status !== "cancelled" && inv.status !== "draft" && !inv.internalTransfer && inv.sourceType !== "branch_transfer");
const sumAlloc = (vouchers, id) => vouchers.filter((v) => !v.isRefund).reduce((t, v) => t + (v.allocations || []).filter((a) => a.invoiceId === id).reduce((x, a) => x + n(a.amount), 0), 0);
export { sumApplied };

/**
 * data: { salesInvoices, purchaseInvoices, salesReturns, purchaseReturns, receipts, payments, expenses, accountVouchers,
 * partnerEntries, bankEntries, stockAdjustments, warrantyClaims }. products: the product master, needed to value stock adjustments
 * and warranty replacements (left out, they are not posted). natureOf(name): the chart-of-accounts nature of a custom
 * account (accountNature.js), used before the name rule; FIXED accounts never change. valuation: the stock valuation
 * method for those stock entries ("average" | "fifo", reports/stockValuation.js).
 * -> { accounts: Map(key -> { key, name, group, partyId? }), postings: [...] }
 * posting: { key, date, dr, cr, type, no, col, docId, narration, against } - one per account line of an entry.
 */
export function buildGlobalLedger(data, { shopId = "", customers = [], vendors = [], products = [], branches = [], branchCashSplit = false, defaultBankAccount = "", natureOf = null, valuation = "average", expenseLabel = (e) => e.categoryName || e.category || "Expense" } = {}) {
  const bankLedgerName = () => {
    const custom = String(defaultBankAccount || "").trim();
    return custom || BANK;
  };
  const accounts = new Map();
  const postings = [];
  const acc = (key, name, group, extra) => {
    if (!accounts.has(key)) accounts.set(key, { key, name, group, ...extra });
    return key;
  };
  const named = (name) => {
    const fix = fixedOf(name);
    // Canonical FIXED spelling (Opening Balance, not OPENING BALANCE) so group + label stay consistent.
    return acc(`a:${lc(name)}`, fix?.name || String(name || "").trim(), fix?.group || (natureOf && natureOf(name)) || ledgerGroupOf(name));
  };

  const custById = new Map(customers.filter((c) => c?.id).map((c) => [c.id, c]));
  const vendById = new Map(vendors.filter((v) => v?.id).map((v) => [v.id, v]));
  const custByName = new Map(customers.filter((c) => c?.id && !c.isDeleted && c.customerName).map((c) => [lc(c.customerName), c]));
  const vendByName = new Map(vendors.filter((v) => v?.id && !v.isDeleted && v.vendorName).map((v) => [lc(v.vendorName), v]));
  const customer = (pid, name) => { const id = pid || custByName.get(lc(name))?.id; return (id
    ? acc(`c:${id}`, custById.get(id)?.customerName || name || "Customer", "customer", { partyId: id })
    : acc(`cn:${lc(name) || "walk-in"}`, name || "Walk-in", "customer")); };
  const vendor = (pid, name) => { const id = pid || vendByName.get(lc(name))?.id; return (id
    ? acc(`v:${id}`, vendById.get(id)?.vendorName || name || "Supplier", "vendor", { partyId: id })
    : acc(`vn:${lc(name) || "-"}`, name || "Supplier", "vendor")); };
  const partner = (id, name) => acc(`p:${id || lc(name)}`, name || "Partner", "equity", { partnerId: id });
  const branchById = new Map((branches || []).filter((b) => b?.id).map((b) => [b.id, b]));
  const salesInvById = new Map((data.salesInvoices || []).filter((i) => i?.id).map((i) => [i.id, i]));
  const cashForMoneyDoc = (doc, method, invoiceForBranch = null) => {
    if (method === "credit") return null;
    if (BANK_METHODS.has(method)) {
      const bank = String(doc?.paymentBank || doc?.refBank || doc?.chequeBank || "").trim();
      return named(bank || bankLedgerName());
    }
    if (!branchCashSplit) return named(CASH_ACCOUNT);
    const inv = invoiceForBranch || doc;
    const br = branchOfDoc(inv);
    const meta = branchById.get(br);
    return named(branchCashAccountName(br, meta?.name || inv?.stockLocationName));
  };
  const cashForInvoice = (inv, method) => cashForMoneyDoc(inv, method, inv);
  const cashForReceipt = (r, method) => {
    if (method === "credit") return null;
    if (BANK_METHODS.has(method)) return cashForMoneyDoc(r, method);
    if (!branchCashSplit) return named(CASH_ACCOUNT);
    const invId = (r.allocations || [])[0]?.invoiceId;
    const inv = invId ? salesInvById.get(invId) : null;
    if (!inv) return named(CASH_ACCOUNT);
    return cashForInvoice(inv, method);
  };
  const money = (method, doc = null) => (method === "credit" ? null : cashForMoneyDoc(doc || {}, method));
  // a journal line's account: a customer / supplier by name goes to their own ledger
  const byName = (name) => {
    const k = lc(name);
    if (k === lc(CASH_ACCOUNT)) return named(CASH_ACCOUNT);
    const c = custByName.get(k);
    if (c) return customer(c.id, c.customerName);
    const v = vendByName.get(k);
    if (v) return vendor(v.id, v.vendorName);
    return named(String(name).trim());
  };

  // every customer and supplier has a ledger, even before the first bill
  customers.filter((c) => c?.id && !c.isDeleted).forEach((c) => customer(c.id, c.customerName));
  vendors.filter((v) => v?.id && !v.isDeleted).forEach((v) => vendor(v.id, v.vendorName));
  [CASH_ACCOUNT, BANK, "Sales", "Purchase", "VAT Output", "VAT Input"].forEach(named);
  if (branchCashSplit) {
    (branches || []).forEach((b) => {
      if (b?.id && branchOfDoc({ stockLocation: b.id }) !== MAIN_BRANCH) named(branchCashAccountName(b.id, b.name));
    });
  }

  // lines: [[accountKey, dr, cr]]; zero lines are dropped
  const entry = (doc, lines) => {
    const rows = lines.filter(([k, dr, cr]) => k && (r2(dr) > 0 || r2(cr) > 0)).map(([k, dr, cr]) => [k, r2(dr), r2(cr)]);
    rows.forEach(([key, dr, cr]) => {
      const other = rows.filter(([k2, d2, c2]) => k2 !== key && (dr > 0 ? c2 > 0 : d2 > 0)).map(([k2]) => accounts.get(k2)?.name).filter(Boolean);
      postings.push({ key, date: dayOf(doc.date), dr, cr, type: doc.type, no: doc.no || "", col: doc.col, docId: doc.id, narration: doc.narration || "", against: [...new Set(other)].join(", ") });
    });
  };

  const receipts = (data.receipts || []).filter((r) => live(r, shopId, data.receipts));
  const payments = (data.payments || []).filter((p) => live(p, shopId, data.payments));
  const liveReceiptIds = new Set(receipts.map((r) => r.id));
  const livePaymentIds = new Set(payments.map((p) => p.id));
  const salesRet = liveReturnsOf(data.salesReturns, shopId);
  const purchRet = liveReturnsOf(data.purchaseReturns, shopId);

  liveSales(data.salesInvoices, shopId).forEach((inv) => {
    const c = customer(inv.customerId, inv.customerName);
    const gt = n(inv.grandTotal), vat = n(inv.totalVat);
    const doc = { date: inv.invoiceDate, no: inv.invoiceNo, col: "salesInvoices", id: inv.id, narration: inv.note || "" };
    if (inv.source === "openingBalance") entry({ ...doc, type: "opening" }, [[c, gt, 0], [named("Opening Balance"), 0, gt]]);
    else entry({ ...doc, type: "sale" }, [[c, gt, 0], [named("Sales"), 0, gt - vat], [named("VAT Output"), 0, vat]]);
    // fxSettledAed: the part of the bill closed by an exchange loss journal (reports/salesForex.js) - not money
    const direct = n(inv.amountPaid) - sumAlloc(receipts, inv.id) - sumApplied(salesRet, inv.id) - n(inv.fxSettledAed);
    if (direct > 0.009 && inv.chequeStatus !== "bounced") entry({ ...doc, type: "saleReceipt" }, [[cashForInvoice(inv, inv.paymentMethod) || named(CASH_ACCOUNT), direct, 0], [c, 0, direct]]);
  });
  livePurchases(data.purchaseInvoices, shopId).forEach((inv) => {
    const v = vendor(inv.vendorId, inv.vendorName);
    const gt = n(inv.grandTotal), vat = n(inv.totalTax);
    const doc = { date: inv.invoiceDate, no: inv.invoiceNo, col: "purchaseInvoices", id: inv.id, narration: [inv.supplierInvoiceNo, inv.note].filter(Boolean).join(" · ") };
    if (inv.interCompanyIn === true) {
      const dueName = String(inv.interCompanyDueAccount || "").trim() || dueToHqAccountName();
      const due = named(dueName);
      if (inv.source === "openingBalance") entry({ ...doc, type: "opening" }, [[named("Opening Balance"), gt, 0], [due, 0, gt]]);
      else entry({ ...doc, type: "interCompanyIn" }, [[named("Purchase"), gt - vat, 0], [named("VAT Input"), vat, 0], [due, 0, gt]]);
      return;
    }
    if (inv.source === "openingBalance") entry({ ...doc, type: "opening" }, [[named("Opening Balance"), gt, 0], [v, 0, gt]]);
    else entry({ ...doc, type: "purchase" }, [[named("Purchase"), gt - vat, 0], [named("VAT Input"), vat, 0], [v, 0, gt]]);
    const direct = n(inv.amountPaid) - sumAlloc(payments, inv.id) - sumApplied(purchRet, inv.id);
    if (direct > 0.009 && inv.chequeStatus !== "bounced") entry({ ...doc, type: "purchasePayment" }, [[v, direct, 0], [cashForInvoice(inv, inv.paymentMethod) || named(CASH_ACCOUNT), 0, direct]]);
  });
  receipts.forEach((r) => {
    const total = n(r.totalAmount);
    // Same as payments: chequeAmount when set, else total less settlement discount.
    const received = r.chequeAmount != null ? n(r.chequeAmount) : total - n(r.discountAmount);
    const c = customer(r.customerId, r.customerName);
    const cash = cashForReceipt(r, r.method) || named(CASH_ACCOUNT);
    if (r.isRefund) {
      entry({ date: r.receiptDate || r.createdAt, no: r.receiptNo, col: "salesReceipts", id: r.id, type: "refundPaid", narration: [r.returnNo && `Return ${r.returnNo}`, r.note].filter(Boolean).join(" · ") },
        [[c, total, 0], [cash, 0, total]]);
    } else {
      entry({ date: r.receiptDate || r.createdAt, no: r.receiptNo, col: "salesReceipts", id: r.id, type: "receipt", narration: [r.chequeNo && `Chq ${r.chequeNo}`, r.note].filter(Boolean).join(" · ") },
        [[cash, received, 0], [named("Discount Allowed"), total - received, 0], [c, 0, total]]);
    }
  });
  payments.forEach((p) => {
    const total = n(p.totalAmount);
    const paid = p.chequeAmount != null ? n(p.chequeAmount) : total - n(p.discountAmount);
    const v = vendor(p.vendorId, p.vendorName);
    const cash = cashForMoneyDoc(p, p.method) || named(CASH_ACCOUNT);
    if (p.isRefund) {
      entry({ date: p.paymentDate || p.createdAt, no: p.paymentNo, col: "purchasePayments", id: p.id, type: "refundReceived", narration: [p.returnNo && `Return ${p.returnNo}`, p.note].filter(Boolean).join(" · ") },
        [[cash, paid, 0], [v, 0, paid]]);
    } else {
      entry({ date: p.paymentDate || p.createdAt, no: p.paymentNo, col: "purchasePayments", id: p.id, type: "payment", narration: [p.chequeNo && `Chq ${p.chequeNo}`, p.note].filter(Boolean).join(" · ") },
        [[v, total, 0], [cash, 0, paid], [named("Discount Received"), 0, total - paid]]);
    }
  });
  salesRet.forEach((r) => {
    const c = customer(r.partyId, r.partyName);
    const total = n(r.total), vat = n(r.totalVat), refund = n(r.refundAmount);
    const doc = { date: r.returnDate, no: r.returnNo, col: "salesReturns", id: r.id, narration: r.invoiceNo ? `Inv ${r.invoiceNo}` : "" };
    entry({ ...doc, type: "salesReturn" }, [[named("Sales Return"), total - vat, 0], [named("VAT Output"), vat, 0], [c, 0, total]]);
    // Refund cash on linked live voucher; if voucher cancelled/missing, post here (same as bankRec).
    // refundMode "advance": not paid yet, so no cash - the credit stays on the customer until it is paid out.
    if (refund > 0.009 && !isAdvanceRefund(r) && !(r.refundVoucherId && liveReceiptIds.has(r.refundVoucherId))) {
      const inv = r.invoiceId ? salesInvById.get(r.invoiceId) : null;
      const refundCash = inv ? (cashForInvoice(inv, r.refundMethod) || named(CASH_ACCOUNT)) : (money(r.refundMethod) || named(CASH_ACCOUNT));
      entry({ ...doc, type: "refundPaid" }, [[c, refund, 0], [refundCash, 0, refund]]);
    }
  });
  purchRet.forEach((r) => {
    const v = vendor(r.partyId, r.partyName);
    const total = n(r.total), vat = n(r.totalVat), refund = n(r.refundAmount);
    const doc = { date: r.returnDate, no: r.returnNo, col: "purchaseReturns", id: r.id, narration: r.supplierInvoiceNo || r.invoiceNo ? `Inv ${r.supplierInvoiceNo || r.invoiceNo}` : "" };
    entry({ ...doc, type: "purchaseReturn" }, [[v, total, 0], [named("Purchase Return"), 0, total - vat], [named("VAT Input"), 0, vat]]);
    // refundMode "advance": not received yet, so no cash - the credit stays on the supplier until it is received.
    if (refund > 0.009 && !isAdvanceRefund(r) && !(r.refundVoucherId && livePaymentIds.has(r.refundVoucherId))) {
      entry({ ...doc, type: "refundReceived" }, [[money(r.refundMethod) || named(CASH_ACCOUNT), refund, 0], [v, 0, refund]]);
    }
  });
  stockLedgerEntries(data, { shopId, products, method: valuation }).forEach((s) => {
    const doc = { date: s.date, no: s.no, col: s.col, id: s.id, type: s.kind, narration: s.narration };
    if (s.kind === "warrantyStock") entry(doc, [[named("Purchase"), s.value, 0], [named(WARRANTY_STOCK_ACCOUNT), 0, s.value]]);
    else if (s.kind === "branchTransferOut") entry(doc, [[named(GOODS_IN_TRANSIT_ACCOUNT), s.value, 0], [named("Purchase"), 0, s.value]]);
    else if (s.value > 0) entry(doc, [[named(STOCK_ADJUSTMENT_ACCOUNT), s.value, 0], [named("Purchase"), 0, s.value]]);
    else entry(doc, [[named("Purchase"), -s.value, 0], [named(STOCK_ADJUSTMENT_ACCOUNT), 0, -s.value]]);
  });
  (data.expenses || []).filter((e) => live(e, shopId, data.expenses)).forEach((e) => {
    const amt = n(e.amount), vat = Math.max(0, n(e.vatAmount));
    const paidFrom = e.paidByPartner || e.method === "partner" ? partner(e.partnerId, e.partnerName)
      : e.method === "cheque" && e.chequeStatus === "bounced" ? named("Bounced Cheques (unpaid)")
        : money(e.method) || named(CASH_ACCOUNT);
    const label = String(expenseLabel(e) || "Expense").trim();
    entry({ date: e.expenseDate, no: e.expenseNo, col: "expenses", id: e.id, type: "expense", narration: [e.employeeName || e.paidTo, e.note].filter(Boolean).join(" · ") },
      [[acc(`a:${lc(label)}`, fixedOf(label)?.name || label, fixedOf(label)?.group || "expense"), amt - vat, 0], [named("VAT Input"), vat, 0], [paidFrom, 0, amt]]);
  });
  // memorandum vouchers are kept for the record only and never posted
  (data.accountVouchers || []).filter((v) => live(v, shopId, data.accountVouchers) && !isMemoVoucher(v)).forEach((v) => {
    const lines = v.lines?.length ? v.lines
      : v.voucherType === "contra" ? [{ account: v.toAccount, debit: v.totalAmount }, { account: v.fromAccount, credit: v.totalAmount }] : [];
    // inter-company receipt journals saved before Goods in Transit credited Purchase; the dispatch already took the goods
    // out of Purchase, so that line clears Goods in Transit (src/ledger/stockLedger.js)
    const accountOf = (l) => (v.interCompanyOut === true && lc(l.account) === "purchase" ? GOODS_IN_TRANSIT_ACCOUNT : l.account);
    entry({ date: v.voucherDate, no: v.voucherNo, col: "accountVouchers", id: v.id, type: v.voucherType === "contra" ? "contra" : "journal", narration: v.narration || "" },
      lines.filter((l) => String(l?.account || "").trim()).map((l) => [byName(accountOf(l)), n(l.debit), n(l.credit)]));
  });
  (data.partnerEntries || []).filter((p) => live(p, shopId, data.partnerEntries)).forEach((p) => {
    const doc = { date: p.date || p.periodTo, no: p.refNo || "", col: "partnerEntries", id: p.id, narration: p.note || p.label || "" };
    if (p.kind === "distribution") {
      const allocs = (p.allocations || []).filter((a) => n(a.total));
      const total = allocs.reduce((t, a) => t + n(a.total), 0);
      // A profit share is credited to the partner, a loss share is debited; in one period a salary can leave one
      // partner in credit while another carries a loss, so every line goes on its own side.
      entry({ ...doc, type: "distribution" }, [
        total >= 0 ? [named("Profit Distribution"), total, 0] : [named("Profit Distribution"), 0, -total],
        ...allocs.map((a) => { const v = n(a.total), k = partner(a.partnerId, a.partnerName || a.name); return v >= 0 ? [k, 0, v] : [k, -v, 0]; }),
      ]);
      return;
    }
    const amt = n(p.amount), pk = partner(p.partnerId, p.partnerName), m = money(p.method) || named(CASH_ACCOUNT);
    if (p.kind === "capitalIn") entry({ ...doc, type: "capitalIn" }, [[m, amt, 0], [pk, 0, amt]]);
    else if (p.kind === "capitalOut" || p.kind === "drawing" || p.kind === "payout") entry({ ...doc, type: p.kind }, [[pk, amt, 0], [m, 0, amt]]);
  });
  (data.bankEntries || []).filter((b) => live(b, shopId, data.bankEntries) && (!b.kind || b.kind === "entry")).forEach((b) => {
    const amt = n(b.amount), bank = named(BANK);
    const other = named(b.entryType === "interest" ? "Bank Interest" : b.entryType === "charge" ? "Bank Charges" : "Bank Adjustment");
    entry({ date: b.date, no: b.refNo || "", col: "bankReconciliations", id: b.id, type: "bank", narration: b.note || "" },
      b.direction === "in" ? [[bank, amt, 0], [other, 0, amt]] : [[other, amt, 0], [bank, 0, amt]]);
  });

  postings.sort((a, b) => a.date.localeCompare(b.date) || String(a.no).localeCompare(String(b.no), undefined, { numeric: true }));
  return { accounts, postings };
}

/** Balance per account (debit minus credit) up to `to` (all when empty). */
export function balances(postings, to = "") {
  const m = new Map();
  postings.forEach((p) => { if (!to || p.date <= to) m.set(p.key, r2((m.get(p.key) || 0) + p.dr - p.cr)); });
  return m;
}

/** One account's statement: opening before `from`, the lines inside, and the running balance (debit positive). */
export function accountStatement(postings, key, { from = "", to = "" } = {}) {
  let opening = 0;
  const rows = [];
  postings.forEach((p) => {
    if (p.key !== key || (to && p.date > to)) return;
    if (from && p.date < from) { opening = r2(opening + p.dr - p.cr); return; }
    rows.push(p);
  });
  let bal = opening;
  const lines = rows.map((p) => { bal = r2(bal + p.dr - p.cr); return { ...p, balance: bal }; });
  const dr = r2(rows.reduce((t, p) => t + p.dr, 0)), cr = r2(rows.reduce((t, p) => t + p.cr, 0));
  return { opening, lines, dr, cr, closing: bal };
}

/**
 * Several accounts in one statement (Multiple Ledgers): every line of the chosen accounts in date order, each naming
 * its account, with the running balance of them all together (debit positive).
 * -> { accounts: [{ key, opening, dr, cr, closing, lines }] in the order of `keys`, opening, lines, dr, cr, closing }
 * A voucher between two chosen accounts (cash to bank) shows on both, so it leaves the combined balance unchanged.
 */
export function combinedStatement(postings, keys, { from = "", to = "" } = {}) {
  const order = [...new Set(keys || [])];
  const per = new Map(order.map((key) => [key, { key, opening: 0, dr: 0, cr: 0, closing: 0, lines: 0 }]));
  const rows = [];
  (postings || []).forEach((p) => {
    const a = per.get(p.key);
    if (!a || (to && p.date > to)) return;
    if (from && p.date < from) { a.opening = r2(a.opening + p.dr - p.cr); return; }
    a.dr = r2(a.dr + p.dr); a.cr = r2(a.cr + p.cr); a.lines += 1;
    rows.push(p);
  });
  const accounts = order.map((key) => { const a = per.get(key); return { ...a, closing: r2(a.opening + a.dr - a.cr) }; });
  const opening = r2(accounts.reduce((t, a) => t + a.opening, 0));
  let bal = opening;
  const lines = rows.map((p) => { bal = r2(bal + p.dr - p.cr); return { ...p, balance: bal }; });
  return { accounts, opening, lines, dr: r2(accounts.reduce((t, a) => t + a.dr, 0)), cr: r2(accounts.reduce((t, a) => t + a.cr, 0)), closing: bal };
}
