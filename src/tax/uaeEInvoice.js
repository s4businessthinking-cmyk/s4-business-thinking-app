// UAE e-invoicing (Peppol PINT AE): builds the structured e-invoice of a tax invoice, and the e-credit note of a sales
// return / value note, from the documents S4 already keeps - no second bill engine. The UAE model is the Peppol
// "5-corner" one: the shop (corner 1) hands the UBL 2.1 XML to its Accredited Service Provider (ASP, corner 2), which
// runs the official PINT AE validation, delivers it to the buyer's ASP and reports it to the FTA. S4 does the local half:
//   1. the document model with the fields the format needs (seller / buyer identifiers, address and emirate, lines,
//      VAT category and amount per line, VAT breakdown, totals, due date, payment means, reference to the original bill);
//   2. scope (a sale to a consumer is outside this phase) and readiness checks the shop can fix (each reason BN + EN);
//   3. the UBL XML payload (Invoice 380 / CreditNote 381);
//   4. a status kept on the document (eInvoice: draft / ready / blocked / queued for the ASP, then submitted /
//      accepted / rejected once the shop's own ASP answered - see uaeEInvoiceAsp.js; nothing here talks to a
//      government service, and nothing is ever marked cleared). No QR code: the UAE system does not ask for one.
// Checked against PINT AE Billing 1.0.4 (2026-06-02), the MoF "UAE Electronic Invoice Mandatory Fields" V1.1
// (28-Oct-2026) and the MoF Guidelines V2.1 (25-Nov-2026); see docs/UAE_EINVOICE_GAP_2026-12-14.md.

const num = (v) => parseFloat(String(v ?? "").replace(/,/g, "")) || 0;
const r2 = (v) => Math.round((num(v) + Number.EPSILON) * 100) / 100;
const r4 = (v) => Math.round((num(v) + Number.EPSILON) * 10000) / 10000;
const clean = (v) => String(v ?? "").trim();
const day = (v) => String(v || "").slice(0, 10);

export const PINT_AE_VERSION = "1.0.4";
export const PINT_AE_CUSTOMIZATION = "urn:peppol:pint:billing-1@ae-1";
export const PINT_PROFILE = "urn:peppol:bis:billing";
// Participant identifier scheme for UAE TINs (the 10-digit Tax Identification Number: the first 10 digits of the TRN)
export const UAE_ENDPOINT_SCHEME = "0235";
// Predefined buyer endpoints of the PINT AE BIS (section 1.5.3): the document is reported to the FTA only, the
// buyer gets the bill outside the network (PDF / print).
export const ENDPOINT_NOT_PARTICIPANT = "9900000098"; // buyer not on the e-invoicing system / no participant id
export const ENDPOINT_EXPORT = "9900000099"; // export, receiver not registered in Peppol
// Invoice transaction type flags (BTAE-02), one digit each, in this order: free trade zone, deemed supply, profit
// margin scheme, summary invoice, continuous supply, disclosed agent billing, supply through e-commerce, exports.
// S4's bills carry no field for the first seven; exports is raised for a zero-rated bill to a buyer outside the UAE.
export const DEFAULT_TRANSACTION_FLAGS = "00000000";
export const EXPORT_TRANSACTION_FLAGS = "00000001";
export const EINVOICE_STATUSES = ["draft", "ready", "blocked", "queued", "submitted", "accepted", "rejected"];
// Statuses set only from the ASP's reply; a later bill change does not undo them (the panel shows the change).
export const SENT_STATUSES = ["submitted", "accepted"];
export const EMIRATE_CODES = { "Abu Dhabi": "AUH", Dubai: "DXB", Sharjah: "SHJ", Ajman: "AJM", "Umm Al Quwain": "UAQ", "Ras Al Khaimah": "RAK", Fujairah: "FUJ" };
// Credit note reason codes (BTAE-03): a goods return, and a value note (consideration changed)
export const CREDIT_REASON = { goods: "DL8.61.1.D", value: "DL8.61.1.C" };
// Payment means (UNCL4461 as used in AE). A bank transfer needs the payee account in the XML (IBR-192-AE), which
// the shop record does not hold, so bank and credit sales go out as 1 "instrument not defined".
const PAYMENT_MEANS = { cash: ["10", "In cash"], card: ["54", "Credit card"], cheque: ["20", "Cheque"] };
const LIVE = ["confirmed", "partial", "paid"];

export const emirateCode = (name) => {
  const v = clean(name);
  if (!v) return "";
  if (Object.values(EMIRATE_CODES).includes(v.toUpperCase())) return v.toUpperCase();
  const hit = Object.keys(EMIRATE_CODES).find((k) => k.toLowerCase() === v.toLowerCase());
  return hit ? EMIRATE_CODES[hit] : "";
};
const digits = (v) => clean(v).replace(/[\s-]/g, "");
const trnOk = (v) => /^\d{15}$/.test(digits(v));
const tinOk = (v) => /^\d{10}$/.test(digits(v));
/** ISO country code of a master's free-text country: empty / UAE spellings -> AE, a 2-letter code as typed, else "". */
export function countryCode(v) {
  const t = clean(v).toUpperCase().replace(/\./g, "");
  if (!t || ["AE", "UAE", "UNITED ARAB EMIRATES", "EMIRATES"].includes(t)) return "AE";
  return /^[A-Z]{2}$/.test(t) ? t : "";
}
/** VAT category of a line: S standard (5%), Z zero-rated; anything else is not a rate S4 can put on a UAE e-invoice. */
export const vatCategory = (perc) => (Math.abs(num(perc) - 5) < 1e-6 ? "S" : Math.abs(num(perc)) < 1e-6 ? "Z" : "");

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function fnv(text, seed) {
  let h = seed >>> 0;
  for (let i = 0; i < text.length; i += 1) { h ^= text.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return h.toString(16).padStart(8, "0");
}
/** The document's unique identifier (BTAE-07): its own id when that is a UUID, else a fixed one worked out from it. */
export function documentUuid(collection, id, shopId = "") {
  if (UUID.test(clean(id))) return clean(id).toLowerCase();
  const key = `${shopId}|${collection}|${id}`;
  const h = [0x811c9dc5, 0x01000193, 0x9e3779b9, 0x85ebca6b].map((seed) => fnv(key, seed)).join("");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-8${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

const REASON = {
  sellerTrn: ["দোকানের TRN (১৫ সংখ্যা) নেই - সেটিংস > দোকানের তথ্য", "Shop TRN (15 digits) missing - Settings > Shop info"],
  sellerTin: ["দোকানের TIN ১০ সংখ্যার হতে হবে - সেটিংস > দোকানের তথ্য (খালি রাখলে TRN-এর প্রথম ১০ সংখ্যা)", "The shop TIN must be 10 digits - Settings > Shop info (empty = the first 10 digits of the TRN)"],
  sellerName: ["দোকানের নাম নেই", "Shop name missing"],
  sellerAddress: ["দোকানের ঠিকানা নেই - সেটিংস > দোকানের তথ্য", "Shop address missing - Settings > Shop info"],
  sellerEmirate: ["দোকানের এমিরেট নেই - সেটিংস > দোকানের তথ্য", "Shop emirate missing - Settings > Shop info"],
  sellerLicence: ["দোকানের ট্রেড লাইসেন্স নম্বর নেই - সেটিংস > দোকানের তথ্য", "Shop trade licence number missing - Settings > Shop info"],
  sellerLicenceAuthority: ["ট্রেড লাইসেন্স কোন কর্তৃপক্ষ দিয়েছে লিখুন (যেমন Dubai Economy and Tourism) - সেটিংস > দোকানের তথ্য", "Enter the authority that issued the trade licence (e.g. Dubai Economy and Tourism) - Settings > Shop info"],
  notTax: ["এটা ট্যাক্স ইনভয়েস নয় (শুধু ট্যাক্স ইনভয়েসের ই-ইনভয়েস হয়)", "Not a tax invoice (only tax invoices are e-invoiced)"],
  buyerKind: ["কাস্টমার ব্যবসা না সাধারণ ভোক্তা বোঝা যাচ্ছে না - কাস্টমার মাস্টারে TRN / TIN / ট্রেড লাইসেন্স দিন (VAT-নিবন্ধিত না হলেও ব্যবসা ই-ইনভয়েসের ভেতরে), অথবা 'সাধারণ ভোক্তা (B2C)' টিক দিন", "Cannot tell whether the customer is a business or a consumer - add the TRN / TIN / trade licence on the customer master (a business is in scope even when not VAT-registered), or tick 'Individual consumer (B2C)'"],
  buyerTrn: ["কাস্টমারের TRN ১৫ সংখ্যার হতে হবে - কাস্টমার মাস্টারে ঠিক করুন বা খালি করুন", "The customer's TRN must be 15 digits - correct it on the customer master or clear it"],
  buyerTin: ["কাস্টমারের TIN ১০ সংখ্যার হতে হবে - কাস্টমার মাস্টারে ঠিক করুন বা খালি করুন", "The customer's TIN must be 10 digits - correct it on the customer master or clear it"],
  buyerEndpoint: ["কাস্টমারের Peppol ঠিকানা 'স্কিম:আইডি' আকারে লিখুন (যেমন 0088:1234567890123)", "Write the customer's Peppol address as 'scheme:id' (e.g. 0088:1234567890123)"],
  buyerId: ["ক্রেতার কোনো শনাক্তকারী নম্বর নেই - কাস্টমার মাস্টারে TRN, TIN বা ট্রেড লাইসেন্স / কোম্পানি রেজিস্ট্রেশন নম্বর দিন", "The buyer has no identifier - add the TRN, TIN or trade licence / company registration number on the customer master"],
  buyerCountry: ["কাস্টমারের দেশ ২ অক্ষরের কোডে লিখুন (যেমন SA, OM, IN) - কাস্টমার মাস্টার", "Write the customer's country as a 2-letter code (e.g. SA, OM, IN) - customer master"],
  buyerName: ["কাস্টমারের নাম নেই", "Customer name missing"],
  buyerAddress: ["কাস্টমারের ঠিকানা নেই - কাস্টমার মাস্টারে দিন", "Customer address missing - add it on the customer master"],
  buyerCity: ["কাস্টমারের শহর / এলাকা নেই - কাস্টমার মাস্টারে দিন", "Customer city / area missing - add it on the customer master"],
  buyerEmirate: ["কাস্টমারের এমিরেট নেই - কাস্টমার মাস্টারে দিন", "Customer emirate missing - add it on the customer master"],
  currency: ["AED ছাড়া অন্য মুদ্রার বিল এখনো সাপোর্ট নেই (AED-তে VAT, বিনিময় হার লাগে)", "Bills in a currency other than AED are not supported yet (they need the VAT in AED and the exchange rate)"],
  noLines: ["কোনো লাইন নেই", "No lines"],
  lineName: ["কোনো লাইনে আইটেমের নাম নেই", "A line has no item name"],
  lineQty: ["কোনো লাইনে পরিমাণ ০", "A line has quantity 0"],
  vatRate: ["VAT হার ৫% বা ০% নয় এমন লাইন আছে", "A line has a VAT rate other than 5% or 0%"],
  exemptChoice: ["দোকানের VAT রিটার্নে ০% বিক্রি 'VAT-মুক্ত (Exempt)' ধরা আছে; S4 ০% লাইন শুধু 'Zero rated' হিসেবে পাঠাতে পারে - Exempt / Out of scope বিল ASP-র পোর্টালে বানান", "The shop's VAT return treats 0% sales as exempt; S4 can send a 0% line only as zero-rated - issue exempt / out-of-scope bills on the ASP's portal"],
  totals: ["লাইনের যোগফল বিলের মোটের সাথে মেলে না", "The lines do not add up to the bill total"],
  vatTotal: ["লাইনের VAT বিলের VAT-এর সাথে মেলে না", "The line VAT does not add up to the bill VAT"],
  mixedAdjustment: ["বিলের সমন্বয় / ছাড় একাধিক VAT হারে ভাগ করা যায় না", "A bill-level adjustment cannot be split across VAT rates"],
  future: ["তারিখ ভবিষ্যতে", "The date is in the future"],
  noOriginal: ["মূল বিল পাওয়া যায়নি", "The original bill was not found"],
  originalNotTax: ["মূল বিল ট্যাক্স ইনভয়েস নয়", "The original bill is not a tax invoice"],
  // not blocking: what the shop still has to do by hand
  noParticipant: ["কাস্টমারের TIN জানা নেই: XML-এ নির্ধারিত ঠিকানা 0235:9900000098 বসেছে - ASP শুধু FTA-তে রিপোর্ট করবে, কাস্টমারকে বিলের PDF / প্রিন্ট আলাদা দিন; TIN পেলে কাস্টমার মাস্টারে লিখুন", "The customer's TIN is not known: the XML carries the predefined address 0235:9900000098 - the ASP only reports it to the FTA, give the customer the bill as PDF / print yourself; add the TIN on the customer master when you get it"],
  exportEndpoint: ["রপ্তানি বিল, ক্রেতার Peppol ঠিকানা নেই: 0235:9900000099 বসেছে - ASP FTA-তে রিপোর্ট করবে, ক্রেতাকে বিলের PDF ইমেইলে দিন", "Export bill and the buyer has no Peppol address: 0235:9900000099 is used - the ASP reports it to the FTA, email the bill as PDF to the buyer"],
  foreignNotExport: ["বিদেশি ক্রেতা কিন্তু বিলে ৫% VAT আছে, তাই রপ্তানি ধরা হয়নি; 0235:9900000098 বসেছে - ক্রেতাকে বিলের PDF আলাদা দিন", "Buyer outside the UAE but the bill has 5% VAT, so it is not sent as an export; 0235:9900000098 is used - give the buyer the bill as PDF yourself"],
  cancelledAfterSend: ["এই বিল ASP-তে পাঠানোর পরে বাতিল করা হয়েছে। ই-ইনভয়েস বাতিল করা যায় না - সেলস রিটার্ন / ভ্যালু নোট (ক্রেডিট নোট) বানিয়ে পাঠান", "This bill was cancelled after it went to the ASP. An e-invoice cannot be cancelled - issue a sales return / value note (credit note) and send that"],
  changedAfterSend: ["পাঠানোর পরে বিল বদলেছে। পাঠানো ই-ইনভয়েস বদলায় না - পার্থক্যের জন্য ক্রেডিট নোট বা নতুন বিল দিন", "The bill changed after it was sent. The e-invoice that went out does not change - issue a credit note or a new bill for the difference"],
  b2c: ["সাধারণ ভোক্তার কাছে বিক্রি (B2C) - এই পর্যায়ে ই-ইনভয়েসের বাইরে, পাঠাতে হবে না", "Sale to a consumer (B2C) - outside this e-invoicing phase, nothing to send"],
};
export const reasonText = (id, bn = false) => (REASON[id] ? REASON[id][bn ? 0 : 1] : id);

const seller = (shop) => {
  const trn = digits(shop?.trnNumber);
  return {
    name: clean(shop?.companyName), trn, tin: digits(shop?.tinNumber) || trn.slice(0, 10), address: clean(shop?.address || shop?.area), city: clean(shop?.city || shop?.area || shop?.emirate),
    emirate: emirateCode(shop?.emirate), country: "AE", licence: clean(shop?.tradeLicenseNumber), licenceAuthority: clean(shop?.tradeLicenseAuthority),
  };
};

/**
 * The buyer of a bill and how the e-invoice reaches them.
 * kind: "consumer" (B2C - outside this phase) | "business" | "unknown" (a master customer with no business identifier).
 * endpoint: { scheme, id, via: "peppol" | "tin" | "notParticipant" | "export" }.
 */
function buyer(doc, customer, { exportable = false } = {}) {
  const trn = digits(customer?.trnNumber || doc?.customerTrn);
  const tinTyped = digits(customer?.tinNumber);
  const licence = clean(customer?.tradeLicenseNumber);
  const country = countryCode(customer?.country);
  const peppol = clean(customer?.eInvoiceEndpoint);
  const inMaster = !!(customer || doc?.customerId);
  const consumer = !!customer?.eInvoiceConsumer || (!inMaster && !trn);
  const kind = consumer ? "consumer" : trn || tinTyped || licence || peppol || (country && country !== "AE") ? "business" : "unknown";
  const foreign = !!country && country !== "AE";
  const tin = tinTyped || (!foreign ? trn.slice(0, 10) : "");
  const m = /^(\d{4}):(\S+)$/.exec(peppol);
  const endpoint = m ? { scheme: m[1], id: m[2], via: "peppol" }
    : !foreign && tinOk(tin) ? { scheme: UAE_ENDPOINT_SCHEME, id: tin, via: "tin" }
    : foreign && exportable ? { scheme: UAE_ENDPOINT_SCHEME, id: ENDPOINT_EXPORT, via: "export" }
    : { scheme: UAE_ENDPOINT_SCHEME, id: ENDPOINT_NOT_PARTICIPANT, via: "notParticipant" };
  return {
    kind, foreign, name: clean(customer?.customerName || doc?.customerName), trn, tin, tinTyped, peppol, endpoint,
    address: clean(customer?.address || doc?.customerAddress), city: clean(customer?.city || customer?.area || (foreign ? "" : customer?.emirate)),
    emirate: emirateCode(customer?.emirate), region: clean(customer?.emirate || customer?.area || customer?.city), country, countryRaw: clean(customer?.country),
    licence, licenceAuthority: clean(customer?.tradeLicenseAuthority),
  };
}

/** Lines of a tax invoice: net (after line discount, before VAT), VAT, category. */
function invoiceLines(inv) {
  return (inv.items || []).map((it, i) => {
    const qty = num(it.qty), vat = r2(it.vatAmt), net = r2(num(it.lineTotal) - vat), disc = r2(it.discountAmt);
    return { id: String(i + 1), name: clean(it.name), code: clean(it.code), unit: clean(it.unit) || "Pcs", qty, net, discount: disc, price: qty > 0 ? r4((net + disc) / qty) : 0, vatPerc: num(it.vatPerc), vat, category: vatCategory(it.vatPerc) };
  });
}

/** Lines of a credit note: a goods return takes its lines from the bill (pro rata); a value note is one money line. */
function creditLines(ret, inv) {
  if (ret.noteType === "value" || !(ret.items || []).length) {
    const vat = r2(ret.totalVat), net = r2(num(ret.total) - vat);
    const perc = net > 0 && vat > 0 ? Math.round((vat / net) * 10000) / 100 : 0;
    return [{ id: "1", name: clean(ret.reason || ret.note) || `Credit on ${inv?.invoiceNo || ""}`.trim(), code: "", unit: "Pcs", qty: 1, net, discount: 0, price: net, vatPerc: perc, vat, category: vatCategory(perc) }];
  }
  const src = inv?.items || [];
  return (ret.items || []).map((it, i) => {
    const line = src[Number(it.lineIndex)] || {};
    const sold = num(line.qty) || 1, qty = num(it.qty), share = qty / sold;
    const vat = r2(num(line.vatAmt) * share), net = r2((num(line.lineTotal) - num(line.vatAmt)) * share);
    return { id: String(i + 1), name: clean(line.name || it.name), code: clean(line.code || it.code), unit: clean(line.unit) || "Pcs", qty, net, discount: 0, price: qty > 0 ? r4(net / qty) : 0, vatPerc: num(line.vatPerc), vat, category: vatCategory(line.vatPerc) };
  });
}

function paymentMeans(doc) {
  const m = String(doc?.paymentMethod || "").toLowerCase();
  const hit = m.includes("cash") ? PAYMENT_MEANS.cash : m.includes("card") ? PAYMENT_MEANS.card : m.includes("cheque") || m.includes("check") ? PAYMENT_MEANS.cheque : null;
  return hit ? { code: hit[0], name: hit[1] } : { code: "1", name: "Instrument not defined" };
}

/**
 * The e-document of a sales invoice (kind "invoice") or sales return / value note (kind "credit").
 * -> { kind, typeCode, id, uuid, issueDate, dueDate, currency, flags, seller, buyer, lines, allowance, breakdown, totals,
 *      paymentMeans, creditReason, billingRef, source }
 */
export function buildEDocument({ kind = "invoice", doc, original = null, shop, customer = null }) {
  const credit = kind === "credit";
  const inv = credit ? original : doc;
  const lines = credit ? creditLines(doc, original) : invoiceLines(doc);
  const totalVat = r2(doc.totalVat);
  const grand = r2(credit ? doc.total : doc.grandTotal);
  const taxExclusive = r2(grand - totalVat);
  const lineNet = r2(lines.reduce((t, l) => t + l.net, 0));
  // bill-level adjustment / discount after the lines (an allowance when negative, a charge when positive)
  const adjust = r2(taxExclusive - lineNet);
  const cats = [...new Set(lines.map((l) => `${l.category}|${l.vatPerc}`))];
  const allowance = Math.abs(adjust) >= 0.005 ? { amount: Math.abs(adjust), charge: adjust > 0, category: lines[0]?.category || "", vatPerc: lines[0]?.vatPerc || 0, reason: adjust > 0 ? "Adjustment" : "Discount" } : null;
  const breakdown = cats.map((key) => {
    const [category, perc] = key.split("|");
    const ls = lines.filter((l) => `${l.category}|${l.vatPerc}` === key);
    const taxable = r2(ls.reduce((t, l) => t + l.net, 0) + (allowance && cats.length === 1 ? (allowance.charge ? allowance.amount : -allowance.amount) : 0));
    // with a bill-level discount / charge the bill's VAT is worked out on the adjusted total, so it is the category's tax
    const tax = allowance && cats.length === 1 ? totalVat : r2(ls.reduce((t, l) => t + l.vat, 0));
    return { category, vatPerc: num(perc), taxable, tax };
  });
  // An export for the e-invoice: the buyer is outside the UAE and nothing on the bill carries UAE VAT.
  const exportable = lines.length > 0 && lines.every((l) => l.category === "Z");
  const b = buyer(inv || doc, customer, { exportable });
  const isExport = b.foreign && exportable;
  const issueDate = day(credit ? doc.returnDate : doc.invoiceDate);
  const collection = credit ? "salesReturns" : "salesInvoices";
  return {
    kind, typeCode: credit ? "381" : "380", id: clean(credit ? doc.returnNo : doc.invoiceNo), uuid: documentUuid(collection, doc.id, doc.shopId || shop?.id || ""), issueDate,
    // the payment due date is asked for even on a spot sale: then it is the bill's own date
    dueDate: credit ? "" : (day(doc.dueDate) >= issueDate ? day(doc.dueDate) : issueDate),
    currency: clean(inv?.currency || doc.currency || "AED").toUpperCase() || "AED", flags: isExport ? EXPORT_TRANSACTION_FLAGS : DEFAULT_TRANSACTION_FLAGS, isExport,
    seller: seller(shop), buyer: b, lines, allowance, breakdown,
    // the amount due is the bill's total: money taken at the counter is not an advance payment (PINT AE "paid amount")
    totals: { lineNet, taxExclusive, tax: totalVat, taxInclusive: grand, payable: grand, paid: credit ? 0 : r2(doc.amountPaid), lineVat: r2(lines.reduce((t, l) => t + l.vat, 0)) },
    paymentMeans: credit ? null : paymentMeans(doc), creditReason: credit ? (doc.noteType === "value" || !(doc.items || []).length ? CREDIT_REASON.value : CREDIT_REASON.goods) : "",
    billingRef: credit && original ? { id: clean(original.invoiceNo), issueDate: day(original.invoiceDate) } : null,
    note: clean(credit ? doc.reason || doc.note : doc.note),
    noVatBox: String(shop?.taxSettings?.vat201NoVatBox || shop?.vat201NoVatBox || ""),
    source: { collection, id: doc.id },
  };
}

/** in: an e-invoice is due | b2c: a sale to a consumer - outside this phase, nothing to check or send. */
export const eInvoiceScope = (edoc) => (edoc.buyer.kind === "consumer" ? "b2c" : "in");

/** Readiness: [] = Ready; else reason ids (reasonText() gives BN / EN). A B2C sale has none - see eInvoiceScope. */
export function eInvoiceProblems(edoc, { doc, original = null, today = "" }) {
  if (eInvoiceScope(edoc) === "b2c") return [];
  const out = [];
  const s = edoc.seller, b = edoc.buyer;
  if (!trnOk(s.trn)) out.push("sellerTrn");
  else if (!tinOk(s.tin)) out.push("sellerTin");
  if (!s.name) out.push("sellerName");
  if (!s.address) out.push("sellerAddress");
  if (!s.emirate) out.push("sellerEmirate");
  if (!s.licence) out.push("sellerLicence");
  else if (!s.licenceAuthority) out.push("sellerLicenceAuthority");
  if (edoc.kind === "credit") {
    if (!original) out.push("noOriginal");
    else if (original.invoiceType !== "tax") out.push("originalNotTax");
  } else if (doc.invoiceType !== "tax") out.push("notTax");
  if (b.kind === "unknown") out.push("buyerKind");
  if (b.trn && !trnOk(b.trn)) out.push("buyerTrn");
  if (b.tinTyped && !tinOk(b.tinTyped)) out.push("buyerTin");
  if (b.peppol && b.endpoint.via !== "peppol") out.push("buyerEndpoint");
  if (!b.country) out.push("buyerCountry");
  // a predefined address needs some identifier of the buyer in the XML (IBR-135-AE)
  else if (b.kind === "business" && b.endpoint.via !== "peppol" && !b.trn && !tinOk(b.tin) && !b.licence) out.push("buyerId");
  if (!b.name) out.push("buyerName");
  if (!b.address) out.push("buyerAddress");
  if (b.country === "AE" ? !b.emirate : !b.city) out.push(b.country === "AE" ? "buyerEmirate" : "buyerCity");
  if (edoc.currency !== "AED") out.push("currency");
  if (!edoc.lines.length) out.push("noLines");
  if (edoc.lines.some((l) => !l.name)) out.push("lineName");
  if (edoc.lines.some((l) => !(l.qty > 0))) out.push("lineQty");
  if (edoc.lines.some((l) => !l.category)) out.push("vatRate");
  if (edoc.noVatBox === "5" && edoc.lines.some((l) => l.category === "Z")) out.push("exemptChoice");
  if (edoc.allowance && edoc.breakdown.length > 1) out.push("mixedAdjustment");
  // VAT: the breakdown adds up to the bill's VAT, and each category's tax is its taxable amount at its rate
  // (line-by-line rounding allowed: one fils per line)
  const tolerance = 0.01 * Math.max(1, edoc.lines.length);
  const breakdownTax = r2(edoc.breakdown.reduce((t, x) => t + x.tax, 0));
  if (Math.abs(breakdownTax - edoc.totals.tax) > tolerance || edoc.breakdown.some((x) => Math.abs(r2((x.taxable * x.vatPerc) / 100) - x.tax) > tolerance)) out.push("vatTotal");
  const sumTaxable = r2(edoc.breakdown.reduce((t, x) => t + x.taxable, 0));
  if (!edoc.allowance || edoc.breakdown.length === 1) { if (Math.abs(sumTaxable - edoc.totals.taxExclusive) > 0.01) out.push("totals"); }
  if (today && edoc.issueDate > today) out.push("future");
  return [...new Set(out)];
}

/** What the shop has to do by hand although the XML is valid (never blocking). */
export function eInvoiceNotes(edoc) {
  // nothing to say about the address until the buyer's country is known (that is a blocking reason of its own)
  if (eInvoiceScope(edoc) === "b2c" || !edoc.buyer.country) return [];
  const via = edoc.buyer.endpoint.via;
  return via === "export" ? ["exportEndpoint"] : via === "notParticipant" ? [edoc.buyer.foreign ? "foreignNotExport" : "noParticipant"] : [];
}

// ---- UBL 2.1 XML ----

const esc = (v) => String(v ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&apos;");
const amt = (v, cur) => `currencyID="${esc(cur)}">${r2(v).toFixed(2)}`;
const unitCode = (unit) => (/^(pcs?|piece|nos?|ea|each|unit)$/i.test(clean(unit)) ? "H87" : "C62");

const addressXml = (tag, p, indent) => [
  `${indent}<cac:${tag}>`,
  p.address ? `${indent}  <cbc:StreetName>${esc(p.address)}</cbc:StreetName>` : "",
  p.city ? `${indent}  <cbc:CityName>${esc(p.city)}</cbc:CityName>` : "",
  // an emirate code inside the UAE; the region as written for an address abroad
  (p.country === "AE" ? p.emirate : p.region) ? `${indent}  <cbc:CountrySubentity>${esc(p.country === "AE" ? p.emirate : p.region)}</cbc:CountrySubentity>` : "",
  `${indent}  <cac:Country><cbc:IdentificationCode>${esc(p.country)}</cbc:IdentificationCode></cac:Country>`,
  `${indent}</cac:${tag}>`,
].filter(Boolean).join("\n");

function sellerXml(p) {
  return [
    "  <cac:AccountingSupplierParty>", "    <cac:Party>",
    `      <cbc:EndpointID schemeID="${UAE_ENDPOINT_SCHEME}">${esc(p.tin)}</cbc:EndpointID>`,
    addressXml("PostalAddress", p, "      "),
    "      <cac:PartyTaxScheme>", `        <cbc:CompanyID>${esc(p.trn)}</cbc:CompanyID>`, "        <cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme>", "      </cac:PartyTaxScheme>",
    "      <cac:PartyLegalEntity>", `        <cbc:RegistrationName>${esc(p.name)}</cbc:RegistrationName>`,
    p.licence ? `        <cbc:CompanyID schemeAgencyID="TL" schemeAgencyName="${esc(p.licenceAuthority)}">${esc(p.licence)}</cbc:CompanyID>` : "",
    "      </cac:PartyLegalEntity>",
    "    </cac:Party>", "  </cac:AccountingSupplierParty>",
  ].filter(Boolean).join("\n");
}

function buyerXml(p) {
  // Buyer identification: the VAT TRN when registered; else a buyer identifier (IBT-046) - the TIN, or failing that
  // the registration / licence number the shop has on file (Guidelines 18.2; IBR-135-AE asks for one whenever a
  // predefined address is used on a bill that is not an export).
  const tinId = p.trn ? "" : tinOk(p.tin) ? `      <cac:PartyIdentification><cbc:ID schemeID="${UAE_ENDPOINT_SCHEME}">${esc(p.tin)}</cbc:ID></cac:PartyIdentification>`
    : p.licence ? `      <cac:PartyIdentification><cbc:ID>${esc(p.licence)}</cbc:ID></cac:PartyIdentification>` : "";
  // Legal registration (IBT-047): a UAE trade licence with its issuing authority. A foreign registration number is
  // not written here: with a 0235 address the rules ask for a UAE identifier type (IBR-180-AE), which it has not -
  // it is carried as the buyer identifier above.
  const legal = p.licence && p.country === "AE" && p.licenceAuthority ? `        <cbc:CompanyID schemeAgencyID="TL" schemeAgencyName="${esc(p.licenceAuthority)}">${esc(p.licence)}</cbc:CompanyID>` : "";
  return [
    "  <cac:AccountingCustomerParty>", "    <cac:Party>",
    `      <cbc:EndpointID schemeID="${esc(p.endpoint.scheme)}">${esc(p.endpoint.id)}</cbc:EndpointID>`,
    tinId,
    addressXml("PostalAddress", p, "      "),
    p.trn ? ["      <cac:PartyTaxScheme>", `        <cbc:CompanyID>${esc(p.trn)}</cbc:CompanyID>`, "        <cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme>", "      </cac:PartyTaxScheme>"].join("\n") : "",
    "      <cac:PartyLegalEntity>", `        <cbc:RegistrationName>${esc(p.name)}</cbc:RegistrationName>`, legal, "      </cac:PartyLegalEntity>",
    "    </cac:Party>", "  </cac:AccountingCustomerParty>",
  ].filter(Boolean).join("\n");
}
const taxCategoryXml = (tag, category, perc, indent) => [`${indent}<cac:${tag}>`, `${indent}  <cbc:ID>${category}</cbc:ID>`, `${indent}  <cbc:Percent>${num(perc).toFixed(2)}</cbc:Percent>`, `${indent}  <cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme>`, `${indent}</cac:${tag}>`].join("\n");

/** The UBL 2.1 Invoice / CreditNote XML for PINT AE, elements in the order of the PINT AE syntax. */
export function eInvoiceXml(edoc) {
  const credit = edoc.kind === "credit";
  const root = credit ? "CreditNote" : "Invoice";
  const cur = edoc.currency;
  const lineTag = credit ? "CreditNoteLine" : "InvoiceLine";
  const qtyTag = credit ? "CreditedQuantity" : "InvoicedQuantity";
  const lines = edoc.lines.map((l) => {
    const netPrice = l.qty > 0 ? r4(l.net / l.qty) : 0;
    const gross = l.discount > 0 ? l.price : netPrice;
    return [
      `  <cac:${lineTag}>`, `    <cbc:ID>${esc(l.id)}</cbc:ID>`, `    <cbc:${qtyTag} unitCode="${unitCode(l.unit)}">${r4(l.qty)}</cbc:${qtyTag}>`,
      `    <cbc:LineExtensionAmount ${amt(l.net, cur)}</cbc:LineExtensionAmount>`,
      "    <cac:Item>", `      <cbc:Description>${esc(l.name)}</cbc:Description>`, `      <cbc:Name>${esc(l.name)}</cbc:Name>`,
      l.code ? `      <cac:SellersItemIdentification><cbc:ID>${esc(l.code)}</cbc:ID></cac:SellersItemIdentification>` : "",
      taxCategoryXml("ClassifiedTaxCategory", l.category, l.vatPerc, "      "), "    </cac:Item>",
      // net price, the unit quantity it is for, and the gross price with the item's discount taken off it
      "    <cac:Price>", `      <cbc:PriceAmount currencyID="${esc(cur)}">${netPrice}</cbc:PriceAmount>`, `      <cbc:BaseQuantity unitCode="${unitCode(l.unit)}">1</cbc:BaseQuantity>`,
      "      <cac:AllowanceCharge>", "        <cbc:ChargeIndicator>false</cbc:ChargeIndicator>", `        <cbc:Amount currencyID="${esc(cur)}">${r4(gross - netPrice)}</cbc:Amount>`, `        <cbc:BaseAmount currencyID="${esc(cur)}">${r4(gross)}</cbc:BaseAmount>`, "      </cac:AllowanceCharge>",
      "    </cac:Price>",
      // line amounts in AED: amount payable with VAT (BTAE-10) and the line's VAT (BTAE-08)
      "    <cac:ItemPriceExtension>", `      <cbc:Amount ${amt(l.net + l.vat, "AED")}</cbc:Amount>`, `      <cac:TaxTotal><cbc:TaxAmount ${amt(l.vat, "AED")}</cbc:TaxAmount></cac:TaxTotal>`, "    </cac:ItemPriceExtension>",
      `  </cac:${lineTag}>`,
    ].filter(Boolean).join("\n");
  });
  const a = edoc.allowance;
  const b = edoc.buyer;
  const xml = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    `<${root} xmlns="urn:oasis:names:specification:ubl:schema:xsd:${root}-2" xmlns:cac="urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2" xmlns:cbc="urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2">`,
    `  <cbc:CustomizationID>${PINT_AE_CUSTOMIZATION}</cbc:CustomizationID>`, `  <cbc:ProfileID>${PINT_PROFILE}</cbc:ProfileID>`, `  <cbc:ProfileExecutionID>${edoc.flags}</cbc:ProfileExecutionID>`,
    `  <cbc:ID>${esc(edoc.id)}</cbc:ID>`, `  <cbc:UUID>${esc(edoc.uuid)}</cbc:UUID>`, `  <cbc:IssueDate>${esc(edoc.issueDate)}</cbc:IssueDate>`,
    !credit && edoc.dueDate ? `  <cbc:DueDate>${esc(edoc.dueDate)}</cbc:DueDate>` : "",
    `  <cbc:${credit ? "CreditNoteTypeCode" : "InvoiceTypeCode"}>${edoc.typeCode}</cbc:${credit ? "CreditNoteTypeCode" : "InvoiceTypeCode"}>`,
    edoc.note ? `  <cbc:Note>${esc(edoc.note)}</cbc:Note>` : "",
    `  <cbc:DocumentCurrencyCode>${esc(cur)}</cbc:DocumentCurrencyCode>`,
    credit ? `  <cac:DiscrepancyResponse><cbc:ResponseCode>${esc(edoc.creditReason)}</cbc:ResponseCode></cac:DiscrepancyResponse>` : "",
    edoc.billingRef ? `  <cac:BillingReference><cac:InvoiceDocumentReference><cbc:ID>${esc(edoc.billingRef.id)}</cbc:ID><cbc:IssueDate>${esc(edoc.billingRef.issueDate)}</cbc:IssueDate></cac:InvoiceDocumentReference></cac:BillingReference>` : "",
    sellerXml(edoc.seller), buyerXml(b),
    // an export names where the goods go (IBR-152-AE)
    edoc.isExport ? ["  <cac:Delivery>", "    <cac:DeliveryLocation>", addressXml("Address", b, "      "), "    </cac:DeliveryLocation>", "  </cac:Delivery>"].join("\n") : "",
    edoc.paymentMeans ? `  <cac:PaymentMeans><cbc:PaymentMeansCode name="${esc(edoc.paymentMeans.name)}">${esc(edoc.paymentMeans.code)}</cbc:PaymentMeansCode></cac:PaymentMeans>` : "",
    a ? [`  <cac:AllowanceCharge>`, `    <cbc:ChargeIndicator>${a.charge ? "true" : "false"}</cbc:ChargeIndicator>`, `    <cbc:AllowanceChargeReason>${a.reason}</cbc:AllowanceChargeReason>`, `    <cbc:Amount ${amt(a.amount, cur)}</cbc:Amount>`, taxCategoryXml("TaxCategory", a.category, a.vatPerc, "    "), `  </cac:AllowanceCharge>`].join("\n") : "",
    "  <cac:TaxTotal>", `    <cbc:TaxAmount ${amt(edoc.totals.tax, cur)}</cbc:TaxAmount>`,
    ...edoc.breakdown.map((x) => ["    <cac:TaxSubtotal>", `      <cbc:TaxableAmount ${amt(x.taxable, cur)}</cbc:TaxableAmount>`, `      <cbc:TaxAmount ${amt(x.tax, cur)}</cbc:TaxAmount>`, taxCategoryXml("TaxCategory", x.category, x.vatPerc, "      "), "    </cac:TaxSubtotal>"].join("\n")),
    "  </cac:TaxTotal>",
    "  <cac:LegalMonetaryTotal>",
    `    <cbc:LineExtensionAmount ${amt(edoc.totals.lineNet, cur)}</cbc:LineExtensionAmount>`,
    `    <cbc:TaxExclusiveAmount ${amt(edoc.totals.taxExclusive, cur)}</cbc:TaxExclusiveAmount>`,
    `    <cbc:TaxInclusiveAmount ${amt(edoc.totals.taxInclusive, cur)}</cbc:TaxInclusiveAmount>`,
    a && !a.charge ? `    <cbc:AllowanceTotalAmount ${amt(a.amount, cur)}</cbc:AllowanceTotalAmount>` : "",
    a && a.charge ? `    <cbc:ChargeTotalAmount ${amt(a.amount, cur)}</cbc:ChargeTotalAmount>` : "",
    `    <cbc:PayableAmount ${amt(edoc.totals.payable, cur)}</cbc:PayableAmount>`,
    "  </cac:LegalMonetaryTotal>",
    ...lines,
    `</${root}>`, "",
  ].filter(Boolean).join("\n");
  return xml;
}

/** Short digest of a payload (FNV-1a) - tells whether a bill changed after it was checked. Not a signature. */
export function payloadDigest(text) {
  return fnv(String(text), 0x811c9dc5);
}

/**
 * Everything the panel shows for one document. saved: doc.eInvoice.
 * -> { edoc, scope, problems, notes, live, status, xml, digest, stale, cancelled }
 * live: ready | blocked | outOfScope (B2C). status: the saved one (queued / ready / blocked / rejected) unless the bill
 * changed since, then "draft"; never saved -> "draft"; a B2C sale never sent -> "outOfScope".
 * A submitted / accepted document keeps that status whatever happens to the bill afterwards: stale then means the bill
 * changed after it was sent, cancelled that it was cancelled - an e-invoice is corrected by a credit note only.
 */
export function eInvoiceState({ kind, doc, original, shop, customer, today = "" }) {
  const edoc = buildEDocument({ kind, doc, original, shop, customer });
  const scope = eInvoiceScope(edoc);
  const problems = eInvoiceProblems(edoc, { doc, original, today });
  const xml = eInvoiceXml(edoc);
  const digest = payloadDigest(xml);
  const saved = doc.eInvoice || null;
  // an earlier build stored the digest in capitals (capsSavedText); it is compared without case
  const stale = !!saved && !!saved.digest && String(saved.digest).toLowerCase() !== digest;
  const sent = !!saved && SENT_STATUSES.includes(saved.status);
  const cancelled = doc.status === "cancelled";
  const live = scope === "b2c" ? "outOfScope" : problems.length ? "blocked" : "ready";
  const status = sent ? saved.status : scope === "b2c" ? "outOfScope" : !saved || stale ? "draft" : EINVOICE_STATUSES.includes(saved.status) ? saved.status : "draft";
  const notes = [...(sent && cancelled ? ["cancelledAfterSend"] : sent && stale ? ["changedAfterSend"] : []), ...eInvoiceNotes(edoc)];
  return { edoc, scope, problems, notes, live, status, xml, digest, stale, cancelled };
}

/** The status kept on the document after a check / queue. Queue only a Ready document. */
export function eInvoiceRecord(state, { action = "validate", uid = "", by = "", now = new Date() } = {}) {
  const at = new Date(now).toISOString();
  if (SENT_STATUSES.includes(state.status)) return { error: "sent" };
  if (state.scope === "b2c") return { error: "outOfScope" };
  const base = { digest: state.digest, uuid: state.edoc.uuid, validatedAt: at, by, uid, format: `PINT AE ${PINT_AE_VERSION} (UBL 2.1)` };
  if (action === "queue") {
    if (state.problems.length) return { error: "blocked" };
    return { ...base, status: "queued", errors: [], queuedAt: at };
  }
  if (action === "unqueue") return { ...base, status: "ready", errors: [], queuedAt: null };
  return { ...base, status: state.problems.length ? "blocked" : "ready", errors: state.problems, queuedAt: null };
}

/** Tax invoices and credit notes in a period for the register: [{ kind, doc, original, customer }] */
export function eInvoiceDocs({ salesInvoices = [], salesReturns = [], customers = [], shopId = "", from = "", to = "" }) {
  const byId = new Map(salesInvoices.map((i) => [i.id, i]));
  const custById = new Map(customers.filter((c) => c?.id).map((c) => [c.id, c]));
  const live = (d) => d && !d.isDeleted && (!shopId || !d.shopId || d.shopId === shopId);
  const inRange = (d) => (!from || d >= from) && (!to || d <= to);
  const wasSent = (d) => SENT_STATUSES.includes(d?.eInvoice?.status);
  // tax invoices only; a credit note on a non-tax bill is listed and shown blocked (originalNotTax).
  // A bill cancelled after it went to the ASP stays in the list: the e-invoice still stands until a credit note.
  const invoices = salesInvoices.filter((i) => live(i) && (LIVE.includes(i.status) || (i.status === "cancelled" && wasSent(i))) && i.invoiceType === "tax" && i.docKind !== "quotation" && i.source !== "openingBalance" && inRange(day(i.invoiceDate)))
    .map((doc) => ({ kind: "invoice", doc, original: null, customer: custById.get(doc.customerId) || null }));
  const credits = salesReturns.filter((r) => live(r) && ((r.status !== "cancelled" && r.status !== "draft") || (r.status === "cancelled" && wasSent(r))) && inRange(day(r.returnDate)))
    .map((doc) => { const original = byId.get(doc.invoiceId) || null; return { kind: "credit", doc, original, customer: custById.get(original?.customerId || doc.partyId) || null }; });
  return [...invoices, ...credits].sort((a, b) => day(a.kind === "credit" ? a.doc.returnDate : a.doc.invoiceDate).localeCompare(day(b.kind === "credit" ? b.doc.returnDate : b.doc.invoiceDate)));
}

export const REGISTER_COLS = ["Type", "No", "Date", "Customer", "Customer TRN", "Taxable (AED)", "VAT (AED)", "Total (AED)", "Status", "Reasons"];
export function registerRows(items) {
  return items.map(({ state, kind }) => [kind === "credit" ? "Credit note (381)" : "Tax invoice (380)", state.edoc.id, state.edoc.issueDate, state.edoc.buyer.name, state.edoc.buyer.trn,
    r2(state.edoc.totals.taxExclusive).toFixed(2), r2(state.edoc.totals.tax).toFixed(2), r2(state.edoc.totals.taxInclusive).toFixed(2),
    state.status === "outOfScope" ? "B2C - not in this phase" : state.status === "draft" ? `Not checked (${state.live})` : state.status,
    [...state.problems, ...state.notes].map((p) => reasonText(p)).join("; ") || (state.stale ? "Changed since it was checked" : "")]);
}
