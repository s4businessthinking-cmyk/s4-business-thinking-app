// Consolidated sales and purchase for the HQ consolidated report: one row per company file (HQ and each branch with its
// own company file), each built by the same rules as the Sales / Purchase Analytics screens of that file
// (buildSalesAnalytics / buildPurchaseAnalytics), so a file's row equals that file's own analytics for the dates.
//
// Stock a branch receives from HQ or from another branch is booked in the branch file as a purchase bill marked
// inter-company (branch-transfer/interCompanyReceiptInvoice.js). Inside the group that is a move, not a purchase:
// the group bought those goods once, from the outside supplier. So each purchase row also shows its inter-company part
// and the group total of outside purchases leaves it out. Sales have no inter-company bills (a transfer is not a sale),
// so the group's sales are the files' sum.

import { buildSalesAnalytics } from "./salesAnalytics.js";
import { buildPurchaseAnalytics } from "./purchaseAnalytics.js";
import { dayOf, inRange, liveReturnsOf } from "./reportFilters.js";

const r2 = (v) => Math.round(((Number(v) || 0) + Number.EPSILON) * 100) / 100;
const n = (v) => Number(v) || 0;

/** A purchase bill for stock received from another company file of the group. */
export const isInterCompanyPurchase = (inv) => !!inv && (inv.interCompanyIn === true || inv.sourceType === "inter_company_in");

const sumRows = (rows, keys) => Object.fromEntries(keys.map((k) => [k, r2(rows.reduce((t, r) => t + n(r[k]), 0))]));
const withShares = (rows, key) => {
  const total = rows.reduce((t, r) => t + n(r[key]), 0);
  return rows.map((r) => ({ ...r, share: total > 0 ? r2((n(r[key]) / total) * 100) : null }));
};

/**
 * data: { salesInvoices, salesReturns, purchaseInvoices, purchaseReturns } of every company file (each doc has shopId).
 * files: [{ shopId, label, kind }] (branch-transfer/branchCompanyFile.js listOwnerCompanyFiles).
 * opts: { from, to, today, products, customers, vendors }.
 * -> { sales: { rows, totals }, purchase: { rows, totals } }
 * sales row: { shopId, label, kind, bills, gross, vat, net, returns, returnsVat, netSales, avgBill, share }
 * purchase row: { ..., bills, gross, vat, net, returns, returnsVat, netPurchases, icBills, interCompany, outside, share }
 *   interCompany = the inter-company bills' net (excl. VAT) less returns made against them; outside = netPurchases - interCompany.
 */
export function consolidatedTrade(data, files, { from = "", to = "", today = "", products = [], customers = [], vendors = [] } = {}) {
  const salesRows = [], purchaseRows = [];
  const icIds = new Set((data?.purchaseInvoices || []).filter(isInterCompanyPurchase).map((inv) => inv.id));
  (files || []).forEach((f) => {
    const base = { shopId: f.shopId, label: f.label || f.shopId, kind: f.kind || "" };
    const opts = { shopId: f.shopId, from, to, today };
    const s = buildSalesAnalytics({ salesInvoices: data?.salesInvoices || [], salesReturns: data?.salesReturns || [], products, customers }, opts);
    salesRows.push({
      ...base, bills: s.kpi.count, gross: r2(s.kpi.gross), vat: r2(s.kpi.vat), net: r2(s.kpi.net),
      returns: r2(s.kpi.returnsTotal), returnsVat: r2(s.kpi.returnsVat), netSales: r2(s.kpi.netSales), avgBill: r2(s.kpi.avgBill),
    });
    const p = buildPurchaseAnalytics({ purchaseInvoices: data?.purchaseInvoices || [], purchaseReturns: data?.purchaseReturns || [], products, vendors }, opts);
    const icBills = p.invoices.filter((inv) => icIds.has(inv.id));
    // returns sent back against an inter-company bill come off its inter-company part
    const icReturns = liveReturnsOf(data?.purchaseReturns, f.shopId)
      .filter((ret) => icIds.has(ret.invoiceId) && inRange(dayOf(ret.returnDate), from, to))
      .reduce((t, ret) => t + n(ret.total) - n(ret.totalVat), 0);
    const interCompany = r2(icBills.reduce((t, inv) => t + n(inv.net), 0) - icReturns);
    purchaseRows.push({
      ...base, bills: p.kpi.count, gross: r2(p.kpi.gross), vat: r2(p.kpi.vat), net: r2(p.kpi.net),
      returns: r2(p.kpi.returnsTotal), returnsVat: r2(p.kpi.returnsVat), netPurchases: r2(p.kpi.netPurchases),
      icBills: icBills.length, interCompany, outside: r2(p.kpi.netPurchases - interCompany),
    });
  });
  const salesTotals = sumRows(salesRows, ["bills", "gross", "vat", "net", "returns", "returnsVat", "netSales"]);
  salesTotals.avgBill = salesTotals.bills ? r2(salesTotals.gross / salesTotals.bills) : 0;
  return {
    sales: { rows: withShares(salesRows, "netSales"), totals: salesTotals },
    purchase: {
      rows: withShares(purchaseRows, "outside"),
      totals: sumRows(purchaseRows, ["bills", "gross", "vat", "net", "returns", "returnsVat", "netPurchases", "icBills", "interCompany", "outside"]),
    },
  };
}
