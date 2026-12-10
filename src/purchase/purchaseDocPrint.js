// The printed page of a Purchase Order / Goods Received note, following the document's Print Options
// (print/docPrintOptions.js): what to leave off, the covering letter and the terms.
import { generateStatementHTML } from "../print/printDesign.js";
import { coverTextOf, itemLabelOf } from "../print/docPrintOptions.js";
import { docTotals } from "./purchaseDocs.js";

const n2 = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const fq = (v) => String(parseFloat(n2(v).toFixed(4)));
const fm = (v) => n2(v).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const fmtDay = (d) => (d ? String(d).slice(0, 10).split("-").reverse().join("/") : "");

/**
 * @param {object} p
 * @param {object} p.doc the saved order / goods received note
 * @param {"po"|"grn"} p.kind
 * @param {object} p.options the document's Print Options
 * @param {string} p.noKey / p.dateKey which fields hold the number and the date
 */
export function purchaseDocHtml({ doc: r, kind, options: o, title, noKey, dateKey, shopName = "", cur = "AED", vendors = [], bn = false }) {
  const isPO = kind === "po";
  const L = (b, e) => (bn ? b : e);
  const cover = coverTextOf(o);
  const showCost = (isPO || (r.items || []).some((it) => n2(it.unitCost) > 0)) && !o.hideRateAmount;
  const withTax = isPO && !o.hideTax;
  const cols = [{ label: "#" }, { label: "Item" }, { label: "Qty", align: "right" }, { label: "Unit" }, ...(showCost ? [{ label: "Rate", align: "right" }, { label: "Amount", align: "right" }] : [])];
  // With the tax hidden the Amount column carries the tax, so the lines still add up to the total.
  const lineAmount = (it) => n2(it.qty) * n2(it.unitCost) * (isPO && o.hideTax ? 1 + n2(it.taxPerc) / 100 : 1);
  const body = (r.items || []).map((it, i) => [String(i + 1), itemLabelOf(it, o), fq(it.qty), it.unit || "", ...(showCost ? [fm(it.unitCost), fm(lineAmount(it))] : [])]);
  const t = docTotals(r.items || [], isPO);
  const money = (v) => `${o.printCurrency ? `${cur} ` : ""}${fm(v)}`;
  const foot = showCost ? ["", withTax ? `Subtotal ${fm(t.sub)} · VAT ${fm(t.tax)}` : "", "", "", "TOTAL", money(isPO ? t.grand : t.sub)] : null;
  const subtitle = [r[noKey] || "", fmtDay(r[dateKey]), r.refNo ? `Ref ${r.refNo}` : "", isPO && r.expectedDate ? `Expected ${fmtDay(r.expectedDate)}` : "", !isPO && r.supplierRef ? `Supplier DN ${r.supplierRef}` : "", r.purchaseOrderNo ? `PO ${r.purchaseOrderNo}` : "", r.status === "cancelled" ? "CANCELLED" : ""].filter(Boolean).join(" · ");
  const vm = vendors.find((v) => v.id === r.vendorId);
  const partyLines = [];
  if (!o.hideParty && r.vendorName) {
    partyLines.push(`${L("সাপ্লায়ার", "Supplier")}: ${r.vendorName}`);
    const contact = [r.vendorMobile || vm?.mobileNumber, vm?.address, [vm?.area, vm?.city].filter(Boolean).join(", "), vm?.trnNumber ? `TRN ${vm.trnNumber}` : ""].filter(Boolean).join(" · ");
    if (contact) partyLines.push(contact);
  }
  if (!o.hideRemarks && r.note) partyLines.push(r.note);
  return generateStatementHTML({
    shopName: o.hideCompany ? "" : shopName, title, subtitle, partyLine: partyLines.join("\n"), cols, rows: body, foot,
    preface: { salutation: cover.salutation, body: cover.body }, terms: cover.terms,
  });
}
