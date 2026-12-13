// Purchase analytics for a period, the purchase-side mirror of salesAnalytics.js: one set of filters over the live
// purchase bills and purchase returns, broken down by period, supplier, product, brand, category, payment method and
// user. Same bills and VAT rule as the P&L (accountsCalc): confirmed / partial / paid bills only, no branch-transfer
// bills and no party opening balances; net purchases = purchases - returns - (VAT on purchases - VAT on returns).
// Product amounts: a bill's net (without VAT) is shared over its lines in proportion to each line's net, so bill
// discount and adjustments are spread over the lines and product totals add up to the bill totals.
// Item register (lines): every line of the counted bills with its share of the bill (salesAnalytics.js settleLines).
import { n, r2, dayOf, inRange, livePurchasesOf, liveReturnsOf } from "./reportFilters.js";
import { periodUnit } from "./cashFlow.js";
import { itemBaseQty } from "../inventory/unitConversion.js";
import { locationOf, returnLocationOf, settleLines } from "./salesAnalytics.js";
import { partyAreaLookup } from "./partyArea.js";
import { purchaseBillAdjustments } from "./billAdjustments.js";

const lc = (v) => String(v || "").trim().toLowerCase();
const q4 = (v) => parseFloat((Number(v) || 0).toFixed(4));
const lineNet = (it) => Math.max(0, n(it.lineTotal) - n(it.taxAmt));

/** Status as the user sees it on the bill list: paid, partial or unpaid. */
export const payStatus = (inv) => (inv.status === "paid" ? "paid" : inv.status === "partial" ? "partial" : "unpaid");
export const enteredBy = (inv) => String(inv.createdByName || "").trim();

function bump(map, key, init, add) {
  const row = map.get(key) || init();
  add(row);
  map.set(key, row);
}

/**
 * data: { purchaseInvoices, purchaseReturns, products, vendors }.
 * filters: { shopId, from, to, today, vendor, item, brand, category, productGroup, method, user, status, location, area }
 *   area: an area key (partyArea.js: the supplier master's area / city / emirate, lower case, or NO_AREA_KEY).
 *   vendor: name / mobile / supplier bill no text; item: product code / name / brand text; others exact.
 */
export function buildPurchaseAnalytics(data, filters = {}) {
  const { shopId = "", from = "", to = "", today = "", vendor = "", item = "", brand = "", category = "", productGroup = "", method = "", user = "", status = "", location = "", area = "" } = filters;
  const areaOf = partyAreaLookup(data?.vendors);
  const billArea = (inv) => areaOf(inv.vendorId, inv.vendorMobile);
  const productById = new Map((data?.products || []).filter((p) => p?.id).map((p) => [p.id, p]));
  const catOf = (it) => String(productById.get(it.productId)?.category || "").trim();
  const groupOf = (it) => String(productById.get(it.productId)?.productGroup || "").trim();
  const brandOf = (it) => String(it.brand || productById.get(it.productId)?.brand || "").trim();
  const itemQ = lc(item), vendQ = lc(vendor);
  const lineFilter = !!(itemQ || brand || category || productGroup);
  const lineMatches = (it) => (!itemQ || [it.code, it.name, brandOf(it)].some((v) => lc(v).includes(itemQ)))
    && (!brand || brandOf(it) === brand) && (!category || catOf(it) === category) && (!productGroup || groupOf(it) === productGroup);
  const vendMatches = (...fields) => !vendQ || fields.some((v) => lc(v).includes(vendQ));

  const allBills = livePurchasesOf(data?.purchaseInvoices, shopId).filter((inv) => inv.source !== "openingBalance");
  const options = {
    methods: [...new Set(allBills.map((i) => i.paymentMethod).filter(Boolean))].sort(),
    users: [...new Set(allBills.map(enteredBy).filter(Boolean))].sort(),
    brands: [...new Set(allBills.flatMap((i) => (i.items || []).map(brandOf)).filter(Boolean))].sort(),
    categories: [...new Set(allBills.flatMap((i) => (i.items || []).map(catOf)).filter(Boolean))].sort(),
    locations: [...new Set(allBills.map(locationOf))].sort(),
    areas: [...new Map(allBills.map(billArea).map((x) => [x.key, x.name])).entries()].map(([key, name]) => ({ key, name })).sort((x, y) => x.name.localeCompare(y.name)),
    groups: [...new Set(allBills.flatMap((i) => (i.items || []).map(groupOf)).filter(Boolean))].sort(),
  };

  const billFilter = !!(method || user || status || location || area);
  const billMatches = (inv) => (!method || inv.paymentMethod === method) && (!user || enteredBy(inv) === user) && (!status || payStatus(inv) === status) && (!location || locationOf(inv) === location) && (!area || billArea(inv).key === area);
  const bills = allBills.filter((inv) => inRange(dayOf(inv.invoiceDate), from, to) && vendMatches(inv.vendorName, inv.vendorMobile, inv.supplierInvoiceNo) && billMatches(inv));

  const periodRow = (period) => () => ({ period, count: 0, amount: 0, net: 0, vat: 0, returns: 0, returnsVat: 0, netPurchases: 0 });
  const byProduct = new Map(), byBrand = new Map(), byCategory = new Map(), byGroup = new Map(), byVendor = new Map(), byMethod = new Map(), byUser = new Map(), byPeriod = new Map();
  // always by day, whatever the period unit: the calendar view
  const byDay = new Map();
  // location (godown) rows: the bills' net and the returns made against them; location x product: the same line shares
  const locationRow = (key) => () => ({ key, savedName: "", count: 0, amount: 0, net: 0, qty: 0, returns: 0, returnsVat: 0, returnsCount: 0, netPurchases: 0 });
  const byLocation = new Map(), byLocationProduct = new Map();
  // area rows (the supplier's area): the same figures as a location, plus how many suppliers
  const areaRow = (key, name) => () => ({ ...locationRow(key)(), name, suppliers: new Set() });
  const byArea = new Map();
  const invoices = [], lines = [];
  let gross = 0, vat = 0, discount = 0, paid = 0, balance = 0, qty = 0;
  const firstDate = bills.reduce((d, inv) => (!d || dayOf(inv.invoiceDate) < d ? dayOf(inv.invoiceDate) : d), "");
  const unit = periodUnit(from, to || today, firstDate);

  bills.forEach((inv) => {
    const items = inv.items || [];
    const invNet = n(inv.grandTotal) - n(inv.totalTax);
    const weightAll = items.reduce((t, it) => t + lineNet(it), 0);
    const shareOf = (it) => (weightAll > 0 ? lineNet(it) / weightAll : items.length ? 1 / items.length : 0);
    const matched = lineFilter ? items.filter(lineMatches) : items;
    if (lineFilter && !matched.length) return;
    // With a product filter only the matching lines' share of the bill counts: the net by the lines' net, the VAT by the
    // lines' own VAT (a 0% line takes none of the bill's VAT).
    const vatAll = items.reduce((t, it) => t + n(it.taxAmt), 0);
    const part = lineFilter ? matched.reduce((t, it) => t + shareOf(it), 0) : 1;
    const vatPart = !lineFilter ? 1 : vatAll > 0 ? matched.reduce((t, it) => t + n(it.taxAmt), 0) / vatAll : part;
    const net = r2(invNet * part), tax = r2(n(inv.totalTax) * vatPart), amount = r2(net + tax);
    gross += amount; vat += tax;
    if (!lineFilter) { discount += n(inv.totalDiscount); paid += n(inv.amountPaid); balance += Math.max(0, n(inv.balanceDue)); }

    const vend = String(inv.vendorName || "").trim() || "-";
    const vendKey = inv.vendorId || `n:${lc(vend)}`;
    const count = (row) => { row.count += 1; row.amount = r2(row.amount + amount); row.net = r2(row.net + net); };
    bump(byVendor, vendKey, () => ({ key: vendKey, name: vend, count: 0, amount: 0, net: 0, balance: 0 }), (row) => { count(row); if (!lineFilter) row.balance = r2(row.balance + Math.max(0, n(inv.balanceDue))); });
    bump(byMethod, inv.paymentMethod || "-", () => ({ key: inv.paymentMethod || "-", count: 0, amount: 0, net: 0 }), count);
    const who = enteredBy(inv) || "-";
    const loc = locationOf(inv);
    const ar = billArea(inv);
    bump(byUser, who, () => ({ key: who, count: 0, amount: 0, net: 0 }), count);
    const d = dayOf(inv.invoiceDate), period = unit === "day" ? d : d.slice(0, 7);
    bump(byPeriod, period, periodRow(period), (row) => { count(row); row.vat = r2(row.vat + tax); });
    bump(byDay, d, periodRow(d), (row) => { count(row); row.vat = r2(row.vat + tax); });

    let lineQty = 0;
    const billLines = [];
    matched.forEach((it) => {
      const lnNet = r2(invNet * shareOf(it));
      const q = itemBaseQty(it, productById.get(it.productId));
      const pr = productById.get(it.productId);
      billLines.push({ invoiceId: inv.id, date: dayOf(inv.invoiceDate), no: inv.invoiceNo || "", supplierNo: inv.supplierInvoiceNo || "", party: vend, user: enteredBy(inv),
        productId: it.productId || "", code: it.code || pr?.code || "", name: it.name || pr?.name || "", brand: brandOf(it), category: catOf(it), group: groupOf(it), qty: q4(it.qty), unit: it.unit || pr?.unit || "",
        baseQty: q4(q), rate: r2(it.unitCost), discount: r2(it.discountAmt), net: lnNet, vat: r2(n(inv.totalTax) * (vatAll > 0 ? n(it.taxAmt) / vatAll : shareOf(it))), free: it.free === true });
      lineQty += q;
      const key = it.productId || `n:${lc(it.code || it.name)}`;
      const p = productById.get(it.productId);
      bump(byProduct, key, () => ({ key, productId: it.productId || "", code: it.code || p?.code || "", name: it.name || p?.name || "", brand: brandOf(it), category: catOf(it), qty: 0, net: 0, bills: 0 }),
        (row) => { row.qty = q4(row.qty + q); row.net = r2(row.net + lnNet); row.bills += 1; });
      const b = brandOf(it) || "-", c = catOf(it) || "-", g = groupOf(it) || "-";
      bump(byBrand, b, () => ({ key: b, qty: 0, net: 0 }), (row) => { row.qty = q4(row.qty + q); row.net = r2(row.net + lnNet); });
      bump(byCategory, c, () => ({ key: c, qty: 0, net: 0 }), (row) => { row.qty = q4(row.qty + q); row.net = r2(row.net + lnNet); });
      bump(byGroup, g, () => ({ key: g, qty: 0, net: 0 }), (row) => { row.qty = q4(row.qty + q); row.net = r2(row.net + lnNet); });
      bump(byLocationProduct, `${loc}\t${key}`, () => ({ key: `${loc}\t${key}`, locationId: loc, productId: it.productId || "", code: it.code || p?.code || "", name: it.name || p?.name || "", brand: brandOf(it),
        qty: 0, net: 0, bills: 0 }), (row) => { row.qty = q4(row.qty + q); row.net = r2(row.net + lnNet); row.bills += 1; });
    });
    qty += lineQty;
    settleLines(billLines, net, tax).forEach((l) => lines.push(l));
    bump(byLocation, loc, locationRow(loc), (row) => { count(row); row.qty = q4(row.qty + lineQty); if (!row.savedName) row.savedName = String(inv.locationName || "").trim(); });
    bump(byArea, ar.key, areaRow(ar.key, ar.name), (row) => { count(row); row.qty = q4(row.qty + lineQty); row.suppliers.add(vendKey); });
    invoices.push({
      // the bill's own discounts and adjustments (whole bill), for the adjustment view
      adj: purchaseBillAdjustments(inv),
      id: inv.id, no: inv.invoiceNo || "", supplierNo: inv.supplierInvoiceNo || "", date: d, vendor: vend, user: enteredBy(inv), method: inv.paymentMethod || "",
      status: payStatus(inv), amount, vat: tax, net, paid: lineFilter ? null : r2(n(inv.amountPaid)), balance: lineFilter ? null : r2(Math.max(0, n(inv.balanceDue))), qty: q4(lineQty),
    });
  });

  // Returns dated in the period. A return follows its bill: the bill-level filters (payment, user, status) and the
  // supplier filter are checked on the bill it was made against (the bill may be from an earlier period). A return
  // without a live bill only counts when no bill-level filter is set - the same rule as salesAnalytics.js.
  const billById = new Map(allBills.map((inv) => [inv.id, inv]));
  let returnsTotal = 0, returnsVat = 0, returnsCount = 0;
  liveReturnsOf(data?.purchaseReturns, shopId).forEach((ret) => {
    if (!inRange(dayOf(ret.returnDate), from, to)) return;
    const bill = ret.invoiceId ? billById.get(ret.invoiceId) : null;
    if (!vendMatches(ret.partyName, ret.partyMobile, ret.supplierInvoiceNo) && !(bill && vendMatches(bill.vendorName, bill.vendorMobile, bill.supplierInvoiceNo))) return;
    if (billFilter && !(bill && billMatches(bill))) return;
    let total, tax;
    if (lineFilter) {
      const lines = (ret.items || []).filter(lineMatches);
      if (!lines.length) return;
      total = lines.reduce((t, it) => t + n(it.amount), 0);
      tax = lines.reduce((t, it) => t + n(it.vatAmt), 0);
    } else {
      total = n(ret.total);
      tax = n(ret.totalVat);
    }
    returnsTotal += total; returnsVat += tax; returnsCount += 1;
    const rloc = returnLocationOf(ret, bill);
    bump(byLocation, rloc, locationRow(rloc), (row) => { row.returns = r2(row.returns + total); row.returnsVat = r2(row.returnsVat + tax); row.returnsCount += 1; });
    const rar = bill ? billArea(bill) : areaOf(ret.partyId, ret.partyMobile);
    bump(byArea, rar.key, areaRow(rar.key, rar.name), (row) => { row.returns = r2(row.returns + total); row.returnsVat = r2(row.returnsVat + tax); row.returnsCount += 1; });
    const d = dayOf(ret.returnDate), period = unit === "day" ? d : d.slice(0, 7);
    bump(byPeriod, period, periodRow(period), (row) => { row.returns = r2(row.returns + total); row.returnsVat = r2(row.returnsVat + tax); });
    bump(byDay, d, periodRow(d), (row) => { row.returns = r2(row.returns + total); row.returnsVat = r2(row.returnsVat + tax); });
  });
  // net purchases of each period, the P&L way (the period rows then add up to the KPI)
  [byPeriod, byDay].forEach((m) => m.forEach((row) => { row.netPurchases = r2(row.net - (row.returns - row.returnsVat)); }));
  byLocation.forEach((row) => { row.netPurchases = r2(row.net - (row.returns - row.returnsVat)); });
  byArea.forEach((row) => { row.netPurchases = r2(row.net - (row.returns - row.returnsVat)); row.suppliers = row.suppliers.size; });

  const kpi = {
    count: invoices.length, gross: r2(gross), vat: r2(vat), net: r2(gross - vat), discount: lineFilter ? null : r2(discount),
    avgBill: invoices.length ? r2(gross / invoices.length) : 0, paid: lineFilter ? null : r2(paid), balance: lineFilter ? null : r2(balance), qty: q4(qty),
    returnsTotal: r2(returnsTotal), returnsVat: r2(returnsVat), returnsCount, netPurchases: r2(gross - returnsTotal - (vat - returnsVat)),
  };
  const byAmount = (a, b) => b.amount - a.amount || String(a.name || a.key).localeCompare(String(b.name || b.key));
  const byNet = (a, b) => b.net - a.net || String(a.name || a.key).localeCompare(String(b.name || b.key));
  return {
    kpi, unit, options, lineFilter,
    invoices: invoices.sort((a, b) => b.date.localeCompare(a.date) || String(b.no).localeCompare(String(a.no), undefined, { numeric: true })),
    lines: lines.sort((a, b) => b.date.localeCompare(a.date) || String(b.no).localeCompare(String(a.no), undefined, { numeric: true })),
    byPeriod: [...byPeriod.values()].sort((a, b) => a.period.localeCompare(b.period)),
    byDay: [...byDay.values()].sort((a, b) => a.period.localeCompare(b.period)),
    byVendor: [...byVendor.values()].sort(byAmount),
    byProduct: [...byProduct.values()].sort(byNet),
    byBrand: [...byBrand.values()].sort(byNet),
    byCategory: [...byCategory.values()].sort(byNet),
    byGroup: [...byGroup.values()].sort(byNet),
    byMethod: [...byMethod.values()].sort(byAmount),
    byUser: [...byUser.values()].sort(byAmount),
    byLocation: [...byLocation.values()].sort((a, b) => b.netPurchases - a.netPurchases || a.key.localeCompare(b.key)),
    byLocationProduct: [...byLocationProduct.values()].sort(byNet),
    byArea: [...byArea.values()].sort((a, b) => b.netPurchases - a.netPurchases || a.name.localeCompare(b.name)),
  };
}
