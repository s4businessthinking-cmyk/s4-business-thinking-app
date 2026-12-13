// Statistics report: how much the shop holds and how much was entered in a period - counts only, no money.
// Masters (customers, suppliers, products, employees): how many there are now, how many are active, and how many
// were added in the period (by createdAt). Documents (bills, orders, returns, vouchers, expenses ...): how many are
// dated in the period, split into live, draft and cancelled. Deleted records and other shops' records are not counted.

const lc = (v) => String(v ?? "").trim().toLowerCase();
const pad = (v) => String(v).padStart(2, "0");
// a stored day ("YYYY-MM-DD...") as it is; a full timestamp on the local calendar day
const dayOf = (v) => {
  if (!v) return "";
  const s = String(v);
  if (/^\d{4}-\d{2}-\d{2}$/.test(s) || s.endsWith("T00:00:00.000Z")) return s.slice(0, 10);
  const d = new Date(s);
  if (Number.isNaN(d.getTime())) return /^\d{4}-\d{2}-\d{2}/.test(s) ? s.slice(0, 10) : "";
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};
const mine = (d, shopId) => d && !d.isDeleted && !d.deleted && (!shopId || !d.shopId || d.shopId === shopId);
const inRange = (day, from, to) => !!day && (!from || day >= from) && (!to || day <= to);

/** Masters: key, the data list it reads, labels. A record is inactive when its status says so or it was merged away. */
export const STAT_MASTERS = [
  { key: "customers", bn: "কাস্টমার", en: "Customers" },
  { key: "vendors", bn: "সাপ্লায়ার", en: "Suppliers" },
  { key: "products", bn: "প্রোডাক্ট", en: "Products" },
  { key: "employees", bn: "কর্মচারী", en: "Employees" },
];
const inactive = (r) => ["inactive", "blocked", "left", "off"].includes(lc(r.status)) || r.active === false || !!r.mergedInto;

/** Documents: key, the data list, the date fields tried in order (createdAt last), labels; `only` narrows a list. */
export const STAT_DOCS = [
  { key: "salesInvoices", list: "salesInvoices", dates: ["invoiceDate"], bn: "সেলস বিল", en: "Sales bills" },
  { key: "salesReturns", list: "salesReturns", dates: ["returnDate"], bn: "সেলস রিটার্ন / ক্রেডিট নোট", en: "Sales returns / credit notes" },
  { key: "quotations", list: "quotations", dates: ["quotationDate", "invoiceDate", "date"], bn: "কোটেশন", en: "Quotations" },
  { key: "salesOrders", list: "salesOrders", dates: ["soDate", "orderDate", "date"], bn: "সেলস অর্ডার", en: "Sales orders" },
  { key: "deliveryNotes", list: "deliveryNotes", dates: ["invoiceDate", "date"], bn: "ডেলিভারি নোট", en: "Delivery notes" },
  { key: "jobOrders", list: "jobOrders", dates: ["jobDate", "date"], bn: "জব কার্ড", en: "Job cards" },
  { key: "purchaseInvoices", list: "purchaseInvoices", dates: ["invoiceDate"], bn: "পারচেজ বিল", en: "Purchase bills" },
  { key: "purchaseReturns", list: "purchaseReturns", dates: ["returnDate"], bn: "পারচেজ রিটার্ন / ডেবিট নোট", en: "Purchase returns / debit notes" },
  { key: "purchaseOrders", list: "purchaseOrders", dates: ["orderDate", "poDate", "date"], bn: "পারচেজ অর্ডার", en: "Purchase orders" },
  { key: "goodsReceipts", list: "goodsReceipts", dates: ["receiveDate", "date"], bn: "মাল গ্রহণ (GRN)", en: "Goods receipts (GRN)" },
  { key: "salesReceipts", list: "salesReceipts", dates: ["receiptDate"], bn: "রিসিপ্ট ভাউচার", en: "Receipt vouchers" },
  { key: "purchasePayments", list: "purchasePayments", dates: ["paymentDate"], bn: "পেমেন্ট ভাউচার", en: "Payment vouchers" },
  { key: "journal", list: "accountVouchers", dates: ["voucherDate"], only: (v) => lc(v.voucherType) === "journal", bn: "জার্নাল ভাউচার", en: "Journal vouchers" },
  { key: "contra", list: "accountVouchers", dates: ["voucherDate"], only: (v) => lc(v.voucherType) === "contra", bn: "কন্ট্রা ভাউচার", en: "Contra vouchers" },
  { key: "memo", list: "accountVouchers", dates: ["voucherDate"], only: (v) => lc(v.voucherType) === "memo", bn: "মেমো ভাউচার", en: "Memo vouchers" },
  { key: "expenses", list: "expenses", dates: ["expenseDate"], bn: "খরচ", en: "Expenses" },
  { key: "stockAdjustments", list: "stockAdjustments", dates: ["adjustDate", "date"], bn: "স্টক অ্যাডজাস্টমেন্ট", en: "Stock adjustments" },
];
const dateOf = (doc, fields) => { for (const f of fields) { const d = dayOf(doc[f]); if (d) return d; } return dayOf(doc.createdAt); };
const stateOf = (doc) => { const s = lc(doc.status); return s === "cancelled" || s === "canceled" ? "cancelled" : s === "draft" ? "draft" : "live"; };

/**
 * data: { customers, vendors, products, employees, salesInvoices, ... } (lists; a missing list counts as empty).
 * opts: { shopId, from, to }.
 * -> { masters: [{ key, total, active, inactive, added }], docs: [{ key, total, live, draft, cancelled }],
 *      totals: { masters, added, docs, live, draft, cancelled } }
 * masters.total is as of now (not the period); added and every docs figure are of the period.
 */
export function buildStatistics(data, { shopId = "", from = "", to = "" } = {}) {
  const masters = STAT_MASTERS.map((m) => {
    const list = (data?.[m.key] || []).filter((r) => mine(r, shopId));
    const off = list.filter(inactive).length;
    return { key: m.key, total: list.length, active: list.length - off, inactive: off, added: list.filter((r) => inRange(dayOf(r.createdAt), from, to)).length };
  });
  const docs = STAT_DOCS.map((d) => {
    const row = { key: d.key, total: 0, live: 0, draft: 0, cancelled: 0 };
    (data?.[d.list] || []).forEach((doc) => {
      if (!mine(doc, shopId) || (d.only && !d.only(doc)) || !inRange(dateOf(doc, d.dates), from, to)) return;
      row.total += 1; row[stateOf(doc)] += 1;
    });
    return row;
  });
  const sum = (list, k) => list.reduce((t, r) => t + r[k], 0);
  return {
    masters, docs,
    totals: { masters: sum(masters, "total"), added: sum(masters, "added"), docs: sum(docs, "total"), live: sum(docs, "live"), draft: sum(docs, "draft"), cancelled: sum(docs, "cancelled") },
  };
}

/** CSV / print rows (fixed English): the masters block, a blank line, the documents block. */
export function statisticsRows(stats) {
  const name = (list, key) => list.find((x) => x.key === key)?.en || key;
  return [
    ["Masters", "Total now", "Active", "Inactive", "Added in the period"],
    ...stats.masters.map((r) => [name(STAT_MASTERS, r.key), String(r.total), String(r.active), String(r.inactive), String(r.added)]),
    ["Total", String(stats.totals.masters), "", "", String(stats.totals.added)],
    [],
    ["Documents in the period", "Total", "Live", "Draft", "Cancelled"],
    ...stats.docs.map((r) => [name(STAT_DOCS, r.key), String(r.total), String(r.live), String(r.draft), String(r.cancelled)]),
    ["Total", String(stats.totals.docs), String(stats.totals.live), String(stats.totals.draft), String(stats.totals.cancelled)],
  ];
}

export const statisticsFileName = (from, to) => `statistics-${from || "start"}-${to || "today"}.csv`;
