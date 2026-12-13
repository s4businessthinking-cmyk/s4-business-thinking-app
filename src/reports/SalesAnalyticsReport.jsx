// Sales Analytics: one screen over the live sales bills and returns for a period, with filters and export,
// broken down by period, customer, product, brand / category / product group, payment method and salesman, plus the money each
// employee collected (bills and receipts) and each employee's performance (sales, margin, collection).
import { defaultReportRange } from "../settings/reportSettings.js";
import React, { useEffect, useMemo, useRef, useState } from "react";
import { PM_CSS } from "../product-master/pmStyles";
import { SI_CSS, usePmFitHeight, usePmMobile } from "../sales-invoice/siSkin";
import { loadInvoiceRows, rowsOf } from "../inventory/stockFromInvoices";
import { offlineList } from "../offline/offlineRepository";
import { printWithSettings } from "../print/printSettings.js";
import { generateStatementHTML } from "../print/printDesign.js";
import { saveTextFile } from "../utils/saveTextFile.js";
import { r2 } from "./reportFilters.js";
import { MAIN_LOCATION_ID, locationPath, normalizeLocations } from "../inventory/stockLocations.js";
import { NO_AREA_KEY } from "./partyArea.js";
import { TOP_SIZES, topItems } from "./topItems.js";
import { buildAbstract, OTHERS_KEY } from "./abstract.js";
import { chartSeries } from "./chartData.js";
import AnalyticsCharts from "./AnalyticsCharts.jsx";
import { calendarMonths, monthGrid, nextMonth, prevMonth } from "./calendar.js";
import AnalyticsCalendar from "./AnalyticsCalendar.jsx";
import { adjustmentReport, NO_REASON_KEY as NO_ADJ_REASON } from "./billAdjustments.js";
import { freeItemsReport } from "./freeItems.js";
import { buildSalesAnalytics, sortMarginRows } from "./salesAnalytics.js";
import DateField from "../components/DateField.jsx";
import { payMethodLabel } from "./payLabels.js";
import { SI_PAY } from "../sales-invoice/siPay.js";
import { customerOptions, customerProductHistory } from "./customerHistory.js";
import { customerProductMatrix, employeeProductMatrix, OTHER_COLUMN } from "./customerMatrix.js";
import { collectionEntries, collectorsOf, employeeCollection } from "./employeeCollection.js";
import { employeePerformance } from "./employeePerformance.js";
import { buildSalesReturnReport, NO_REASON_KEY, VALUE_NOTE_KEY } from "./returnReport.js";
import { cancelledBills } from "./cancelledBills.js";

const money = (v) => r2(v).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const qf = (v) => (Math.round((Number(v) || 0) * 1000) / 1000).toLocaleString("en-US", { maximumFractionDigits: 3 });
const localDay = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const monthStart = () => { const d = new Date(); return localDay(new Date(d.getFullYear(), d.getMonth(), 1)); };
const fmtDay = (d) => (d ? String(d).slice(0, 10).split("-").reverse().join("/") : "");
const fmtPeriod = (p) => (p.length === 7 ? `${p.slice(5, 7)}/${p.slice(0, 4)}` : fmtDay(p));
const csvCell = (v) => { const s = String(v ?? ""); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };

const VIEWS = [
  { id: "abstract", bn: "অ্যাবস্ট্র্যাক্ট (এক পাতা)", en: "Abstract (one page)" },
  { id: "graph", bn: "গ্রাফ", en: "Graph" },
  { id: "calendar", bn: "ক্যালেন্ডার", en: "Calendar" },
  { id: "period", bn: "সময় অনুযায়ী", en: "By period" },
  { id: "customer", bn: "কাস্টমার", en: "Customers" },
  { id: "product", bn: "প্রোডাক্ট", en: "Products" },
  { id: "group", bn: "ব্র্যান্ড / ক্যাটাগরি / গ্রুপ", en: "Brand / category / group" },
  { id: "location", bn: "লোকেশন অনুযায়ী", en: "Location wise" },
  { id: "top", bn: "সেরা প্রোডাক্ট", en: "Top items" },
  { id: "area", bn: "এলাকা অনুযায়ী", en: "Area performance" },
  { id: "payment", bn: "পেমেন্ট / সেলসম্যান", en: "Payment / salesman" },
  { id: "invoices", bn: "বিল তালিকা", en: "Bills" },
  { id: "register", bn: "বিল অনুযায়ী প্রোডাক্ট", en: "Bill wise products" },
  { id: "adjustments", bn: "ডিসকাউন্ট / অ্যাডজাস্টমেন্ট", en: "Discount / adjustment" },
  { id: "free", bn: "ফ্রি আইটেম", en: "Free items" },
  { id: "employeeBills", bn: "কর্মী অনুযায়ী বিল", en: "Employee bills" },
  { id: "billMargin", bn: "বিল অনুযায়ী মার্জিন", en: "Bill margin", cost: true },
  { id: "productMargin", bn: "প্রোডাক্ট অনুযায়ী মার্জিন", en: "Product margin", cost: true },
  { id: "customerHistory", bn: "কাস্টমারের প্রোডাক্ট হিস্ট্রি", en: "Customer history" },
  { id: "customerProduct", bn: "কাস্টমার × প্রোডাক্ট", en: "Customer × product" },
  { id: "employeeProduct", bn: "কর্মী × প্রোডাক্ট", en: "Employee × product" },
  { id: "employeeCollection", bn: "কর্মী অনুযায়ী কালেকশন", en: "Employee collection" },
  { id: "employeePerformance", bn: "কর্মীর পারফরম্যান্স", en: "Employee performance" },
  { id: "returns", bn: "সেলস রিটার্ন", en: "Sales returns" },
  { id: "cancelled", bn: "বাতিল বিল", en: "Cancelled bills" },
];
// calendar weekday heads, Monday first (calendar.js WEEK_START); WEEKDAY_OF maps Date.getDay() to them
const WEEKDAYS = [["সোম", "Mon"], ["মঙ্গল", "Tue"], ["বুধ", "Wed"], ["বৃহঃ", "Thu"], ["শুক্র", "Fri"], ["শনি", "Sat"], ["রবি", "Sun"]];
const WEEKDAY_OF = [6, 0, 1, 2, 3, 4, 5];
const KIND_LABEL = { bill: ["বিলের সাথে", "With bill"], receipt: ["রিসিট", "Receipt"], refund: ["রিফান্ড দেওয়া", "Refund paid"] };
// customer x product cells: amount, quantity or both; the screen and the print show the biggest products as columns
const MATRIX_SHOW = [["net", "টাকা", "Amount"], ["qty", "পরিমাণ", "Qty"], ["both", "পরিমাণ ও টাকা", "Qty and amount"]];
const MATRIX_COLS = 12;
const isMatrixView = (v) => v === "customerProduct" || v === "employeeProduct";
// the matrix of the open view: customers or employees (salesmen) by product
const matrixOf = (v, a, opts) => (v === "employeeProduct" ? employeeProductMatrix(a, opts) : customerProductMatrix(a, opts));
// "" keeps the built order: bills newest first, products by net sales
const MARGIN_SORTS = [
  { id: "", bill: ["তারিখ", "Date"], product: ["বিক্রি বেশি আগে", "Highest sales first"] },
  { id: "high", bill: ["মার্জিন বেশি আগে", "Highest margin first"], product: ["মার্জিন বেশি আগে", "Highest margin first"] },
  { id: "margin", bill: ["মার্জিন কম আগে", "Lowest margin first"], product: ["মার্জিন কম আগে", "Lowest margin first"] },
  { id: "pct", bill: ["মার্জিন % কম আগে", "Lowest margin % first"], product: ["মার্জিন % কম আগে", "Lowest margin % first"] },
];
const fmtWhen = (iso) => { const d = new Date(iso || ""); return iso && !Number.isNaN(d.getTime()) ? `${fmtDay(localDay(d))} ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}` : ""; };
const isMarginView = (v) => v === "billMargin" || v === "productMargin";
// sales return report groupings (returnReport.js)
const RETURN_GROUPS = [["list", "রিটার্ন ধরে", "By return"], ["product", "প্রোডাক্ট ধরে", "By product"], ["customer", "কাস্টমার ধরে", "By customer"], ["reason", "কারণ ধরে", "By reason"]];
const STATUS_LABEL = { paid: ["পরিশোধিত", "Paid"], partial: ["আংশিক", "Partial"], unpaid: ["বাকি", "Unpaid"] };
const TYPE_LABEL = { tax: ["ট্যাক্স ইনভয়েস", "Tax invoice"], regular: ["সাধারণ বিল", "Regular bill"] };
// Summary tiles are wide enough for an amount on one line; a long label wraps, the figure never breaks.
const SA_CSS = `
.sa-kpis { grid-template-columns: repeat(auto-fit, minmax(170px, 1fr)); }
.sa-kpis .si-kpi b { flex: 0 0 auto; white-space: nowrap; overflow: visible; text-overflow: clip; font-variant-numeric: tabular-nums; }
.sa-kpis .si-kpi span { white-space: normal; line-height: 1.25; }
.sa-table { width: 100%; border-collapse: collapse; font-size: 11.5px; }
.sa-table th { text-align: left; background: #e8eef7; padding: 3px 5px; border-bottom: 1px solid #8797a9; white-space: nowrap; position: sticky; top: 0; z-index: 1; }
.sa-table td { padding: 3px 5px; border-bottom: 1px solid #e2e8f0; }
.sa-table .num { text-align: right; white-space: nowrap; font-variant-numeric: tabular-nums; }
.sa-table tfoot td { font-weight: 700; border-top: 1px solid #7d94b7; background: #f8fafc; }
.sa-table tr.is-link { cursor: pointer; }
.sa-table tr.is-link:hover td { background: #eef4ff; }
.sa-table tr.is-loss td { color: #b91c1c; }
.sa-bar { display: inline-block; height: 6px; background: #93b4e8; border-radius: 2px; vertical-align: middle; }
`;

export default function SalesAnalyticsReport({ lang = "en", shopId, products = [], shopName = "", cur = "AED", toast, canPrint = false, canSeeCost = false, onOpenInvoice, stockLocations, customers = [] , shop = null }) {
  const bn = lang === "bn";
  const L = (b, e) => (bn ? b : e);
  // the shop's default report period (Settings -> Report settings); month to date unless the owner chose another
  const [from, setFrom] = useState(() => defaultReportRange(shop).from);
  const [to, setTo] = useState(() => defaultReportRange(shop).to);
  const [view, setView] = useState("period");
  const [marginSort, setMarginSort] = useState("");
  const [histCustomer, setHistCustomer] = useState("");
  const [matrixShow, setMatrixShow] = useState("net");
  const [retGroup, setRetGroup] = useState("list");
  const [cancelGroup, setCancelGroup] = useState("list");
  const [location, setLocation] = useState("");
  const [locGroup, setLocGroup] = useState("location");
  const [area, setArea] = useState("");
  const [topBy, setTopBy] = useState("value");
  const [topN, setTopN] = useState(10);
  const [graphMode, setGraphMode] = useState("chart");
  const [calMonth, setCalMonth] = useState("");
  const [calDay, setCalDay] = useState("");
  const [adjGroup, setAdjGroup] = useState("bill");
  const [freeGroup, setFreeGroup] = useState("line");
  const dayListRef = useRef(null);
  const periodLabel = (k) => (k.length === 4 ? k : fmtPeriod(k));
  const areaLabel = (key, name) => (key === NO_AREA_KEY ? L("(এলাকা নেই)", "(no area)") : name || key);
  const locs = useMemo(() => normalizeLocations(stockLocations), [stockLocations]);
  // a godown that was removed later still shows by the name saved on its bills
  const locName = (id, saved = "") => locationPath(locs, id, bn) || saved || id;
  const [cancelBy, setCancelBy] = useState("");
  const [customer, setCustomer] = useState("");
  const [item, setItem] = useState("");
  const [brand, setBrand] = useState("");
  const [category, setCategory] = useState("");
  const [productGroup, setProductGroup] = useState("");
  const [method, setMethod] = useState("");
  const [salesman, setSalesman] = useState("");
  const [type, setType] = useState("");
  const [status, setStatus] = useState("");
  const [rows, setRows] = useState(null);
  const [error, setError] = useState("");
  const [tick, setTick] = useState(0);
  const mobile = usePmMobile();
  const rootRef = useRef(null);
  const fitH = usePmFitHeight(rootRef, mobile, view);

  useEffect(() => {
    let cancelled = false;
    setError("");
    Promise.all([loadInvoiceRows(), offlineList("salesReceipts")])
      .then(([r, rc]) => { if (!cancelled) setRows({ ...r, receipts: rowsOf(rc) }); })
      .catch((err) => { console.warn("[S4 Sales Analytics] load failed", err); if (!cancelled) setError(String(err?.message || err)); });
    return () => { cancelled = true; };
  }, [shopId, tick]);

  useEffect(() => {
    const refresh = () => { if (document.visibilityState !== "hidden") setTick((v) => v + 1); };
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => { window.removeEventListener("focus", refresh); document.removeEventListener("visibilitychange", refresh); };
  }, []);

  const today = localDay();
  const badRange = !!(from && to && from > to);
  const filters = { shopId, from, to, today, customer, item, brand, category, productGroup, method, salesman, type, status, location, area };
  const a = useMemo(() => (rows && !badRange ? buildSalesAnalytics({ salesInvoices: rows.salesInvoices, salesReturns: rows.extras?.salesReturns || [], products, customers }, filters) : null),
    [rows, products, customers, badRange, shopId, from, to, today, customer, item, brand, category, productGroup, method, salesman, type, status, location, area]); // eslint-disable-line react-hooks/exhaustive-deps
  // discount / adjustment / round off per bill, per salesman and per reason (billAdjustments.js)
  const adjr = useMemo(() => (a && view === "adjustments" ? adjustmentReport(a.invoices, { kind: "sales" }) : null), [a, view]);
  const adjList = () => (!adjr ? [] : adjGroup === "person" ? adjr.byPerson : adjGroup === "reason" ? adjr.byReason : adjr.rows);
  // free item lines of the period (freeItems.js): by line, product, customer and salesman
  const fr = useMemo(() => (a && view === "free" ? freeItemsReport(a, { kind: "sales", products }) : null), [a, view, products]);
  const freeList = () => (!fr ? [] : freeGroup === "product" ? fr.byProduct : freeGroup === "party" ? fr.byParty : freeGroup === "person" ? fr.byPerson : fr.rows);
  // Calendar: the months the dates cover; the picked one, else the month of the end date
  const calMonths = useMemo(() => (a ? calendarMonths(from, to, a.byDay, today) : []), [a, from, to, today]);
  const curMonth = calMonths.includes(calMonth) ? calMonth : calMonths[calMonths.length - 1] || today.slice(0, 7);
  const cal = useMemo(() => (a && view === "calendar" ? monthGrid(curMonth, a.byDay, { from, to, today }) : null), [a, view, curMonth, from, to, today]);
  const dayBills = cal && calDay.startsWith(curMonth) ? a.invoices.filter((r) => r.date === calDay) : [];
  // a picked day brings its bill list into sight (it sits under the grid)
  useEffect(() => { if (calDay && view === "calendar") dayListRef.current?.scrollIntoView({ block: "nearest", behavior: "smooth" }); }, [calDay, view]);
  // Customer history: the customer picked here (not the text filter), the product text filter and the dates
  const custOpts = useMemo(() => (rows ? customerOptions(rows.salesInvoices, shopId) : []), [rows, shopId]);
  const histCust = custOpts.find((o) => o.key === histCustomer) || null;
  const hist = useMemo(() => (rows && histCust && view === "customerHistory" && !badRange
    ? customerProductHistory({ salesInvoices: rows.salesInvoices, products }, { shopId, customerId: histCust.customerId, customerName: histCust.name, product: item, from, to })
    : null), [rows, products, histCust, view, badRange, shopId, item, from, to]);
  // employee collection: money taken with bills and by receipts (employeeCollection.js); dates, salesman, customer and payment apply
  const coll = useMemo(() => {
    if (!rows || badRange || (view !== "employeeCollection" && view !== "employeePerformance")) return null;
    const entries = collectionEntries({ salesInvoices: rows.salesInvoices, receipts: rows.receipts, salesReturns: rows.extras?.salesReturns || [] }, { shopId, from, to, salesman, customer, method });
    return { entries, ...employeeCollection(entries) };
  }, [rows, badRange, view, shopId, from, to, salesman, customer, method]);
  const perf = useMemo(() => (a && coll && view === "employeePerformance" ? employeePerformance(a, coll) : null), [a, coll, view]);
  // sales returns of the period by return, product, customer and reason; the same filters as the bills
  const rr = useMemo(() => (rows && !badRange && view === "returns" ? buildSalesReturnReport({ salesInvoices: rows.salesInvoices, salesReturns: rows.extras?.salesReturns || [], products, customers }, filters) : null),
    [rows, products, customers, badRange, view, shopId, from, to, customer, item, brand, category, productGroup, method, salesman, type, status, location, area]); // eslint-disable-line react-hooks/exhaustive-deps
  const retList = () => (!rr ? [] : retGroup === "product" ? rr.byProduct : retGroup === "customer" ? rr.byParty : retGroup === "reason" ? rr.byReason : rr.returns);
  // cancelled bills with who cancelled them and when (cancelledBills.js); the audit log is read only for this view
  const [audit, setAudit] = useState(null);
  useEffect(() => {
    if (view !== "cancelled") return undefined;
    let cancelled = false;
    offlineList("auditLogs").then((r) => { if (!cancelled) setAudit(rowsOf(r)); }).catch((err) => { console.warn("[S4 Cancelled bills] audit log load failed", err); if (!cancelled) setAudit([]); });
    return () => { cancelled = true; };
  }, [view, tick]);
  const cb = useMemo(() => (rows && audit && !badRange && view === "cancelled" ? cancelledBills(rows.salesInvoices, audit, { kind: "sales", shopId, from, to, party: customer, by: cancelBy }) : null),
    [rows, audit, badRange, view, shopId, from, to, customer, cancelBy]);
  const cancelList = () => (!cb ? [] : cancelGroup === "user" ? cb.byUser : cb.rows);
  // the salesman picker also lists who took receipts without selling (collectedByName / createdByName)
  const salesmenOpts = useMemo(() => {
    if (!a) return [];
    if (!rows) return a.options.salesmen;
    return [...new Set([...a.options.salesmen, ...collectorsOf({ salesInvoices: rows.salesInvoices, receipts: rows.receipts, salesReturns: rows.extras?.salesReturns || [] }, shopId)])].sort();
  }, [a, rows, shopId]);
  const anyFilter = !!(customer || item || brand || category || productGroup || method || salesman || type || status || location || area);
  const clearFilters = () => { setCustomer(""); setItem(""); setBrand(""); setCategory(""); setProductGroup(""); setLocation(""); setArea(""); setMethod(""); setSalesman(""); setType(""); setStatus(""); };

  const pick = (map, k) => { const x = map[k]; return x ? L(x[0], x[1]) : k || "-"; };
  const methodName = (k) => payMethodLabel(k, { table: SI_PAY, bn });
  const statusName = (k) => pick(STATUS_LABEL, k);
  const typeName = (k) => pick(TYPE_LABEL, k);
  const period = `${from ? fmtDay(from) : L("শুরু", "Start")} — ${to ? fmtDay(to) : L("আজ", "Today")}`;
  const filterLine = [customer && `${L("কাস্টমার", "Customer")}: ${customer}`, item && `${L("প্রোডাক্ট", "Product")}: ${item}`, brand && `${L("ব্র্যান্ড", "Brand")}: ${brand}`,
    category && `${L("ক্যাটাগরি", "Category")}: ${category}`, productGroup && `${L("প্রোডাক্ট গ্রুপ", "Product group")}: ${productGroup}`, location && `${L("লোকেশন", "Location")}: ${locName(location)}`, area && `${L("এলাকা", "Area")}: ${areaLabel(area, (a?.options.areas || []).find((x) => x.key === area)?.name)}`, method && methodName(method), salesman && `${L("সেলসম্যান", "Salesman")}: ${salesman}`, type && typeName(type), status && statusName(status)].filter(Boolean).join(" · ");
  const pct = (v, total) => (total > 0 ? `${((v / total) * 100).toFixed(1)}%` : "");
  const views = VIEWS.filter((v) => !v.cost || canSeeCost);
  const marginPct = (v) => (v == null ? "" : `${v.toFixed(2)}%`);
  const costBasis = (r) => (r.unknown ? L("খরচ জানা নেই", "Cost unknown") : r.estimated ? L("আনুমানিক", "Estimated") : L("বিক্রির দিনের", "At sale"));
  // rows of the open view in the order shown (the margin views can be re-sorted)
  // employees: the ones with bills first (by amount), a returns-only row ("-": returns without a live bill) last
  const employeeRows = () => [...a.bySalesman].sort((x, y) => (y.count > 0) - (x.count > 0) || y.amount - x.amount);
  const viewList = () => (view === "abstract" || view === "graph" || view === "calendar" ? [] : view === "adjustments" ? adjList() : view === "free" ? freeList() : view === "top" ? topItems(a.byProduct, { by: topBy, n: topN }).rows : view === "area" ? a.byArea : view === "location" ? (locGroup === "product" ? a.byLocationProduct : a.byLocation) : view === "register" ? a.lines : view === "cancelled" ? cancelList() : view === "returns" ? retList() : view === "employeePerformance" ? perf?.rows || [] : view === "employeeCollection" ? (salesman ? coll?.entries : coll?.rows) || [] : view === "employeeBills" ? employeeRows() : isMatrixView(view) ? matrixOf(view, a, { maxCols: MATRIX_COLS }).rows : view === "customerHistory" ? hist?.rows || [] : view === "billMargin" ? sortMarginRows(a.invoices, marginSort) : view === "productMargin" ? sortMarginRows(a.byProduct, marginSort) : view === "period" ? a.byPeriod : view === "customer" ? a.byCustomer : view === "product" ? a.byProduct : view === "invoices" ? a.invoices : []);

  // The table of the open view, shared by screen, print and CSV: { title, cols, num, rows, foot, extra? }
  // extra: a second table (customer history: last and average price per product)
  // full: the export - every product as its own pair of columns (quantity, amount), not only the biggest
  const table = ({ full = false } = {}) => {
    const k = a.kpi;
    const amountCol = `${L("টাকা (VAT সহ)", "Amount (incl. VAT)")} (${cur})`, netCol = `${L("নিট (VAT ছাড়া)", "Net (excl. VAT)")} (${cur})`;
    if (isMatrixView(view)) {
      const emp = view === "employeeProduct";
      const m = matrixOf(view, a, { maxCols: full ? 0 : MATRIX_COLS });
      const head = (c) => (c.key === OTHER_COLUMN ? L(`অন্যান্য প্রোডাক্ট (${m.hidden}টি)`, `Other products (${m.hidden})`) : [c.code, c.name].filter(Boolean).join(" "));
      const show = full ? "pair" : matrixShow;
      const cell = (c) => (show === "qty" ? (c.qty ? qf(c.qty) : "") : show === "both" ? (c.qty || c.net ? `${qf(c.qty)} / ${money(c.net)}` : "") : c.net ? money(c.net) : "");
      const cellCols = (c) => (show === "pair" ? [c.qty ? qf(c.qty) : "", c.net ? money(c.net) : ""] : [cell(c)]);
      const colHeads = m.columns.flatMap((c) => (show === "pair" ? [`${head(c)} ${L("পরিমাণ", "Qty")}`, `${head(c)} (${cur})`] : [head(c)]));
      const totalHeads = show === "pair" ? [L("মোট পরিমাণ", "Total qty"), `${L("মোট", "Total")} (${cur})`] : [`${L("মোট", "Total")}${show === "qty" ? "" : ` (${cur})`}`];
      const totalCols = (r) => (show === "pair" ? [qf(r.qty), money(r.net)] : [cell(r)]);
      const cols = [emp ? L("সেলসম্যান", "Salesman") : L("কাস্টমার", "Customer"), ...colHeads, ...totalHeads];
      return { title: emp ? L("কর্মী × প্রোডাক্ট (নিট, VAT ছাড়া; পরিমাণ বেস ইউনিটে)", "EMPLOYEE × PRODUCT (NET EXCL. VAT; QTY IN BASE UNITS)") : L("কাস্টমার × প্রোডাক্ট (নিট, VAT ছাড়া; পরিমাণ বেস ইউনিটে)", "CUSTOMER × PRODUCT (NET EXCL. VAT; QTY IN BASE UNITS)"),
        cols, num: cols.map((_, i) => i).slice(1),
        rows: m.rows.map((r) => [emp && r.key === "-" ? L("(সেলসম্যান নেই)", "(no salesman)") : r.name, ...r.cells.flatMap(cellCols), ...totalCols(r)]),
        foot: [L("মোট", "Total"), ...m.totals.cells.flatMap(cellCols), ...totalCols(m.totals)] };
    }
    if (view === "register") {
      const ls = a.lines;
      const bills = new Set(ls.map((l) => l.invoiceId)).size;
      const sum = (key) => ls.reduce((t, l) => t + (Number(l[key]) || 0), 0);
      return { title: L("বিল অনুযায়ী প্রোডাক্ট (আইটেম রেজিস্টার)", "BILL WISE PRODUCT ANALYSIS (ITEM REGISTER)"),
        cols: [L("তারিখ", "Date"), L("বিল নং", "Bill No"), L("কাস্টমার", "Customer"), L("সেলসম্যান", "Salesman"), L("কোড", "Code"), L("প্রোডাক্ট", "Product"), L("ব্র্যান্ড", "Brand"),
          L("পরিমাণ", "Qty"), L("ইউনিট", "Unit"), L("বেস পরিমাণ", "Base qty"), L("রেট", "Rate"), L("ডিসকাউন্ট", "Discount"), netCol, "VAT", `${L("মোট", "Total")} (${cur})`,
          ...(canSeeCost ? [`${L("খরচ", "Cost")} (${cur})`, `${L("মার্জিন", "Margin")} (${cur})`, L("মার্জিন %", "Margin %")] : [])], num: [7, 9, 10, 11, 12, 13, 14, ...(canSeeCost ? [15, 16, 17] : [])],
        rows: ls.map((l) => [fmtDay(l.date), l.no, l.party, l.salesman || "-", l.code, l.name, l.brand, qf(l.qty), l.unit, qf(l.baseQty), money(l.rate), l.discount ? money(l.discount) : "",
          money(l.net), money(l.vat), money(l.total), ...(canSeeCost ? [money(l.cost), money(l.margin), marginPct(l.marginPct) || "-"] : [])]),
        foot: [L("মোট", "Total"), L(`${bills}টি বিল`, `${bills} bill${bills === 1 ? "" : "s"}`), "", "", "", L(`${ls.length}টি লাইন`, `${ls.length} line${ls.length === 1 ? "" : "s"}`), "", "", "", qf(sum("baseQty")), "", "",
          money(sum("net")), money(sum("vat")), money(sum("total")), ...(canSeeCost ? [money(sum("cost")), money(sum("net") - sum("cost")), sum("net") ? marginPct(((sum("net") - sum("cost")) / sum("net")) * 100) : ""] : [])] };
    }
    if (view === "location") {
      const sum = (list, key) => list.reduce((t, r) => t + (Number(r[key]) || 0), 0);
      if (locGroup === "product") {
        const list = a.byLocationProduct;
        const locNet = new Map(a.byLocation.map((r) => [r.key, r.net]));
        return { title: L("লোকেশন × প্রোডাক্ট অনুযায়ী বিক্রি", "SALES BY LOCATION AND PRODUCT"),
          cols: [L("লোকেশন", "Location"), L("কোড", "Code"), L("প্রোডাক্ট", "Product"), L("ব্র্যান্ড", "Brand"), L("পরিমাণ", "Qty"), L("বিল", "Bills"), netCol, L("লোকেশনে ভাগ", "Share of location"), ...(canSeeCost ? [`${L("খরচ", "Cost")} (${cur})`, `${L("মার্জিন", "Margin")} (${cur})`, L("মার্জিন %", "Margin %")] : [])],
          num: [4, 5, 6, 7, ...(canSeeCost ? [8, 9, 10] : [])],
          rows: list.map((r) => [locName(r.locationId), r.code, r.name, r.brand, qf(r.qty), String(r.bills), money(r.net), pct(r.net, locNet.get(r.locationId) || 0), ...(canSeeCost ? [money(r.cost), money(r.margin), marginPct(r.marginPct) || "-"] : [])]),
          foot: [L("মোট", "Total"), "", L(`${list.length}টি সারি`, `${list.length} row${list.length === 1 ? "" : "s"}`), "", qf(sum(list, "qty")), "", money(sum(list, "net")), "", ...(canSeeCost ? [money(sum(list, "cost")), money(sum(list, "net") - sum(list, "cost")), sum(list, "net") ? marginPct(((sum(list, "net") - sum(list, "cost")) / sum(list, "net")) * 100) : ""] : [])] };
      }
      const list = a.byLocation;
      const tAfter = sum(list, "netSales");
      const tCost = list.reduce((t, r) => t + r.cost - r.returnsCost, 0);
      return { title: L("লোকেশন (গুদাম) অনুযায়ী বিক্রি", "SALES BY LOCATION (GODOWN)"),
        cols: [L("লোকেশন", "Location"), L("বিল", "Bills"), L("পরিমাণ", "Qty"), netCol, `${L("রিটার্ন (VAT সহ)", "Returns (incl. VAT)")} (${cur})`, `${L("নিট বিক্রি (রিটার্নের পরে)", "Net sales (after returns)")} (${cur})`, L("ভাগ", "Share"), ...(canSeeCost ? [`${L("খরচ", "Cost")} (${cur})`, `${L("মার্জিন", "Margin")} (${cur})`, L("মার্জিন %", "Margin %")] : [])],
        num: [1, 2, 3, 4, 5, 6, ...(canSeeCost ? [7, 8, 9] : [])],
        rows: list.map((r) => [locName(r.key, r.savedName), String(r.count), qf(r.qty), money(r.net), r.returns ? money(r.returns) : "", money(r.netSales), pct(r.netSales, tAfter), ...(canSeeCost ? [money(r.cost - r.returnsCost), money(r.margin), marginPct(r.marginPct) || "-"] : [])]),
        foot: [L("মোট", "Total"), String(sum(list, "count")), qf(sum(list, "qty")), money(sum(list, "net")), sum(list, "returns") ? money(sum(list, "returns")) : "", money(tAfter), "", ...(canSeeCost ? [money(tCost), money(tAfter - tCost), tAfter ? marginPct(((tAfter - tCost) / tAfter) * 100) : ""] : [])] };
    }
    if (view === "top") {
      const t = topItems(a.byProduct, { by: topBy, n: topN });
      const tt = t.totals, o = t.others;
      const byQty = topBy === "qty";
      return { title: byQty ? L(`পরিমাণে সেরা ${topN} প্রোডাক্ট (বিক্রি)`, `TOP ${topN} ITEMS BY QUANTITY (SALES)`) : L(`মূল্যে সেরা ${topN} প্রোডাক্ট (বিক্রি)`, `TOP ${topN} ITEMS BY VALUE (SALES)`),
        cols: [L("ক্রম", "Rank"), L("কোড", "Code"), L("প্রোডাক্ট", "Product"), L("ব্র্যান্ড", "Brand"), L("পরিমাণ", "Qty"), L("বিল", "Bills"), netCol, L("ভাগ", "Share"), L("ক্রমযোগ ভাগ", "Running share"), ...(canSeeCost ? [`${L("খরচ", "Cost")} (${cur})`, `${L("মার্জিন", "Margin")} (${cur})`, L("মার্জিন %", "Margin %")] : [])],
        num: [4, 5, 6, 7, 8, ...(canSeeCost ? [9, 10, 11] : [])],
        rows: [
          ...t.rows.map((r) => [String(r.rank), r.code, r.name, r.brand, qf(r.qty), String(r.bills), money(r.net), r.share == null ? "" : `${r.share.toFixed(1)}%`, r.cumShare == null ? "" : `${r.cumShare.toFixed(1)}%`, ...(canSeeCost ? [money(r.cost), money(r.margin), marginPct(r.marginPct) || "-"] : [])]),
          ...(o ? [["", "", L(`অন্যান্য (${o.count}টি প্রোডাক্ট)`, `Others (${o.count} item${o.count === 1 ? "" : "s"})`), "", qf(o.qty), "", money(o.net), pct(byQty ? o.qty : o.net, byQty ? tt.qty : tt.net), "", ...(canSeeCost ? [money(o.cost), money(o.net - o.cost), o.net ? marginPct(((o.net - o.cost) / o.net) * 100) : ""] : [])]] : []),
        ],
        foot: [L("মোট", "Total"), "", L(`${tt.count}টি প্রোডাক্ট`, `${tt.count} item${tt.count === 1 ? "" : "s"}`), "", qf(tt.qty), "", money(tt.net), tt.count ? "100%" : "", "", ...(canSeeCost ? [money(tt.cost), money(tt.net - tt.cost), tt.net ? marginPct(((tt.net - tt.cost) / tt.net) * 100) : ""] : [])] };
    }
    if (view === "area") {
      const list = a.byArea;
      const sum = (key) => list.reduce((t, r) => t + (Number(r[key]) || 0), 0);
      const tAfter = sum("netSales");
      const tCost = list.reduce((t, r) => t + r.cost - r.returnsCost, 0);
      return { title: L("এলাকা অনুযায়ী বিক্রি", "SALES BY AREA"),
        cols: [L("এলাকা", "Area"), L("কাস্টমার", "Customers"), L("বিল", "Bills"), L("পরিমাণ", "Qty"), netCol, `${L("রিটার্ন (VAT সহ)", "Returns (incl. VAT)")} (${cur})`, `${L("নিট বিক্রি (রিটার্নের পরে)", "Net sales (after returns)")} (${cur})`, L("ভাগ", "Share"), ...(canSeeCost ? [`${L("খরচ", "Cost")} (${cur})`, `${L("মার্জিন", "Margin")} (${cur})`, L("মার্জিন %", "Margin %")] : [])],
        num: [1, 2, 3, 4, 5, 6, 7, ...(canSeeCost ? [8, 9, 10] : [])],
        rows: list.map((r) => [areaLabel(r.key, r.name), String(r.customers), String(r.count), qf(r.qty), money(r.net), r.returns ? money(r.returns) : "", money(r.netSales), pct(r.netSales, tAfter), ...(canSeeCost ? [money(r.cost - r.returnsCost), money(r.margin), marginPct(r.marginPct) || "-"] : [])]),
        foot: [L("মোট", "Total"), "", String(sum("count")), qf(sum("qty")), money(sum("net")), sum("returns") ? money(sum("returns")) : "", money(tAfter), "", ...(canSeeCost ? [money(tCost), money(tAfter - tCost), tAfter ? marginPct(((tAfter - tCost) / tAfter) * 100) : ""] : [])] };
    }
    if (view === "abstract") {
      const ab = buildAbstract(a, { kind: "sales", top: 5, canSeeCost });
      const totName = {
        bills: L("বিল", "Bills"), gross: L("মোট (VAT সহ)", "Gross (incl. VAT)"), vat: "VAT", net: L("নিট (VAT ছাড়া)", "Net (excl. VAT)"),
        discount: L("ডিসকাউন্ট", "Discount"), returnsCount: L("রিটার্ন (সংখ্যা)", "Returns (count)"), returns: L("রিটার্ন (VAT সহ)", "Returns (incl. VAT)"),
        netSales: L("নিট বিক্রি (রিটার্নের পরে)", "Net sales (after returns)"), netPurchases: L("নিট ক্রয় (রিটার্নের পরে)", "Net purchases (after returns)"),
        avgBill: L("গড় বিল", "Average bill"), qty: L("পরিমাণ (বেস ইউনিট)", "Qty (base units)"), paid: L("পরিশোধ", "Paid"),
        balance: L("এখনো বাকি", "Still due"), cost: L("বিক্রির খরচ (রিটার্নের পরে)", "Cost of sales (after returns)"),
        margin: L("মার্জিন", "Margin"), marginPct: L("মার্জিন %", "Margin %"),
      };
      const secName = {
        method: L("পেমেন্ট পদ্ধতি", "Payment method"), period: L("সময়", "Period"), product: L("সেরা প্রোডাক্ট", "Top products"),
        party: L("সেরা কাস্টমার", "Top customers"), user: L("সেলসম্যান", "Salesmen"),
        location: L("লোকেশন", "Location"), area: L("এলাকা", "Area"),
      };
      const fmtTotal = (x) => (x.kind === "money" ? money(x.value) : x.kind === "qty" ? qf(x.value) : x.kind === "pct" ? (x.value == null ? "-" : `${Number(x.value).toFixed(2)}%`) : String(x.value));
      const itemName = (sec, r) => {
        if (r.key === OTHERS_KEY) return L(`অন্যান্য (${r.others}টি)`, `Others (${r.others})`);
        if (sec === "method") return methodName(r.key);
        if (sec === "period") return r.key.length === 4 ? r.key : fmtPeriod(r.key);
        if (sec === "location") return locName(r.key, r.name);
        if (sec === "area") return areaLabel(r.key, r.name);
        return r.name || r.key || "-";
      };
      const blank = ["", "", "", "", "", ""];
      const rowsOut = [
        ...ab.totals.map((x, i) => [i === 0 ? L("মোট হিসাব", "Totals") : "", totName[x.key] || x.key, "", "", fmtTotal(x), ""]),
        ...ab.sections.flatMap((s) => [blank, ...s.rows.map((r, i) => [i === 0 ? secName[s.key] : "", itemName(s.key, r), String(r.count || ""), r.qty ? qf(r.qty) : "", money(r.net),
          r.share == null ? "" : `${r.share.toFixed(1)}%`])]),
      ];
      return { title: L("সেলস অ্যাবস্ট্র্যাক্ট", "SALES ABSTRACT"), cols: [L("অংশ", "Section"), L("বিবরণ", "Item"), L("বিল", "Bills"), L("পরিমাণ", "Qty"), netCol, L("ভাগ", "Share")],
        num: [2, 3, 4, 5], rows: rowsOut, foot: null };
    }
    if (view === "graph") {
      const c = chartSeries(a, { kind: "sales", top: 10, from, to: to || today });
      const sec = (label, list, item, detail) => list.map((r, i) => [i === 0 ? label : "", item(r), money(r.value), detail(r), r.share == null ? "" : `${r.share.toFixed(1)}%`]);
      const blank = ["", "", "", "", ""];
      return { title: L("সেলস গ্রাফ", "SALES GRAPH"), cols: [L("চার্ট", "Chart"), L("বিবরণ", "Item"), `${L("নিট", "Net")} (${cur})`, L("বিল / পরিমাণ", "Bills / qty"), L("ভাগ", "Share")], num: [2, 3, 4],
        rows: [
          ...sec(L("সময় অনুযায়ী নিট বিক্রি (রিটার্নের পরে)", "Net sales by period (after returns)"), c.trend.filter((r) => r.value || r.count), (r) => periodLabel(r.key), (r) => String(r.count)),
          blank, ...sec(L("সেরা ১০ প্রোডাক্ট (নিট)", "Top 10 products (net)"), c.products, (r) => r.label, (r) => qf(r.qty)),
          blank, ...sec(L("সেরা ১০ কাস্টমার (নিট)", "Top 10 customers (net)"), c.parties, (r) => r.label, (r) => String(r.count)),
        ], foot: null };
    }
    if (view === "free") {
      const tt = fr?.totals || { lines: 0, bills: 0, qty: 0, value: 0 };
      const groupCols = (first) => [first, L("লাইন", "Lines"), L("বিল", "Bills"), L("পরিমাণ (বেস ইউনিট)", "Qty (base units)"), ...(canSeeCost ? [`${L("খরচ", "Cost")} (${cur})`] : [])];
      const groupRow = (name, g) => [name, String(g.lines), String(g.bills), qf(g.qty), ...(canSeeCost ? [money(g.value)] : [])];
      const groupFoot = [L("মোট", "Total"), String(tt.lines), String(tt.bills), qf(tt.qty), ...(canSeeCost ? [money(tt.value)] : [])];
      if (freeGroup === "product") {
        return { title: L(`${"সেলস"} ফ্রি আইটেম — প্রোডাক্ট অনুযায়ী`, `${"SALES"} FREE ITEMS BY PRODUCT`),
          cols: [L("কোড", "Code"), ...groupCols(L("প্রোডাক্ট", "Product"))], num: [2, 3, 4, ...(canSeeCost ? [5] : [])],
          rows: freeList().map((g) => [g.code || "", ...groupRow(g.name || "-", g)]), foot: ["", ...groupFoot] };
      }
      if (freeGroup === "party" || freeGroup === "person") {
        const party = freeGroup === "party";
        return { title: party ? L(`${"সেলস"} ফ্রি আইটেম — কাস্টমার অনুযায়ী`, `${"SALES"} FREE ITEMS BY CUSTOMER`) : L(`${"সেলস"} ফ্রি আইটেম — সেলসম্যান অনুযায়ী`, `${"SALES"} FREE ITEMS BY SALESMAN`),
          cols: groupCols(party ? L("কাস্টমার", "Customer") : L("সেলসম্যান", "Salesman")), num: [1, 2, 3, ...(canSeeCost ? [4] : [])],
          rows: freeList().map((g) => groupRow(g.key === "-" ? (party ? "-" : L("(সেলসম্যান নেই)", "(no salesman)")) : g.name, g)), foot: groupFoot };
      }
      return { title: L(`${"সেলস"} [শুধু ফ্রি আইটেম]`, `${"SALES"} [FREE ITEMS ONLY]`),
        cols: [L("তারিখ", "Date"), L("বিল নং", "Bill No"), L("কাস্টমার", "Customer"), L("সেলসম্যান", "Salesman"), L("কোড", "Code"), L("প্রোডাক্ট", "Product"), L("পরিমাণ", "Qty"), L("ইউনিট", "Unit"), L("বেস পরিমাণ", "Base qty"), ...(canSeeCost ? [`${L("খরচ", "Cost")} (${cur})`, L("খরচের ভিত্তি", "Cost basis")] : [])], num: [6, 8, ...(canSeeCost ? [9] : [])],
        rows: freeList().map((r) => [fmtDay(r.date), r.no, r.party || "-", r.by || "-", r.code, r.name, qf(r.qty), r.unit, qf(r.baseQty), ...(canSeeCost ? [money(r.value), r.estimated ? L("আনুমানিক", "Estimated") : L("বিক্রির দিনের", "At sale")] : [])]),
        foot: [L("মোট", "Total"), L(`${tt.bills}টি বিল`, `${tt.bills} bill${tt.bills === 1 ? "" : "s"}`), "", "", "", L(`${tt.lines}টি লাইন`, `${tt.lines} line${tt.lines === 1 ? "" : "s"}`), "", "", qf(tt.qty), ...(canSeeCost ? [money(tt.value), ""] : [])] };
    }
    if (view === "adjustments") {
      const tt = adjr?.totals || adjustmentReport([]).totals;
      // a discount is shown as the amount given; an adjustment / round off with its sign (+ added to the bill, - taken off)
      const dz = (v) => (v ? money(v) : "");
      const sz = (v) => (v ? `${v > 0 ? "+" : ""}${money(v)}` : "");
      const reasonOf = (x) => x || L("(কারণ লেখা নেই)", "(no reason given)");
      if (adjGroup === "person") {
        const line = (r, name) => [name, String(r.bills), String(r.adjusted), money(r.subtotal), dz(r.lineDisc), dz(r.billDisc), dz(r.discount), pct(r.discount, r.subtotal), dz(r.adjPlus), dz(r.adjMinus), sz(r.roundOff), dz(r.redeem)];
        return { title: L(`${"সেলস"} ডিসকাউন্ট / অ্যাডজাস্টমেন্ট — ${"সেলসম্যান"} অনুযায়ী`, `${"SALES"} DISCOUNT / ADJUSTMENT BY ${"SALESMAN"}`),
          cols: [L("সেলসম্যান", "Salesman"), L("বিল", "Bills"), L("ডিসকাউন্ট / অ্যাডজাস্টমেন্ট সহ বিল", "Bills with any"), `${L("সাবটোটাল", "Subtotal")} (${cur})`, L("লাইন ডিসকাউন্ট", "Line discount"), L("বিল ডিসকাউন্ট", "Bill discount"), L("মোট ডিসকাউন্ট", "Total discount"), L("সাবটোটালের %", "% of subtotal"), L("অ্যাডজাস্টমেন্ট যোগ", "Adjustment added"), L("অ্যাডজাস্টমেন্ট বাদ", "Adjustment taken off"), L("রাউন্ড অফ", "Round off"), L("পয়েন্ট রিডিম", "Points redeemed")], num: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
          rows: adjList().map((r) => line(r, r.key === "-" ? L("(সেলসম্যান নেই)", "(no salesman)") : r.key)), foot: line(tt, L("মোট", "Total")) };
      }
      if (adjGroup === "reason") {
        return { title: L(`${"সেলস"} অ্যাডজাস্টমেন্ট — কারণ অনুযায়ী`, `${"SALES"} ADJUSTMENT BY REASON`),
          cols: [L("কারণ", "Reason"), L("বিল", "Bills"), L("যোগ", "Added"), L("বাদ", "Taken off"), `${L("নিট অ্যাডজাস্টমেন্ট", "Net adjustment")} (${cur})`], num: [1, 2, 3, 4],
          rows: adjList().map((r) => [r.key === NO_ADJ_REASON ? reasonOf("") : r.reason, String(r.count), dz(r.adjPlus), dz(r.adjMinus), sz(r.adjustment)]),
          foot: [L("মোট", "Total"), String(adjList().reduce((t, r) => t + r.count, 0)), dz(tt.adjPlus), dz(tt.adjMinus), sz(tt.adjustment)] };
      }
      const list = adjList();
      const sum = (key) => list.reduce((t, r) => t + r[key], 0);
      return { title: L(`${"সেলস"} ডিসকাউন্ট / অ্যাডজাস্টমেন্ট — বিল অনুযায়ী`, `${"SALES"} DISCOUNT / ADJUSTMENT BY BILL`),
        cols: [L("তারিখ", "Date"), L("বিল নং", "Bill No"), L("কাস্টমার", "Customer"), L("সেলসম্যান", "Salesman"), `${L("সাবটোটাল", "Subtotal")} (${cur})`, L("লাইন ডিসকাউন্ট", "Line discount"), L("বিল ডিসকাউন্ট", "Bill discount"), "VAT", L("অ্যাডজাস্টমেন্ট", "Adjustment"), L("কারণ", "Reason"), L("রাউন্ড অফ", "Round off"), L("পয়েন্ট রিডিম", "Points redeemed"), `${L("বিলের মোট", "Bill total")} (${cur})`], num: [4, 5, 6, 7, 8, 10, 11, 12],
        rows: list.map((r) => [fmtDay(r.date), r.no, r.party || "-", r.by || "-", money(r.subtotal), dz(r.lineDisc), dz(r.billDisc), money(r.vat), sz(r.adjustment), r.adjustment ? reasonOf(r.reason) : "", sz(r.roundOff), dz(r.redeem), money(r.total)]),
        foot: [L("মোট", "Total"), L(`${list.length}টি বিল`, `${list.length} bill${list.length === 1 ? "" : "s"}`), "", "", money(sum("subtotal")), dz(sum("lineDisc")), dz(sum("billDisc")), money(sum("vat")), sz(sum("adjustment")), "", sz(sum("roundOff")), dz(sum("redeem")), money(sum("total"))] };
    }
    if (view === "calendar") {
      const g = cal || monthGrid(curMonth, a.byDay, { from, to, today });
      const tt = g.totals;
      const list = g.days.filter((d) => d.inRange && (d.count || d.returns));
      const picked = dayBills.length ? {
        title: `${L("এই দিনের বিল", "BILLS OF THE DAY")} — ${fmtDay(calDay)}`,
        cols: [L("বিল নং", "Bill No"), L("কাস্টমার", "Customer"), L("সেলসম্যান", "Salesman"), L("পেমেন্ট", "Payment"), L("অবস্থা", "Status"), amountCol, "VAT", netCol], num: [5, 6, 7],
        rows: dayBills.map((r) => [r.no, r.customer, r.salesman || "-", methodName(r.method), statusName(r.status), money(r.amount), money(r.vat), money(r.net)]),
      } : null;
      return { title: `${L("সেলস ক্যালেন্ডার", "SALES CALENDAR")} — ${fmtPeriod(curMonth)}`,
        cols: [L("তারিখ", "Date"), L("বার", "Day"), L("বিল", "Bills"), amountCol, "VAT", netCol, `${L("রিটার্ন (VAT সহ)", "Returns (incl. VAT)")} (${cur})`, `${L("নিট বিক্রি (রিটার্নের পরে)", "Net sales (after returns)")} (${cur})`], num: [2, 3, 4, 5, 6, 7],
        rows: list.map((d) => [fmtDay(d.day), L(...WEEKDAYS[WEEKDAY_OF[d.weekday]]), String(d.count), money(d.amount), money(d.vat), money(d.net), d.returns ? money(-d.returns) : "", money(d.after)]),
        foot: [L("মোট", "Total"), L(`${tt.activeDays} দিন`, `${tt.activeDays} day${tt.activeDays === 1 ? "" : "s"}`), String(tt.count), money(tt.amount), money(tt.vat), money(tt.net), tt.returns ? money(-tt.returns) : "", money(tt.after)],
        ...(picked ? { extra: picked } : {}) };
    }
    if (view === "cancelled") {
      const tt = cb?.totals || { count: 0, total: 0, vat: 0, net: 0, paid: 0, withoutAudit: 0 };
      const countText = L(`${tt.count}টি বিল`, `${tt.count} bill${tt.count === 1 ? "" : "s"}`);
      if (cancelGroup === "user") {
        return { title: L("বাতিল সেলস বিল — কে বাতিল করেছে", "CANCELLED SALES BILLS BY USER"),
          cols: [L("কে বাতিল করেছে", "Cancelled by"), L("বিল", "Bills"), `${L("মোট", "Total")} (${cur})`, L("ভাগ", "Share")], num: [1, 2, 3],
          rows: cancelList().map((u) => [u.by || L("(নাম জানা নেই)", "(name not known)"), String(u.count), money(u.total), pct(u.total, tt.total)]),
          foot: [L("মোট", "Total"), String(tt.count), money(tt.total), ""] };
      }
      return { title: L("বাতিল সেলস বিল", "CANCELLED SALES BILLS"),
        cols: [L("বাতিলের সময়", "Cancelled on"), L("কে বাতিল করেছে", "Cancelled by"), L("বিলের তারিখ", "Bill date"), L("বিল নং", "Bill No"), L("কাস্টমার", "Customer"),
          `${L("মোট", "Total")} (${cur})`, "VAT", `${L("নিট (VAT ছাড়া)", "Net (excl. VAT)")} (${cur})`, L("বিলে পরিশোধ ছিল", "Paid on the bill"), L("কোথা থেকে", "Source")], num: [5, 6, 7, 8],
        rows: cancelList().map((r) => [fmtWhen(r.cancelledAt) || fmtDay(r.cancelledDay), r.by || "-", fmtDay(r.billDate), r.no, r.party || "-", money(r.total), money(r.vat), money(r.net), r.paid ? money(r.paid) : "",
          r.fromAudit ? L("অডিট লগ", "Audit log") : L("বিল থেকে (অডিট লগে নেই)", "From the bill (not in the audit log)")]),
        foot: [L("মোট", "Total"), countText, "", "", "", money(tt.total), money(tt.vat), money(tt.net), tt.paid ? money(tt.paid) : "", ""] };
    }
    if (view === "returns") {
      const tt = rr?.totals || { count: 0, qty: 0, net: 0, vat: 0, total: 0 };
      const money3 = (r) => [money(r.net), money(r.vat), money(r.total)];
      const valueCols = [`${L("মূল্য (VAT ছাড়া)", "Value (excl. VAT)")} (${cur})`, "VAT", `${L("মোট", "Total")} (${cur})`];
      const countText = L(`${tt.count}টি রিটার্ন`, `${tt.count} return${tt.count === 1 ? "" : "s"}`);
      const reasonName = (r) => (r.key === NO_REASON_KEY ? L("(কারণ লেখা নেই)", "(no reason given)") : r.reason);
      if (retGroup === "product") {
        return { title: L("সেলস রিটার্ন — প্রোডাক্ট অনুযায়ী", "SALES RETURNS BY PRODUCT"),
          cols: [L("কোড", "Code"), L("প্রোডাক্ট", "Product"), L("ব্র্যান্ড", "Brand"), L("রিটার্ন", "Returns"), L("পরিমাণ", "Qty"), ...valueCols], num: [3, 4, 5, 6, 7],
          rows: retList().map((r) => [r.code, r.key === VALUE_NOTE_KEY ? L("(মূল্যের নোট — মাল ফেরত নয়)", "(value note — no goods back)") : r.name, r.brand, String(r.count), r.key === VALUE_NOTE_KEY ? "" : qf(r.qty), ...money3(r)]),
          foot: [L("মোট", "Total"), countText, "", "", qf(tt.qty), ...money3(tt)] };
      }
      if (retGroup === "customer" || retGroup === "reason") {
        const cust = retGroup === "customer";
        return { title: cust ? L("সেলস রিটার্ন — কাস্টমার অনুযায়ী", "SALES RETURNS BY CUSTOMER") : L("সেলস রিটার্ন — কারণ অনুযায়ী", "SALES RETURNS BY REASON"),
          cols: [cust ? L("কাস্টমার", "Customer") : L("কারণ", "Reason"), L("রিটার্ন", "Returns"), L("পরিমাণ", "Qty"), ...valueCols, L("ভাগ", "Share")], num: [1, 2, 3, 4, 5, 6],
          rows: retList().map((r) => [cust ? r.name || "-" : reasonName(r), String(r.count), qf(r.qty), ...money3(r), pct(r.total, tt.total)]),
          foot: [L("মোট", "Total"), String(tt.count), qf(tt.qty), ...money3(tt), ""] };
      }
      return { title: L("সেলস রিটার্ন", "SALES RETURNS"),
        cols: [L("তারিখ", "Date"), L("রিটার্ন নং", "Return No"), L("বিল নং", "Bill No"), L("কাস্টমার", "Customer"), L("কারণ", "Reason"), L("পরিমাণ", "Qty"), ...valueCols], num: [5, 6, 7, 8],
        rows: retList().map((r) => [fmtDay(r.date), r.no, r.billNo || "-", r.party || "-", r.reason || "-", r.valueNote ? L("মূল্যের নোট", "Value note") : qf(r.qty), ...money3(r)]),
        foot: [L("মোট", "Total"), countText, "", "", "", qf(tt.qty), ...money3(tt)] };
    }
    if (view === "employeePerformance") {
      const pf = perf || { rows: [], totals: employeePerformance(null, null).totals };
      const due = !a.lineFilter;
      const marginCols = (r) => (canSeeCost ? [money(r.margin), marginPct(r.marginPct) || "-"] : []);
      const line = (r, name) => [name, String(r.bills), money(r.netSales), r.share == null ? "" : `${r.share.toFixed(1)}%`, r.bills ? money(r.avgBill) : "", r.returns ? money(-r.returns) : "",
        ...marginCols(r), money(r.collected), money(r.cash), money(r.bank), money(r.cheque), ...(due ? [money(r.due)] : [])];
      const cols = [L("কর্মী", "Employee"), L("বিল", "Bills"), `${L("নিট বিক্রি (রিটার্নের পরে)", "Net sales (after returns)")} (${cur})`, L("ভাগ", "Share"), L("গড় বিল", "Average bill"),
        `${L("রিটার্ন (VAT সহ)", "Returns (incl. VAT)")}`, ...(canSeeCost ? [`${L("মার্জিন", "Margin")} (${cur})`, L("মার্জিন %", "Margin %")] : []),
        `${L("কালেকশন (নিট)", "Collected (net)")} (${cur})`, L("নগদ", "Cash"), L("ব্যাংক / কার্ড", "Bank / card"), L("চেক", "Cheque"), ...(due ? [L("তার বিলে বাকি", "Due on their bills")] : [])];
      return { title: L("কর্মীর পারফরম্যান্স — বিক্রি, মার্জিন, কালেকশন", "EMPLOYEE PERFORMANCE — SALES, MARGIN, COLLECTION"),
        cols, num: cols.map((_, i) => i).slice(1),
        rows: pf.rows.map((r) => line(r, r.key === "-" ? L("(সেলসম্যান নেই / বিল ছাড়া রিটার্ন)", "(no salesman / returns without a bill)") : r.name)),
        foot: line(pf.totals, L("মোট", "Total")) };
    }
    if (view === "employeeCollection") {
      const c = coll || { entries: [], rows: [], totals: employeeCollection([]).totals };
      const tt = c.totals;
      const groupCols = [`${L("নগদ", "Cash")} (${cur})`, L("ব্যাংক / কার্ড", "Bank / card"), L("চেক", "Cheque")];
      if (salesman) {
        const cell = (e, g) => (e.group === g ? money(e.amount) : "");
        return { title: `${L("কর্মীর কালেকশন", "COLLECTION BY EMPLOYEE")} — ${salesman}`,
          cols: [L("তারিখ", "Date"), L("নং", "No"), L("ধরন", "Type"), L("কাস্টমার", "Customer"), L("পেমেন্ট", "Payment"), ...groupCols, L("ডিসকাউন্ট দেওয়া", "Discount allowed"), L("নোট", "Note")], num: [5, 6, 7, 8],
          rows: c.entries.map((e) => [fmtDay(e.date), e.no, pick(KIND_LABEL, e.kind), e.party || "-", methodName(e.method), cell(e, "cash"), cell(e, "bank"), cell(e, "cheque"), e.discount ? money(e.discount) : "",
            e.chequePending ? L("চেক এখনো ক্লিয়ার হয়নি", "Cheque not cleared yet") : ""]),
          foot: ["", L(`${tt.entries}টি`, `${tt.entries} entr${tt.entries === 1 ? "y" : "ies"}`), "", "", "", money(tt.cash), money(tt.bank), money(tt.cheque), tt.discount ? money(tt.discount) : "", `${L("নিট", "Net")} ${money(tt.net)}`] };
      }
      return { title: L("কর্মী অনুযায়ী কালেকশন", "COLLECTION BY EMPLOYEE"),
        cols: [L("কর্মী", "Employee"), ...groupCols, `${L("নিট কালেকশন", "Net collection")} (${cur})`, L("বিলের সাথে", "With bills"), L("রিসিটে", "By receipt"), L("রিফান্ড দেওয়া", "Refunds paid"),
          L("ডিসকাউন্ট দেওয়া", "Discount allowed"), L("চেক ক্লিয়ার বাকি", "Cheques not cleared"), L("এন্ট্রি", "Entries")], num: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10],
        rows: c.rows.map((r) => [r.key === "-" ? L("(নাম নেই)", "(no name)") : r.name, money(r.cash), money(r.bank), money(r.cheque), money(r.net), money(r.atBill), money(r.byReceipt), r.refunds ? money(-r.refunds) : "",
          r.discount ? money(r.discount) : "", r.chequePending ? money(r.chequePending) : "", String(r.entries)]),
        foot: [L("মোট", "Total"), money(tt.cash), money(tt.bank), money(tt.cheque), money(tt.net), money(tt.atBill), money(tt.byReceipt), tt.refunds ? money(-tt.refunds) : "", tt.discount ? money(tt.discount) : "",
          tt.chequePending ? money(tt.chequePending) : "", String(tt.entries)] };
    }
    if (view === "customerHistory") {
      const h = hist || { rows: [], products: [], totals: { lines: 0, bills: 0, net: 0 } };
      const perBase = L("প্রতি বেস ইউনিট", "per base unit");
      return { title: `${L("কাস্টমারের প্রোডাক্ট হিস্ট্রি", "CUSTOMER PRODUCT HISTORY")}${histCust ? ` — ${histCust.name}` : ""}`,
        cols: [L("তারিখ", "Date"), L("বিল নং", "Bill No"), L("কোড", "Code"), L("প্রোডাক্ট", "Product"), L("পরিমাণ", "Qty"), L("ইউনিট", "Unit"), L("রেট", "Rate"), L("ডিসকাউন্ট", "Discount"), netCol,
          `${L("দাম", "Price")} (${perBase})`, `${L("শেষ দাম", "Last price")} (${perBase})`, `${L("গড় দাম", "Average price")} (${perBase})`], num: [4, 6, 7, 8, 9, 10, 11],
        rows: h.rows.map((r) => [fmtDay(r.date), r.billNo, r.code, r.name, qf(r.qty), r.unit, money(r.rate), r.discount ? money(r.discount) : "", money(r.net), money(r.basePrice), money(r.lastBasePrice), money(r.avgBasePrice)]),
        foot: ["", L(`${h.totals.bills}টি বিল`, `${h.totals.bills} bill${h.totals.bills === 1 ? "" : "s"}`), "", L(`${h.totals.lines}টি লাইন`, `${h.totals.lines} line${h.totals.lines === 1 ? "" : "s"}`), "", "", "", "", money(h.totals.net), "", "", ""],
        extra: { title: L("প্রোডাক্ট অনুযায়ী শেষ ও গড় দাম", "LAST AND AVERAGE PRICE BY PRODUCT"),
          cols: [L("কোড", "Code"), L("প্রোডাক্ট", "Product"), L("পরিমাণ (বেস ইউনিট)", "Qty (base unit)"), L("শেষ রেট", "Last rate"), L("শেষ বিল", "Last bill"), L("শেষ তারিখ", "Last date"),
            `${L("শেষ দাম", "Last price")} (${perBase})`, `${L("গড় দাম", "Average price")} (${perBase})`, netCol], num: [2, 3, 6, 7, 8],
          rows: h.products.map((p) => [p.code, p.name, `${qf(p.qty)} ${p.unit}`.trim(), `${money(p.lastRate)} / ${p.lastUnit}`, p.lastBill, fmtDay(p.lastDate), money(p.lastBasePrice), money(p.avgBasePrice), money(p.net)]) } };
    }
    if (view === "period") {
      return { title: a.unit === "day" ? L("দিন অনুযায়ী বিক্রি", "SALES BY DAY") : L("মাস অনুযায়ী বিক্রি", "SALES BY MONTH"),
        cols: [a.unit === "day" ? L("দিন", "Day") : L("মাস", "Month"), L("বিল", "Bills"), amountCol, "VAT", netCol, `${L("রিটার্ন (VAT সহ)", "Returns (incl. VAT)")} (${cur})`, `${L("নিট বিক্রি (রিটার্নের পরে)", "Net sales (after returns)")} (${cur})`], num: [1, 2, 3, 4, 5, 6],
        rows: a.byPeriod.map((r) => [fmtPeriod(r.period), String(r.count), money(r.amount), money(r.vat), money(r.net), r.returns ? money(-r.returns) : "", money(r.netSales)]),
        foot: [L("মোট", "Total"), String(k.count), money(k.gross), money(k.vat), money(k.net), k.returnsTotal ? money(-k.returnsTotal) : "", money(k.netSales)] };
    }
    if (view === "customer") {
      return { title: L("কাস্টমার অনুযায়ী বিক্রি", "SALES BY CUSTOMER"),
        cols: [L("কাস্টমার", "Customer"), L("বিল", "Bills"), amountCol, netCol, L("ভাগ", "Share"), ...(a.lineFilter ? [] : [`${L("এখনো বাকি", "Still due")} (${cur})`])], num: [1, 2, 3, 4, 5],
        rows: a.byCustomer.map((r) => [r.name, String(r.count), money(r.amount), money(r.net), pct(r.amount, k.gross), ...(a.lineFilter ? [] : [money(r.balance)])]),
        foot: [L("মোট", "Total"), String(k.count), money(k.gross), money(k.net), "", ...(a.lineFilter ? [] : [money(k.balance)])] };
    }
    if (view === "product") {
      return { title: L("প্রোডাক্ট অনুযায়ী বিক্রি", "SALES BY PRODUCT"),
        cols: [L("কোড", "Code"), L("প্রোডাক্ট", "Product"), L("ব্র্যান্ড", "Brand"), L("পরিমাণ", "Qty"), L("বিল", "Bills"), netCol, L("ভাগ", "Share")], num: [3, 4, 5, 6],
        rows: a.byProduct.map((r) => [r.code, r.name, r.brand, qf(r.qty), String(r.bills), money(r.net), pct(r.net, k.net)]),
        foot: [L("মোট", "Total"), `${a.byProduct.length}`, "", qf(k.qty), "", money(a.byProduct.reduce((t, r) => t + r.net, 0)), ""] };
    }
    if (view === "group") {
      const rowsOut = [
        ...a.byBrand.map((r) => [L("ব্র্যান্ড", "Brand"), r.key, qf(r.qty), money(r.net), pct(r.net, k.net)]),
        ...a.byCategory.map((r) => [L("ক্যাটাগরি", "Category"), r.key, qf(r.qty), money(r.net), pct(r.net, k.net)]),
        ...a.byGroup.map((r) => [L("প্রোডাক্ট গ্রুপ", "Product group"), r.key, qf(r.qty), money(r.net), pct(r.net, k.net)]),
      ];
      return { title: L("ব্র্যান্ড / ক্যাটাগরি / গ্রুপ অনুযায়ী বিক্রি", "SALES BY BRAND / CATEGORY / GROUP"), cols: [L("ধরন", "Group"), L("নাম", "Name"), L("পরিমাণ", "Qty"), netCol, L("ভাগ", "Share")], num: [2, 3, 4], rows: rowsOut, foot: null };
    }
    if (view === "employeeBills") {
      const list = employeeRows();
      const bill = !a.lineFilter;
      return { title: L("কর্মী (সেলসম্যান) অনুযায়ী বিল", "BILLS BY EMPLOYEE (SALESMAN)"),
        cols: [L("সেলসম্যান", "Salesman"), L("বিল", "Bills"), amountCol, "VAT", netCol, ...(bill ? [L("ডিসকাউন্ট", "Discount")] : []), `${L("রিটার্ন (VAT সহ)", "Returns (incl. VAT)")} (${cur})`,
          `${L("নিট বিক্রি (রিটার্নের পরে)", "Net sales (after returns)")} (${cur})`, L("গড় বিল", "Average bill"),
          ...(bill ? [L("পাওয়া টাকা", "Money received"), L("রিটার্ন ক্রেডিট", "Return credit"), L("বাকি", "Due")] : []), L("ভাগ", "Share")],
        num: bill ? [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] : [1, 2, 3, 4, 5, 6, 7, 8],
        rows: list.map((r) => [r.key === "-" ? L("(সেলসম্যান নেই / বিল ছাড়া রিটার্ন)", "(no salesman / returns without a bill)") : r.key, String(r.count), money(r.amount), money(r.vat), money(r.net),
          ...(bill ? [money(r.discount)] : []), r.returns ? money(-r.returns) : "", money(r.netSales), r.count ? money(r.avgBill) : "", ...(bill ? [money(r.paid), r.credit ? money(r.credit) : "", money(r.balance)] : []), pct(r.netSales, k.netSales)]),
        foot: [L("মোট", "Total"), String(k.count), money(k.gross), money(k.vat), money(k.net), ...(bill ? [money(k.discount)] : []), k.returnsTotal ? money(-k.returnsTotal) : "", money(k.netSales), money(k.avgBill),
          ...(bill ? [money(k.paid), k.credit ? money(k.credit) : "", money(k.balance)] : []), ""] };
    }
    if (view === "payment") {
      const rowsOut = [
        ...a.byMethod.map((r) => [L("পেমেন্ট", "Payment"), methodName(r.key), String(r.count), money(r.amount), pct(r.amount, k.gross)]),
        ...a.bySalesman.filter((r) => r.count > 0).map((r) => [L("সেলসম্যান", "Salesman"), r.key, String(r.count), money(r.amount), pct(r.amount, k.gross)]),
      ];
      return { title: L("পেমেন্ট / সেলসম্যান অনুযায়ী বিক্রি", "SALES BY PAYMENT / SALESMAN"), cols: [L("ধরন", "Group"), L("নাম", "Name"), L("বিল", "Bills"), amountCol, L("ভাগ", "Share")], num: [2, 3, 4], rows: rowsOut, foot: null };
    }
    if (view === "billMargin" && canSeeCost) {
      const list = viewList();
      const net = list.reduce((t, r) => t + r.net, 0), costSum = list.reduce((t, r) => t + r.cost, 0);
      return { title: L("বিল অনুযায়ী মার্জিন", "SALES BILL WISE MARGIN"),
        cols: [L("তারিখ", "Date"), L("নং", "No"), L("কাস্টমার", "Customer"), netCol, `${L("খরচ", "Cost")} (${cur})`, `${L("মার্জিন", "Margin")} (${cur})`, L("মার্জিন %", "Margin %"), L("খরচের ভিত্তি", "Cost basis")], num: [3, 4, 5, 6],
        rows: list.map((r) => [fmtDay(r.date), r.no, r.customer, money(r.net), money(r.cost), money(r.margin), marginPct(r.marginPct), costBasis(r)]),
        foot: ["", `${list.length}`, "", money(net), money(costSum), money(net - costSum), net ? marginPct(((net - costSum) / net) * 100) : "", ""] };
    }
    if (view === "productMargin" && canSeeCost) {
      const list = viewList();
      const net = list.reduce((t, r) => t + r.net, 0), costSum = list.reduce((t, r) => t + r.cost, 0);
      return { title: L("প্রোডাক্ট অনুযায়ী মার্জিন", "PRODUCT WISE MARGIN"),
        cols: [L("কোড", "Code"), L("প্রোডাক্ট", "Product"), L("ব্র্যান্ড", "Brand"), L("ক্যাটাগরি", "Category"), L("পরিমাণ", "Qty"), netCol, `${L("খরচ", "Cost")} (${cur})`, `${L("মার্জিন", "Margin")} (${cur})`, L("মার্জিন %", "Margin %"), L("খরচের ভিত্তি", "Cost basis")], num: [4, 5, 6, 7, 8],
        rows: list.map((r) => [r.code, r.name, r.brand, r.category, qf(r.qty), money(r.net), money(r.cost), money(r.margin), marginPct(r.marginPct), costBasis(r)]),
        foot: [L("মোট", "Total"), `${list.length}`, "", "", qf(k.qty), money(net), money(costSum), money(net - costSum), net ? marginPct(((net - costSum) / net) * 100) : "", ""] };
    }
    return { title: L("বিক্রির বিল", "SALES BILLS"),
      cols: [L("তারিখ", "Date"), L("নং", "No"), L("কাস্টমার", "Customer"), L("সেলসম্যান", "Salesman"), L("পেমেন্ট", "Payment"), L("অবস্থা", "Status"), amountCol, "VAT", ...(a.lineFilter ? [] : [L("পাওয়া টাকা", "Money received"), L("রিটার্ন ক্রেডিট", "Return credit"), L("বাকি", "Due")])], num: [6, 7, 8, 9, 10],
      rows: a.invoices.map((r) => [fmtDay(r.date), r.no, r.customer, r.salesman || "-", methodName(r.method), statusName(r.status), money(r.amount), money(r.vat), ...(a.lineFilter ? [] : [money(r.paid), r.credit ? money(r.credit) : "", money(r.balance)])]),
      foot: ["", `${a.invoices.length}`, "", "", "", "", money(k.gross), money(k.vat), ...(a.lineFilter ? [] : [money(k.paid), k.credit ? money(k.credit) : "", money(k.balance)])] };
  };

  // margin on net sales after returns, at the cost saved on each bill (salesAnalytics.js); cost users only
  const estimatedNote = (k) => (k.estimatedLines || k.unknownLines
    ? L(` (আনুমানিক ${k.estimatedLines}টি লাইন${k.unknownLines ? `, খরচ জানা নেই ${k.unknownLines}টি` : ""})`, ` (${k.estimatedLines} lines estimated${k.unknownLines ? `, ${k.unknownLines} without cost` : ""})`)
    : "");
  const marginRows = (k) => [
    [L("বিক্রির খরচ (রিটার্নের পরে)", "Cost of sales (after returns)"), money(k.cost)],
    [`${L("মার্জিন", "Margin")}${estimatedNote(k)}`, money(k.margin)],
    [L("মার্জিন %", "Margin %"), marginPct(k.marginPct)],
  ];

  const summaryRows = () => {
    const k = a.kpi;
    // the abstract carries its own totals block
    if (view === "abstract" || view === "graph") return [];
    if (view === "free") {
      const tt = fr?.totals || { lines: 0, bills: 0, qty: 0, value: 0 };
      return [[L("ফ্রি লাইন", "Free lines"), String(tt.lines)], [L("বিল", "Bills"), String(tt.bills)], [L("পরিমাণ (বেস ইউনিট)", "Qty (base units)"), qf(tt.qty)],
        ...(canSeeCost ? [[L("ফ্রি মালের খরচ", "Cost of free goods"), money(tt.value)]] : [])];
    }
    if (view === "adjustments") {
      const tt = adjr?.totals || adjustmentReport([]).totals;
      return [[L("বিল", "Bills"), String(tt.bills)], [L("ডিসকাউন্ট / অ্যাডজাস্টমেন্ট সহ বিল", "Bills with a discount / adjustment"), String(tt.adjusted)], [L("লাইন ডিসকাউন্ট", "Line discount"), money(tt.lineDisc)],
        [L("বিল ডিসকাউন্ট", "Bill discount"), money(tt.billDisc)], [L("মোট ডিসকাউন্ট", "Total discount"), money(tt.discount)], [L("অ্যাডজাস্টমেন্ট যোগ", "Adjustment added"), money(tt.adjPlus)],
        [L("অ্যাডজাস্টমেন্ট বাদ", "Adjustment taken off"), money(tt.adjMinus)], [L("রাউন্ড অফ (নিট)", "Round off (net)"), money(tt.roundOff)], [L("পয়েন্ট রিডিম", "Points redeemed"), money(tt.redeem)]];
    }
    if (view === "calendar") {
      const tt = (cal || monthGrid(curMonth, a.byDay, { from, to, today })).totals;
      return [[L("মাস", "Month"), fmtPeriod(curMonth)], [L("বিল", "Bills"), String(tt.count)], [L("মোট বিক্রি (VAT সহ)", "Gross sales (incl. VAT)"), money(tt.amount)], ["VAT", money(tt.vat)],
        [L("সেলস রিটার্ন (VAT সহ)", "Sales returns (incl. VAT)"), money(tt.returns)], [L("নিট বিক্রি (রিটার্নের পরে)", "Net sales (after returns)"), money(tt.after)], [L("বিক্রির দিন", "Days with sales"), String(tt.activeDays)]];
    }
    if (view === "register") {
      const ls = a.lines;
      const bills = new Set(ls.map((l) => l.invoiceId)).size;
      const sum = (key) => ls.reduce((t, l) => t + l[key], 0);
      return [[L("লাইন", "Lines"), String(ls.length)], [L("বিল", "Bills"), String(bills)], [L("পরিমাণ (বেস ইউনিট)", "Qty (base units)"), qf(sum("baseQty"))],
        [L("নিট (VAT ছাড়া)", "Net (excl. VAT)"), money(sum("net"))], ["VAT", money(sum("vat"))], [L("মোট (VAT সহ)", "Total (incl. VAT)"), money(sum("total"))]];
    }
    if (view === "cancelled") {
      const tt = cb?.totals || { count: 0, total: 0, vat: 0, net: 0, paid: 0, withoutAudit: 0 };
      return [[L("বাতিল বিল", "Cancelled bills"), String(tt.count)], [L("মোট (VAT সহ)", "Total (incl. VAT)"), money(tt.total)], ["VAT", money(tt.vat)], [L("নিট (VAT ছাড়া)", "Net (excl. VAT)"), money(tt.net)],
        ...(tt.withoutAudit ? [[L("অডিট লগে নেই", "Not in the audit log"), String(tt.withoutAudit)]] : [])];
    }
    if (view === "returns") {
      const tt = rr?.totals || { count: 0, valueNotes: 0, qty: 0, net: 0, vat: 0, total: 0 };
      return [[L("রিটার্ন", "Returns"), String(tt.count)], ...(tt.valueNotes ? [[L("মূল্যের নোট (মাল ফেরত নয়)", "Value notes (no goods back)"), String(tt.valueNotes)]] : []),
        [L("পরিমাণ (বেস ইউনিট)", "Qty (base units)"), qf(tt.qty)], [L("মূল্য (VAT ছাড়া)", "Value (excl. VAT)"), money(tt.net)], ["VAT", money(tt.vat)], [L("মোট (VAT সহ)", "Total (incl. VAT)"), money(tt.total)]];
    }
    if (view === "employeeCollection") {
      const tt = (coll || { totals: employeeCollection([]).totals }).totals;
      return [[L("নগদ", "Cash"), money(tt.cash)], [L("ব্যাংক / কার্ড", "Bank / card"), money(tt.bank)], [L("চেক", "Cheque"), money(tt.cheque)],
        [L("রিফান্ড দেওয়া", "Refunds paid"), money(tt.refunds)], [L("নিট কালেকশন", "Net collection"), money(tt.net)], [L("ডিসকাউন্ট দেওয়া", "Discount allowed"), money(tt.discount)]];
    }
    if (view === "customerHistory") {
      const tt = hist?.totals || { lines: 0, bills: 0, net: 0 };
      return [[L("কাস্টমার", "Customer"), histCust?.name || "-"], [L("বিল", "Bills"), String(tt.bills)], [L("লাইন", "Lines"), String(tt.lines)], [L("নিট (VAT ছাড়া)", "Net (excl. VAT)"), money(tt.net)]];
    }
    return [
      [L("বিল", "Bills"), String(k.count)], [L("মোট বিক্রি (VAT সহ)", "Gross sales (incl. VAT)"), money(k.gross)], [L("বিক্রির VAT", "VAT on sales"), money(k.vat)],
      ...(k.discount != null ? [[L("ডিসকাউন্ট", "Discount given"), money(k.discount)]] : []),
      [L(`সেলস রিটার্ন (${k.returnsCount}টি)`, `Sales returns (${k.returnsCount})`), money(k.returnsTotal)], [L("নিট বিক্রি (VAT ও রিটার্ন বাদে)", "Net sales (excl. VAT, after returns)"), money(k.netSales)],
      [L("গড় বিল", "Average bill"), money(k.avgBill)],
      ...(canSeeCost ? marginRows(k) : []),
      ...(view === "employeePerformance" && coll ? [[L("কালেকশন (নিট)", "Collected (net)"), money(coll.totals.net)]] : []),
    ];
  };

  // the second table printed under the first, padded to its columns: a gap, its title, its column names, its rows
  const extraRows = (t) => {
    if (!t.extra || !t.extra.rows.length) return [];
    const pad = (r) => [...r, ...t.cols.map(() => "")].slice(0, Math.max(t.cols.length, r.length));
    return [t.cols.map(() => ""), pad([t.extra.title]), pad(t.extra.cols), ...t.extra.rows.map(pad)];
  };

  const print = () => {
    if (!a) return;
    const t = table();
    const head = summaryRows().map(([label, v]) => [label, ...t.cols.slice(1).map((_, i) => (i === t.cols.length - 2 ? v : ""))]);
    // with a second table the first one's totals print right under it, not at the very end
    const more = extraRows(t);
    printWithSettings(generateStatementHTML({
      shopName, title: `${L("সেলস অ্যানালিটিক্স", "SALES ANALYTICS")} — ${t.title}`, subtitle: period, partyLine: filterLine,
      cols: t.cols.map((label, i) => ({ label, align: t.num.includes(i) ? "right" : undefined })),
      rows: [...head, ...(head.length ? [t.cols.map(() => "")] : []), ...t.rows, ...(t.foot && more.length ? [t.foot] : []), ...more], ...(t.foot && !more.length ? { foot: t.foot } : {}),
    }), { lang });
  };

  const exportCsv = async () => {
    if (!a) return;
    const t = table({ full: true });
    const out = [[L("সেলস অ্যানালিটিক্স", "Sales Analytics"), period], ...(filterLine ? [[L("ফিল্টার", "Filters"), filterLine]] : []), ...summaryRows(), [], [t.title], t.cols, ...t.rows, ...(t.foot ? [t.foot] : []),
      ...(t.extra && t.extra.rows.length ? [[], [t.extra.title], t.extra.cols, ...t.extra.rows] : [])];
    const text = "\uFEFF" + out.map((r) => r.map((c) => csvCell(String(c ?? "").trim())).join(",")).join("\r\n");
    try { await saveTextFile(`sales-${view}-${from || "start"}_${to || "today"}.csv`, text); } catch (e) { toast?.(e.message || String(e), "err"); }
  };

  const quick = [
    ["today", L("আজ", "Today"), today, today],
    ["month", L("এই মাস", "This month"), monthStart(), today],
    ["year", L("এই বছর", "This year"), `${new Date().getFullYear()}-01-01`, today],
    ["all", L("সব সময়", "All time"), "", ""],
  ];
  const activeQuick = quick.find(([, , f, t]) => f === from && t === to)?.[0];
  const kpi = (label, value, color) => (
    <div className="si-kpi" title={`${label}: ${value}`}><span>{label}</span><b style={{ color }}>{value}</b></div>
  );
  const select = (value, onChange, allLabel, list, labelOf = (x) => x, width = 140) => (
    <select className="pm-input" style={{ width: mobile ? "48%" : width }} value={value} onChange={(e) => onChange(e.target.value)}>
      <option value="">{allLabel}</option>
      {list.map((x) => <option key={x} value={x}>{labelOf(x)}</option>)}
    </select>
  );
  const bar = (v, max) => <span className="sa-bar" style={{ width: `${max > 0 ? Math.max(2, Math.round((v / max) * 80)) : 0}px` }} />;
  const tableBox = { overflow: "auto", maxHeight: mobile ? undefined : 440 };
  // the Graph view's charts (Print / Excel and the table switch carry the same numbers)
  const graphCharts = () => {
    const c = chartSeries(a, { kind: "sales", top: 10, from, to: to || today });
    const fmtAxis = (v, axis) => (axis ? Number(v).toLocaleString("en-US", { maximumFractionDigits: 2 }) : `${money(v)} ${cur}`);
    const empty = L("এই সময়ে কিছু নেই", "Nothing in this period");
    return (
      <AnalyticsCharts
        trend={{ title: L("সময় অনুযায়ী নিট বিক্রি (রিটার্নের পরে)", "Net sales by period (after returns)"), sub: `${cur} · ${period}`, fmt: fmtAxis, empty,
          rows: c.trend.map((r) => ({ key: r.key, label: periodLabel(r.key), short: r.key.length === 10 ? r.key.slice(8) : periodLabel(r.key), value: r.value, lines: [L(`${r.count}টি বিল`, `${r.count} bill${r.count === 1 ? "" : "s"}`)] })) }}
        products={{ title: L("সেরা ১০ প্রোডাক্ট (নিট)", "Top 10 products (net)"), sub: cur, fmt: fmtAxis, empty,
          rows: c.products.map((r) => ({ key: r.key, label: r.label, value: r.value, lines: [`${L("পরিমাণ", "Qty")}: ${qf(r.qty)}`, ...(r.share == null ? [] : [`${L("ভাগ", "Share")}: ${r.share.toFixed(1)}%`])] })) }}
        parties={{ title: L("সেরা ১০ কাস্টমার (নিট)", "Top 10 customers (net)"), sub: cur, fmt: fmtAxis, empty,
          rows: c.parties.map((r) => ({ key: r.key, label: r.label, value: r.value, lines: [L(`${r.count}টি বিল`, `${r.count} bill${r.count === 1 ? "" : "s"}`), ...(r.share == null ? [] : [`${L("ভাগ", "Share")}: ${r.share.toFixed(1)}%`])] })) }}
      />
    );
  };

  // the Calendar view: the month grid, then the picked day's bills (a row opens its bill)
  const calendarBody = () => {
    const x = table().extra;
    const billsText = (c) => L(`${c}টি বিল`, `${c} bill${c === 1 ? "" : "s"}`);
    return (
      <>
        <AnalyticsCalendar grid={cal} weekdays={WEEKDAYS.map((w) => L(...w))} picked={calDay} onPick={setCalDay} fmt={money} billsText={billsText}
          returnsText={(v) => `${L("রিটার্ন", "Ret.")} ${money(v)}`}
          cellLabel={(c) => (!c.inRange ? `${fmtDay(c.day)}: ${L("তারিখের বাইরে", "outside the dates")}` : `${fmtDay(c.day)}: ${billsText(c.count)}, ${money(c.amount)} ${cur}${c.returns ? `, ${L("রিটার্ন", "returns")} ${money(c.returns)}` : ""}`)} />
        <div ref={dayListRef} style={{ marginTop: 8 }}>
          {!calDay || !calDay.startsWith(curMonth) ? <div className="si-empty">{L("একটা দিনে ক্লিক করলে সেই দিনের বিল এখানে আসবে", "Click a day to list its bills here")}</div> : (
            <>
              <div className="ac-title" style={{ fontSize: 12, fontWeight: 700, margin: "2px 0 3px" }}>{`${L("এই দিনের বিল", "Bills of the day")} — ${fmtDay(calDay)}`}</div>
              {x ? (
                <table className="sa-table">
                  <thead><tr>{x.cols.map((c, i) => <th key={c} className={x.num.includes(i) ? "num" : undefined}>{c}</th>)}</tr></thead>
                  <tbody>{x.rows.map((r, ri) => (
                    <tr key={dayBills[ri].id} className={onOpenInvoice ? "is-link" : undefined} onClick={onOpenInvoice ? () => onOpenInvoice(dayBills[ri].id) : undefined} title={onOpenInvoice ? L("বিল খুলুন", "Open bill") : undefined}>
                      {r.map((c, i) => <td key={i} className={x.num.includes(i) ? "num" : undefined}>{c}</td>)}
                    </tr>
                  ))}</tbody>
                </table>
              ) : <div className="si-empty">{L("এই দিনে কোনো বিল নেই (এই ফিল্টারে)", "No bills on this day (with these filters)")}</div>}
            </>
          )}
        </div>
      </>
    );
  };

  const renderTable = () => {
    const t = table();
    const maxOf = (list, key) => list.reduce((m, r) => Math.max(m, r[key] || 0), 0);
    const barCol = view === "period" ? maxOf(a.byPeriod, "amount") : view === "customer" ? maxOf(a.byCustomer, "amount") : view === "product" ? maxOf(a.byProduct, "net") : 0;
    const collLines = view === "employeeCollection" && !!salesman;
    const retLines = view === "returns" && retGroup === "list";
    // a cancelled bill row is the bill itself (its id opens it)
    const cancelLines = view === "cancelled" && cancelGroup === "list";
    const open = ((view === "adjustments" && adjGroup === "bill") || (view === "free" && freeGroup === "line") || view === "invoices" || view === "billMargin" || view === "customerHistory" || view === "register" || collLines || retLines || cancelLines) && onOpenInvoice;
    const drill = (view === "adjustments" && adjGroup === "person") || (view === "free" && freeGroup === "person") || view === "employeeBills" || view === "employeeProduct" || view === "employeePerformance" || (view === "employeeCollection" && !salesman);
    const drillTo = view === "adjustments" || view === "free" ? view : view === "employeeProduct" ? "product" : view === "employeeCollection" ? "employeeCollection" : "invoices";
    const lossRow = (src) => (isMarginView(view) || ((view === "employeePerformance" || view === "register" || view === "location" || view === "top" || view === "area") && canSeeCost)) && src && src.margin < 0;
    const list = viewList();
    return (
      <table className="sa-table">
        <thead><tr>{t.cols.map((c, i) => <th key={c} className={t.num.includes(i) ? "num" : undefined}>{c}</th>)}{barCol > 0 && !mobile && <th />}</tr></thead>
        <tbody>
          {t.rows.map((r, ri) => {
            const src = list[ri] || null;
            const loss = lossRow(src);
            const canDrill = drill && src && src.key !== "-" && (src.count > 0 || src.bills > 0 || view === "employeeProduct" || view === "employeeCollection");
            const canOpen = open && src && (!(collLines || retLines) || !!src.invoiceId);
            return (
              <tr key={`${view}-${ri}`} className={[canOpen || canDrill ? "is-link" : "", loss ? "is-loss" : ""].filter(Boolean).join(" ") || undefined}
                onClick={canOpen ? () => onOpenInvoice(src.invoiceId || src.id) : canDrill ? () => { setSalesman(src.key); setView(drillTo); if (view === "adjustments") setAdjGroup("bill"); if (view === "free") setFreeGroup("line"); } : undefined}
                title={canOpen ? L("বিল খুলুন", "Open bill") : canDrill ? (view === "adjustments" || view === "free" ? L("এই সেলসম্যানের বিলগুলো দেখুন", "Show this salesman's bills") : view === "employeeProduct" ? L("এই সেলসম্যানের প্রোডাক্টগুলো দেখুন", "Show this salesman's products") : view === "employeeCollection" ? L("এই কর্মীর কালেকশনগুলো দেখুন", "Show this employee's collections") : L("এই সেলসম্যানের বিলগুলো দেখুন", "Show this salesman's bills")) : undefined}>
                {r.map((c, i) => <td key={i} className={t.num.includes(i) ? "num" : undefined}>{c}</td>)}
                {barCol > 0 && !mobile && <td>{bar(view === "product" ? src.net : src.amount, barCol)}</td>}
              </tr>
            );
          })}
          {!t.rows.length && <tr><td colSpan={t.cols.length + 1} className="si-empty">{view === "cancelled" && !cb ? L("লোড হচ্ছে…", "Loading…") : view === "cancelled" && !customer && !cancelBy ? L("এই সময়ে কোনো বিল বাতিল হয়নি", "No bills were cancelled in this period") : view === "cancelled" ? L("এই ফিল্টারে কিছু নেই", "Nothing matches these filters") : view === "returns" && !anyFilter ? L("এই সময়ে কোনো সেলস রিটার্ন নেই", "No sales returns in this period") : view === "customerHistory" && !histCust ? L("উপরে একজন কাস্টমার বাছুন", "Pick a customer above") : anyFilter ? L("এই ফিল্টারে কিছু নেই", "Nothing matches these filters") : view === "employeeCollection" ? L("এই সময়ে কোনো কালেকশন নেই", "No money collected in this period") : view === "employeePerformance" ? L("এই সময়ে কোনো বিক্রি বা কালেকশন নেই", "No sales or collection in this period") : L("এই সময়ে কোনো বিক্রি নেই", "No sales in this period")}</td></tr>}
        </tbody>
        {t.foot && t.rows.length > 0 && <tfoot><tr>{t.foot.map((c, i) => <td key={i} className={t.num.includes(i) ? "num" : undefined}>{c}</td>)}{barCol > 0 && !mobile && <td />}</tr></tfoot>}
      </table>
    );
  };

  return (
    <div ref={rootRef} className="si-root" style={fitH ? { height: fitH } : undefined}>
      <style>{PM_CSS}</style>
      <style>{SI_CSS}</style>
      <style>{SA_CSS}</style>
      <div className="pm-reference-title">
        <strong> {L("সেলস অ্যানালিটিক্স", "Sales Analytics")}</strong>
        <span>{period}{filterLine ? ` · ${filterLine}` : ""}</span>
      </div>
      <div className="si-toolbar">
        {canPrint && <button type="button" className="pm-btn pm-btn--primary" onClick={print} disabled={!a}> {L("প্রিন্ট", "Print")}</button>}
        {canPrint && <button type="button" className="pm-btn-secondary" onClick={exportCsv} disabled={!a}> Excel</button>}
        <button type="button" className="pm-btn-secondary" onClick={() => setTick((v) => v + 1)}> {L("রিফ্রেশ", "Refresh")}</button>
        <span className="si-toolbar-gap" />
        <div className="si-pills">
          {quick.map(([key, label, f, t]) => (
            <button key={key} type="button" className={`pm-btn-secondary${activeQuick === key ? " is-active" : ""}`} onClick={() => { setFrom(f); setTo(t); }}>{label}</button>
          ))}
        </div>
        <DateField className="pm-input" style={{ width: mobile ? "calc(50% - 2px)" : 120, borderColor: badRange ? "#b91c1c" : undefined }} value={from} onChange={(e) => setFrom(e.target.value)} />
        <DateField className="pm-input" style={{ width: mobile ? "calc(50% - 2px)" : 120, borderColor: badRange ? "#b91c1c" : undefined }} value={to} onChange={(e) => setTo(e.target.value)} />
      </div>
      <div className="si-toolbar">
        <input className="pm-input" style={{ width: mobile ? "100%" : 170 }} value={customer} onChange={(e) => setCustomer(e.target.value)} placeholder={L("কাস্টমার নাম / মোবাইল", "Customer name / mobile")} />
        <input className="pm-input" style={{ width: mobile ? "100%" : 170 }} value={item} onChange={(e) => setItem(e.target.value)} placeholder={L("প্রোডাক্ট কোড / নাম", "Product code / name")} />
        {a && a.options.brands.length > 0 && select(brand, setBrand, L("সব ব্র্যান্ড", "All brands"), a.options.brands)}
        {a && a.options.categories.length > 0 && select(category, setCategory, L("সব ক্যাটাগরি", "All categories"), a.options.categories)}
        {a && a.options.groups.length > 0 && select(productGroup, setProductGroup, L("সব প্রোডাক্ট গ্রুপ", "All product groups"), a.options.groups)}
        {a && (locs.length > 1 || a.options.locations.some((id) => id !== MAIN_LOCATION_ID)) && select(location, setLocation, L("সব লোকেশন", "All locations"), a.options.locations, (id) => locName(id), 150)}
        {a && a.options.areas.some((x) => x.key !== NO_AREA_KEY) && select(area, setArea, L("সব এলাকা", "All areas"), a.options.areas.map((x) => x.key), (k) => areaLabel(k, a.options.areas.find((x) => x.key === k)?.name), 150)}
        {a && a.options.methods.length > 1 && select(method, setMethod, L("সব পেমেন্ট", "All payments"), a.options.methods, methodName, 130)}
        {a && salesmenOpts.length > 1 && select(salesman, setSalesman, L("সব সেলসম্যান", "All salesmen"), salesmenOpts)}
        {a && a.options.types.length > 1 && select(type, setType, L("সব বিলের ধরন", "All bill types"), a.options.types, typeName, 130)}
        {select(status, setStatus, L("সব অবস্থা", "Any status"), ["paid", "partial", "unpaid"], statusName, 120)}
        {anyFilter && <button type="button" className="pm-btn-secondary" onClick={clearFilters}>{L("ফিল্টার সরান", "Clear filters")}</button>}
      </div>

      {a && (
        <div className="si-kpis sa-kpis">
          {kpi(L("বিল", "Bills"), String(a.kpi.count))}
          {kpi(L("মোট বিক্রি (VAT সহ)", "Gross sales (incl. VAT)"), `${cur} ${money(a.kpi.gross)}`)}
          {kpi(L("নিট বিক্রি (VAT ও রিটার্ন বাদে)", "Net sales (excl. VAT, after returns)"), `${cur} ${money(a.kpi.netSales)}`, "#15803d")}
          {kpi(L("গড় বিল", "Average bill"), money(a.kpi.avgBill))}
          {a.kpi.discount != null && kpi(L("ডিসকাউন্ট", "Discount given"), money(a.kpi.discount), "#b45309")}
          {kpi(L(`সেলস রিটার্ন (${a.kpi.returnsCount})`, `Sales returns (${a.kpi.returnsCount})`), money(a.kpi.returnsTotal), a.kpi.returnsTotal ? "#b91c1c" : undefined)}
          {a.kpi.balance != null && kpi(L("এই বিলগুলোতে বাকি", "Still due on these bills"), money(a.kpi.balance), a.kpi.balance ? "#b91c1c" : undefined)}
          {canSeeCost && kpi(L("বিক্রির খরচ (রিটার্নের পরে)", "Cost of sales (after returns)"), money(a.kpi.cost))}
          {canSeeCost && kpi(`${L("মার্জিন", "Margin")}${estimatedNote(a.kpi)}`, `${cur} ${money(a.kpi.margin)}`, a.kpi.margin < 0 ? "#b91c1c" : "#15803d")}
          {canSeeCost && kpi(L("মার্জিন %", "Margin %"), marginPct(a.kpi.marginPct) || "-", a.kpi.margin < 0 ? "#b91c1c" : undefined)}
        </div>
      )}

      <div className="si-body">
        {error && <div className="si-paid-box is-due">{L("ডেটা পড়া যায়নি: ", "Could not load: ")}{error}</div>}
        {badRange && <div className="si-paid-box is-due">{L("শুরুর তারিখ শেষের তারিখের পরে — তারিখ ঠিক করুন", "The start date is after the end date — fix the dates")}</div>}
        {!rows && !error && <div className="si-empty">{L("লোড হচ্ছে…", "Loading…")}</div>}
        {a && (
          <>
            <div className="si-pills" style={{ padding: "2px 0 4px" }}>
              {views.map((v) => (
                <button key={v.id} type="button" className={`pm-btn-secondary${view === v.id ? " is-active" : ""}`} onClick={() => setView(v.id)}>{bn ? v.bn : v.en}</button>
              ))}
              {isMatrixView(view) && (
                <select className="pm-input" style={{ width: mobile ? "100%" : 190 }} value={matrixShow} onChange={(e) => setMatrixShow(e.target.value)} aria-label={L("ঘরে দেখান", "Show in cells")}>
                  {MATRIX_SHOW.map(([id, b, e]) => <option key={id} value={id}>{L("দেখান: ", "Show: ")}{L(b, e)}</option>)}
                </select>
              )}
              {view === "customerHistory" && (
                <select className="pm-input" style={{ width: mobile ? "100%" : 240 }} value={histCustomer} onChange={(e) => setHistCustomer(e.target.value)} aria-label={L("কাস্টমার", "Customer")}>
                  <option value="">{L("কাস্টমার বাছুন…", "Pick a customer…")}</option>
                  {custOpts.map((o) => <option key={o.key} value={o.key}>{o.name || "-"}{o.customerId ? "" : L(" (নাম দিয়ে)", " (by name)")} · {o.bills}</option>)}
                </select>
              )}
              {view === "cancelled" && (
                <select className="pm-input" style={{ width: mobile ? "100%" : 190 }} value={cancelGroup} onChange={(e) => setCancelGroup(e.target.value)} aria-label={L("দেখান", "Show")}>
                  <option value="list">{L("দেখান: বিল ধরে", "Show: By bill")}</option>
                  <option value="user">{L("দেখান: কে বাতিল করেছে", "Show: By user")}</option>
                </select>
              )}
              {view === "cancelled" && (
                <select className="pm-input" style={{ width: mobile ? "100%" : 190 }} value={cancelBy} onChange={(e) => setCancelBy(e.target.value)} aria-label={L("কে বাতিল করেছে", "Cancelled by")}>
                  <option value="">{L("যে কেউ বাতিল করেছে", "Cancelled by anyone")}</option>
                  {(cb?.users || []).map((u) => <option key={u} value={u}>{u}</option>)}
                </select>
              )}
              {view === "top" && (
                <select className="pm-input" style={{ width: mobile ? "48%" : 190 }} value={topBy} onChange={(e) => setTopBy(e.target.value)} aria-label={L("সাজান", "Rank by")}>
                  <option value="value">{L("সাজান: মূল্য", "Rank by: value")}</option>
                  <option value="qty">{L("সাজান: পরিমাণ", "Rank by: quantity")}</option>
                </select>
              )}
              {view === "top" && (
                <select className="pm-input" style={{ width: mobile ? "48%" : 130 }} value={topN} onChange={(e) => setTopN(Number(e.target.value))} aria-label={L("কয়টা", "How many")}>
                  {TOP_SIZES.map((sz) => <option key={sz} value={sz}>{L(`সেরা ${sz}`, `Top ${sz}`)}</option>)}
                </select>
              )}
              {view === "graph" && (
                <select className="pm-input" style={{ width: mobile ? "100%" : 170 }} value={graphMode} onChange={(e) => setGraphMode(e.target.value)} aria-label={L("দেখান", "Show")}>
                  <option value="chart">{L("দেখান: চার্ট", "Show: Charts")}</option>
                  <option value="table">{L("দেখান: টেবিল", "Show: Table")}</option>
                </select>
              )}
              {view === "free" && (
                <select className="pm-input" style={{ width: mobile ? "100%" : 200 }} value={freeGroup} onChange={(e) => setFreeGroup(e.target.value)} aria-label={L("দেখান", "Show")}>
                  <option value="line">{L("দেখান: লাইন ধরে", "Show: By line")}</option>
                  <option value="product">{L("দেখান: প্রোডাক্ট ধরে", "Show: By product")}</option>
                  <option value="party">{L("দেখান: কাস্টমার ধরে", "Show: By customer")}</option>
                  <option value="person">{L("দেখান: সেলসম্যান ধরে", "Show: By salesman")}</option>
                </select>
              )}
              {view === "adjustments" && (
                <select className="pm-input" style={{ width: mobile ? "100%" : 200 }} value={adjGroup} onChange={(e) => setAdjGroup(e.target.value)} aria-label={L("দেখান", "Show")}>
                  <option value="bill">{L("দেখান: বিল ধরে", "Show: By bill")}</option>
                  <option value="person">{L("দেখান: সেলসম্যান ধরে", "Show: By salesman")}</option>
                  <option value="reason">{L("দেখান: কারণ ধরে", "Show: By reason")}</option>
                </select>
              )}
              {view === "calendar" && (
                <span style={{ display: "inline-flex", gap: 3, width: mobile ? "100%" : undefined }}>
                  <button type="button" className="pm-btn-secondary" disabled={curMonth <= calMonths[0]} onClick={() => setCalMonth(prevMonth(curMonth))} aria-label={L("আগের মাস", "Previous month")}>{"<"}</button>
                  <select className="pm-input" style={{ width: mobile ? "100%" : 130 }} value={curMonth} onChange={(e) => setCalMonth(e.target.value)} aria-label={L("মাস", "Month")}>
                    {calMonths.map((m) => <option key={m} value={m}>{fmtPeriod(m)}</option>)}
                  </select>
                  <button type="button" className="pm-btn-secondary" disabled={curMonth >= calMonths[calMonths.length - 1]} onClick={() => setCalMonth(nextMonth(curMonth))} aria-label={L("পরের মাস", "Next month")}>{">"}</button>
                </span>
              )}
              {view === "location" && (
                <select className="pm-input" style={{ width: mobile ? "100%" : 210 }} value={locGroup} onChange={(e) => setLocGroup(e.target.value)} aria-label={L("দেখান", "Show")}>
                  <option value="location">{L("দেখান: লোকেশন ধরে", "Show: By location")}</option>
                  <option value="product">{L("দেখান: লোকেশন × প্রোডাক্ট", "Show: Location × product")}</option>
                </select>
              )}
              {view === "returns" && (
                <select className="pm-input" style={{ width: mobile ? "100%" : 190 }} value={retGroup} onChange={(e) => setRetGroup(e.target.value)} aria-label={L("দেখান", "Show")}>
                  {RETURN_GROUPS.map(([id, b, e]) => <option key={id} value={id}>{L("দেখান: ", "Show: ")}{L(b, e)}</option>)}
                </select>
              )}
              {isMarginView(view) && (
                <select className="pm-input" style={{ width: mobile ? "100%" : 190 }} value={marginSort} onChange={(e) => setMarginSort(e.target.value)} aria-label={L("সাজান", "Sort")}>
                  {MARGIN_SORTS.map((o) => { const lab = view === "billMargin" ? o.bill : o.product; return <option key={o.id} value={o.id}>{L("সাজান: ", "Sort: ")}{L(lab[0], lab[1])}</option>; })}
                </select>
              )}
            </div>
            <fieldset className="pm-panel" style={{ margin: 0 }}>
              <legend className="pm-panel-legend">{table().title}</legend>
              <div className="si-panel-body" style={tableBox}>{view === "graph" && graphMode === "chart" ? graphCharts() : view === "calendar" ? calendarBody() : renderTable()}</div>
            </fieldset>
            {view === "customerHistory" && hist && hist.products.length > 0 && (() => {
              const x = table().extra;
              return (
                <fieldset className="pm-panel" style={{ margin: "4px 0 0" }}>
                  <legend className="pm-panel-legend">{x.title}</legend>
                  <div className="si-panel-body" style={tableBox}>
                    <table className="sa-table">
                      <thead><tr>{x.cols.map((c, i) => <th key={c} className={x.num.includes(i) ? "num" : undefined}>{c}</th>)}</tr></thead>
                      <tbody>{x.rows.map((r, ri) => <tr key={ri}>{r.map((c, i) => <td key={i} className={x.num.includes(i) ? "num" : undefined}>{c}</td>)}</tr>)}</tbody>
                    </table>
                  </div>
                </fieldset>
              );
            })()}
            {view === "register" && (
              <div className="si-note">
                {L(
                  "সময়সীমার প্রতিটা বিলের প্রতিটা লাইন (শুধু confirmed / আংশিক / পরিশোধিত বিল, লাভ-ক্ষতি পেজের মতো)। নিট = বিলের নিট (ডিসকাউন্ট, অ্যাডজাস্টমেন্ট আর রাউন্ড অফের পরে, VAT ছাড়া) লাইনগুলোর নিটের অনুপাতে ভাগ; VAT = বিলের VAT লাইনগুলোর নিজের VAT-এর অনুপাতে ভাগ — ০% লাইনে VAT পড়ে না; পয়সার হেরফের বিলের শেষ লাইনে। তাই লাইনের যোগফল বিলের আর উপরের KPI-এর যোগফলের সমান। রেট আর ডিসকাউন্ট বিলে যেমন লেখা (লাইনের ইউনিটে); বেস পরিমাণ বেস ইউনিটে। খরচ = বিল সেভের দিনের খরচ, আগের বিলে আজকের খরচ (আনুমানিক)। উপরের সব ফিল্টার কাজ করে; প্রোডাক্ট ফিল্টারে শুধু মেলা লাইন আসে। Excel-এ সব লাইন। লাইনে ক্লিক করলে বিল খোলে।",
                  "Every line of every bill in the period (confirmed / partial / paid bills only, as on the P&L page). Net = the bill's net (after discount, adjustment and round off, without VAT) shared over its lines by their net; VAT = the bill's VAT shared by the lines' own VAT — a 0% line carries none; the cents left over go on the bill's last line. So the lines add up to the bills and to the KPIs above. Rate and discount are as written on the bill (in the line's unit); base qty is in base units. Cost = the cost saved on the day of sale, older bills at today's cost (estimated). All filters above apply; a product filter keeps only the matching lines. Excel has every line. Click a line to open its bill."
                )}
              </div>
            )}
            {view === "cancelled" && (
              <div className="si-note">
                {L(
                  "এই সময়ে বাতিল হওয়া সব সেলস বিল (কোটেশন, ডেলিভারি নোট আর ওপেনিং ব্যালেন্স বাদ)। কে আর কখন বাতিল করেছে তা অডিট লগ থেকে (বিলের সর্বশেষ 'বাতিল' এন্ট্রি); অডিট লগে না থাকলে বিলে যা লেখা আছে, সেটা 'বিল থেকে' দেখায়। সময়সীমা = যেদিন বাতিল হয়েছে। বাতিল বিল টাকা বা স্টক নাড়ায় না, তাই এই অঙ্ক বিলটা যা হতো তা — হিসাবে ধরা নেই। কাস্টমার ঘরে নাম, মোবাইল বা বিল নং লেখা যায়; 'কে বাতিল করেছে' আলাদা বাছা যায়। প্রোডাক্ট, পেমেন্ট, সেলসম্যান, ধরন আর অবস্থা ফিল্টার এখানে খাটে না। বিলের সারিতে ক্লিক করলে বিল খোলে।",
                  "Every sales bill cancelled in the period (quotations, delivery notes and opening balances left out). Who cancelled it and when come from the audit log (the bill's latest 'cancel' entry); a bill missing from the log shows what the bill itself carries, marked 'From the bill'. The period is the day it was cancelled. A cancelled bill moves no money or stock, so these figures are what the bill would have been — they are not in the books. The customer box takes a name, mobile or bill no; 'Cancelled by' picks one person. The product, payment, salesman, type and status filters do not apply here. Click a bill row to open it."
                )}
              </div>
            )}
            {view === "free" && (
              <div className="si-note">
                {L(
                  "বিলে 'ফ্রি' টিক দেওয়া লাইনগুলো — দাম ০, তাই বিক্রির টাকায় নেই, কিন্তু মাল স্টক থেকে যায় আর তার খরচ মার্জিনে ধরা হয় (উপরের খরচ ও মার্জিনে এটা আছে)। খরচ = বিল সেভের দিনের খরচ; এই সুবিধার আগের বিলে আজকের খরচ (আনুমানিক)। লাইন, প্রোডাক্ট, কাস্টমার বা সেলসম্যান ধরে দেখা যায়; লাইনে ক্লিক করলে বিল খোলে, সেলসম্যানের সারিতে ক্লিক করলে তার লাইনগুলো আসে। উপরের সব ফিল্টার কাজ করে। পরিমাণ বেস ইউনিটে।",
                  "Lines ticked 'Free' on the bills — price 0, so they bring no sales, but the goods leave stock and their cost counts in the margin (it is in the cost and margin above). Cost = the cost on the day the bill was saved; bills from before this feature at today's cost (estimated). Show by line, product, customer or salesman; click a line to open its bill, click a salesman to list their lines. All filters above apply. Quantities are in base units."
                )}
              </div>
            )}
            {view === "adjustments" && (
              <div className="si-note">
                {L(
                  "প্রতিটা বিলে লাইনের দাম থেকে মোট পর্যন্ত কী ছাড় বা যোগ হয়েছে: লাইন ডিসকাউন্ট, বিল ডিসকাউন্ট, অ্যাডজাস্টমেন্ট (+ বিলে যোগ, − বাদ; কারণ সহ), রাউন্ড অফ আর লয়্যালটি পয়েন্ট রিডিম — বিলে যেমন সেভ আছে। সাবটোটাল − ডিসকাউন্ট + VAT + অ্যাডজাস্টমেন্ট + রাউন্ড অফ − রিডিম = বিলের মোট। 'বিল ধরে' দেখায় শুধু যে বিলে এর কিছু আছে; সারিতে ক্লিক করলে বিল খোলে। 'সেলসম্যান ধরে' সব বিল গোনে (বিলে বাছা সেলসম্যান, না থাকলে যিনি বিল বানিয়েছেন); সারিতে ক্লিক করলে তার বিলগুলো আসে (সেলসম্যান ফিল্টার বসে)। 'কারণ ধরে' শুধু অ্যাডজাস্টমেন্টের কারণ। মোট ডিসকাউন্ট উপরের 'ডিসকাউন্ট' KPI-এর সমান। উপরের সব ফিল্টার কাজ করে; প্রোডাক্ট ফিল্টারে সেই প্রোডাক্ট থাকা বিলগুলো আসে, অঙ্ক পুরো বিলের।",
                  "What each bill gave or added between its line prices and its total: line discount, bill discount, adjustment (+ added to the bill, − taken off; with its reason), round off and loyalty points redeemed — as saved on the bill. Subtotal − discount + VAT + adjustment + round off − redeemed = bill total. 'By bill' lists only bills with any of these; click a row to open the bill. 'By salesman' counts every bill (the salesman picked on the bill, else who made it); click a row for their bills (the salesman filter is set). 'By reason' is the adjustment reasons only. The total discount equals the 'Discount given' KPI above. All filters above apply; a product filter keeps the bills with that product, at whole-bill amounts."
                )}
              </div>
            )}
            {view === "calendar" && (
              <div className="si-note">
                {L(
                  "বাছা মাসের প্রতিটা দিন: ঘরে সেই দিনের বিক্রি (VAT সহ), বিলের সংখ্যা, আর রিটার্ন থাকলে লাল লেখায়; যত বেশি বিক্রি, ঘর তত গাঢ়। উপরের তারিখের বাইরের দিন হালকা, বাছা যায় না। দিনে ক্লিক করলে নিচে সেই দিনের বিল আসে; বিলের সারিতে ক্লিক করলে বিল খোলে। উপরের সব ফিল্টার কাজ করে। মাসের মোট এই মাসের যে দিনগুলো উপরের তারিখের ভেতরে সেগুলোর; তারিখ পুরো মাস হলে নিট বিক্রি উপরের KPI-এর সমান। Print / Excel-এ বিক্রি বা রিটার্ন থাকা দিনগুলো, আর একটা দিন বাছা থাকলে সেই দিনের বিল।",
                  "Each day of the picked month: the day's sales (incl. VAT), the bill count, and returns in red when there are any; the more sold, the darker the cell. Days outside the dates above are dimmed and cannot be picked. Click a day to list its bills below; click a bill to open it. All filters above apply. The month totals cover the days of this month inside the dates above; when the dates are the whole month, net sales equal the KPI above. Print / Excel list the days with sales or returns, and the picked day's bills when a day is picked."
                )}
              </div>
            )}
            {view === "graph" && (
              <div className="si-note">
                {L(
                  "এই সময়ের তিনটা চার্ট: সময় অনুযায়ী নিট বিক্রি রিটার্নের পরে (লাভ-ক্ষতি পেজের হিসাব, তাই কলামগুলো যোগ করলে উপরের KPI), আর নিট অনুযায়ী সেরা ১০ প্রোডাক্ট ও সেরা ১০ কাস্টমার। কলাম বা বারে মাউস রাখলে বা Tab দিয়ে গেলে সংখ্যা দেখায়। অনেক দিন হলে মাসে, অনেক মাস হলে বছরে ভাঁজ হয়। উপরের সব ফিল্টার কাজ করে। 'দেখান: টেবিল' বা Print / Excel-এ একই সংখ্যা টেবিলে।",
                  "Three charts for the period: net sales by period after returns (the P&L figure, so the columns add up to the KPI above), and the top 10 products and top 10 customers by net. Point at a column or bar, or Tab to it, for its figures. Many days fold into months, many months into years. All filters above apply. 'Show: Table' and Print / Excel give the same numbers as a table."
                )}
              </div>
            )}
            {view === "abstract" && (
              <div className="si-note">
                {L(
                  "সময়সীমার এক পাতার সারসংক্ষেপ, প্রিন্টের জন্য: উপরে মোট হিসাব (KPI-এর সংখ্যা), তারপর পেমেন্ট পদ্ধতি, সময়, সেরা ৫ প্রোডাক্ট, সেরা ৫ কাস্টমার, সেলসম্যান, আর একাধিক লোকেশন বা এলাকা থাকলে সেগুলো। প্রতিটা অংশের বাকিগুলো 'অন্যান্য'-তে, আর প্রতিটা অংশের নিট (VAT ছাড়া, বিলের) যোগ করলে মোট নিটের সমান। অনেক দিন হলে মাসে, অনেক মাস হলে বছরে ভাঁজ হয় (সর্বোচ্চ ১২ সারি)। উপরের সব ফিল্টার কাজ করে।",
                  "One page for the period, made to print: the totals (the KPI figures), then payment method, period, the top 5 products, the top 5 customers, salesmen, and location / area when there is more than one. Each section puts the rest in 'Others', and each section's net (bills, without VAT) adds up to the net in the totals. Many days fold into months, many months into years (12 rows at most). All filters above apply."
                )}
              </div>
            )}
            {view === "top" && (
              <div className="si-note">
                {L(
                  "সময়সীমার প্রোডাক্টগুলো মূল্য (নিট, VAT ছাড়া) বা পরিমাণ (বেস ইউনিট) অনুযায়ী সাজানো; প্রথম কয়টা দেখায়, বাকিগুলো এক সারিতে 'অন্যান্য', তাই মোট প্রোডাক্ট view-এর সমান। ভাগ = সাজানোর মাপের মোটের শতাংশ; ক্রমযোগ ভাগ = এই পর্যন্ত সব মিলিয়ে (কোন অল্প কয়টা প্রোডাক্ট বেশির ভাগ আনে)। উপরের সব ফিল্টার কাজ করে। রিটার্ন বাদ নয় — এটা বিলের হিসাব।",
                  "The period's products ranked by value (net, without VAT) or by quantity (base units); the first ones are listed and the rest summed into 'Others', so the total equals the product view. Share = % of the ranked measure; running share = everything up to that row (how few items bring most of it). All filters above apply. Returns are not taken off — this is the bills."
                )}
              </div>
            )}
            {view === "area" && (
              <div className="si-note">
                {L(
                  "কাস্টমার মাস্টারে যে এলাকা লেখা (না থাকলে শহর, তারপর এমিরেট / অঞ্চল) সেই অনুযায়ী; বিলের কাস্টমার id দিয়ে মেলানো, id না থাকলে মোবাইল দিয়ে। নাম ছাড়া বিল আর মাস্টারে এলাকা নেই এমন কাস্টমার '(এলাকা নেই)'-তে। রিটার্ন তার বিলের কাস্টমারর এলাকায়, তাই এলাকাগুলোর যোগফল উপরের KPI। এলাকা ফিল্টার বিল ধরে কাজ করে; রিটার্ন তার বিল অনুসরণ করে। মার্জিন রিটার্নের পরের নিটের উপর।",
                  "By the area on the customer master (else its city, then its emirate / region), matched by the bill's customer id, else by mobile. Walk-in bills and customers with no area on the master are under '(no area)'. A return counts under its bill's customer, so the areas add up to the KPIs above. The area filter works on the bill; returns follow their bill. The margin is on net sales after returns."
                )}
              </div>
            )}
            {view === "location" && (
              <div className="si-note">
                {L(
                  "প্রতিটা বিল যে গুদাম / লোকেশন থেকে মাল দেয় (বিলে বাছা লোকেশন; না থাকলে মূল দোকান) সেই অনুযায়ী। রিটার্ন তার বিলের লোকেশনে বসে (বিল না থাকলে রিটার্নের নিজের লোকেশনে), তাই লোকেশনগুলোর নিট যোগ করলে উপরের KPI হয়। মার্জিন রিটার্নের পরের নিটের উপর। লোকেশন × প্রোডাক্টে শুধু বিলের লাইন (রিটার্ন বাদ), লাইনের ভাগ প্রোডাক্ট view-এর মতো। উপরের লোকেশন ফিল্টার বিল ধরে কাজ করে, রিটার্ন তার বিল অনুসরণ করে। গুদাম না থাকলে সব মূল দোকানে।",
                  "By the godown / location each bill takes stock from (picked on the bill; none means the main store). A return counts under its bill's location (a return without a bill under its own), so the locations' net adds up to the KPIs above. The margin is on net sales after returns. Location x product has the bill lines only (no returns), shared as in the product view. The location filter above works on the bill; returns follow their bill. A shop without godowns has everything under the main store."
                )}
              </div>
            )}
            {view === "returns" && (
              <div className="si-note">
                {L(
                  "এই সময়ের সব সেলস রিটার্ন (বাতিল বাদে) — রিটার্ন, প্রোডাক্ট, কাস্টমার বা কারণ ধরে। মোট = রিটার্নে লেখা মোট (VAT সহ), VAT = রিটার্নের VAT, মূল্য = মোট − VAT; লাভ-ক্ষতি পেজ বিক্রি থেকে ঠিক এটাই বাদ দেয়, তাই ফিল্টার ছাড়া মোট উপরের 'সেলস রিটার্ন'-এর সমান। প্রোডাক্টের ঘরে রিটার্নের মোট তার লাইনগুলোর টাকার অনুপাতে ভাগ, তাই প্রোডাক্টের যোগফল রিটার্নের যোগফলের সমান। মূল্যের নোট (শুধু টাকা ফেরত, মাল নয়) আলাদা সারি, পরিমাণ নেই। পরিমাণ বেস ইউনিটে। প্রোডাক্ট / ব্র্যান্ড / ক্যাটাগরি ফিল্টার দিলে শুধু মেলা লাইনের অংশ ধরা হয়। পেমেন্ট, সেলসম্যান, বিলের ধরন আর অবস্থা ফিল্টার রিটার্নের বিলের উপর খাটে। 'রিটার্ন ধরে' দেখালে সারিতে ক্লিক করলে যে বিলের রিটার্ন সেই বিল খোলে।",
                  "Every sales return of the period (cancelled ones left out) — by return, product, customer or reason. Total = the total on the return (incl. VAT), VAT = the return's VAT, value = total − VAT; this is exactly what the P&L takes off sales, so without filters the total equals 'Sales returns' above. On a product row the return's total is shared over its lines by their amounts, so the products add up to the returns. A value note (money back without goods) is its own row and has no quantity. Quantities are in base units. With a product / brand / category / group filter only the matching lines' share counts. The payment, salesman, bill type and status filters apply to the bill the return was made against. In 'By return', click a row to open the bill it was made against."
                )}
              </div>
            )}
            {view === "employeeBills" && (
              <div className="si-note">
                {L(
                  "প্রতি সারি একজন সেলসম্যান (বিলে বাছা সেলসম্যান, না থাকলে যিনি বিল বানিয়েছেন)। রিটার্ন সেই সেলসম্যানের ঘরে যায় যার বিলের বিপরীতে রিটার্ন হয়েছে; বিল ছাড়া রিটার্ন আলাদা সারিতে। নিট বিক্রি = নিট − (রিটার্ন − রিটার্নের VAT), তাই সব সারির যোগফল উপরের নিট বিক্রির সমান। 'পাওয়া টাকা' শুধু আসল টাকা (নগদ, ব্যাংক, কার্ড, রিসিট); রিটার্নের ক্রেডিট বা অন্য বিলের অগ্রিম যা বিলের বাকি থেকে কাটা হয়েছে তা 'রিটার্ন ক্রেডিট' কলামে, তাই প্রতি সারিতে টাকা − রিটার্ন ক্রেডিট − পাওয়া টাকা = বাকি। সারিতে ক্লিক করলে সেই সেলসম্যানের বিল তালিকা খোলে (সেলসম্যান ফিল্টার বসে যায়; 'ফিল্টার সরান' চাপলে আবার সবাই)। 'বাকি' আজকের অবস্থা।",
                  "One row per salesman (the salesman picked on the bill, else who made the bill). A return goes to the salesman of the bill it was made against; returns without a bill are on their own row. Net sales = net − (returns − VAT on returns), so the rows add up to net sales above. 'Money received' is real money only (cash, bank, card, receipts); return credit or another bill's advance set off against the bill is in 'Return credit', so on every row amount − return credit − money received = due. Click a row to see that salesman's bills (the salesman filter is set; 'Clear filters' shows everyone again). 'Due' is as of today."
                )}
              </div>
            )}
            {view === "employeePerformance" && (
              <div className="si-note">
                {L(
                  `প্রতি সারি একজন কর্মী: কত বিক্রি করেছেন (নিট, VAT আর রিটার্ন বাদে — রিটার্ন সেই বিলের সেলসম্যানের ঘরে), ${canSeeCost ? "মার্জিন (বিক্রির দিনের খরচ ধরে, রিটার্নের খরচ বাদে), " : ""}আর কত টাকা তুলেছেন (বিলের সাথে + রিসিটে − রিফান্ড, 'কর্মী অনুযায়ী কালেকশন'-এর মতো)। প্রতিটা কলামের যোগফল উপরের KPI আর নিজের ভিউয়ের সাথে মেলে। যে কর্মী শুধু রিসিট নিয়েছেন তারও সারি আছে। 'তার বিলে বাকি' আজকের অবস্থা; প্রোডাক্ট ফিল্টারে দেখায় না। সারিতে ক্লিক করলে তার বিলগুলো খোলে।`,
                  `One row per employee: what they sold (net, without VAT and after returns — a return goes to the salesman of its bill), ${canSeeCost ? "the margin (at the cost on the day of sale, less the cost of what came back), " : ""}and the money they collected (with bills + by receipt − refunds, as in 'Employee collection'). Every column adds up to the KPI above and to its own view. An employee who only took receipts has a row too. 'Due on their bills' is as of today and is not shown under a product filter. Click a row to see their bills.`
                )}
              </div>
            )}
            {view === "employeeCollection" && (
              <div className="si-note">
                {L(
                  "কোন কর্মী কত টাকা তুলেছেন — নগদ / ব্যাংক-কার্ড / চেক আলাদা। বিলের সাথে নেওয়া টাকা (বিলের তারিখে, বিলের সেলসম্যানের নামে; রিসিট আর রিটার্ন ক্রেডিট বাদে) + রিসিটে নেওয়া টাকা (রিসিটের তারিখে, রিসিটে বাছা কর্মীর নামে, না থাকলে যিনি রিসিট বানিয়েছেন) − রিটার্নের রিফান্ড দেওয়া টাকা = নিট কালেকশন, যা গ্লোবাল লেজারের ক্যাশ ও ব্যাংকের হিসাবের সাথে মেলে। রিসিটের ডিসকাউন্ট টাকা নয়, আলাদা কলামে। বাতিল রিসিট (বাউন্স চেক সহ), draft আর বাতিল বিল নেই। তারিখ, সেলসম্যান, কাস্টমার আর পেমেন্ট ফিল্টার কাজ করে; প্রোডাক্ট, ব্র্যান্ড, ক্যাটাগরি, বিলের ধরন আর অবস্থা ফিল্টার এখানে খাটে না। কর্মীর সারিতে ক্লিক করলে তার প্রতিটা কালেকশন আসে; সেখানে বিলের সারিতে ক্লিক করলে বিল খোলে।",
                  "How much money each employee collected — cash / bank-card / cheque apart. Money taken with the bill (on the bill date, under the bill's salesman; receipts and return credit taken out) + money taken by receipt (on the receipt date, under the employee picked on the receipt, else who made it) − refunds paid on returns = net collection, which agrees with the Cash and Bank accounts in the Global Ledger. A receipt's settlement discount is not money and has its own column. Cancelled receipts (bounced cheques too), drafts and cancelled bills are left out. The date, salesman, customer and payment filters apply; the product, brand, category, product group, bill type and status filters do not apply here. Click an employee to list each collection; there, click a line to open its bill."
                )}
              </div>
            )}
            {view === "employeeProduct" && (
              <div className="si-note">
                {L(
                  `প্রতি সারি একজন সেলসম্যান (বিলে বাছা সেলসম্যান, না থাকলে যিনি বিল বানিয়েছেন), প্রতি কলাম একটা প্রোডাক্ট। ঘরে সেই সেলসম্যানের বিলে সেই প্রোডাক্ট কত বিক্রি — পরিমাণ বেস ইউনিটে, টাকা নিট (VAT ছাড়া, বিলের ডিসকাউন্ট লাইনে ভাগ করে), তাই সারির যোগফল 'কর্মী অনুযায়ী বিল'-এর নিটের সাথে মেলে। রিটার্ন ঘরে ধরা নেই। উপরের সব ফিল্টার কাজ করে। স্ক্রিন আর প্রিন্টে সবচেয়ে বেশি বিক্রির ${MATRIX_COLS}টা প্রোডাক্ট আলাদা কলামে, বাকিগুলো 'অন্যান্য' কলামে; Excel-এ সব প্রোডাক্ট। সারিতে ক্লিক করলে সেই সেলসম্যানের প্রোডাক্ট তালিকা খোলে।`,
                  `One row per salesman (the salesman picked on the bill, else who made the bill), one column per product. Each cell is how much of that product the salesman's bills sold — quantity in base units, amount net (without VAT, bill discount shared over the lines), so a row adds up to the net in 'Employee bills'. Returns are not in the cells. All filters above apply. The screen and the print show the ${MATRIX_COLS} best-selling products as their own columns and the rest in 'Other products'; Excel has every product. Click a row to see that salesman's products.`
                )}
              </div>
            )}
            {view === "customerProduct" && (
              <div className="si-note">
                {L(
                  `প্রতি সারি একজন কাস্টমার, প্রতি কলাম একটা প্রোডাক্ট। ঘরে সেই কাস্টমার সেই প্রোডাক্ট কত কিনেছে — পরিমাণ বেস ইউনিটে, টাকা নিট (VAT ছাড়া, বিলের ডিসকাউন্ট লাইনে ভাগ করে), তাই যোগফল 'কাস্টমার' আর 'প্রোডাক্ট' ভিউয়ের সাথে মেলে। উপরের সব ফিল্টার কাজ করে। রিটার্ন ঘরে ধরা নেই। স্ক্রিন আর প্রিন্টে সবচেয়ে বেশি বিক্রির ${MATRIX_COLS}টা প্রোডাক্ট আলাদা কলামে, বাকিগুলো 'অন্যান্য' কলামে যোগ; Excel-এ সব প্রোডাক্টের পরিমাণ আর টাকা আলাদা কলামে আসে।`,
                  `One row per customer, one column per product. Each cell is what that customer bought of that product — quantity in base units, amount net (without VAT, bill discount shared over the lines), so the totals match the Customers and Products views. All filters above apply. Returns are not in the cells. The screen and the print show the ${MATRIX_COLS} best-selling products as their own columns and add the rest into 'Other products'; Excel has every product with its quantity and amount in separate columns.`
                )}
              </div>
            )}
            {view === "customerHistory" && (
              <div className="si-note">
                {L(
                  "কাস্টমারের সব confirmed / আংশিক / পরিশোধিত বিলের প্রতিটা লাইন (draft, বাতিল, কোটেশন, ডেলিভারি নোট বাদ)। রেট = বিলে লেখা দাম (লাইনের ইউনিটে)। নিট = লাইনের ডিসকাউন্টের পরে, VAT ছাড়া। দাম প্রতি বেস ইউনিট = নিট ÷ বেস ইউনিটে পরিমাণ, তাই বক্স আর পিস মেলানো যায়। শেষ দাম = সবচেয়ে নতুন বিলের দাম; গড় দাম = মোট নিট ÷ মোট পরিমাণ। উপরের প্রোডাক্ট ঘরে লিখে একটা প্রোডাক্ট বাছা যায়; তারিখ উপরের মতোই। সারিতে ক্লিক করলে বিল খুলবে। বিল ফর্মে প্রোডাক্ট বাছাই করে F8 চাপলেও এই কাস্টমারের আগের দাম দেখা যায়।",
                  "Every line of the customer's confirmed / partial / paid bills (no drafts, cancelled bills, quotations or delivery notes). Rate = the price on the bill (in the line's unit). Net = after the line discount, without VAT. Price per base unit = net ÷ quantity in base units, so boxes and pieces compare. Last price = the newest bill's price; average price = total net ÷ total quantity. Type in the product box above to pick one product; the dates above apply. Click a row to open the bill. On the bill form, pick a product and press F8 to see what this customer paid before."
                )}
              </div>
            )}
            {isMarginView(view) && (
              <div className="si-note">
                {L(
                  `খরচ = বিল সেভ করার দিনের গড় খরচ (বেস ইউনিটে) × পরিমাণ। এই সুবিধা আসার আগের বিলে খরচ সেভ নেই — সেগুলো প্রোডাক্টের আজকের খরচে ধরা, 'আনুমানিক' লেখা (${a.kpi.estimatedLines}টি লাইন)।${a.kpi.unknownLines ? ` ${a.kpi.unknownLines}টি লাইনের খরচ জানা নেই — সেগুলোর খরচ ০ ধরা, মার্জিন বেশি দেখাবে।` : ""} সার্ভিস লাইনের খরচ নেই। লাল সারি = খরচের চেয়ে কমে বিক্রি। প্রোডাক্টের নিট = বিলের নিট লাইনগুলোর অনুপাতে ভাগ (ডিসকাউন্ট সহ); ব্র্যান্ড / ক্যাটাগরি ফিল্টার উপরে। বিক্রির টাকা লাভ-ক্ষতি পেজের নিট বিক্রির সাথে মেলে; লাভ-ক্ষতি পেজ খরচ ধরে পুরো সময়ের গড় (বা FIFO) দামে, তাই সেখানকার গ্রস প্রফিট এখানকার মার্জিন থেকে কিছুটা আলাদা হতে পারে। বিল অনুযায়ী ভিউতে বিলে ক্লিক করলে বিল খুলবে।`,
                  `Cost = the average cost per base unit saved on the bill when it was saved, times the quantity. Bills saved before this feature have no saved cost — they are valued at the product's cost today and marked 'Estimated' (${a.kpi.estimatedLines} lines).${a.kpi.unknownLines ? ` ${a.kpi.unknownLines} lines have no known cost — counted at 0, so their margin shows too high.` : ""} Service lines have no cost. Red rows were sold below cost. A product's net is the bill's net shared over its lines (discount included); brand / category filters are above. Sales amounts match net sales on the P&L page; the P&L values cost at the period's average (or FIFO) cost, so its gross profit can differ a little from this margin. In the bill view, click a bill to open it.`
                )}
              </div>
            )}
            <div className="si-note">
              {L(
                "শুধু confirmed / আংশিক / পরিশোধিত সেলস বিল ধরা হয়েছে — draft, বাতিল, কোটেশন, ডেলিভারি নোট আর পার্টির ওপেনিং ব্যালেন্স বিল নয়, লাভ-ক্ষতি পেজের মতোই। নিট বিক্রি = মোট বিক্রি − সেলস রিটার্ন − (বিক্রির VAT − রিটার্নের VAT), তাই একই সময় ও ফিল্টার ছাড়া লাভ-ক্ষতি পেজের 'নিট বিক্রি'-র সাথে মিলবে। প্রোডাক্টের টাকা = বিলের নিট (VAT ছাড়া) লাইনগুলোর অনুপাতে ভাগ, তাই বিলের ডিসকাউন্ট / রাউন্ড অফ সহ প্রোডাক্টের যোগফল বিলের যোগফলের সমান। পরিমাণ বেস ইউনিটে। প্রোডাক্ট / ব্র্যান্ড / ক্যাটাগরি ফিল্টার দিলে শুধু মেলা লাইনের অংশ ধরা হয়, তখন ডিসকাউন্ট ও বাকি দেখানো হয় না। 'বাকি' হলো আজকের অবস্থা।",
                "Only confirmed / partial / paid sales bills are counted — not drafts, cancelled bills, quotations, delivery notes or party opening-balance bills, as on the P&L page. Net sales = gross sales − sales returns − (VAT on sales − VAT on returns), so with the same dates and no filters it matches 'Net sales' on the P&L page. Product amounts = the bill's net (without VAT) shared over its lines, so with bill discount / round off the products still add up to the bills. Quantities are in base units. With a product / brand / category / group filter only the matching lines' share counts, and discount and dues are not shown. 'Due' is as of today."
              )}
            </div>
          </>
        )}
      </div>
      <div className="si-statusbar">
        {a && <span>{L("কাস্টমার", "Customers")} <b>{a.byCustomer.length}</b></span>}
        {a && <span>{L("প্রোডাক্ট", "Products")} <b>{a.byProduct.length}</b></span>}
        {a && <span>{L("পরিমাণ", "Qty")} <b>{qf(a.kpi.qty)}</b></span>}
        <span>{L("উইন্ডোতে ফিরলে নিজে থেকে রিফ্রেশ হয়", "Refreshes automatically when you come back to the window")}</span>
      </div>
    </div>
  );
}
