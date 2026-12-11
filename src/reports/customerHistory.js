// Customer product history: every line a customer bought, with the last price and the average price per product.
// Bills are the live sales bills the P&L counts (reportFilters.liveSalesOf: confirmed / partial / paid; no quotations,
// delivery notes, drafts, cancelled or deleted bills; party opening balances left out), scoped by shop.
// Rate is the line's unit price as billed (in the line's unit); net is the line after its own discount, without VAT.
// Prices per base unit (net / itemBaseQty) let a Box of 10 and single pieces be compared; the average is weighted by
// quantity (total net / total base qty), so it is what the customer paid on average for one base unit.
import { n, r2, dayOf, inRange, liveSalesOf } from "./reportFilters.js";
import { itemBaseQty } from "../inventory/unitConversion.js";

const lc = (v) => String(v || "").trim().toLowerCase();
const q4 = (v) => Math.round((Number(v) || 0) * 10000) / 10000;
const lineKey = (it) => it?.productId || `n:${lc(it?.code || it?.name)}`;

/** The customer a bill belongs to matches the pick: by id when both have one, else by the exact name (walk-in bills). */
export function billOfCustomer(inv, { customerId = "", customerName = "" } = {}) {
  if (customerId && inv?.customerId) return inv.customerId === customerId;
  const want = lc(customerName);
  return !!want && lc(inv?.customerName) === want;
}

/**
 * Last and average price of history lines that are one product (rows from customerProductHistory, any order).
 * -> { lastRate, lastUnit, lastDate, lastBill, lastBasePrice, avgBasePrice, qty (base), net, lines } or null when empty
 */
export function priceSummary(rows) {
  const list = (rows || []).filter((r) => r && n(r.baseQty) > 0);
  if (!list.length) return null;
  const newest = [...list].sort((a, b) => String(b.date).localeCompare(String(a.date)) || String(b.billNo).localeCompare(String(a.billNo), undefined, { numeric: true }))[0];
  const qty = list.reduce((t, r) => t + n(r.baseQty), 0);
  const net = list.reduce((t, r) => t + n(r.net), 0);
  return {
    lastRate: newest.rate, lastUnit: newest.unit, lastDate: newest.date, lastBill: newest.billNo, lastBasePrice: newest.basePrice,
    avgBasePrice: qty > 0 ? r2(net / qty) : 0, qty: q4(qty), net: r2(net), lines: list.length,
  };
}

/**
 * data: { salesInvoices, products }. filters: { shopId, customerId, customerName, product (code / name text or a
 * productId), from, to }. Without a customer nothing is listed.
 * -> { rows: newest first [{ key, invoiceId, billNo, date, productId, code, name, qty, unit, baseQty, rate, discount,
 *      net, basePrice, lastBasePrice, avgBasePrice }], products: [{ key, productId, code, name, unit, ...priceSummary }],
 *      totals: { lines, bills, net } }
 */
export function customerProductHistory(data, filters = {}) {
  const { shopId = "", customerId = "", customerName = "", product = "", from = "", to = "" } = filters;
  const empty = { rows: [], products: [], totals: { lines: 0, bills: 0, net: 0 } };
  if (!customerId && !String(customerName || "").trim()) return empty;
  const productById = new Map((data?.products || []).filter((p) => p?.id).map((p) => [p.id, p]));
  const want = lc(product);
  const lineMatches = (it) => !want || it.productId === product || [it.code, it.name].some((v) => lc(v).includes(want));
  const bills = liveSalesOf(data?.salesInvoices, shopId)
    .filter((inv) => inv.source !== "openingBalance" && billOfCustomer(inv, { customerId, customerName }) && inRange(dayOf(inv.invoiceDate), from, to));

  const rows = [];
  const billIds = new Set();
  bills.forEach((inv) => {
    (inv.items || []).forEach((it, idx) => {
      if (!it || !String(it.name || it.code || "").trim() || !lineMatches(it)) return;
      const p = productById.get(it.productId);
      const baseQty = itemBaseQty(it, p);
      const net = Math.max(0, n(it.lineTotal) - n(it.vatAmt));
      billIds.add(inv.id);
      rows.push({
        key: `${inv.id}:${idx}`, invoiceId: inv.id, billNo: String(inv.invoiceNo || ""), date: dayOf(inv.invoiceDate),
        productKey: lineKey(it), productId: it.productId || "", code: String(it.code || p?.code || ""), name: String(it.name || p?.name || ""),
        qty: n(it.qty), unit: String(it.unit || p?.unit || ""), baseQty: q4(baseQty), rate: r2(it.unitPrice), discount: r2(it.discountAmt),
        net: r2(net), basePrice: baseQty > 0 ? r2(net / baseQty) : 0,
      });
    });
  });

  const groups = new Map();
  rows.forEach((r) => { if (!groups.has(r.productKey)) groups.set(r.productKey, []); groups.get(r.productKey).push(r); });
  const products = [...groups.entries()].map(([key, list]) => {
    const p = productById.get(list[0].productId);
    return { key, productId: list[0].productId, code: list[0].code, name: list[0].name, unit: String(p?.unit || list[0].unit || ""), ...priceSummary(list) };
  }).sort((a, b) => b.net - a.net || a.name.localeCompare(b.name));
  const byKey = new Map(products.map((p) => [p.key, p]));
  rows.forEach((r) => { const s = byKey.get(r.productKey); r.lastBasePrice = s?.lastBasePrice ?? 0; r.avgBasePrice = s?.avgBasePrice ?? 0; });
  rows.sort((a, b) => b.date.localeCompare(a.date) || b.billNo.localeCompare(a.billNo, undefined, { numeric: true }));
  return { rows, products, totals: { lines: rows.length, bills: billIds.size, net: r2(rows.reduce((t, r) => t + r.net, 0)) } };
}

/** Customers that have live bills in this shop, for the picker: [{ key, customerId, name, bills }] by name. */
export function customerOptions(salesInvoices, shopId = "") {
  const out = new Map();
  liveSalesOf(salesInvoices, shopId).forEach((inv) => {
    if (inv.source === "openingBalance") return;
    const name = String(inv.customerName || "").trim();
    if (!inv.customerId && !name) return;
    const key = inv.customerId ? `id:${inv.customerId}` : `n:${lc(name)}`;
    const row = out.get(key) || { key, customerId: inv.customerId || "", name, bills: 0 };
    row.bills += 1;
    if (!row.name && name) row.name = name;
    out.set(key, row);
  });
  return [...out.values()].sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: "base" }) || a.key.localeCompare(b.key));
}
