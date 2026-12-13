import { journalPlByAccount, journalPlTotal } from "./journalPl.js";
import { n, r2, dayOf, inRange, filterLive, liveSalesOf, livePurchasesOf, liveReturnsOf } from "./reportFilters.js";

// dueDays: days after the period ends to file and pay; null when the country has no single fixed rule.
export const TAX_PRESETS = {
  ae: { bn: "সংযুক্ত আরব আমিরাত (UAE)", en: "United Arab Emirates (UAE)", taxName: "VAT", rate: 5, currency: "AED", filingUrl: "https://eservices.tax.gov.ae", dueDays: 28, ct: true },
  sa: { bn: "সৌদি আরব", en: "Saudi Arabia", taxName: "VAT", rate: 15, currency: "SAR", filingUrl: "https://zatca.gov.sa", dueDays: null, ct: false },
  om: { bn: "ওমান", en: "Oman", taxName: "VAT", rate: 5, currency: "OMR", filingUrl: "https://tms.taxoman.gov.om", dueDays: 30, ct: false },
  bh: { bn: "বাহরাইন", en: "Bahrain", taxName: "VAT", rate: 10, currency: "BHD", filingUrl: "https://www.nbr.gov.bh", dueDays: null, ct: false },
  qa: { bn: "কাতার", en: "Qatar", taxName: "Tax", rate: 0, currency: "QAR", filingUrl: "https://dhareeba.gov.qa", dueDays: null, ct: false },
  kw: { bn: "কুয়েত", en: "Kuwait", taxName: "Tax", rate: 0, currency: "KWD", filingUrl: "https://www.mof.gov.kw", dueDays: null, ct: false },
  bd: { bn: "বাংলাদেশ", en: "Bangladesh", taxName: "VAT", rate: 15, currency: "BDT", filingUrl: "https://vat.gov.bd", dueDays: 15, ct: false },
  in: { bn: "ভারত", en: "India", taxName: "GST", rate: 18, currency: "INR", filingUrl: "https://www.gst.gov.in", dueDays: 20, ct: false },
  custom: { bn: "অন্য দেশ (নিজে লিখুন)", en: "Other country (custom)", taxName: "VAT", rate: 0, currency: "", filingUrl: "", dueDays: null, ct: false },
};

export const UAE_CT_DEFAULTS = { ctThreshold: 375000, ctRate: 9, sbrLimit: 3000000 };

export function presetSettings(country) {
  const p = TAX_PRESETS[country] || TAX_PRESETS.custom;
  return {
    country: TAX_PRESETS[country] ? country : "custom",
    taxName: p.taxName, rate: p.rate, currency: p.currency, filingUrl: p.filingUrl,
    dueDays: p.dueDays, ctEnabled: p.ct, ctFilingUrl: p.ct ? p.filingUrl : "",
  };
}

export const DEFAULT_TAX_SETTINGS = {
  ...presetSettings("ae"),
  period: "quarterly",
  periodStartMonth: 1,
  fyStartMonth: 1,
  ...UAE_CT_DEFAULTS,
  sbrElected: false,
  taxNotify: true,
};

export const CURRENCIES = [
  ["AED", "Dirhams (AED)"], ["SAR", "Saudi Riyal (SAR)"], ["OMR", "Omani Rial (OMR)"], ["BHD", "Bahraini Dinar (BHD)"],
  ["QAR", "Qatari Riyal (QAR)"], ["KWD", "Kuwaiti Dinar (KWD)"], ["BDT", "Taka (BDT)"], ["INR", "Rupee (INR)"], ["USD", "US Dollar (USD)"], ["EUR", "Euro (EUR)"],
];
export const UAE_EMIRATES = ["Abu Dhabi", "Dubai", "Sharjah", "Ajman", "Umm Al Quwain", "Ras Al Khaimah", "Fujairah"];

const PRESET_KEYS = ["taxName", "rate", "filingUrl", "dueDays", "ctEnabled", "ctFilingUrl"];

// Country, currency, financial year and "tax applicable" live on the shop (Shop Info); the Tax page reads them from there.
// Sign-up saves the shop's country as a phone-list code ("AE"); Shop Info and the Tax page use the preset key ("ae").
// Only the UAE spellings are folded in; other codes keep their old meaning.
const UAE_NAMES = new Set(["ae", "uae", "united arab emirates", "united arab emirates (uae)"]);
export const countryKey = (v) => {
  const s = String(v ?? "").trim();
  return UAE_NAMES.has(s.toLowerCase()) ? "ae" : s;
};

export function taxSettingsOf(shop) {
  const saved = shop?.taxSettings && typeof shop.taxSettings === "object" ? shop.taxSettings : {};
  const country = countryKey(shop?.country) || countryKey(saved.country) || DEFAULT_TAX_SETTINGS.country;
  const preset = presetSettings(country);
  // A shop that moved to another country gets that country's rate and website instead of the old ones.
  const presetPart = countryKey(saved.country) === country
    ? {}
    : { ...Object.fromEntries(PRESET_KEYS.map((k) => [k, preset[k]])), ...(country === "ae" ? UAE_CT_DEFAULTS : {}) };
  const merged = {
    ...DEFAULT_TAX_SETTINGS, ...preset, ...saved, ...presetPart,
    country: preset.country,
    currency: shop?.currency || saved.currency || preset.currency,
    fyStartMonth: shop?.fyStartMonth || saved.fyStartMonth || 1,
    taxApplicable: shop?.taxApplicable === "none" ? "none" : "yes",
  };
  merged.period = merged.period === "monthly" ? "monthly" : "quarterly";
  merged.periodStartMonth = clampMonth(merged.periodStartMonth);
  merged.fyStartMonth = clampMonth(merged.fyStartMonth);
  return merged;
}

const clampMonth = (m) => Math.min(12, Math.max(1, Math.round(n(m)) || 1));
const pad = (v) => String(v).padStart(2, "0");
export const isoDay = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

// offset 0 = the period that contains `today`, -1 = the one before it.
export function periodRange(settings, offset = 0, today = new Date()) {
  const len = settings.period === "monthly" ? 1 : 3;
  const m = today.getMonth();
  const first = len === 1 ? m : m - ((((m - (clampMonth(settings.periodStartMonth) - 1)) % 3) + 3) % 3);
  const start = new Date(today.getFullYear(), first + offset * len, 1);
  const end = new Date(today.getFullYear(), first + (offset + 1) * len, 0);
  const label = len === 1
    ? `${MONTHS[start.getMonth()]} ${start.getFullYear()}`
    : `${MONTHS[start.getMonth()]} ${start.getFullYear() === end.getFullYear() ? "" : `${start.getFullYear()} `}– ${MONTHS[end.getMonth()]} ${end.getFullYear()}`;
  return { from: isoDay(start), to: isoDay(end), label };
}

export function fyRange(settings, offset = 0, today = new Date()) {
  const fm = clampMonth(settings.fyStartMonth) - 1;
  const sy = (today.getMonth() >= fm ? today.getFullYear() : today.getFullYear() - 1) + offset;
  const start = new Date(sy, fm, 1);
  const end = new Date(sy + 1, fm, 0);
  return { from: isoDay(start), to: isoDay(end), label: fm === 0 ? String(sy) : `${sy}-${String(sy + 1).slice(2)}`, endDate: end };
}

export function addDays(iso, days) {
  const [y, m, d] = String(iso).split("-").map(Number);
  return isoDay(new Date(y, m - 1, d + days));
}

// UAE Corporate Tax return and payment are due within 9 months of the financial year end.
export function ctDueDate(fyEndIso) {
  const [y, m] = String(fyEndIso).split("-").map(Number);
  return isoDay(new Date(y, m - 1 + 10, 0));
}

const partyRegion = (party) => String(party?.emirate || party?.city || party?.area || "").trim();
const trnText = (v) => String(v ?? "").trim();

/**
 * The supplier TRN that makes input VAT on a purchase bill recoverable: the supplier master's TRN, else the TRN typed on
 * the bill itself (a supplier with no master record, or one whose TRN was never added to it). Blank stays blank.
 */
export const supplierTrnOf = (vendor, bill) => trnText(vendor?.trnNumber) || trnText(bill?.vendorTrn);

// defaultRegion: the shop's own Emirate/region, used for cash sales and customers without one.
export function computeVat(data, { shopId, from, to, customers = [], vendors = [], defaultRegion = "", natureOf = null }) {
  if (!data) return null;
  const customerById = new Map(customers.map((c) => [c.id, c]));
  const vendorById = new Map(vendors.map((v) => [v.id, v]));
  const inPeriod = (d) => inRange(dayOf(d), from, to);

  const sales = liveSalesOf(data.salesInvoices, shopId).filter((inv) => inv.source !== "openingBalance" && inPeriod(inv.invoiceDate));
  const purchases = livePurchasesOf(data.purchaseInvoices, shopId).filter((inv) => inv.source !== "openingBalance" && inPeriod(inv.invoiceDate));
  const salesRet = liveReturnsOf(data.extras?.salesReturns, shopId).filter((r) => inPeriod(r.returnDate));
  const purchRet = liveReturnsOf(data.extras?.purchaseReturns, shopId).filter((r) => inPeriod(r.returnDate));
  // a return reverses the VAT of its bill, so it takes the bill's TRN when the supplier master has none (bill may be in an earlier period)
  const purchaseBillById = new Map(livePurchasesOf(data.purchaseInvoices, shopId).map((inv) => [inv.id, inv]));
  // Only expense bills with VAT on them (rent, electricity, repairs…) are claimable; salary and other no-VAT costs stay out.
  const expenseBills = filterLive(data.expenses, shopId, (e) => e.status !== "cancelled" && n(e.vatAmount) > 0 && inPeriod(e.expenseDate));
  // VAT on a fixed asset bought through the asset register (its booking journal carries the bill's VAT)
  const assetBills = filterLive(
    data.accountVouchers || data.extras?.accountVouchers,
    shopId,
    (v) => v.status !== "cancelled" && v.source === "fixedAsset" && v.faKind === "buy" && n(v.vatAmount) > 0 && inPeriod(v.voucherDate)
  );

  const salesRows = [
    ...sales.map((inv) => ({
      id: inv.id, date: dayOf(inv.invoiceDate), no: inv.invoiceNo || "", party: inv.customerName || "", partyId: inv.customerId || null,
      trn: inv.customerTrn || customerById.get(inv.customerId)?.trnNumber || "",
      taxable: r2(n(inv.grandTotal) - n(inv.totalVat)), vat: r2(inv.totalVat), total: r2(inv.grandTotal), isReturn: false,
    })),
    ...salesRet.map((r) => ({
      id: r.id, date: dayOf(r.returnDate), no: r.returnNo || "", ref: r.invoiceNo || "", party: r.partyName || "", partyId: r.partyId || null,
      trn: customerById.get(r.partyId)?.trnNumber || "",
      taxable: -r2(n(r.total) - n(r.totalVat)), vat: -r2(r.totalVat), total: -r2(r.total), isReturn: true,
    })),
  ].sort((a, b) => a.date.localeCompare(b.date) || a.no.localeCompare(b.no));

  // A vendor without a TRN (on file or on the bill) means the bill cannot carry a valid tax invoice, so that VAT
  // is not reclaimable — these rows stay visible (for the bill list) but are kept out of the
  // input VAT totals below via vatClaimable.
  const purchaseRows = [
    ...purchases.map((inv) => {
      const trn = supplierTrnOf(vendorById.get(inv.vendorId), inv);
      return { id: inv.id, date: dayOf(inv.invoiceDate), no: inv.invoiceNo || "", ref: inv.supplierInvoiceNo || "", party: inv.vendorName || "",
        trn, vatClaimable: !!trn,
        taxable: r2(n(inv.grandTotal) - n(inv.totalTax)), vat: r2(inv.totalTax), total: r2(inv.grandTotal), isReturn: false };
    }),
    ...purchRet.map((r) => {
      const trn = supplierTrnOf(vendorById.get(r.partyId), r) || trnText(purchaseBillById.get(r.invoiceId)?.vendorTrn);
      return { id: r.id, date: dayOf(r.returnDate), no: r.returnNo || "", ref: r.supplierInvoiceNo || r.invoiceNo || "", party: r.partyName || "",
        trn, vatClaimable: !!trn,
        taxable: -r2(n(r.total) - n(r.totalVat)), vat: -r2(r.totalVat), total: -r2(r.total), isReturn: true };
    }),
    ...expenseBills.map((e) => {
      const trn = trnText(e.supplierTrn);
      return { id: e.id, date: dayOf(e.expenseDate), no: e.expenseNo || "", ref: e.refNo || "", party: e.paidTo || e.categoryName || e.category || "",
        trn, vatClaimable: !!trn,
        taxable: r2(n(e.amount) - n(e.vatAmount)), vat: r2(e.vatAmount), total: r2(e.amount), isReturn: false, isExpense: true };
    }),
    ...assetBills.map((v) => {
      const trn = trnText(v.supplierTrn);
      const total = r2(n(v.totalAmount));
      return { id: v.id, date: dayOf(v.voucherDate), no: v.voucherNo || "", ref: v.refNo || "", party: v.paidTo || "",
        trn, vatClaimable: !!trn, taxable: r2(total - n(v.vatAmount)), vat: r2(v.vatAmount), total, isReturn: false, isExpense: true, isAsset: true };
    }),
  ].sort((a, b) => a.date.localeCompare(b.date) || a.no.localeCompare(b.no));

  // A return of a VAT bill is VAT-able even if its own VAT rounds to 0, so split on the bill that was sold.
  const vatBillIds = new Set(liveSalesOf(data.salesInvoices, shopId).filter((inv) => n(inv.totalVat) > 0).map((inv) => inv.id));
  const vatPurchIds = new Set(livePurchasesOf(data.purchaseInvoices, shopId).filter((inv) => n(inv.totalTax) > 0).map((inv) => inv.id));
  const salesRetVatable = (row) => n(row.vat) !== 0 || vatBillIds.has(salesRet.find((r) => r.id === row.id)?.invoiceId);
  const purchRetVatable = (row) => n(row.vat) !== 0 || vatPurchIds.has(purchRet.find((r) => r.id === row.id)?.invoiceId);

  const sum = (rows, key) => r2(rows.reduce((t, r) => t + n(r[key]), 0));
  const stdSalesRows = salesRows.filter((r) => (r.isReturn ? salesRetVatable(r) : n(r.vat) !== 0));
  const noVatSalesRows = salesRows.filter((r) => !stdSalesRows.includes(r));
  const stdPurchRows = purchaseRows.filter((r) => (r.isReturn ? purchRetVatable(r) : n(r.vat) !== 0) && r.vatClaimable);
  const noTrnPurchRows = purchaseRows.filter((r) => (r.isReturn ? purchRetVatable(r) : n(r.vat) !== 0) && !r.vatClaimable);
  const noVatPurchRows = purchaseRows.filter((r) => !stdPurchRows.includes(r) && !noTrnPurchRows.includes(r));

  const regionMap = new Map();
  stdSalesRows.forEach((r) => {
    const key = partyRegion(customerById.get(r.partyId)) || String(defaultRegion || "").trim();
    const cur = regionMap.get(key) || { region: key, taxable: 0, vat: 0, bills: 0 };
    cur.taxable += n(r.taxable);
    cur.vat += n(r.vat);
    if (!r.isReturn) cur.bills += 1;
    regionMap.set(key, cur);
  });
  const regionRows = [...regionMap.values()].map((x) => ({ ...x, taxable: r2(x.taxable), vat: r2(x.vat) })).sort((a, b) => b.vat - a.vat);

  // Purchases grouped per supplier — only the ones counted as recoverable (vendor has a TRN on file or on the bill).
  const vendorMap = new Map();
  stdPurchRows.forEach((r) => {
    const key = r.party || "—";
    const cur = vendorMap.get(key) || { vendor: key, trn: r.trn, taxable: 0, vat: 0, bills: 0 };
    cur.taxable += n(r.taxable);
    cur.vat += n(r.vat);
    if (!r.isReturn) cur.bills += 1;
    vendorMap.set(key, cur);
  });
  const vendorRows = [...vendorMap.values()].map((x) => ({ ...x, taxable: r2(x.taxable), vat: r2(x.vat) })).sort((a, b) => b.vat - a.vat);

  // Sales grouped per customer — cash sales / bills with no customer name fall into one "—" bucket.
  const customerMap = new Map();
  salesRows.forEach((r) => {
    const key = r.party || "—";
    const cur = customerMap.get(key) || { customer: key, trn: r.trn, taxable: 0, vat: 0, total: 0, bills: 0 };
    cur.taxable += n(r.taxable);
    cur.vat += n(r.vat);
    cur.total += n(r.total);
    if (!r.isReturn) cur.bills += 1;
    customerMap.set(key, cur);
  });
  const customerRows = [...customerMap.values()].map((x) => ({ ...x, taxable: r2(x.taxable), vat: r2(x.vat), total: r2(x.total) })).sort((a, b) => b.total - a.total);

  const productMap = new Map();
  const productRow = (it) => {
    const key = it.productId || `${it.code || ""}|${it.name || ""}`;
    if (!productMap.has(key)) productMap.set(key, { key, code: it.code || "", name: it.name || "", soldQty: 0, salesTaxable: 0, salesVat: 0, boughtQty: 0, purchTaxable: 0, purchVat: 0 });
    return productMap.get(key);
  };
  sales.forEach((inv) => (inv.items || []).forEach((it) => {
    if (!it) return;
    const p = productRow(it);
    p.soldQty += n(it.qty); p.salesTaxable += n(it.lineTotal) - n(it.vatAmt); p.salesVat += n(it.vatAmt);
  }));
  salesRet.forEach((r) => (r.items || []).forEach((it) => {
    if (!it) return;
    const p = productRow(it);
    p.soldQty -= n(it.qty); p.salesTaxable -= n(it.amount) - n(it.vatAmt); p.salesVat -= n(it.vatAmt);
  }));
  purchases.forEach((inv) => (inv.items || []).forEach((it) => {
    if (!it) return;
    const p = productRow(it);
    p.boughtQty += n(it.qty); p.purchTaxable += n(it.lineTotal) - n(it.taxAmt); p.purchVat += n(it.taxAmt);
  }));
  purchRet.forEach((r) => (r.items || []).forEach((it) => {
    if (!it) return;
    const p = productRow(it);
    p.boughtQty -= n(it.qty); p.purchTaxable -= n(it.amount) - n(it.vatAmt); p.purchVat -= n(it.vatAmt);
  }));
  const productRows = [...productMap.values()]
    .map((p) => ({ ...p, salesTaxable: r2(p.salesTaxable), salesVat: r2(p.salesVat), purchTaxable: r2(p.purchTaxable), purchVat: r2(p.purchVat), soldQty: r2(p.soldQty), boughtQty: r2(p.boughtQty) }))
    .sort((a, b) => b.salesVat - a.salesVat || b.purchVat - a.purchVat);

  const journalVouchers = filterLive(data.accountVouchers || data.extras?.accountVouchers, shopId);
  const journalPl = journalPlByAccount(journalVouchers, shopId, from, to, natureOf);
  const journalExpensePl = journalPlTotal(journalPl);

  // which rows count as standard-rated (the VAT201 hub reads this; the totals below do not change)
  stdSalesRows.forEach((r) => { r.std = true; });
  stdPurchRows.forEach((r) => { r.std = true; });
  noTrnPurchRows.forEach((r) => { r.noTrn = true; });

  const outputVat = sum(salesRows, "vat");
  const inputVat = sum(stdPurchRows, "vat");
  return {
    salesRows, purchaseRows, regionRows, productRows, vendorRows, customerRows,
    stdSales: sum(stdSalesRows, "taxable"), noVatSales: sum(noVatSalesRows, "taxable"),
    stdPurch: sum(stdPurchRows, "taxable"), noVatPurch: sum(noVatPurchRows, "taxable"),
    noTrnPurch: sum(noTrnPurchRows, "taxable"), noTrnPurchVat: sum(noTrnPurchRows, "vat"),
    outputVat, inputVat, payable: r2(outputVat - inputVat),
    salesCount: sales.length, purchCount: purchases.length, salesReturnCount: salesRet.length, purchReturnCount: purchRet.length,
    expenseCount: expenseBills.length, expenseVat: sum(stdPurchRows.filter((r) => r.isExpense), "vat"),
    journalExpensePl,
    missingCustomerTrn: sales.filter((inv) => n(inv.totalVat) > 0 && inv.invoiceType === "tax" && inv.customerId && !(inv.customerTrn || customerById.get(inv.customerId)?.trnNumber)).length,
    missingVendorTrn: noTrnPurchRows.filter((r) => !r.isReturn).length,
  };
}

// Simple estimate only: accounting profit, no add-backs, exempt income or loss carry-forward.
export function corporateTax({ profit, revenue, settings }) {
  const threshold = Math.max(0, n(settings.ctThreshold));
  const rate = Math.max(0, n(settings.ctRate));
  const sbrLimit = Math.max(0, n(settings.sbrLimit));
  const sbrEligible = sbrLimit > 0 && n(revenue) <= sbrLimit;
  const sbrApplied = !!settings.sbrElected && sbrEligible;
  const taxable = Math.max(0, r2(profit));
  const atZero = Math.min(taxable, threshold);
  const atRate = Math.max(0, taxable - threshold);
  const tax = sbrApplied ? 0 : r2((atRate * rate) / 100);
  return { taxable, threshold, rate, atZero: r2(atZero), atRate: r2(atRate), tax, sbrEligible, sbrApplied, sbrLimit, isLoss: n(profit) < 0 };
}

/** Shown on the Corporate Tax view, its print and its CSV: what this figure is and is not. */
export const CT_ESTIMATE_NOTE = {
  en: "Estimate only, worked out from this shop's P&L in S4 (stock write-offs and journals included). It is not a filed Corporate Tax return and S4 does not submit anything to the FTA. Check it with your accountant and file and pay on EmaraTax.",
  bn: "শুধু আনুমানিক হিসাব, S4-এর এই দোকানের লাভ-ক্ষতি থেকে (স্টক রাইট-অফ আর জার্নাল সহ)। এটা জমা দেওয়া Corporate Tax রিটার্ন নয়, S4 FTA-তে কিছু জমা দেয় না। হিসাবরক্ষকের সাথে মিলিয়ে EmaraTax-এ জমা ও পেমেন্ট করুন।",
};

/**
 * The lines of the estimate, from the P&L (computeAccounts) and corporateTax(): every line that makes up net profit, so
 * they add up, then the tax. -> [{ key, section: "profit" | "tax", en, bn, amount, total? }]
 */
export function ctEstimateLines(acc, ct, { cur = "AED" } = {}) {
  if (!acc || !ct) return [];
  const m = (v) => r2(v).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const out = [
    { key: "netSales", section: "profit", en: "Net sales (excl. VAT & returns)", bn: "নিট বিক্রি (VAT ও রিটার্ন বাদে)", amount: r2(acc.netSales) },
    { key: "cogs", section: "profit", en: "Cost of goods sold", bn: "বিক্রি হওয়া মালের ক্রয়মূল্য", amount: -r2(acc.cogs) },
  ];
  if (r2(acc.vendorDiscount) > 0) out.push({ key: "vendorDiscount", section: "profit", en: "Supplier discounts", bn: "সাপ্লায়ারের ছাড়", amount: r2(acc.vendorDiscount) });
  if (r2(acc.customerDiscount) > 0) out.push({ key: "customerDiscount", section: "profit", en: "Customer discounts allowed", bn: "কাস্টমারকে দেওয়া ছাড়", amount: -r2(acc.customerDiscount) });
  out.push({ key: "expenses", section: "profit", en: "Shop expenses (incl. journals)", bn: "দোকানের খরচ (জার্নাল সহ)", amount: -r2(acc.expenseTotal) });
  if (r2(acc.purchaseAdjust) !== 0) out.push({ key: "purchaseAdjust", section: "profit", en: "Purchase bill adjustments (freight / other, not in product cost)", bn: "ক্রয় বিলের সমন্বয় (ভাড়া / অন্যান্য, মালের খরচে নয়)", amount: -r2(acc.purchaseAdjust) });
  if (r2(acc.stockAdjustLoss) !== 0) out.push({ key: "stockAdjust", section: "profit", en: "Stock adjustments / write-offs", bn: "স্টক অ্যাডজাস্টমেন্ট / রাইট-অফ", amount: -r2(acc.stockAdjustLoss) });
  if (r2(acc.warrantyStockGain) !== 0) out.push({ key: "warrantyStock", section: "profit", en: "Warranty replacement stock received", bn: "ওয়ারেন্টিতে বদলে পাওয়া স্টক", amount: r2(acc.warrantyStockGain) });
  out.push({ key: "netProfit", section: "profit", en: acc.netProfit >= 0 ? "Net profit" : "Net loss", bn: acc.netProfit >= 0 ? "নিট লাভ" : "নিট ক্ষতি", amount: r2(acc.netProfit), total: true });
  out.push({ key: "atZero", section: "tax", en: `First ${cur} ${m(ct.threshold)} - 0%`, bn: `প্রথম ${cur} ${m(ct.threshold)} পর্যন্ত - 0%`, amount: ct.atZero });
  out.push({ key: "atRate", section: "tax", en: `Profit above that - ${ct.rate}%`, bn: `তার বেশি লাভ - ${ct.rate}%`, amount: ct.atRate });
  if (ct.sbrApplied) out.push({ key: "sbr", section: "tax", en: "Small Business Relief applied", bn: "Small Business Relief নেওয়া হয়েছে", amount: 0 });
  out.push({ key: "tax", section: "tax", en: "Estimated Corporate Tax", bn: "আনুমানিক Corporate Tax", amount: ct.tax, total: true });
  return out;
}

/** CSV rows for the estimate: what it is (the note), the year, every line, the due date. */
export function ctEstimateRows(acc, ct, { fyLabel = "", from = "", to = "", cur = "AED", bn = false } = {}) {
  const lines = ctEstimateLines(acc, ct, { cur });
  const L = (x) => (bn ? x.bn : x.en);
  return [
    [bn ? "Corporate Tax - আনুমানিক হিসাব (জমা দেওয়া রিটার্ন নয়)" : "Corporate Tax - estimate (not a filed return)"],
    [bn ? CT_ESTIMATE_NOTE.bn : CT_ESTIMATE_NOTE.en],
    [`${bn ? "বছর" : "Year"} ${fyLabel}`, `${from} - ${to}`],
    ["Particulars", `Amount (${cur})`],
    ...lines.map((x) => [x.total ? L(x) : `   ${L(x)}`, r2(x.amount).toFixed(2)]),
    ...(to ? [[bn ? "রিটার্ন ও পেমেন্টের শেষ তারিখ (FTA)" : "Return and payment due by (FTA)", ctDueDate(to)]] : []),
  ];
}
