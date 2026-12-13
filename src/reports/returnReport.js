// Sales / purchase return report for a period: every live return dated in it, by return, product, party and reason,
// with its value before VAT, the VAT and the total - the figures the P&L takes off sales or purchases (accountsCalc:
// total and totalVat of live returns, cancelled ones left out). A return follows its bill for the bill-level filters and
// the party filter, the way salesAnalytics.js / purchaseAnalytics.js count returns. A return's total and VAT are shared
// over its lines in proportion to each line's amount, so product rows add up to the return totals; a value note (money
// back without goods) is a row of its own. Quantities are in base units.
import { n, r2, dayOf, inRange, liveSalesOf, livePurchasesOf, liveReturnsOf } from "./reportFilters.js";
import { itemBaseQty } from "../inventory/unitConversion.js";
import { locationOf, payStatus, salesmanOf } from "./salesAnalytics.js";
import { enteredBy, payStatus as purchasePayStatus } from "./purchaseAnalytics.js";
import { partyAreaLookup } from "./partyArea.js";
import { isValueNote } from "../returns/returnApplied.js";

const lc = (v) => String(v || "").trim().toLowerCase();
const q4 = (v) => parseFloat((Number(v) || 0).toFixed(4));

export const VALUE_NOTE_KEY = "__value_note__";
export const NO_REASON_KEY = "__no_reason__";

const blank = () => ({ count: 0, qty: 0, net: 0, vat: 0, total: 0 });
const add = (row, { qty = 0, net = 0, vat = 0, total = 0 }) => {
  row.qty = q4(row.qty + qty);
  row.net = r2(row.net + net);
  row.vat = r2(row.vat + vat);
  row.total = r2(row.total + total);
};

/**
 * The shared report. returns: the return documents; bills: the live bills they were made against.
 * opts: { shopId, from, to, products, item, brand, category, productGroup, partyMatches(ret, bill), billFilter, billMatches(bill), partyOfBill(bill) }
 */
function buildReturnReport(returnDocs, bills, opts) {
  const { shopId = "", from = "", to = "", products = [], item = "", brand = "", category = "", productGroup = "", partyMatches = () => true, billFilter = false, billMatches = () => true, partyOfBill = () => "" } = opts;
  const productById = new Map((products || []).filter((p) => p?.id).map((p) => [p.id, p]));
  const brandOf = (it) => String(it.brand || productById.get(it.productId)?.brand || "").trim();
  const catOf = (it) => String(productById.get(it.productId)?.category || "").trim();
  const groupOf = (it) => String(productById.get(it.productId)?.productGroup || "").trim();
  const itemQ = lc(item);
  const lineFilter = !!(itemQ || brand || category || productGroup);
  const lineMatches = (it) => (!itemQ || [it.code, it.name, brandOf(it)].some((v) => lc(v).includes(itemQ)))
    && (!brand || brandOf(it) === brand) && (!category || catOf(it) === category) && (!productGroup || groupOf(it) === productGroup);
  const billById = new Map((bills || []).map((inv) => [inv.id, inv]));

  const returns = [];
  const byProduct = new Map(), byParty = new Map(), byReason = new Map();
  const totals = { ...blank(), valueNotes: 0 };
  liveReturnsOf(returnDocs, shopId).forEach((ret) => {
    const date = dayOf(ret.returnDate);
    if (!inRange(date, from, to)) return;
    const bill = ret.invoiceId ? billById.get(ret.invoiceId) : null;
    if (!partyMatches(ret, bill)) return;
    if (billFilter && !(bill && billMatches(bill))) return;
    const goods = (ret.items || []).filter((it) => n(it.qty) > 0 || n(it.amount) > 0);
    const valueNote = isValueNote(ret) || !goods.length;
    if (lineFilter && valueNote) return;
    const lines = lineFilter ? goods.filter(lineMatches) : goods;
    if (lineFilter && !lines.length) return;

    // the return's total and VAT over its lines by amount (all goods lines share, so a filter keeps their part)
    const goodsAmount = goods.reduce((t, it) => t + n(it.amount), 0);
    const shareOf = (it) => (goodsAmount > 0 ? n(it.amount) / goodsAmount : goods.length ? 1 / goods.length : 0);
    const retTotal = n(ret.total), retVat = n(ret.totalVat);
    const parts = valueNote ? [{ it: null, share: 1 }] : lines.map((it) => ({ it, share: shareOf(it) }));
    let qty = 0, total = 0, vat = 0;
    parts.forEach(({ it, share }) => {
      const t = retTotal * share, v = retVat * share;
      const q = it ? itemBaseQty(it, productById.get(it.productId)) : 0;
      const p = it ? productById.get(it.productId) : null;
      const key = it ? it.productId || `n:${lc(it.name)}` : VALUE_NOTE_KEY;
      if (!byProduct.has(key)) byProduct.set(key, { key, code: it ? it.code || p?.code || "" : "", name: it ? it.name || p?.name || "" : "", brand: it ? brandOf(it) : "", ...blank(), docs: new Set() });
      const row = byProduct.get(key);
      add(row, { qty: q, net: t - v, vat: v, total: t });
      row.docs.add(ret.id);
      qty += q; total += t; vat += v;
    });
    const amounts = { qty: q4(qty), net: r2(total - vat), vat: r2(vat), total: r2(total) };
    const name = String(ret.partyName || partyOfBill(bill) || "").trim();
    const reason = String(ret.reason || "").trim();
    returns.push({ id: ret.id, date, no: ret.returnNo || "", invoiceId: ret.invoiceId || "", billNo: ret.invoiceNo || bill?.invoiceNo || "",
      supplierBillNo: ret.supplierInvoiceNo || bill?.supplierInvoiceNo || "", party: name, reason, valueNote, ...amounts });

    const pk = ret.partyId || `n:${lc(name)}`;
    if (!byParty.has(pk)) byParty.set(pk, { key: pk, name, ...blank() });
    byParty.get(pk).count += 1;
    add(byParty.get(pk), amounts);
    const rk = reason ? lc(reason) : NO_REASON_KEY;
    if (!byReason.has(rk)) byReason.set(rk, { key: rk, reason, ...blank() });
    byReason.get(rk).count += 1;
    add(byReason.get(rk), amounts);
    totals.count += 1;
    if (valueNote) totals.valueNotes += 1;
    add(totals, amounts);
  });

  const byTotal = (a, b) => b.total - a.total || String(a.name ?? a.reason ?? "").localeCompare(String(b.name ?? b.reason ?? ""));
  return {
    returns: returns.sort((a, b) => b.date.localeCompare(a.date) || String(b.no).localeCompare(String(a.no), undefined, { numeric: true })),
    byProduct: [...byProduct.values()].map(({ docs, ...row }) => ({ ...row, count: docs.size })).sort(byTotal),
    byParty: [...byParty.values()].sort(byTotal),
    byReason: [...byReason.values()].sort(byTotal),
    lineFilter,
    totals,
  };
}

/**
 * Sales returns. data: { salesReturns, salesInvoices, products, customers }.
 * filters: as buildSalesAnalytics { shopId, from, to, customer, item, brand, category, productGroup, method, salesman, type, status, location, area }
 * -> { returns: [{ id, date, no, invoiceId, billNo, party, reason, valueNote, qty, net, vat, total }],
 *      byProduct: [{ key, code, name, brand, count, qty, net, vat, total }], byParty: [{ key, name, count, ... }],
 *      byReason: [{ key, reason, count, ... }], totals: { count, valueNotes, qty, net, vat, total }, lineFilter }
 * Rows are sorted by total, largest first; returns newest first.
 */
export function buildSalesReturnReport(data, filters = {}) {
  const { customer = "", method = "", salesman = "", type = "", status = "", location = "", area = "" } = filters;
  const areaOf = partyAreaLookup(data?.customers);
  const custQ = lc(customer);
  const custMatches = (name, mobile) => !custQ || lc(name).includes(custQ) || lc(mobile).includes(custQ);
  return buildReturnReport(data?.salesReturns, liveSalesOf(data?.salesInvoices, filters.shopId || ""), {
    ...filters, products: data?.products,
    partyMatches: (ret, bill) => custMatches(ret.partyName, ret.partyMobile) || !!(bill && custMatches(bill.customerName, bill.customerMobile)),
    billFilter: !!(method || salesman || type || status || location || area),
    billMatches: (inv) => (!method || inv.paymentMethod === method) && (!salesman || salesmanOf(inv) === salesman) && (!type || inv.invoiceType === type) && (!status || payStatus(inv) === status) && (!location || locationOf(inv) === location)
      && (!area || areaOf(inv.customerId, inv.customerMobile).key === area),
    partyOfBill: (bill) => bill?.customerName,
  });
}

/**
 * Purchase returns. data: { purchaseReturns, purchaseInvoices, products, vendors }.
 * filters: as buildPurchaseAnalytics { shopId, from, to, vendor, item, brand, category, productGroup, method, user, status, location, area }
 *   vendor: supplier name / mobile / supplier bill no. -> the same shape as buildSalesReturnReport, each return also
 *   carrying supplierBillNo.
 */
export function buildPurchaseReturnReport(data, filters = {}) {
  const { vendor = "", method = "", user = "", status = "", location = "", area = "" } = filters;
  const areaOf = partyAreaLookup(data?.vendors);
  const vendQ = lc(vendor);
  const vendMatches = (...fields) => !vendQ || fields.some((v) => lc(v).includes(vendQ));
  return buildReturnReport(data?.purchaseReturns, livePurchasesOf(data?.purchaseInvoices, filters.shopId || ""), {
    ...filters, products: data?.products,
    partyMatches: (ret, bill) => vendMatches(ret.partyName, ret.partyMobile, ret.supplierInvoiceNo) || !!(bill && vendMatches(bill.vendorName, bill.vendorMobile, bill.supplierInvoiceNo)),
    billFilter: !!(method || user || status || location || area),
    billMatches: (inv) => (!method || inv.paymentMethod === method) && (!user || enteredBy(inv) === user) && (!status || purchasePayStatus(inv) === status) && (!location || locationOf(inv) === location)
      && (!area || areaOf(inv.vendorId, inv.vendorMobile).key === area),
    partyOfBill: (bill) => bill?.vendorName,
  });
}
