// Sales analytics for a period: one set of filters over the live sales bills and sales returns, broken down by
// period, customer, product, brand, category, payment method and salesman. Same bills and VAT rule as the P&L
// (accountsCalc): confirmed / partial / paid bills only, no quotations, delivery notes or party opening balances;
// net sales = sales - returns - (VAT on sales - VAT on returns).
// Product amounts: a bill's net (without VAT) is shared over its lines in proportion to each line's net, so bill
// discount, adjustment and round off are spread over the lines and product totals add up to the bill totals.
// Margin: each line's cost is the cost saved on it when the bill was saved (saleCost.js costAtSale x base qty); a line
// saved before that field existed is valued at the product's cost today and counted as estimated. Service lines and
// lines without a product have no cost. Returns take their cost back the same way.
// Item register (lines): every line of the counted bills with its share of the bill (settleLines), so the register adds
// up to the bills' totals.
import { n, r2, dayOf, inRange, liveSalesOf, liveReturnsOf } from "./reportFilters.js";
import { periodUnit } from "./cashFlow.js";
import { itemBaseQty } from "../inventory/unitConversion.js";
import { lineCostOf } from "./saleCost.js";
import { billMoney } from "../returns/returnApplied.js";
import { MAIN_LOCATION_ID } from "../inventory/stockLocations.js";
import { partyAreaLookup } from "./partyArea.js";
import { salesBillAdjustments } from "./billAdjustments.js";

export { billMoney };

const lc = (v) => String(v || "").trim().toLowerCase();
const q4 = (v) => parseFloat((Number(v) || 0).toFixed(4));
const lineNet = (it) => Math.max(0, n(it.lineTotal) - n(it.vatAmt));

/**
 * Item register lines of one bill: each line's share of the bill's net (by the lines' net) and of its VAT (by the
 * lines' own VAT, so a 0% line carries none), the last line taking the rounding so the lines add up to the bill's
 * figures exactly. lines: [{ ..., net, vat }] in bill order -> the same lines with total = net + vat.
 */
export function settleLines(lines, net, vat) {
  if (!lines.length) return lines;
  const last = lines[lines.length - 1];
  last.net = r2(last.net + r2(net) - r2(lines.reduce((t, l) => t + l.net, 0)));
  last.vat = r2(last.vat + r2(vat) - r2(lines.reduce((t, l) => t + l.vat, 0)));
  lines.forEach((l) => { l.total = r2(l.net + l.vat); });
  return lines;
}

/** The godown / location a bill takes stock from (inventory/billLocation.js); a bill without one is the main location. */
export const locationOf = (doc) => String(doc?.locationId || "").trim() || MAIN_LOCATION_ID;
/** A return's location: its bill's (a return follows its bill, as for the salesman), else its own. */
export const returnLocationOf = (ret, bill) => (bill ? locationOf(bill) : locationOf(ret));

/** Status as the user sees it on the bill list: paid, partial or unpaid. */
export const payStatus = (inv) => (inv.status === "paid" ? "paid" : inv.status === "partial" ? "partial" : "unpaid");
export const salesmanOf = (inv) => String(inv.salesmanName || inv.createdByName || "").trim();

/** { cost, margin, marginPct } of a net amount (excl. VAT) and its cost; marginPct is null when there is no net. */
export function marginOf(net, cost) {
  const c = r2(cost), m = r2(n(net) - c);
  return { cost: c, margin: m, marginPct: n(net) !== 0 ? r2((m / n(net)) * 100) : null };
}

/**
 * Margin rows in the chosen order. sort: "" (as built: bills newest first, products by net), "high" (highest margin
 * first), "margin" (lowest margin first), "pct" (lowest margin % first; rows without a % go last). Never mutates.
 */
export function sortMarginRows(list, sort = "") {
  const rows = [...(list || [])];
  if (sort === "high") return rows.sort((x, y) => y.margin - x.margin);
  if (sort === "margin") return rows.sort((x, y) => x.margin - y.margin);
  if (sort === "pct") return rows.sort((x, y) => (x.marginPct ?? Infinity) - (y.marginPct ?? Infinity));
  return rows;
}

function bump(map, key, init, add) {
  const row = map.get(key) || init();
  add(row);
  map.set(key, row);
}

/**
 * data: { salesInvoices, salesReturns, products, customers }.
 * filters: { shopId, from, to, today, customer, item, brand, category, productGroup, method, salesman, type, status, location, area }
 *   area: an area key (partyArea.js: the customer master's area / city / emirate, lower case, or NO_AREA_KEY).
 *   customer: name / mobile text; item: product code / name / brand text; others exact.
 */
export function buildSalesAnalytics(data, filters = {}) {
  const { shopId = "", from = "", to = "", today = "", customer = "", item = "", brand = "", category = "", productGroup = "", method = "", salesman = "", type = "", status = "", location = "", area = "" } = filters;
  const areaOf = partyAreaLookup(data?.customers);
  const billArea = (inv) => areaOf(inv.customerId, inv.customerMobile);
  const productById = new Map((data?.products || []).filter((p) => p?.id).map((p) => [p.id, p]));
  const catOf = (it) => String(productById.get(it.productId)?.category || "").trim();
  const groupOf = (it) => String(productById.get(it.productId)?.productGroup || "").trim();
  const brandOf = (it) => String(it.brand || productById.get(it.productId)?.brand || "").trim();
  const itemQ = lc(item), custQ = lc(customer);
  const lineFilter = !!(itemQ || brand || category || productGroup);
  const lineMatches = (it) => (!itemQ || [it.code, it.name, brandOf(it)].some((v) => lc(v).includes(itemQ)))
    && (!brand || brandOf(it) === brand) && (!category || catOf(it) === category) && (!productGroup || groupOf(it) === productGroup);
  const custMatches = (name, mobile) => !custQ || lc(name).includes(custQ) || lc(mobile).includes(custQ);

  // service lines and lines without a product carry no cost
  const costOfLine = (it) => (it?.productId && !it.isService ? lineCostOf(it, productById.get(it.productId)) : { qty: itemBaseQty(it, productById.get(it.productId)), cost: 0, estimated: false, unknown: false });

  const allSales = liveSalesOf(data?.salesInvoices, shopId).filter((inv) => inv.source !== "openingBalance");
  const options = {
    methods: [...new Set(allSales.map((i) => i.paymentMethod).filter(Boolean))].sort(),
    salesmen: [...new Set(allSales.map(salesmanOf).filter(Boolean))].sort(),
    types: [...new Set(allSales.map((i) => i.invoiceType).filter(Boolean))].sort(),
    locations: [...new Set(allSales.map(locationOf))].sort(),
    areas: [...new Map(allSales.map(billArea).map((x) => [x.key, x.name])).entries()].map(([key, name]) => ({ key, name })).sort((x, y) => x.name.localeCompare(y.name)),
    brands: [...new Set(allSales.flatMap((i) => (i.items || []).map(brandOf)).filter(Boolean))].sort(),
    categories: [...new Set(allSales.flatMap((i) => (i.items || []).map(catOf)).filter(Boolean))].sort(),
    groups: [...new Set(allSales.flatMap((i) => (i.items || []).map(groupOf)).filter(Boolean))].sort(),
  };

  const billFilter = !!(method || salesman || type || status || location || area);
  const billMatches = (inv) => (!method || inv.paymentMethod === method) && (!salesman || salesmanOf(inv) === salesman)
    && (!type || inv.invoiceType === type) && (!status || payStatus(inv) === status) && (!location || locationOf(inv) === location) && (!area || billArea(inv).key === area);
  const sales = allSales.filter((inv) => inRange(dayOf(inv.invoiceDate), from, to) && custMatches(inv.customerName, inv.customerMobile) && billMatches(inv));

  const periodRow = (period) => () => ({ period, count: 0, amount: 0, net: 0, vat: 0, returns: 0, returnsVat: 0, netSales: 0 });
  // employee (salesman) rows: their bills, plus the returns made against their bills (credited to the bill's salesman)
  const salesmanRow = (key) => () => ({ key, count: 0, amount: 0, net: 0, vat: 0, discount: 0, paid: 0, credit: 0, balance: 0, returns: 0, returnsVat: 0, returnsCount: 0, netSales: 0, avgBill: 0,
    salesCost: 0, returnsCost: 0, estimated: false, unknown: false });
  const byProduct = new Map(), byBrand = new Map(), byCategory = new Map(), byGroup = new Map(), byCustomer = new Map(), byMethod = new Map(), bySalesman = new Map(), byPeriod = new Map();
  // always by day, whatever the period unit: the calendar view
  const byDay = new Map();
  // customer x product: the same line shares as the product view, so a customer's cells add up to their net
  const byCustomerProduct = new Map();
  // employee (salesman) x product: the same line shares, so a salesman's cells add up to their net
  const bySalesmanProduct = new Map();
  // location (godown) rows: the bills' net and the returns made against them; location x product: the same line shares
  const locationRow = (key) => () => ({ key, savedName: "", count: 0, amount: 0, net: 0, qty: 0, cost: 0, returns: 0, returnsVat: 0, returnsCount: 0, returnsCost: 0, netSales: 0,
    estimated: false, unknown: false });
  const byLocation = new Map(), byLocationProduct = new Map();
  // area rows (the customer's area): the same figures as a location, plus how many customers bought there
  const areaRow = (key, name) => () => ({ ...locationRow(key)(), name, customers: new Set() });
  const byArea = new Map();
  const invoices = [], lines = [];
  let gross = 0, vat = 0, discount = 0, paid = 0, credit = 0, balance = 0, qty = 0, cost = 0, estimatedLines = 0, unknownLines = 0;
  const allReturns = liveReturnsOf(data?.salesReturns, shopId);
  const firstDate = sales.reduce((d, inv) => (!d || dayOf(inv.invoiceDate) < d ? dayOf(inv.invoiceDate) : d), "");
  const unit = periodUnit(from, to || today, firstDate);

  sales.forEach((inv) => {
    const items = inv.items || [];
    const invNet = n(inv.grandTotal) - n(inv.totalVat);
    const weightAll = items.reduce((t, it) => t + lineNet(it), 0);
    const shareOf = (it) => (weightAll > 0 ? lineNet(it) / weightAll : items.length ? 1 / items.length : 0);
    const matched = lineFilter ? items.filter(lineMatches) : items;
    if (lineFilter && !matched.length) return;
    // With a product filter only the matching lines' share of the bill counts: the net by the lines' net, the VAT by the
    // lines' own VAT (a 0% line takes none of the bill's VAT).
    const vatAll = items.reduce((t, it) => t + n(it.vatAmt), 0);
    const part = lineFilter ? matched.reduce((t, it) => t + shareOf(it), 0) : 1;
    const vatPart = !lineFilter ? 1 : vatAll > 0 ? matched.reduce((t, it) => t + n(it.vatAmt), 0) / vatAll : part;
    const net = r2(invNet * part), tax = r2(n(inv.totalVat) * vatPart), amount = r2(net + tax);
    gross += amount; vat += tax;
    const money = billMoney(inv, allReturns);
    if (!lineFilter) { discount += n(inv.totalDiscount); paid += money.paid; credit += money.credit; balance += money.balance; }

    const cust = String(inv.customerName || "").trim() || "Walk-in";
    const custKey = inv.customerId || `n:${lc(cust)}`;
    const count = (row) => { row.count += 1; row.amount = r2(row.amount + amount); row.net = r2(row.net + net); };
    bump(byCustomer, custKey, () => ({ key: custKey, name: cust, count: 0, amount: 0, net: 0, balance: 0 }), (row) => { count(row); if (!lineFilter) row.balance = r2(row.balance + Math.max(0, n(inv.balanceDue))); });
    bump(byMethod, inv.paymentMethod || "-", () => ({ key: inv.paymentMethod || "-", count: 0, amount: 0, net: 0 }), count);
    const sm = salesmanOf(inv) || "-";
    const loc = locationOf(inv);
    const ar = billArea(inv);
    bump(bySalesman, sm, salesmanRow(sm), (row) => {
      count(row);
      row.vat = r2(row.vat + tax);
      if (!lineFilter) { row.discount = r2(row.discount + n(inv.totalDiscount)); row.paid = r2(row.paid + money.paid); row.credit = r2(row.credit + money.credit); row.balance = r2(row.balance + money.balance); }
    });
    const d = dayOf(inv.invoiceDate), period = unit === "day" ? d : d.slice(0, 7);
    bump(byPeriod, period, periodRow(period), (row) => { count(row); row.vat = r2(row.vat + tax); });
    bump(byDay, d, periodRow(d), (row) => { count(row); row.vat = r2(row.vat + tax); });

    let lineQty = 0, billCost = 0, billEstimated = false, billUnknown = false;
    const billLines = [];
    matched.forEach((it) => {
      const lnNet = r2(invNet * shareOf(it));
      const lineCost = costOfLine(it);
      const pr = productById.get(it.productId);
      billLines.push({ invoiceId: inv.id, date: dayOf(inv.invoiceDate), no: inv.invoiceNo || "", party: cust, salesman: salesmanOf(inv), productId: it.productId || "",
        code: it.code || pr?.code || "", name: it.name || pr?.name || "", brand: brandOf(it), category: catOf(it), group: groupOf(it), qty: q4(it.qty), unit: it.unit || pr?.unit || "", baseQty: q4(lineCost.qty),
        rate: r2(it.unitPrice), discount: r2(it.discountAmt), net: lnNet, vat: r2(n(inv.totalVat) * (vatAll > 0 ? n(it.vatAmt) / vatAll : shareOf(it))),
        cost: r2(lineCost.cost), estimated: lineCost.estimated, unknown: lineCost.unknown, free: it.free === true });
      const q = lineCost.qty;
      lineQty += q;
      billCost += lineCost.cost;
      if (lineCost.estimated) { billEstimated = true; estimatedLines += 1; }
      if (lineCost.unknown) { billUnknown = true; unknownLines += 1; }
      const key = it.productId || `n:${lc(it.code || it.name)}`;
      const p = productById.get(it.productId);
      bump(byProduct, key, () => ({ key, productId: it.productId || "", code: it.code || p?.code || "", name: it.name || p?.name || "", brand: brandOf(it), category: catOf(it), qty: 0, net: 0, bills: 0, cost: 0, estimated: false, unknown: false }),
        (row) => { row.qty = q4(row.qty + q); row.net = r2(row.net + lnNet); row.bills += 1; row.cost += lineCost.cost; row.estimated ||= lineCost.estimated; row.unknown ||= lineCost.unknown; });
      const b = brandOf(it) || "-", c = catOf(it) || "-", g = groupOf(it) || "-";
      bump(byBrand, b, () => ({ key: b, qty: 0, net: 0 }), (row) => { row.qty = q4(row.qty + q); row.net = r2(row.net + lnNet); });
      bump(byCategory, c, () => ({ key: c, qty: 0, net: 0 }), (row) => { row.qty = q4(row.qty + q); row.net = r2(row.net + lnNet); });
      bump(byGroup, g, () => ({ key: g, qty: 0, net: 0 }), (row) => { row.qty = q4(row.qty + q); row.net = r2(row.net + lnNet); });
      bump(byCustomerProduct, `${custKey}\t${key}`, () => ({ row: custKey, product: key, qty: 0, net: 0 }), (row) => { row.qty = q4(row.qty + q); row.net = r2(row.net + lnNet); });
      bump(bySalesmanProduct, `${sm}\t${key}`, () => ({ row: sm, product: key, qty: 0, net: 0 }), (row) => { row.qty = q4(row.qty + q); row.net = r2(row.net + lnNet); });
      bump(byLocationProduct, `${loc}\t${key}`, () => ({ key: `${loc}\t${key}`, locationId: loc, productId: it.productId || "", code: it.code || p?.code || "", name: it.name || p?.name || "", brand: brandOf(it),
        qty: 0, net: 0, bills: 0, cost: 0, estimated: false, unknown: false }),
      (row) => { row.qty = q4(row.qty + q); row.net = r2(row.net + lnNet); row.bills += 1; row.cost += lineCost.cost; row.estimated ||= lineCost.estimated; row.unknown ||= lineCost.unknown; });
    });
    qty += lineQty;
    cost += billCost;
    settleLines(billLines, net, tax).forEach((l) => lines.push(Object.assign(l, marginOf(l.net, l.cost))));
    bump(bySalesman, sm, salesmanRow(sm), (row) => { row.salesCost += billCost; row.estimated ||= billEstimated; row.unknown ||= billUnknown; });
    bump(byLocation, loc, locationRow(loc), (row) => {
      count(row); row.qty = q4(row.qty + lineQty); row.cost += billCost; row.estimated ||= billEstimated; row.unknown ||= billUnknown;
      if (!row.savedName) row.savedName = String(inv.locationName || "").trim();
    });
    bump(byArea, ar.key, areaRow(ar.key, ar.name), (row) => {
      count(row); row.qty = q4(row.qty + lineQty); row.cost += billCost; row.estimated ||= billEstimated; row.unknown ||= billUnknown; row.customers.add(custKey);
    });
    invoices.push({
      // the bill's own discounts and adjustments (whole bill), for the adjustment view
      adj: salesBillAdjustments(inv),
      id: inv.id, no: inv.invoiceNo || "", date: d, customer: cust, salesman: salesmanOf(inv), method: inv.paymentMethod || "", type: inv.invoiceType || "",
      status: payStatus(inv), amount, vat: tax, net, paid: lineFilter ? null : money.paid, credit: lineFilter ? null : money.credit, balance: lineFilter ? null : money.balance, qty: q4(lineQty),
      ...marginOf(net, billCost), estimated: billEstimated, unknown: billUnknown,
    });
  });

  // Returns dated in the period. A return follows its bill: the bill-level filters (payment, salesman, type,
  // status) and the customer filter are checked on the bill it was made against (the bill may be from an earlier
  // period). A return without a live bill only counts when no bill-level filter is set.
  const billById = new Map(allSales.map((inv) => [inv.id, inv]));
  let returnsTotal = 0, returnsVat = 0, returnsCount = 0, returnsCost = 0;
  liveReturnsOf(data?.salesReturns, shopId).forEach((ret) => {
    if (!inRange(dayOf(ret.returnDate), from, to)) return;
    const bill = ret.invoiceId ? billById.get(ret.invoiceId) : null;
    if (!custMatches(ret.partyName, ret.partyMobile) && !(bill && custMatches(bill.customerName, bill.customerMobile))) return;
    if (billFilter && !(bill && billMatches(bill))) return;
    let total, tax;
    const costLines = lineFilter ? (ret.items || []).filter(lineMatches) : ret.items || [];
    if (lineFilter) {
      const lines = costLines;
      if (!lines.length) return;
      total = lines.reduce((t, it) => t + n(it.amount), 0);
      tax = lines.reduce((t, it) => t + n(it.vatAmt), 0);
    } else {
      total = n(ret.total);
      tax = n(ret.totalVat);
    }
    returnsTotal += total; returnsVat += tax; returnsCount += 1;
    const rsm = (bill && salesmanOf(bill)) || "-";
    bump(bySalesman, rsm, salesmanRow(rsm), (row) => { row.returns = r2(row.returns + total); row.returnsVat = r2(row.returnsVat + tax); row.returnsCount += 1; });
    const rloc = returnLocationOf(ret, bill);
    bump(byLocation, rloc, locationRow(rloc), (row) => { row.returns = r2(row.returns + total); row.returnsVat = r2(row.returnsVat + tax); row.returnsCount += 1; });
    // a return follows its bill's customer, else the customer named on the return
    const rar = bill ? billArea(bill) : areaOf(ret.partyId, ret.partyMobile);
    bump(byArea, rar.key, areaRow(rar.key, rar.name), (row) => { row.returns = r2(row.returns + total); row.returnsVat = r2(row.returnsVat + tax); row.returnsCount += 1; });
    costLines.forEach((it) => {
      const c = costOfLine(it);
      returnsCost += c.cost;
      bump(byLocation, rloc, locationRow(rloc), (row) => { row.returnsCost += c.cost; row.estimated ||= c.estimated; row.unknown ||= c.unknown; });
      bump(byArea, rar.key, areaRow(rar.key, rar.name), (row) => { row.returnsCost += c.cost; row.estimated ||= c.estimated; row.unknown ||= c.unknown; });
      bump(bySalesman, rsm, salesmanRow(rsm), (row) => { row.returnsCost += c.cost; row.estimated ||= c.estimated; row.unknown ||= c.unknown; });
      if (c.estimated) estimatedLines += 1;
      if (c.unknown) unknownLines += 1;
    });
    const d = dayOf(ret.returnDate), period = unit === "day" ? d : d.slice(0, 7);
    bump(byPeriod, period, periodRow(period), (row) => { row.returns = r2(row.returns + total); row.returnsVat = r2(row.returnsVat + tax); });
    bump(byDay, d, periodRow(d), (row) => { row.returns = r2(row.returns + total); row.returnsVat = r2(row.returnsVat + tax); });
  });
  // each employee's net sales the P&L way, so their rows add up to the KPI; money on the bill is not shown under a product filter
  bySalesman.forEach((row) => {
    row.netSales = r2(row.net - (row.returns - row.returnsVat));
    row.avgBill = row.count ? r2(row.amount / row.count) : 0;
    // margin the KPI way: net sales after returns less (cost sold - cost of what came back)
    Object.assign(row, marginOf(row.netSales, row.salesCost - row.returnsCost));
    row.salesCost = r2(row.salesCost); row.returnsCost = r2(row.returnsCost);
    if (lineFilter) { row.discount = null; row.paid = null; row.credit = null; row.balance = null; }
  });
  // net sales of each period, the P&L way (the period rows then add up to the KPI)
  [byPeriod, byDay].forEach((m) => m.forEach((row) => { row.netSales = r2(row.net - (row.returns - row.returnsVat)); }));

  const kpi = {
    count: invoices.length, gross: r2(gross), vat: r2(vat), net: r2(gross - vat), discount: lineFilter ? null : r2(discount),
    avgBill: invoices.length ? r2(gross / invoices.length) : 0, paid: lineFilter ? null : r2(paid), credit: lineFilter ? null : r2(credit), balance: lineFilter ? null : r2(balance), qty: q4(qty),
    returnsTotal: r2(returnsTotal), returnsVat: r2(returnsVat), returnsCount, netSales: r2(gross - returnsTotal - (vat - returnsVat)),
    salesCost: r2(cost), returnsCost: r2(returnsCost), estimatedLines, unknownLines,
  };
  // margin on net sales after returns: cost = what was sold less what came back, each at the cost it was sold at
  Object.assign(kpi, marginOf(kpi.netSales, cost - returnsCost));
  byProduct.forEach((row) => Object.assign(row, marginOf(row.net, row.cost)));
  byLocationProduct.forEach((row) => Object.assign(row, marginOf(row.net, row.cost)));
  // a location's margin is on its net sales after returns, like the KPI
  byLocation.forEach((row) => { row.netSales = r2(row.net - (row.returns - row.returnsVat)); Object.assign(row, marginOf(row.netSales, row.cost - row.returnsCost)); });
  byArea.forEach((row) => { row.netSales = r2(row.net - (row.returns - row.returnsVat)); Object.assign(row, marginOf(row.netSales, row.cost - row.returnsCost)); row.customers = row.customers.size; });
  const byAmount = (a, b) => b.amount - a.amount || String(a.name || a.key).localeCompare(String(b.name || b.key));
  const byNet = (a, b) => b.net - a.net || String(a.name || a.key).localeCompare(String(b.name || b.key));
  return {
    kpi, unit, options, lineFilter,
    invoices: invoices.sort((a, b) => b.date.localeCompare(a.date) || String(b.no).localeCompare(String(a.no), undefined, { numeric: true })),
    lines: lines.sort((a, b) => b.date.localeCompare(a.date) || String(b.no).localeCompare(String(a.no), undefined, { numeric: true })),
    byPeriod: [...byPeriod.values()].sort((a, b) => a.period.localeCompare(b.period)),
    byDay: [...byDay.values()].sort((a, b) => a.period.localeCompare(b.period)),
    byCustomer: [...byCustomer.values()].sort(byAmount),
    byProduct: [...byProduct.values()].sort(byNet),
    byBrand: [...byBrand.values()].sort(byNet),
    byCategory: [...byCategory.values()].sort(byNet),
    byGroup: [...byGroup.values()].sort(byNet),
    byMethod: [...byMethod.values()].sort(byAmount),
    bySalesman: [...bySalesman.values()].sort(byAmount),
    byCustomerProduct: [...byCustomerProduct.values()],
    bySalesmanProduct: [...bySalesmanProduct.values()],
    byLocation: [...byLocation.values()].sort((a, b) => b.netSales - a.netSales || a.key.localeCompare(b.key)),
    byLocationProduct: [...byLocationProduct.values()].sort(byNet),
    byArea: [...byArea.values()].sort((a, b) => b.netSales - a.netSales || a.name.localeCompare(b.name)),
  };
}
