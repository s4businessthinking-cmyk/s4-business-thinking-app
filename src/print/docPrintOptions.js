// Per-document "Print Options" for Purchase Order, Goods Received, Sales Order and Quotation:
// what to leave off the printed page (company header, party name/address, brand, code, tax, rate/amount, remarks),
// the covering letter (salutation, body) and terms. Kept per device like the other print settings.

const KEY = "s4-doc-print-options-v1";

export const DOC_PRINT_KINDS = ["po", "grn", "so", "quote"];

const BASE = {
  // null = follow Print Settings (preview on/off); true/false = this document's own choice
  showPreview: null,
  hideCompany: false,
  hideParty: false,
  hideBrand: false,
  hideCode: false,
  hideTax: false,
  hideRateAmount: false,
  hideRemarks: false,
  printCurrency: true,
  salutation: "",
  body: "",
  terms: "",
};

// Sales documents have always printed without a currency tag on the total; keep that until the user turns it on.
const KIND_DEFAULTS = {
  po: {},
  grn: {},
  so: { printCurrency: false },
  quote: { printCurrency: false },
};

// "Load Default Values" fills these in.
const DEFAULT_TEXT = {
  po: {
    en: { salutation: "Dear Sir,", body: "Please supply the following items as early as possible.", terms: "" },
    bn: { salutation: "জনাব,", body: "অনুগ্রহ করে নিচের পণ্যগুলো যত তাড়াতাড়ি সম্ভব সরবরাহ করুন।", terms: "" },
  },
  grn: {
    en: { salutation: "", body: "", terms: "" },
    bn: { salutation: "", body: "", terms: "" },
  },
  so: {
    en: { salutation: "Dear Sir,", body: "Thank you for your order. Please find the order details below.", terms: "" },
    bn: { salutation: "জনাব,", body: "আপনার অর্ডারের জন্য ধন্যবাদ। অর্ডারের বিবরণ নিচে দেওয়া হলো।", terms: "" },
  },
  quote: {
    en: { salutation: "Dear Sir,", body: "Thank you for your enquiry. We are pleased to quote as follows.", terms: "" },
    bn: { salutation: "জনাব,", body: "আপনার অনুসন্ধানের জন্য ধন্যবাদ। আমাদের দর নিচে দেওয়া হলো।", terms: "" },
  },
};

const kindOf = (kind) => (DOC_PRINT_KINDS.includes(kind) ? kind : "po");

export function defaultDocPrintOptions(kind) {
  return { ...BASE, ...KIND_DEFAULTS[kindOf(kind)] };
}

export function defaultDocPrintTexts(kind, lang = "en") {
  const set = DEFAULT_TEXT[kindOf(kind)];
  return { ...(lang === "bn" ? set.bn : set.en) };
}

/** Saved choices merged over the defaults; unknown or wrongly typed fields fall back to the default. */
export function mergeDocPrintOptions(kind, raw) {
  const def = defaultDocPrintOptions(kind);
  const src = raw && typeof raw === "object" ? raw : {};
  const out = { ...def };
  for (const key of Object.keys(def)) {
    const v = src[key];
    if (typeof def[key] === "boolean" && typeof v === "boolean") out[key] = v;
    else if (typeof def[key] === "string" && typeof v === "string") out[key] = v;
    else if (key === "showPreview" && typeof v === "boolean") out.showPreview = v;
  }
  return out;
}

function readAll() {
  try {
    const all = JSON.parse(localStorage.getItem(KEY) || "null");
    return all && typeof all === "object" ? all : {};
  } catch {
    return {};
  }
}

export function loadDocPrintOptions(kind) {
  const k = kindOf(kind);
  return mergeDocPrintOptions(k, readAll()[k]);
}

export function saveDocPrintOptions(kind, options) {
  const k = kindOf(kind);
  const all = readAll();
  all[k] = mergeDocPrintOptions(k, options);
  try { localStorage.setItem(KEY, JSON.stringify(all)); } catch { /* storage full or blocked: the choice just is not kept */ }
  return all[k];
}

/** The covering letter and terms of a document as clean text lines (blank parts left out). */
export function coverTextOf(options) {
  const o = options || {};
  const clean = (v) => String(v || "").replace(/\r/g, "").trim();
  return { salutation: clean(o.salutation), body: clean(o.body), terms: clean(o.terms) };
}

/** Item text on a print: name, then code and brand unless they are switched off. */
export function itemLabelOf(item, options, { sep = " · " } = {}) {
  const o = options || {};
  const extra = [o.hideCode ? "" : item?.code, o.hideBrand ? "" : item?.brand].filter(Boolean).join(sep);
  return [item?.name, extra].filter(Boolean).join(sep);
}
