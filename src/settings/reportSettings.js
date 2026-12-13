// Report Settings (Settings -> Report settings): one screen that lists every report hub with what it offers
// (period, print, Excel) and opens it, plus the shop's default period for reports that start on a date range.
// S4 keeps each hub's filters inside the hub; this page is the map and the one shared default.

export const REPORT_PERIODS = ["month", "today", "year", "all"];
export const PERIOD_LABEL = { month: ["এই মাস", "This month"], today: ["আজ", "Today"], year: ["এই বছর", "This year"], all: ["সব সময়", "All time"] };
export const reportPeriodOf = (shop) => (REPORT_PERIODS.includes(String(shop?.reportDefaultPeriod || "").toLowerCase()) ? String(shop.reportDefaultPeriod).toLowerCase() : "month");

const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
/** { from, to } of the shop's default period on `today` (a Date). All time = both empty. */
export function defaultReportRange(shop, today = new Date()) {
  const to = iso(today);
  switch (reportPeriodOf(shop)) {
    case "today": return { from: to, to };
    case "year": return { from: `${today.getFullYear()}-01-01`, to };
    case "all": return { from: "", to: "" };
    default: return { from: iso(new Date(today.getFullYear(), today.getMonth(), 1)), to };
  }
}

// tab: the screen; period: how it is dated; out: what it can produce
export const REPORT_HUBS = [
  { tab: "salesAnalytics", bn: "সেলস অ্যানালিটিক্স", en: "Sales Analytics", period: "range", out: ["print", "excel"],
    noteBn: "২৫টা ভিউ: সারাংশ, গ্রাফ, ক্যালেন্ডার, কাস্টমার / প্রোডাক্ট / কর্মচারী অনুযায়ী, মার্জিন, রিটার্ন, বাতিল বিল।", noteEn: "25 views: abstract, graph, calendar, by customer / product / employee, margins, returns, cancelled bills." },
  { tab: "purchaseAnalytics", bn: "পারচেজ অ্যানালিটিক্স", en: "Purchase Analytics", period: "range", out: ["print", "excel"],
    noteBn: "১৯টা ভিউ: সাপ্লায়ার / প্রোডাক্ট অনুযায়ী, রেট বিশ্লেষণ, রিটার্ন, বাতিল বিল।", noteEn: "19 views: by supplier / product, rate analysis, returns, cancelled bills." },
  { tab: "stockHub", bn: "স্টক হাব", en: "Stock Hub", period: "asOf", out: ["print", "excel"],
    noteBn: "হাতে স্টক, ইন-আউট, পণ্যের খাতা, স্টকের দাম, ওপেনিং, র‍্যাক, গোডাউন, ব্যাচ।", noteEn: "Stock on hand, in-out, item ledger, stock value, opening, rack, godown, batch." },
  { tab: "accounts", bn: "লাভ-ক্ষতি (Accounts)", en: "Accounts (Profit & Loss)", period: "range", out: ["print"],
    noteBn: "বিক্রি, খরচ, নিট লাভ, টাকা আসা-যাওয়া।", noteEn: "Sales, expenses, net profit, money in / out." },
  { tab: "balanceSheet", bn: "ব্যালেন্স শিট", en: "Balance Sheet", period: "asOf", out: ["print", "excel"],
    noteBn: "সম্পদ, দায়, মূলধন; P&L-এর সাথে মেলে কিনা দেখায়।", noteEn: "Assets, liabilities, equity; shows whether it agrees with the P&L." },
  { tab: "trialBalance", bn: "ট্রায়াল ব্যালেন্স", en: "Trial Balance", period: "range", out: ["print", "excel"],
    noteBn: "প্রতিটা খাতের ডেবিট / ক্রেডিট; মাস-শেষ প্যাক।", noteEn: "Debit / credit of every account; month-end pack." },
  { tab: "booksHub", bn: "বই (ডে / ক্যাশ / ব্যাংক)", en: "Books (Day / Cash / Bank)", period: "range", out: ["print", "excel"],
    noteBn: "ডে বুক, ক্যাশ বুক, ব্যাংক বুক, ক্রেডিট / ডেবিট নোট।", noteEn: "Day Book, Cash Book, Bank Book, credit / debit notes." },
  { tab: "globalLedger", bn: "গ্লোবাল লেজার", en: "Global Ledger", period: "range", out: ["print"],
    noteBn: "যে কোনো খাত বা পার্টির স্টেটমেন্ট; একাধিক লেজার, নেগেটিভ লেজার।", noteEn: "Statement of any account or party; multiple ledgers, negative ledgers." },
  { tab: "cashFlow", bn: "ক্যাশ ফ্লো", en: "Cash Flow", period: "range", out: ["print", "excel"],
    noteBn: "নগদ ও ব্যাংকে টাকা কোথা থেকে এলো, কোথায় গেল।", noteEn: "Where cash and bank money came from and went." },
  { tab: "partyAging", bn: "দেনাদার / পাওনাদার এজিং", en: "Debtors / Creditors Ageing", period: "asOf", out: ["print", "excel"],
    noteBn: "কার কাছে কত বাকি, কত দিনের পুরোনো।", noteEn: "Who owes how much and how old it is." },
  { tab: "tax", bn: "ট্যাক্স / VAT", en: "Tax / VAT", period: "quarter", out: ["print", "excel"],
    noteBn: "VAT201, বিক্রি / ক্রয় VAT, HS কোড, ক্যাটাগরি, Emirate অনুযায়ী।", noteEn: "VAT201, output / input VAT, by HS code, category, Emirate." },
  { tab: "statistics", bn: "পরিসংখ্যান", en: "Statistics", period: "range", out: ["print", "excel"],
    noteBn: "কাস্টমার, প্রোডাক্ট, বিল, ভাউচারের সংখ্যা।", noteEn: "Counts of customers, products, bills, vouchers." },
  { tab: "ratioAnalysis", bn: "রেশিও অ্যানালাইসিস", en: "Ratio Analysis", period: "range", out: ["print", "excel"],
    noteBn: "মার্জিন, কারেন্ট রেশিও, দেনাদার দিন, স্টক দিন।", noteEn: "Margins, current ratio, debtor days, stock days." },
  { tab: "auditLog", bn: "অডিট লগ", en: "Audit Log", period: "range", out: ["excel"],
    noteBn: "কে কখন কী বানালো, বদলালো, মুছলো।", noteEn: "Who created, changed or deleted what, and when." },
];

export const PERIOD_KIND = { range: ["তারিখ থেকে - পর্যন্ত", "From - to dates"], asOf: ["একটা তারিখ পর্যন্ত", "As at one date"], quarter: ["ত্রৈমাসিক", "By quarter"] };
