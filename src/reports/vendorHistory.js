// Vendor product history: every purchase line, per supplier and / or per product, with the landing cost.
// Bills are the live purchase bills the P&L counts (reportFilters.livePurchasesOf: confirmed / partial / paid; no
// drafts, cancelled, deleted or branch-transfer bills; party opening balances left out), scoped by shop.
// Rate is the unit cost typed on the bill (in the line's unit). Landing cost is the cost of one base unit after the
// line discount and without VAT - inventory/lastPurchaseCost.js lineNetCost, the "Lnd. Cost" the bill screens show.
// Last and average landing cost (weighted by base quantity) per product, or per supplier and product when no supplier
// is picked, come from customerHistory.js priceSummary, so both histories read the same way.
import { n, r2, dayOf, inRange, livePurchasesOf } from "./reportFilters.js";
import { itemBaseQty } from "../inventory/unitConversion.js";
import { lineNetCost } from "../inventory/lastPurchaseCost.js";
import { priceSummary } from "./customerHistory.js";

const lc = (v) => String(v || "").trim().toLowerCase();
const q4 = (v) => Math.round((Number(v) || 0) * 10000) / 10000;
const vendorKeyOf = (inv) => (inv?.vendorId ? `id:${inv.vendorId}` : `n:${lc(inv?.vendorName)}`);

const liveBills = (purchaseInvoices, shopId) => livePurchasesOf(purchaseInvoices, shopId).filter((inv) => inv.source !== "openingBalance");

/** Suppliers that have live purchase bills in this shop, for the picker: [{ key, vendorId, name, bills }] by name. */
export function vendorOptions(purchaseInvoices, shopId = "") {
  const out = new Map();
  liveBills(purchaseInvoices, shopId).forEach((inv) => {
    const name = String(inv.vendorName || "").trim();
    if (!inv.vendorId && !name) return;
    const key = vendorKeyOf(inv);
    const row = out.get(key) || { key, vendorId: inv.vendorId || "", name, bills: 0 };
    row.bills += 1;
    if (!row.name && name) row.name = name;
    out.set(key, row);
  });
  return [...out.values()].sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: "base" }) || a.key.localeCompare(b.key));
}

/**
 * data: { purchaseInvoices, products }. filters: { shopId, vendorKey (from vendorOptions), product (code / name text or
 * a productId), from, to }. A supplier or a product is needed; with neither nothing is listed.
 * -> { rows: newest first [{ key, invoiceId, billNo, supplierBillNo, date, vendor, productId, code, name, qty, unit,
 *      baseQty, rate, discount, net, landing, lastLanding, avgLanding }],
 *      summary: [{ key, vendor, productId, code, name, unit, lastRate, lastUnit, lastBill, lastDate, lastLanding,
 *      avgLanding, qty (base), lines }], totals: { lines, bills, net } }
 */
/**
 * The purchase lines both histories read (unsorted): live bills of the shop in the period, optionally one supplier,
 * a product (code / name text or productId), a brand, a category and a product group (line brand, else the product's;
 * category and group from the product master).
 */
export function purchaseLines(data, { shopId = "", vendorKey = "", product = "", brand = "", category = "", productGroup = "", from = "", to = "" } = {}) {
  const productById = new Map((data?.products || []).filter((p) => p?.id).map((p) => [p.id, p]));
  const want = lc(product);
  const brandOf = (it) => String(it.brand || productById.get(it.productId)?.brand || "").trim();
  const catOf = (it) => String(productById.get(it.productId)?.category || "").trim();
  const groupOf = (it) => String(productById.get(it.productId)?.productGroup || "").trim();
  const lineMatches = (it) => (!want || it.productId === product || [it.code, it.name].some((v) => lc(v).includes(want)))
    && (!brand || brandOf(it) === brand) && (!category || catOf(it) === category) && (!productGroup || groupOf(it) === productGroup);
  const bills = liveBills(data?.purchaseInvoices, shopId)
    .filter((inv) => (!vendorKey || vendorKeyOf(inv) === vendorKey) && inRange(dayOf(inv.invoiceDate), from, to));
  const rows = [];
  bills.forEach((inv) => {
    (inv.items || []).forEach((it, idx) => {
      if (!it || !String(it.name || it.code || "").trim() || !lineMatches(it)) return;
      const p = productById.get(it.productId);
      const baseQty = itemBaseQty(it, p);
      rows.push({
        key: `${inv.id}:${idx}`, invoiceId: inv.id, billNo: String(inv.invoiceNo || ""), supplierBillNo: String(inv.supplierInvoiceNo || ""),
        date: dayOf(inv.invoiceDate), vendorKey: vendorKeyOf(inv), vendor: String(inv.vendorName || "").trim() || "-",
        productKey: it.productId || `n:${lc(it.code || it.name)}`, productId: it.productId || "", code: String(it.code || p?.code || ""), name: String(it.name || p?.name || ""),
        productUnit: String(p?.unit || it.unit || ""), brand: brandOf(it), category: catOf(it),
        qty: n(it.qty), unit: String(it.unit || p?.unit || ""), baseQty: q4(baseQty), rate: r2(it.unitCost), discount: r2(it.discountAmt),
        net: r2(Math.max(0, n(it.lineTotal) - n(it.taxAmt))), landing: lineNetCost(it),
      });
    });
  });
  return rows;
}

export function vendorProductHistory(data, filters = {}) {
  const { shopId = "", vendorKey = "", product = "", from = "", to = "" } = filters;
  const empty = { rows: [], summary: [], totals: { lines: 0, bills: 0, net: 0 } };
  if (!vendorKey && !lc(product)) return empty;
  const productById = new Map((data?.products || []).filter((p) => p?.id).map((p) => [p.id, p]));
  const rows = purchaseLines(data, { shopId, vendorKey, product, from, to });
  const billIds = new Set(rows.map((r) => r.invoiceId));

  // per product for one supplier; per supplier and product when the history is of one product across suppliers
  const groupKey = (r) => (vendorKey ? r.productKey : `${r.vendorKey}\t${r.productKey}`);
  const groups = new Map();
  rows.forEach((r) => { const k = groupKey(r); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(r); });
  const summary = [...groups.entries()].map(([key, list]) => {
    const s = priceSummary(list.map((r) => ({ ...r, basePrice: r.landing, net: r.landing * r.baseQty }))) || {};
    const p = productById.get(list[0].productId);
    return {
      key, vendor: list[0].vendor, productId: list[0].productId, code: list[0].code, name: list[0].name, unit: String(p?.unit || list[0].unit || ""),
      lastRate: s.lastRate ?? 0, lastUnit: s.lastUnit ?? "", lastBill: s.lastBill ?? "", lastDate: s.lastDate ?? "",
      lastLanding: s.lastBasePrice ?? 0, avgLanding: s.avgBasePrice ?? 0, qty: s.qty ?? 0, lines: list.length,
    };
  }).sort((a, b) => a.name.localeCompare(b.name) || (a.avgLanding - b.avgLanding));
  const byKey = new Map(summary.map((s) => [s.key, s]));
  rows.forEach((r) => { const s = byKey.get(groupKey(r)); r.lastLanding = s?.lastLanding ?? 0; r.avgLanding = s?.avgLanding ?? 0; });
  rows.sort((a, b) => b.date.localeCompare(a.date) || b.billNo.localeCompare(a.billNo, undefined, { numeric: true }));
  return { rows, summary, totals: { lines: rows.length, bills: billIds.size, net: r2(rows.reduce((t, r) => t + r.net, 0)) } };
}
