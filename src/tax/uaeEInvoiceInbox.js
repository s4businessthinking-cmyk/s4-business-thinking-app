// Received e-invoices (the shop as buyer, corner 4): a UAE business also receives its suppliers' e-invoices through
// its own ASP. An ASP hands them over in its portal or through its own API; S4 has no named ASP's receive API, so
// the path here is the file: the owner downloads the UBL XML from the ASP and imports it. This module reads that
// XML (PINT AE Invoice / CreditNote), checks it is addressed to this shop, and matches it to the purchase bill
// already entered - by the supplier's bill number, the supplier's TRN and the total. The matched bill keeps the
// e-invoice's identifiers and the XML (receivedEInvoice), which is the record the buyer has to retain.
// Nothing here says the Peppol network delivered anything: the status is "imported from a file", by whom and when.
import { payloadDigest } from "./uaeEInvoice.js";

const num = (v) => parseFloat(String(v ?? "").replace(/,/g, "")) || 0;
const r2 = (v) => Math.round((num(v) + Number.EPSILON) * 100) / 100;
const unesc = (v) => String(v ?? "").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&").trim();
const digits = (v) => String(v ?? "").replace(/[\s-]/g, "");
export const MAX_RECEIVED_XML = 1024 * 1024;

// UBL without its namespace prefixes, so <cbc:ID> and <ID> read the same
const plain = (xml) => String(xml).replace(/<!--[\s\S]*?-->/g, "").replace(/<(\/?)[A-Za-z_][\w.-]*:/g, "<$1");
const block = (xml, tag) => { const m = new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag}>`).exec(xml); return m ? m[1] : ""; };
const blocks = (xml, tag) => [...xml.matchAll(new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag}>`, "g"))].map((m) => m[1]);
const text = (xml, tag) => unesc(block(xml, tag).replace(/<[^>]+>/g, ""));
// the first direct-enough value: a tag's text taken before any nested party / line block starts
const head = (xml) => xml.split(/<(?:AccountingSupplierParty|InvoiceLine|CreditNoteLine)[\s>]/)[0];

function party(xml) {
  const p = block(xml, "Party") || xml;
  const tax = blocks(p, "PartyTaxScheme").map((t) => ({ id: digits(text(t, "CompanyID")), scheme: text(block(t, "TaxScheme"), "ID") }));
  const endpoint = /<EndpointID(?:\s[^>]*schemeID="([^"]*)")?[^>]*>([^<]*)</.exec(p);
  const legal = block(p, "PartyLegalEntity");
  return {
    name: text(legal, "RegistrationName") || text(block(p, "PartyName"), "Name"),
    trn: (tax.find((t) => t.scheme === "VAT" && /^\d{15}$/.test(t.id)) || {}).id || "",
    tin: (tax.find((t) => t.scheme !== "VAT") || {}).id || "",
    endpointScheme: endpoint ? endpoint[1] || "" : "", endpoint: endpoint ? unesc(endpoint[2]) : "",
    licence: text(legal, "CompanyID"), country: text(block(block(p, "PostalAddress"), "Country"), "IdentificationCode"),
  };
}

const PROBLEM = {
  empty: ["ফাইল খালি", "The file is empty"],
  tooLarge: ["ফাইল ১ MB-র বেশি - এটা ই-ইনভয়েস XML নয়", "The file is over 1 MB - not an e-invoice XML"],
  notUbl: ["এটা UBL Invoice / CreditNote XML নয়", "Not a UBL Invoice / CreditNote XML"],
  noId: ["বিল নম্বর নেই", "No document number"],
  noDate: ["তারিখ নেই", "No issue date"],
  noSeller: ["বিক্রেতার নাম / TRN নেই", "No seller name / TRN"],
  noTotal: ["মোট টাকা নেই", "No total amount"],
  notPintAe: ["PINT AE ফরম্যাট নয় (CustomizationID আলাদা) - তবু পড়া গেছে", "Not marked as PINT AE (other CustomizationID) - read anyway"],
  notForShop: ["এই ই-ইনভয়েসের ক্রেতা এই দোকান নয় (TRN / TIN মেলে না)", "This e-invoice is not addressed to this shop (TRN / TIN differ)"],
  selfBilled: ["সেলফ-বিলড ডকুমেন্ট (389 / 261) - S4-এ সেলফ-বিলিং নেই", "Self-billed document (389 / 261) - S4 has no self-billing"],
};
export const inboxProblemText = (id, bn = false) => (PROBLEM[id] ? PROBLEM[id][bn ? 0 : 1] : id);

/**
 * A received UBL XML -> { ok, errors, warnings, doc }.
 * doc: { kind: "invoice" | "credit", typeCode, id, uuid, issueDate, dueDate, currency, customization, seller, buyer,
 *        totals: { taxExclusive, tax, taxInclusive, payable }, lines: [{ name, qty, net }], billingRef, digest }
 */
export function parseReceivedXml(raw) {
  const src = String(raw ?? "");
  if (!src.trim()) return { ok: false, errors: ["empty"], warnings: [], doc: null };
  if (src.length > MAX_RECEIVED_XML) return { ok: false, errors: ["tooLarge"], warnings: [], doc: null };
  const xml = plain(src);
  const rootTag = /<(Invoice|CreditNote)[\s>]/.exec(xml);
  if (!rootTag) return { ok: false, errors: ["notUbl"], warnings: [], doc: null };
  const credit = rootTag[1] === "CreditNote";
  const top = head(xml);
  const totals = block(xml, "LegalMonetaryTotal");
  const taxTotal = blocks(xml.split(/<(?:InvoiceLine|CreditNoteLine)[\s>]/)[0], "TaxTotal")[0] || "";
  const ref = block(block(xml, "BillingReference"), "InvoiceDocumentReference");
  const lineTag = credit ? "CreditNoteLine" : "InvoiceLine";
  const doc = {
    kind: credit ? "credit" : "invoice", typeCode: text(top, credit ? "CreditNoteTypeCode" : "InvoiceTypeCode"),
    id: text(top, "ID"), uuid: text(top, "UUID"), issueDate: text(top, "IssueDate").slice(0, 10), dueDate: text(top, "DueDate").slice(0, 10),
    currency: text(top, "DocumentCurrencyCode") || "AED", customization: text(top, "CustomizationID"), flags: text(top, "ProfileExecutionID"),
    seller: party(block(xml, "AccountingSupplierParty")), buyer: party(block(xml, "AccountingCustomerParty")),
    totals: { taxExclusive: r2(text(totals, "TaxExclusiveAmount")), tax: r2((/<TaxAmount[^>]*>([^<]*)</.exec(taxTotal) || [])[1]), taxInclusive: r2(text(totals, "TaxInclusiveAmount")), payable: r2(text(totals, "PayableAmount")) },
    lines: blocks(xml, lineTag).map((l) => ({ name: text(block(l, "Item"), "Name"), qty: num(text(l, credit ? "CreditedQuantity" : "InvoicedQuantity")), net: r2(text(l, "LineExtensionAmount")) })),
    billingRef: ref ? text(ref, "ID") : "", digest: payloadDigest(src),
  };
  const errors = [];
  if (!doc.id) errors.push("noId");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(doc.issueDate)) errors.push("noDate");
  if (!doc.seller.name && !doc.seller.trn) errors.push("noSeller");
  if (!(doc.totals.taxInclusive > 0) && !block(totals, "TaxInclusiveAmount")) errors.push("noTotal");
  const warnings = [];
  if (!doc.customization.includes("pint:billing-1@ae")) warnings.push("notPintAe");
  if (["389", "261"].includes(doc.typeCode)) warnings.push("selfBilled");
  return { ok: !errors.length, errors, warnings, doc };
}

/** Is the document's buyer this shop? true / false, or null when the XML names no buyer identifier to compare. */
export function addressedToShop(doc, shop) {
  const trn = digits(shop?.trnNumber), tin = digits(shop?.tinNumber) || trn.slice(0, 10);
  const b = doc?.buyer || {};
  const ids = [b.trn, b.tin, b.endpointScheme === "0235" && !/^99000000\d\d$/.test(b.endpoint) ? b.endpoint : ""].map(digits).filter(Boolean);
  if (!ids.length || !trn) return null;
  return ids.some((id) => id === trn || id === tin);
}

const same = (a, b) => String(a ?? "").trim().toLowerCase() === String(b ?? "").trim().toLowerCase() && String(a ?? "").trim() !== "";

/**
 * The purchase bill (or purchase return, for a credit note) a received document belongs to.
 * -> { state: "matched" | "amountDiffers" | "supplierDiffers" | "alreadyLinked" | "notEntered", target, collection, difference }
 * matched: same supplier bill number, the supplier's TRN agrees (or the vendor has none on file) and the totals agree.
 */
export function matchReceived(doc, { purchaseInvoices = [], purchaseReturns = [], vendors = [], shopId = "" } = {}) {
  const credit = doc.kind === "credit";
  const pool = (credit ? purchaseReturns : purchaseInvoices).filter((d) => d && !d.isDeleted && d.status !== "cancelled" && d.status !== "draft" && (!shopId || !d.shopId || d.shopId === shopId));
  const vendorTrn = (d) => digits((vendors.find((v) => v.id === (d.vendorId || d.partyId)) || {}).trnNumber || d.vendorTrn);
  const totalOf = (d) => r2(credit ? d.total : d.grandTotal);
  const collection = credit ? "purchaseReturns" : "purchaseInvoices";
  // a bill is found by the supplier's bill number; a purchase return has no supplier note number of its own, so a
  // credit note is found by the supplier bill it refers to, the return with the same total first
  const byNumber = credit
    ? pool.filter((d) => same(d.supplierInvoiceNo, doc.billingRef)).sort((x, y) => Math.abs(totalOf(x) - doc.totals.taxInclusive) - Math.abs(totalOf(y) - doc.totals.taxInclusive))
    : pool.filter((d) => same(d.supplierInvoiceNo, doc.id));
  if (!byNumber.length) return { state: "notEntered", target: null, collection, difference: 0 };
  const supplierOk = (d) => !doc.seller.trn || !vendorTrn(d) || vendorTrn(d) === doc.seller.trn;
  const target = byNumber.find(supplierOk) || null;
  if (!target) return { state: "supplierDiffers", target: byNumber[0], collection, difference: 0 };
  if (target.receivedEInvoice?.digest && target.receivedEInvoice.digest !== doc.digest) return { state: "alreadyLinked", target, collection, difference: 0 };
  const difference = r2(doc.totals.taxInclusive - totalOf(target));
  return { state: Math.abs(difference) > 0.01 ? "amountDiffers" : "matched", target, collection, difference };
}

/** What is kept on the purchase bill once the owner links a received e-invoice to it. */
export function receivedRecord(doc, raw, { by = "", uid = "", fileName = "", now = new Date() } = {}) {
  return {
    source: "file", fileName: String(fileName || "").slice(0, 160), importedAt: new Date(now).toISOString(), importedBy: by, importedUid: uid,
    id: doc.id, uuid: doc.uuid, typeCode: doc.typeCode, issueDate: doc.issueDate, sellerName: doc.seller.name, sellerTrn: doc.seller.trn,
    taxExclusive: doc.totals.taxExclusive, tax: doc.totals.tax, taxInclusive: doc.totals.taxInclusive, currency: doc.currency,
    digest: doc.digest, xml: String(raw ?? ""),
  };
}
