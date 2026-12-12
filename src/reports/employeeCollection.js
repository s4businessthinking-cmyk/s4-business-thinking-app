// Employee wise collection: the money each employee took from customers in a period, split cash / bank-card / cheque.
// Same money as the Global Ledger (ledger/globalLedger.js), so the totals agree with the Cash and Bank books:
// - money taken with the bill: amountPaid less what receipts, return credit and an FX write-off settled on it, on the
//   bill date; taken by the bill's salesman (else who made the bill, as in Sales Analytics); a bounced bill cheque is
//   not money;
// - receipts: the money received (chequeAmount when set, else total less settlement discount) on the receipt date;
//   taken by the employee picked on the receipt (collectedByName), else who entered it; a bounced cheque cancels the
//   receipt, so it is not counted;
// - refunds paid out on a sales return (receipts marked isRefund) are taken off, on the employee who paid them.
// Drafts, cancelled documents, quotations and delivery notes are left out, as in the ledger.
import { n, r2, dayOf, inRange, filterLive, isLiveInList, liveReturnsOf } from "./reportFilters.js";
import { sumApplied } from "../returns/returnApplied.js";
import { salesmanOf } from "./salesAnalytics.js";

export const COLLECTION_GROUPS = ["cash", "bank", "cheque"];
/** Payment method -> cash / bank (bank transfer, card) / cheque; anything else counts as cash, as in the ledger. */
export const methodGroup = (m) => (m === "cheque" ? "cheque" : m === "bank" || m === "bank_transfer" || m === "card" ? "bank" : "cash");
// a receipt's voucher-style method in the bill screens' words, so the analytics payment filter matches both
const billMethod = (m) => (m === "bank_transfer" ? "bank" : m || "cash");

const liveSales = (list, shopId) => filterLive(list, shopId, (inv) => inv.status !== "cancelled" && inv.status !== "draft" && inv.docKind !== "quotation" && inv.invoiceType !== "delivery");
const sumAlloc = (receipts, id) => receipts.filter((r) => !r.isRefund).reduce((t, r) => t + (r.allocations || []).filter((a) => a.invoiceId === id).reduce((x, a) => x + n(a.amount), 0), 0);
const lc = (v) => String(v || "").trim().toLowerCase();

/**
 * data: { salesInvoices, receipts, salesReturns }; filters: { shopId, from, to, salesman, customer, method }.
 * salesman: the employee name ("-" = none); customer: name / mobile text; method: a bill payment key (cash, bank, card, cheque).
 * -> entries newest first: [{ id, date, kind: "bill" | "receipt" | "refund", no, invoiceId, party, mobile, collector,
 *    method, group, amount (money in; negative for a refund), discount, chequePending }]
 */
export function collectionEntries({ salesInvoices = [], receipts = [], salesReturns = [] } = {}, { shopId = "", from = "", to = "", salesman = "", customer = "", method = "" } = {}) {
  const liveRcpts = (receipts || []).filter((r) => isLiveInList(r, shopId, receipts) && r.status !== "cancelled" && r.status !== "draft");
  const rets = liveReturnsOf(salesReturns, shopId);
  const out = [];
  liveSales(salesInvoices, shopId).forEach((inv) => {
    const direct = r2(n(inv.amountPaid) - sumAlloc(liveRcpts, inv.id) - sumApplied(rets, inv.id) - n(inv.fxSettledAed));
    if (direct <= 0.009 || inv.chequeStatus === "bounced") return;
    out.push({ id: `bill:${inv.id}`, date: dayOf(inv.invoiceDate), kind: "bill", no: inv.invoiceNo || "", invoiceId: inv.id, party: inv.customerName || "", mobile: inv.customerMobile || "",
      collector: salesmanOf(inv) || "-", method: inv.paymentMethod || "cash", group: methodGroup(inv.paymentMethod), amount: direct, discount: 0,
      chequePending: inv.paymentMethod === "cheque" && inv.chequeStatus !== "cleared" });
  });
  liveRcpts.forEach((r) => {
    const total = n(r.totalAmount);
    const refund = r.isRefund === true;
    const received = refund ? total : r.chequeAmount != null ? n(r.chequeAmount) : total - n(r.discountAmount);
    out.push({ id: `rcpt:${r.id}`, date: dayOf(r.receiptDate || r.createdAt), kind: refund ? "refund" : "receipt", no: r.receiptNo || "", invoiceId: (r.allocations || [])[0]?.invoiceId || "",
      party: r.customerName || "", mobile: r.customerMobile || "", collector: String(r.collectedByName || r.createdByName || "").trim() || "-",
      method: billMethod(r.method), group: methodGroup(r.method), amount: r2(refund ? -received : received), discount: refund ? 0 : r2(total - received),
      chequePending: !refund && r.method === "cheque" && r.chequeStatus !== "cleared" });
  });
  const custQ = lc(customer);
  return out.filter((e) => e.date && inRange(e.date, from, to)
    && (!salesman || e.collector === salesman)
    && (!custQ || lc(e.party).includes(custQ) || lc(e.mobile).includes(custQ))
    && (!method || e.method === method))
    .sort((x, y) => y.date.localeCompare(x.date) || String(y.no).localeCompare(String(x.no), undefined, { numeric: true }));
}

const blank = (key) => ({ key, name: key, entries: 0, bills: 0, receipts: 0, refundsCount: 0, cash: 0, bank: 0, cheque: 0, chequePending: 0, atBill: 0, byReceipt: 0, refunds: 0, net: 0, discount: 0 });
const add = (row, e) => {
  row.entries += 1;
  row[e.group] = r2(row[e.group] + e.amount);
  row.net = r2(row.net + e.amount);
  if (e.chequePending) row.chequePending = r2(row.chequePending + e.amount);
  if (e.kind === "bill") { row.bills += 1; row.atBill = r2(row.atBill + e.amount); }
  else if (e.kind === "receipt") { row.receipts += 1; row.byReceipt = r2(row.byReceipt + e.amount); row.discount = r2(row.discount + e.discount); }
  else { row.refundsCount += 1; row.refunds = r2(row.refunds - e.amount); }
};

/**
 * Per employee: cash + bank + cheque = net = atBill + byReceipt - refunds. Sorted by net, largest first; "-" (no name) last.
 * -> { rows: [{ key, name, entries, bills, receipts, refundsCount, cash, bank, cheque, chequePending, atBill, byReceipt, refunds, net, discount }], totals }
 */
export function employeeCollection(entries) {
  const map = new Map();
  const totals = blank("");
  (entries || []).forEach((e) => {
    if (!map.has(e.collector)) map.set(e.collector, blank(e.collector));
    add(map.get(e.collector), e);
    add(totals, e);
  });
  const rows = [...map.values()].sort((x, y) => (x.key === "-") - (y.key === "-") || y.net - x.net || x.name.localeCompare(y.name));
  return { rows, totals };
}

/** Everyone who took money in the data (any date), for the employee picker. */
export const collectorsOf = (data, shopId) => [...new Set(collectionEntries(data, { shopId }).map((e) => e.collector))].filter((k) => k !== "-").sort();
