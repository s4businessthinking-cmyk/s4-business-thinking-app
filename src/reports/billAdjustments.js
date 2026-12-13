// Sales Adjustment / Purchase Adjustment: what each bill gave away or added between its line prices and its total -
// line discount, bill discount, the +/- adjustment (with its reason), round off and, on sales, loyalty points redeemed -
// per bill, per salesman (sales) / user (purchase) and per adjustment reason. The bills come from the analytics hubs
// (buildSalesAnalytics / buildPurchaseAnalytics `invoices`, each carrying `adj` from the functions below), so the
// screen's filters apply. The figures are the bill's own (whole bill), as saved on it.
//
// Sales bill:    subtotal - line discount - bill discount + VAT + adjustment + round off - loyalty redeem = total
// Purchase bill: subtotal - line discount + VAT + adjustment = total (purchase bills have no bill discount or round off)

const r2 = (v) => Math.round(((Number(v) || 0) + Number.EPSILON) * 100) / 100;
const n = (v) => Number(v) || 0;

/** The reason key of an adjustment saved without one. */
export const NO_REASON_KEY = "-";

const lineDiscOf = (items) => r2((items || []).reduce((t, it) => t + n(it.discountAmt), 0));

/** A sales bill's discounts and adjustments as saved on it. */
export function salesBillAdjustments(inv) {
  const items = inv?.items || [];
  const lineDisc = lineDiscOf(items);
  // older bills carry only the total discount: the bill discount is the rest
  const saved = inv?.billDiscount ?? inv?.billDiscAmt;
  const billDisc = r2(saved != null && saved !== "" ? saved : Math.max(0, n(inv?.totalDiscount) - lineDisc));
  const adjustment = r2(inv?.adjustment);
  return {
    subtotal: r2(inv?.subtotal ?? items.reduce((t, it) => t + n(it.qty) * n(it.unitPrice), 0)),
    lineDisc, billDisc, discount: r2(lineDisc + billDisc), vat: r2(inv?.totalVat),
    adjustment, reason: adjustment ? String(inv?.adjustmentReason || "").trim() : "",
    roundOff: r2(inv?.roundOff), redeem: r2(inv?.loyaltyRedeemAmount), total: r2(inv?.grandTotal),
  };
}

/** A purchase bill's discounts and adjustment as saved on it. */
export function purchaseBillAdjustments(inv) {
  const items = inv?.items || [];
  const lineDisc = items.some((it) => it.discountAmt != null) ? lineDiscOf(items) : r2(inv?.totalDiscount);
  const adjustment = r2(inv?.adjustment);
  return {
    subtotal: r2(inv?.subtotal ?? items.reduce((t, it) => t + n(it.qty) * n(it.unitCost), 0)),
    lineDisc, billDisc: 0, discount: lineDisc, vat: r2(inv?.totalTax),
    adjustment, reason: adjustment ? String(inv?.adjustmentReason || "").trim() : "",
    roundOff: 0, redeem: 0, total: r2(inv?.grandTotal),
  };
}

const MONEY = ["subtotal", "lineDisc", "billDisc", "discount", "vat", "adjustment", "adjPlus", "adjMinus", "roundOff", "redeem", "total"];
const blank = (extra) => ({ ...extra, bills: 0, adjusted: 0, ...Object.fromEntries(MONEY.map((k) => [k, 0])) });
const touched = (x) => !!(x.discount || x.adjustment || x.roundOff || x.redeem);
const add = (row, x) => {
  row.bills += 1;
  if (touched(x)) row.adjusted += 1;
  ["subtotal", "lineDisc", "billDisc", "discount", "vat", "adjustment", "roundOff", "redeem", "total"].forEach((k) => { row[k] = r2(row[k] + x[k]); });
  if (x.adjustment > 0) row.adjPlus = r2(row.adjPlus + x.adjustment);
  if (x.adjustment < 0) row.adjMinus = r2(row.adjMinus - x.adjustment);
};

/**
 * invoices: analytics `invoices` ({ id, date, no, customer | vendor, salesman | user, adj }). opts: { kind: "sales" | "purchase" }.
 * -> { rows: bills with any discount / adjustment / round off / redeem, newest first,
 *      byPerson: every salesman / user with bills (bills, adjusted bills, sums), most given first,
 *      byReason: bills with an adjustment grouped by its reason, totals }
 * Money: lineDisc, billDisc, discount (both), adjustment (net +/-), adjPlus / adjMinus (each side, both positive), roundOff, redeem.
 */
export function adjustmentReport(invoices, { kind = "sales" } = {}) {
  const sales = kind === "sales";
  const totals = blank({});
  const people = new Map(), reasons = new Map();
  const rows = [];
  (invoices || []).forEach((inv) => {
    const x = inv.adj;
    if (!x) return;
    add(totals, x);
    const person = String((sales ? inv.salesman : inv.user) || "").trim() || "-";
    if (!people.has(person)) people.set(person, blank({ key: person }));
    add(people.get(person), x);
    if (touched(x)) rows.push({ id: inv.id, date: inv.date, no: inv.no, supplierNo: inv.supplierNo || "", party: sales ? inv.customer : inv.vendor, by: person === "-" ? "" : person, ...x });
    if (x.adjustment) {
      const key = x.reason || NO_REASON_KEY;
      if (!reasons.has(key)) reasons.set(key, { key, reason: x.reason, count: 0, adjPlus: 0, adjMinus: 0, adjustment: 0 });
      const r = reasons.get(key);
      r.count += 1;
      r.adjustment = r2(r.adjustment + x.adjustment);
      if (x.adjustment > 0) r.adjPlus = r2(r.adjPlus + x.adjustment); else r.adjMinus = r2(r.adjMinus - x.adjustment);
    }
  });
  const given = (r) => r.discount + r.adjMinus + r.redeem;
  return {
    rows: rows.sort((a, b) => String(b.date).localeCompare(String(a.date)) || String(b.no).localeCompare(String(a.no), undefined, { numeric: true })),
    byPerson: [...people.values()].sort((a, b) => given(b) - given(a) || b.bills - a.bills || a.key.localeCompare(b.key)),
    byReason: [...reasons.values()].sort((a, b) => Math.abs(b.adjustment) - Math.abs(a.adjustment) || b.count - a.count),
    totals,
  };
}
