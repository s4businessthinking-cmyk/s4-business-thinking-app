// Purchase Analytics: one screen over the live purchase bills and returns for a period, with filters and export,
// broken down by period, supplier, product, brand / category / product group, payment method and user. Mirror of Sales Analytics.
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
import { buildPurchaseAnalytics } from "./purchaseAnalytics.js";
import DateField from "../components/DateField.jsx";
import { payMethodLabel } from "./payLabels.js";
import { PI_PAY_METHODS } from "../purchase/purchaseShared.js";
import { vendorOptions, vendorProductHistory } from "./vendorHistory.js";
import { purchaseRateAnalysis } from "./purchaseRates.js";
import { buildPurchaseReturnReport, NO_REASON_KEY, VALUE_NOTE_KEY } from "./returnReport.js";
import { cancelledBills } from "./cancelledBills.js";

const money = (v) => r2(v).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const cost4 = (v) => (Number(v) || 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 4 });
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
  { id: "vendor", bn: "সাপ্লায়ার", en: "Suppliers" },
  { id: "product", bn: "প্রোডাক্ট", en: "Products" },
  { id: "group", bn: "ব্র্যান্ড / ক্যাটাগরি / গ্রুপ", en: "Brand / category / group" },
  { id: "location", bn: "লোকেশন অনুযায়ী", en: "Location wise" },
  { id: "top", bn: "সেরা প্রোডাক্ট", en: "Top items" },
  { id: "area", bn: "এলাকা অনুযায়ী", en: "Area performance" },
  { id: "payment", bn: "পেমেন্ট / ইউজার", en: "Payment / user" },
  { id: "invoices", bn: "বিল তালিকা", en: "Bills" },
  { id: "register", bn: "বিল অনুযায়ী প্রোডাক্ট", en: "Bill wise products" },
  { id: "adjustments", bn: "ডিসকাউন্ট / অ্যাডজাস্টমেন্ট", en: "Discount / adjustment" },
  { id: "free", bn: "ফ্রি আইটেম", en: "Free items" },
  { id: "vendorHistory", bn: "সাপ্লায়ারের প্রোডাক্ট হিস্ট্রি", en: "Supplier history", cost: true },
  { id: "rateAnalysis", bn: "ক্রয় রেট বিশ্লেষণ", en: "Rate analysis", cost: true },
  { id: "returns", bn: "পারচেজ রিটার্ন", en: "Purchase returns" },
  { id: "cancelled", bn: "বাতিল বিল", en: "Cancelled bills" },
];
const fmtWhen = (iso) => { const d = new Date(iso || ""); return iso && !Number.isNaN(d.getTime()) ? `${fmtDay(localDay(d))} ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}` : ""; };
// purchase return report groupings (returnReport.js)
const RETURN_GROUPS = [["list", "রিটার্ন ধরে", "By return"], ["product", "প্রোডাক্ট ধরে", "By product"], ["vendor", "সাপ্লায়ার ধরে", "By supplier"], ["reason", "কারণ ধরে", "By reason"]];
// rate analysis: months shown as columns on the screen and the print (the newest); the export has every month
const RATE_MONTHS = 6;
const RATE_PRINT_MONTHS = 3;
// calendar weekday heads, Monday first (calendar.js WEEK_START); WEEKDAY_OF maps Date.getDay() to them
const WEEKDAYS = [["সোম", "Mon"], ["মঙ্গল", "Tue"], ["বুধ", "Wed"], ["বৃহঃ", "Thu"], ["শুক্র", "Fri"], ["শনি", "Sat"], ["রবি", "Sun"]];
const WEEKDAY_OF = [6, 0, 1, 2, 3, 4, 5];
const STATUS_LABEL = { paid: ["পরিশোধিত", "Paid"], partial: ["আংশিক", "Partial"], unpaid: ["বাকি", "Unpaid"] };
// Summary tiles are wide enough for an amount on one line; a long label wraps, the figure never breaks.
const PA_CSS = `
.pa-kpis { grid-template-columns: repeat(auto-fit, minmax(170px, 1fr)); }
.pa-kpis .si-kpi b { flex: 0 0 auto; white-space: nowrap; overflow: visible; text-overflow: clip; font-variant-numeric: tabular-nums; }
.pa-kpis .si-kpi span { white-space: normal; line-height: 1.25; }
.pa-table { width: 100%; border-collapse: collapse; font-size: 11.5px; }
.pa-table th { text-align: left; background: #e8eef7; padding: 3px 5px; border-bottom: 1px solid #8797a9; white-space: nowrap; position: sticky; top: 0; z-index: 1; }
.pa-table td { padding: 3px 5px; border-bottom: 1px solid #e2e8f0; }
.pa-table .num { text-align: right; white-space: nowrap; font-variant-numeric: tabular-nums; }
.pa-table tfoot td { font-weight: 700; border-top: 1px solid #7d94b7; background: #f8fafc; }
.pa-table tr.is-link { cursor: pointer; }
.pa-table tr.is-link:hover td { background: #eef4ff; }
.pa-bar { display: inline-block; height: 6px; background: #e8b493; border-radius: 2px; vertical-align: middle; }
`;

export default function PurchaseAnalyticsReport({ lang = "en", shopId, products = [], shopName = "", cur = "AED", toast, canPrint = false, canSeeCost = false, onOpenInvoice, stockLocations, vendors = [] , shop = null }) {
  const bn = lang === "bn";
  const L = (b, e) => (bn ? b : e);
  // the shop's default report period (Settings -> Report settings); month to date unless the owner chose another
  const [from, setFrom] = useState(() => defaultReportRange(shop).from);
  const [to, setTo] = useState(() => defaultReportRange(shop).to);
  const [view, setView] = useState("period");
  const [vendor, setVendor] = useState("");
  const [item, setItem] = useState("");
  const [brand, setBrand] = useState("");
  const [category, setCategory] = useState("");
  const [productGroup, setProductGroup] = useState("");
  const [method, setMethod] = useState("");
  const [user, setUser] = useState("");
  const [status, setStatus] = useState("");
  const [histVendor, setHistVendor] = useState("");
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
  const [rows, setRows] = useState(null);
  const [error, setError] = useState("");
  const [tick, setTick] = useState(0);
  const mobile = usePmMobile();
  const rootRef = useRef(null);
  const fitH = usePmFitHeight(rootRef, mobile, view);

  useEffect(() => {
    let cancelled = false;
    setError("");
    loadInvoiceRows()
      .then((r) => { if (!cancelled) setRows(r); })
      .catch((err) => { console.warn("[S4 Purchase Analytics] load failed", err); if (!cancelled) setError(String(err?.message || err)); });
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
  const filters = { shopId, from, to, today, vendor, item, brand, category, productGroup, method, user, status, location, area };
  const a = useMemo(() => (rows && !badRange ? buildPurchaseAnalytics({ purchaseInvoices: rows.purchaseInvoices, purchaseReturns: rows.extras?.purchaseReturns || [], products, vendors }, filters) : null),
    [rows, products, vendors, badRange, shopId, from, to, today, vendor, item, brand, category, productGroup, method, user, status, location, area]); // eslint-disable-line react-hooks/exhaustive-deps
  // discount / adjustment / round off per bill, per user and per reason (billAdjustments.js)
  const adjr = useMemo(() => (a && view === "adjustments" ? adjustmentReport(a.invoices, { kind: "purchase" }) : null), [a, view]);
  const adjList = () => (!adjr ? [] : adjGroup === "person" ? adjr.byPerson : adjGroup === "reason" ? adjr.byReason : adjr.rows);
  // free item lines of the period (freeItems.js): by line, product, supplier and user
  const fr = useMemo(() => (a && view === "free" ? freeItemsReport(a, { kind: "purchase", products }) : null), [a, view, products]);
  const freeList = () => (!fr ? [] : freeGroup === "product" ? fr.byProduct : freeGroup === "party" ? fr.byParty : freeGroup === "person" ? fr.byPerson : fr.rows);
  // Calendar: the months the dates cover; the picked one, else the month of the end date
  const calMonths = useMemo(() => (a ? calendarMonths(from, to, a.byDay, today) : []), [a, from, to, today]);
  const curMonth = calMonths.includes(calMonth) ? calMonth : calMonths[calMonths.length - 1] || today.slice(0, 7);
  const cal = useMemo(() => (a && view === "calendar" ? monthGrid(curMonth, a.byDay, { from, to, today }) : null), [a, view, curMonth, from, to, today]);
  const dayBills = cal && calDay.startsWith(curMonth) ? a.invoices.filter((r) => r.date === calDay) : [];
  // a picked day brings its bill list into sight (it sits under the grid)
  useEffect(() => { if (calDay && view === "calendar") dayListRef.current?.scrollIntoView({ block: "nearest", behavior: "smooth" }); }, [calDay, view]);
  // Supplier history: the supplier picked here (or none, to see one product across suppliers), the product text filter
  // and the dates; landing cost is a cost figure, so only users who may see cost get this view
  const views = VIEWS.filter((v) => !v.cost || canSeeCost);
  const vendOpts = useMemo(() => (rows ? vendorOptions(rows.purchaseInvoices, shopId) : []), [rows, shopId]);
  const histVend = vendOpts.find((o) => o.key === histVendor) || null;
  const hist = useMemo(() => (rows && canSeeCost && view === "vendorHistory" && !badRange && (histVend || item.trim())
    ? vendorProductHistory({ purchaseInvoices: rows.purchaseInvoices, products }, { shopId, vendorKey: histVend?.key || "", product: item, from, to })
    : null), [rows, products, canSeeCost, view, badRange, histVend, item, shopId, from, to]);
  // Rate analysis: product text, brand, category, product group and dates of the screen; cost users only
  const rates = useMemo(() => (rows && canSeeCost && view === "rateAnalysis" && !badRange
    ? purchaseRateAnalysis({ purchaseInvoices: rows.purchaseInvoices, products }, { shopId, product: item, brand, category, productGroup, from, to })
    : null), [rows, products, canSeeCost, view, badRange, shopId, item, brand, category, productGroup, from, to]);
  // purchase returns of the period by return, product, supplier and reason; the same filters as the bills
  const rr = useMemo(() => (rows && !badRange && view === "returns" ? buildPurchaseReturnReport({ purchaseInvoices: rows.purchaseInvoices, purchaseReturns: rows.extras?.purchaseReturns || [], products, vendors }, filters) : null),
    [rows, products, vendors, badRange, view, shopId, from, to, vendor, item, brand, category, productGroup, method, user, status, location, area]); // eslint-disable-line react-hooks/exhaustive-deps
  const retList = () => (!rr ? [] : retGroup === "product" ? rr.byProduct : retGroup === "vendor" ? rr.byParty : retGroup === "reason" ? rr.byReason : rr.returns);
  // cancelled bills with who cancelled them and when (cancelledBills.js); the audit log is read only for this view
  const [audit, setAudit] = useState(null);
  useEffect(() => {
    if (view !== "cancelled") return undefined;
    let cancelled = false;
    offlineList("auditLogs").then((r) => { if (!cancelled) setAudit(rowsOf(r)); }).catch((err) => { console.warn("[S4 Cancelled bills] audit log load failed", err); if (!cancelled) setAudit([]); });
    return () => { cancelled = true; };
  }, [view, tick]);
  const cb = useMemo(() => (rows && audit && !badRange && view === "cancelled" ? cancelledBills(rows.purchaseInvoices, audit, { kind: "purchase", shopId, from, to, party: vendor, by: cancelBy }) : null),
    [rows, audit, badRange, view, shopId, from, to, vendor, cancelBy]);
  const cancelList = () => (!cb ? [] : cancelGroup === "user" ? cb.byUser : cb.rows);
  const anyFilter = !!(vendor || item || brand || category || productGroup || method || user || status || location || area);
  const clearFilters = () => { setVendor(""); setItem(""); setBrand(""); setCategory(""); setProductGroup(""); setLocation(""); setArea(""); setMethod(""); setUser(""); setStatus(""); };

  const pick = (map, k) => { const x = map[k]; return x ? L(x[0], x[1]) : k || "-"; };
  const methodName = (k) => payMethodLabel(k, { table: PI_PAY_METHODS, bn });
  const statusName = (k) => pick(STATUS_LABEL, k);
  const period = `${from ? fmtDay(from) : L("শুরু", "Start")} — ${to ? fmtDay(to) : L("আজ", "Today")}`;
  const filterLine = [vendor && `${L("সাপ্লায়ার", "Supplier")}: ${vendor}`, item && `${L("প্রোডাক্ট", "Product")}: ${item}`, brand && `${L("ব্র্যান্ড", "Brand")}: ${brand}`,
    category && `${L("ক্যাটাগরি", "Category")}: ${category}`, productGroup && `${L("প্রোডাক্ট গ্রুপ", "Product group")}: ${productGroup}`, location && `${L("লোকেশন", "Location")}: ${locName(location)}`, area && `${L("এলাকা", "Area")}: ${areaLabel(area, (a?.options.areas || []).find((x) => x.key === area)?.name)}`, method && methodName(method), user && `${L("ইউজার", "User")}: ${user}`, status && statusName(status)].filter(Boolean).join(" · ");
  const pct = (v, total) => (total > 0 ? `${((v / total) * 100).toFixed(1)}%` : "");

  // rows of the open view in the order shown
  const viewList = () => (view === "abstract" || view === "graph" || view === "calendar" ? [] : view === "adjustments" ? adjList() : view === "free" ? freeList() : view === "top" ? topItems(a.byProduct, { by: topBy, n: topN }).rows : view === "area" ? a.byArea : view === "location" ? (locGroup === "product" ? a.byLocationProduct : a.byLocation) : view === "register" ? a.lines : view === "cancelled" ? cancelList() : view === "returns" ? retList() : view === "rateAnalysis" ? rates?.rows || [] : view === "vendorHistory" ? hist?.rows || [] : view === "period" ? a.byPeriod : view === "vendor" ? a.byVendor : view === "product" ? a.byProduct : view === "invoices" ? a.invoices : []);

  // The table of the open view, shared by screen, print and CSV: { title, cols, num, rows, foot, extra? }
  // extra: a second table (supplier history: last and average landing cost)
  // full: the export - every month of the rate analysis as a column, not only the newest
  // compact: the print - each rate with its supplier / bill / date in one cell and fewer months, to fit the page
  const table = ({ full = false, compact = false } = {}) => {
    const k = a.kpi;
    const amountCol = `${L("টাকা (VAT সহ)", "Amount (incl. VAT)")} (${cur})`, netCol = `${L("নিট (VAT ছাড়া)", "Net (excl. VAT)")} (${cur})`;
    if (view === "register") {
      const ls = a.lines;
      const bills = new Set(ls.map((l) => l.invoiceId)).size;
      const sum = (key) => ls.reduce((t, l) => t + (Number(l[key]) || 0), 0);
      return { title: L("বিল অনুযায়ী প্রোডাক্ট (আইটেম রেজিস্টার)", "BILL WISE PRODUCT ANALYSIS (ITEM REGISTER)"),
        cols: [L("তারিখ", "Date"), L("বিল নং", "Bill No"), L("সাপ্লায়ারের বিল নং", "Supplier bill no"), L("সাপ্লায়ার", "Supplier"), L("কোড", "Code"), L("প্রোডাক্ট", "Product"), L("ব্র্যান্ড", "Brand"),
          L("পরিমাণ", "Qty"), L("ইউনিট", "Unit"), L("বেস পরিমাণ", "Base qty"), ...(canSeeCost ? [L("রেট", "Rate")] : []), L("ডিসকাউন্ট", "Discount"), netCol, "VAT", `${L("মোট", "Total")} (${cur})`], num: (canSeeCost ? [7, 9, 10, 11, 12, 13, 14] : [7, 9, 10, 11, 12, 13]),
        rows: ls.map((l) => [fmtDay(l.date), l.no, l.supplierNo, l.party, l.code, l.name, l.brand, qf(l.qty), l.unit, qf(l.baseQty), ...(canSeeCost ? [money(l.rate)] : []), l.discount ? money(l.discount) : "",
          money(l.net), money(l.vat), money(l.total)]),
        foot: [L("মোট", "Total"), L(`${bills}টি বিল`, `${bills} bill${bills === 1 ? "" : "s"}`), "", "", "", L(`${ls.length}টি লাইন`, `${ls.length} line${ls.length === 1 ? "" : "s"}`), "", "", "", qf(sum("baseQty")), ...(canSeeCost ? [""] : []), "",
          money(sum("net")), money(sum("vat")), money(sum("total"))] };
    }
    if (view === "location") {
      const sum = (list, key) => list.reduce((t, r) => t + (Number(r[key]) || 0), 0);
      if (locGroup === "product") {
        const list = a.byLocationProduct;
        const locNet = new Map(a.byLocation.map((r) => [r.key, r.net]));
        return { title: L("লোকেশন × প্রোডাক্ট অনুযায়ী ক্রয়", "PURCHASES BY LOCATION AND PRODUCT"),
          cols: [L("লোকেশন", "Location"), L("কোড", "Code"), L("প্রোডাক্ট", "Product"), L("ব্র্যান্ড", "Brand"), L("পরিমাণ", "Qty"), L("বিল", "Bills"), netCol, L("লোকেশনে ভাগ", "Share of location")],
          num: [4, 5, 6, 7],
          rows: list.map((r) => [locName(r.locationId), r.code, r.name, r.brand, qf(r.qty), String(r.bills), money(r.net), pct(r.net, locNet.get(r.locationId) || 0)]),
          foot: [L("মোট", "Total"), "", L(`${list.length}টি সারি`, `${list.length} row${list.length === 1 ? "" : "s"}`), "", qf(sum(list, "qty")), "", money(sum(list, "net")), ""] };
      }
      const list = a.byLocation;
      const tAfter = sum(list, "netPurchases");
      return { title: L("লোকেশন (গুদাম) অনুযায়ী ক্রয়", "PURCHASES BY LOCATION (GODOWN)"),
        cols: [L("লোকেশন", "Location"), L("বিল", "Bills"), L("পরিমাণ", "Qty"), netCol, `${L("রিটার্ন (VAT সহ)", "Returns (incl. VAT)")} (${cur})`, `${L("নিট ক্রয় (রিটার্নের পরে)", "Net purchases (after returns)")} (${cur})`, L("ভাগ", "Share")],
        num: [1, 2, 3, 4, 5, 6],
        rows: list.map((r) => [locName(r.key, r.savedName), String(r.count), qf(r.qty), money(r.net), r.returns ? money(r.returns) : "", money(r.netPurchases), pct(r.netPurchases, tAfter)]),
        foot: [L("মোট", "Total"), String(sum(list, "count")), qf(sum(list, "qty")), money(sum(list, "net")), sum(list, "returns") ? money(sum(list, "returns")) : "", money(tAfter), ""] };
    }
    if (view === "top") {
      const t = topItems(a.byProduct, { by: topBy, n: topN });
      const tt = t.totals, o = t.others;
      const byQty = topBy === "qty";
      return { title: byQty ? L(`পরিমাণে সেরা ${topN} প্রোডাক্ট (ক্রয়)`, `TOP ${topN} ITEMS BY QUANTITY (PURCHASES)`) : L(`মূল্যে সেরা ${topN} প্রোডাক্ট (ক্রয়)`, `TOP ${topN} ITEMS BY VALUE (PURCHASES)`),
        cols: [L("ক্রম", "Rank"), L("কোড", "Code"), L("প্রোডাক্ট", "Product"), L("ব্র্যান্ড", "Brand"), L("পরিমাণ", "Qty"), L("বিল", "Bills"), netCol, L("ভাগ", "Share"), L("ক্রমযোগ ভাগ", "Running share")],
        num: [4, 5, 6, 7, 8],
        rows: [
          ...t.rows.map((r) => [String(r.rank), r.code, r.name, r.brand, qf(r.qty), String(r.bills), money(r.net), r.share == null ? "" : `${r.share.toFixed(1)}%`, r.cumShare == null ? "" : `${r.cumShare.toFixed(1)}%`]),
          ...(o ? [["", "", L(`অন্যান্য (${o.count}টি প্রোডাক্ট)`, `Others (${o.count} item${o.count === 1 ? "" : "s"})`), "", qf(o.qty), "", money(o.net), pct(byQty ? o.qty : o.net, byQty ? tt.qty : tt.net), ""]] : []),
        ],
        foot: [L("মোট", "Total"), "", L(`${tt.count}টি প্রোডাক্ট`, `${tt.count} item${tt.count === 1 ? "" : "s"}`), "", qf(tt.qty), "", money(tt.net), tt.count ? "100%" : "", ""] };
    }
    if (view === "area") {
      const list = a.byArea;
      const sum = (key) => list.reduce((t, r) => t + (Number(r[key]) || 0), 0);
      const tAfter = sum("netPurchases");
      return { title: L("এলাকা অনুযায়ী ক্রয়", "PURCHASES BY AREA"),
        cols: [L("এলাকা", "Area"), L("সাপ্লায়ার", "Suppliers"), L("বিল", "Bills"), L("পরিমাণ", "Qty"), netCol, `${L("রিটার্ন (VAT সহ)", "Returns (incl. VAT)")} (${cur})`, `${L("নিট ক্রয় (রিটার্নের পরে)", "Net purchases (after returns)")} (${cur})`, L("ভাগ", "Share")],
        num: [1, 2, 3, 4, 5, 6, 7],
        rows: list.map((r) => [areaLabel(r.key, r.name), String(r.suppliers), String(r.count), qf(r.qty), money(r.net), r.returns ? money(r.returns) : "", money(r.netPurchases), pct(r.netPurchases, tAfter)]),
        foot: [L("মোট", "Total"), "", String(sum("count")), qf(sum("qty")), money(sum("net")), sum("returns") ? money(sum("returns")) : "", money(tAfter), ""] };
    }
    if (view === "abstract") {
      const ab = buildAbstract(a, { kind: "purchase", top: 5, canSeeCost });
      const totName = {
        bills: L("বিল", "Bills"), gross: L("মোট (VAT সহ)", "Gross (incl. VAT)"), vat: "VAT", net: L("নিট (VAT ছাড়া)", "Net (excl. VAT)"),
        discount: L("ডিসকাউন্ট", "Discount"), returnsCount: L("রিটার্ন (সংখ্যা)", "Returns (count)"), returns: L("রিটার্ন (VAT সহ)", "Returns (incl. VAT)"),
        netSales: L("নিট বিক্রি (রিটার্নের পরে)", "Net sales (after returns)"), netPurchases: L("নিট ক্রয় (রিটার্নের পরে)", "Net purchases (after returns)"),
        avgBill: L("গড় বিল", "Average bill"), qty: L("পরিমাণ (বেস ইউনিট)", "Qty (base units)"), paid: L("পরিশোধ", "Paid"),
        balance: L("এখনো দেয়", "Still payable"), cost: L("বিক্রির খরচ (রিটার্নের পরে)", "Cost of sales (after returns)"),
        margin: L("মার্জিন", "Margin"), marginPct: L("মার্জিন %", "Margin %"),
      };
      const secName = {
        method: L("পেমেন্ট পদ্ধতি", "Payment method"), period: L("সময়", "Period"), product: L("সেরা প্রোডাক্ট", "Top products"),
        party: L("সেরা সাপ্লায়ার", "Top suppliers"), user: L("ইউজার", "Users"),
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
      return { title: L("পারচেজ অ্যাবস্ট্র্যাক্ট", "PURCHASE ABSTRACT"), cols: [L("অংশ", "Section"), L("বিবরণ", "Item"), L("বিল", "Bills"), L("পরিমাণ", "Qty"), netCol, L("ভাগ", "Share")],
        num: [2, 3, 4, 5], rows: rowsOut, foot: null };
    }
    if (view === "graph") {
      const c = chartSeries(a, { kind: "purchase", top: 10, from, to: to || today });
      const sec = (label, list, item, detail) => list.map((r, i) => [i === 0 ? label : "", item(r), money(r.value), detail(r), r.share == null ? "" : `${r.share.toFixed(1)}%`]);
      const blank = ["", "", "", "", ""];
      return { title: L("পারচেজ গ্রাফ", "PURCHASE GRAPH"), cols: [L("চার্ট", "Chart"), L("বিবরণ", "Item"), `${L("নিট", "Net")} (${cur})`, L("বিল / পরিমাণ", "Bills / qty"), L("ভাগ", "Share")], num: [2, 3, 4],
        rows: [
          ...sec(L("সময় অনুযায়ী নিট ক্রয় (রিটার্নের পরে)", "Net purchases by period (after returns)"), c.trend.filter((r) => r.value || r.count), (r) => periodLabel(r.key), (r) => String(r.count)),
          blank, ...sec(L("সেরা ১০ প্রোডাক্ট (নিট)", "Top 10 products (net)"), c.products, (r) => r.label, (r) => qf(r.qty)),
          blank, ...sec(L("সেরা ১০ সাপ্লায়ার (নিট)", "Top 10 suppliers (net)"), c.parties, (r) => r.label, (r) => String(r.count)),
        ], foot: null };
    }
    if (view === "free") {
      const tt = fr?.totals || { lines: 0, bills: 0, qty: 0, value: 0 };
      const groupCols = (first) => [first, L("লাইন", "Lines"), L("বিল", "Bills"), L("পরিমাণ (বেস ইউনিট)", "Qty (base units)"), ...(canSeeCost ? [`${L("আজকের খরচে মূল্য", "Value at today's cost")} (${cur})`] : [])];
      const groupRow = (name, g) => [name, String(g.lines), String(g.bills), qf(g.qty), ...(canSeeCost ? [money(g.value)] : [])];
      const groupFoot = [L("মোট", "Total"), String(tt.lines), String(tt.bills), qf(tt.qty), ...(canSeeCost ? [money(tt.value)] : [])];
      if (freeGroup === "product") {
        return { title: L(`${"পারচেজ"} ফ্রি আইটেম — প্রোডাক্ট অনুযায়ী`, `${"PURCHASE"} FREE ITEMS BY PRODUCT`),
          cols: [L("কোড", "Code"), ...groupCols(L("প্রোডাক্ট", "Product"))], num: [2, 3, 4, ...(canSeeCost ? [5] : [])],
          rows: freeList().map((g) => [g.code || "", ...groupRow(g.name || "-", g)]), foot: ["", ...groupFoot] };
      }
      if (freeGroup === "party" || freeGroup === "person") {
        const party = freeGroup === "party";
        return { title: party ? L(`${"পারচেজ"} ফ্রি আইটেম — সাপ্লায়ার অনুযায়ী`, `${"PURCHASE"} FREE ITEMS BY SUPPLIER`) : L(`${"পারচেজ"} ফ্রি আইটেম — ইউজার অনুযায়ী`, `${"PURCHASE"} FREE ITEMS BY USER`),
          cols: groupCols(party ? L("সাপ্লায়ার", "Supplier") : L("এন্ট্রি করেছেন", "Entered by")), num: [1, 2, 3, ...(canSeeCost ? [4] : [])],
          rows: freeList().map((g) => groupRow(g.key === "-" ? (party ? "-" : L("(নাম নেই)", "(no name)")) : g.name, g)), foot: groupFoot };
      }
      return { title: L(`${"পারচেজ"} [শুধু ফ্রি আইটেম]`, `${"PURCHASE"} [FREE ITEMS ONLY]`),
        cols: [L("তারিখ", "Date"), L("বিল নং", "Bill No"), L("সাপ্লায়ারের বিল নং", "Supplier bill no"), L("সাপ্লায়ার", "Supplier"), L("এন্ট্রি করেছেন", "Entered by"), L("কোড", "Code"), L("প্রোডাক্ট", "Product"), L("পরিমাণ", "Qty"), L("ইউনিট", "Unit"), L("বেস পরিমাণ", "Base qty"), ...(canSeeCost ? [`${L("আজকের খরচে মূল্য", "Value at today's cost")} (${cur})`] : [])], num: [7, 9, ...(canSeeCost ? [10] : [])],
        rows: freeList().map((r) => [fmtDay(r.date), r.no, r.supplierNo || "-", r.party || "-", r.by || "-", r.code, r.name, qf(r.qty), r.unit, qf(r.baseQty), ...(canSeeCost ? [money(r.value)] : [])]),
        foot: [L("মোট", "Total"), L(`${tt.bills}টি বিল`, `${tt.bills} bill${tt.bills === 1 ? "" : "s"}`), "", "", "", "", L(`${tt.lines}টি লাইন`, `${tt.lines} line${tt.lines === 1 ? "" : "s"}`), "", "", qf(tt.qty), ...(canSeeCost ? [money(tt.value)] : [])] };
    }
    if (view === "adjustments") {
      const tt = adjr?.totals || adjustmentReport([]).totals;
      // a discount is shown as the amount given; an adjustment / round off with its sign (+ added to the bill, - taken off)
      const dz = (v) => (v ? money(v) : "");
      const sz = (v) => (v ? `${v > 0 ? "+" : ""}${money(v)}` : "");
      const reasonOf = (x) => x || L("(কারণ লেখা নেই)", "(no reason given)");
      if (adjGroup === "person") {
        const line = (r, name) => [name, String(r.bills), String(r.adjusted), money(r.subtotal), dz(r.lineDisc), pct(r.lineDisc, r.subtotal), dz(r.adjPlus), dz(r.adjMinus)];
        return { title: L(`${"পারচেজ"} ডিসকাউন্ট / অ্যাডজাস্টমেন্ট — ${"ইউজার"} অনুযায়ী`, `${"PURCHASE"} DISCOUNT / ADJUSTMENT BY ${"USER"}`),
          cols: [L("এন্ট্রি করেছেন", "Entered by"), L("বিল", "Bills"), L("ডিসকাউন্ট / অ্যাডজাস্টমেন্ট সহ বিল", "Bills with any"), `${L("সাবটোটাল", "Subtotal")} (${cur})`, L("ডিসকাউন্ট পাওয়া", "Discount received"), L("সাবটোটালের %", "% of subtotal"), L("অ্যাডজাস্টমেন্ট যোগ", "Adjustment added"), L("অ্যাডজাস্টমেন্ট বাদ", "Adjustment taken off")], num: [1, 2, 3, 4, 5, 6, 7],
          rows: adjList().map((r) => line(r, r.key === "-" ? L("(নাম নেই)", "(no name)") : r.key)), foot: line(tt, L("মোট", "Total")) };
      }
      if (adjGroup === "reason") {
        return { title: L(`${"পারচেজ"} অ্যাডজাস্টমেন্ট — কারণ অনুযায়ী`, `${"PURCHASE"} ADJUSTMENT BY REASON`),
          cols: [L("কারণ", "Reason"), L("বিল", "Bills"), L("যোগ", "Added"), L("বাদ", "Taken off"), `${L("নিট অ্যাডজাস্টমেন্ট", "Net adjustment")} (${cur})`], num: [1, 2, 3, 4],
          rows: adjList().map((r) => [r.key === NO_ADJ_REASON ? reasonOf("") : r.reason, String(r.count), dz(r.adjPlus), dz(r.adjMinus), sz(r.adjustment)]),
          foot: [L("মোট", "Total"), String(adjList().reduce((t, r) => t + r.count, 0)), dz(tt.adjPlus), dz(tt.adjMinus), sz(tt.adjustment)] };
      }
      const list = adjList();
      const sum = (key) => list.reduce((t, r) => t + r[key], 0);
      return { title: L(`${"পারচেজ"} ডিসকাউন্ট / অ্যাডজাস্টমেন্ট — বিল অনুযায়ী`, `${"PURCHASE"} DISCOUNT / ADJUSTMENT BY BILL`),
        cols: [L("তারিখ", "Date"), L("বিল নং", "Bill No"), L("সাপ্লায়ারের বিল নং", "Supplier bill no"), L("সাপ্লায়ার", "Supplier"), L("এন্ট্রি করেছেন", "Entered by"), `${L("সাবটোটাল", "Subtotal")} (${cur})`, L("ডিসকাউন্ট পাওয়া", "Discount received"), "VAT", L("অ্যাডজাস্টমেন্ট", "Adjustment"), L("কারণ", "Reason"), `${L("বিলের মোট", "Bill total")} (${cur})`], num: [5, 6, 7, 8, 10],
        rows: list.map((r) => [fmtDay(r.date), r.no, r.supplierNo || "-", r.party || "-", r.by || "-", money(r.subtotal), dz(r.lineDisc), money(r.vat), sz(r.adjustment), r.adjustment ? reasonOf(r.reason) : "", money(r.total)]),
        foot: [L("মোট", "Total"), L(`${list.length}টি বিল`, `${list.length} bill${list.length === 1 ? "" : "s"}`), "", "", "", money(sum("subtotal")), dz(sum("lineDisc")), money(sum("vat")), sz(sum("adjustment")), "", money(sum("total"))] };
    }
    if (view === "calendar") {
      const g = cal || monthGrid(curMonth, a.byDay, { from, to, today });
      const tt = g.totals;
      const list = g.days.filter((d) => d.inRange && (d.count || d.returns));
      const picked = dayBills.length ? {
        title: `${L("এই দিনের বিল", "BILLS OF THE DAY")} — ${fmtDay(calDay)}`,
        cols: [L("বিল নং", "Bill No"), L("সাপ্লায়ারের বিল নং", "Supplier bill no"), L("সাপ্লায়ার", "Supplier"), L("এন্ট্রি করেছেন", "Entered by"), L("পেমেন্ট", "Payment"), L("অবস্থা", "Status"), amountCol, "VAT", netCol], num: [6, 7, 8],
        rows: dayBills.map((r) => [r.no, r.supplierNo || "-", r.vendor, r.user || "-", methodName(r.method), statusName(r.status), money(r.amount), money(r.vat), money(r.net)]),
      } : null;
      return { title: `${L("পারচেজ ক্যালেন্ডার", "PURCHASE CALENDAR")} — ${fmtPeriod(curMonth)}`,
        cols: [L("তারিখ", "Date"), L("বার", "Day"), L("বিল", "Bills"), amountCol, "VAT", netCol, `${L("রিটার্ন (VAT সহ)", "Returns (incl. VAT)")} (${cur})`, `${L("নিট ক্রয় (রিটার্নের পরে)", "Net purchases (after returns)")} (${cur})`], num: [2, 3, 4, 5, 6, 7],
        rows: list.map((d) => [fmtDay(d.day), L(...WEEKDAYS[WEEKDAY_OF[d.weekday]]), String(d.count), money(d.amount), money(d.vat), money(d.net), d.returns ? money(-d.returns) : "", money(d.after)]),
        foot: [L("মোট", "Total"), L(`${tt.activeDays} দিন`, `${tt.activeDays} day${tt.activeDays === 1 ? "" : "s"}`), String(tt.count), money(tt.amount), money(tt.vat), money(tt.net), tt.returns ? money(-tt.returns) : "", money(tt.after)],
        ...(picked ? { extra: picked } : {}) };
    }
    if (view === "cancelled") {
      const tt = cb?.totals || { count: 0, total: 0, vat: 0, net: 0, paid: 0, withoutAudit: 0 };
      const countText = L(`${tt.count}টি বিল`, `${tt.count} bill${tt.count === 1 ? "" : "s"}`);
      if (cancelGroup === "user") {
        return { title: L("বাতিল পারচেজ বিল — কে বাতিল করেছে", "CANCELLED PURCHASE BILLS BY USER"),
          cols: [L("কে বাতিল করেছে", "Cancelled by"), L("বিল", "Bills"), `${L("মোট", "Total")} (${cur})`, L("ভাগ", "Share")], num: [1, 2, 3],
          rows: cancelList().map((u) => [u.by || L("(নাম জানা নেই)", "(name not known)"), String(u.count), money(u.total), pct(u.total, tt.total)]),
          foot: [L("মোট", "Total"), String(tt.count), money(tt.total), ""] };
      }
      return { title: L("বাতিল পারচেজ বিল", "CANCELLED PURCHASE BILLS"),
        cols: [L("বাতিলের সময়", "Cancelled on"), L("কে বাতিল করেছে", "Cancelled by"), L("বিলের তারিখ", "Bill date"), L("বিল নং", "Bill No"), L("সাপ্লায়ারের বিল নং", "Supplier bill no"), L("সাপ্লায়ার", "Supplier"),
          `${L("মোট", "Total")} (${cur})`, "VAT", `${L("নিট (VAT ছাড়া)", "Net (excl. VAT)")} (${cur})`, L("বিলে পরিশোধ ছিল", "Paid on the bill"), L("কোথা থেকে", "Source")], num: [6, 7, 8, 9],
        rows: cancelList().map((r) => [fmtWhen(r.cancelledAt) || fmtDay(r.cancelledDay), r.by || "-", fmtDay(r.billDate), r.no, r.supplierNo || "", r.party || "-", money(r.total), money(r.vat), money(r.net), r.paid ? money(r.paid) : "",
          r.fromAudit ? L("অডিট লগ", "Audit log") : L("বিল থেকে (অডিট লগে নেই)", "From the bill (not in the audit log)")]),
        foot: [L("মোট", "Total"), countText, "", "", "", "", money(tt.total), money(tt.vat), money(tt.net), tt.paid ? money(tt.paid) : "", ""] };
    }
    if (view === "returns") {
      const tt = rr?.totals || { count: 0, qty: 0, net: 0, vat: 0, total: 0 };
      const money3 = (r) => [money(r.net), money(r.vat), money(r.total)];
      const valueCols = [`${L("মূল্য (VAT ছাড়া)", "Value (excl. VAT)")} (${cur})`, "VAT", `${L("মোট", "Total")} (${cur})`];
      const countText = L(`${tt.count}টি রিটার্ন`, `${tt.count} return${tt.count === 1 ? "" : "s"}`);
      const reasonName = (r) => (r.key === NO_REASON_KEY ? L("(কারণ লেখা নেই)", "(no reason given)") : r.reason);
      if (retGroup === "product") {
        return { title: L("পারচেজ রিটার্ন — প্রোডাক্ট অনুযায়ী", "PURCHASE RETURNS BY PRODUCT"),
          cols: [L("কোড", "Code"), L("প্রোডাক্ট", "Product"), L("ব্র্যান্ড", "Brand"), L("রিটার্ন", "Returns"), L("পরিমাণ", "Qty"), ...valueCols], num: [3, 4, 5, 6, 7],
          rows: retList().map((r) => [r.code, r.key === VALUE_NOTE_KEY ? L("(মূল্যের নোট — মাল ফেরত নয়)", "(value note — no goods back)") : r.name, r.brand, String(r.count), r.key === VALUE_NOTE_KEY ? "" : qf(r.qty), ...money3(r)]),
          foot: [L("মোট", "Total"), countText, "", "", qf(tt.qty), ...money3(tt)] };
      }
      if (retGroup === "vendor" || retGroup === "reason") {
        const vend = retGroup === "vendor";
        return { title: vend ? L("পারচেজ রিটার্ন — সাপ্লায়ার অনুযায়ী", "PURCHASE RETURNS BY SUPPLIER") : L("পারচেজ রিটার্ন — কারণ অনুযায়ী", "PURCHASE RETURNS BY REASON"),
          cols: [vend ? L("সাপ্লায়ার", "Supplier") : L("কারণ", "Reason"), L("রিটার্ন", "Returns"), L("পরিমাণ", "Qty"), ...valueCols, L("ভাগ", "Share")], num: [1, 2, 3, 4, 5, 6],
          rows: retList().map((r) => [vend ? r.name || "-" : reasonName(r), String(r.count), qf(r.qty), ...money3(r), pct(r.total, tt.total)]),
          foot: [L("মোট", "Total"), String(tt.count), qf(tt.qty), ...money3(tt), ""] };
      }
      return { title: L("পারচেজ রিটার্ন", "PURCHASE RETURNS"),
        cols: [L("তারিখ", "Date"), L("রিটার্ন নং", "Return No"), L("বিল নং", "Bill No"), L("সাপ্লায়ারের বিল নং", "Supplier bill no"), L("সাপ্লায়ার", "Supplier"), L("কারণ", "Reason"), L("পরিমাণ", "Qty"), ...valueCols], num: [6, 7, 8, 9],
        rows: retList().map((r) => [fmtDay(r.date), r.no, r.billNo || "-", r.supplierBillNo || "", r.party || "-", r.reason || "-", r.valueNote ? L("মূল্যের নোট", "Value note") : qf(r.qty), ...money3(r)]),
        foot: [L("মোট", "Total"), countText, "", "", "", "", qf(tt.qty), ...money3(tt)] };
    }
    if (view === "rateAnalysis" && canSeeCost) {
      const r = rates || { months: [], rows: [] };
      const where = (x) => (x ? `${x.vendor} · ${x.bill} · ${fmtDay(x.date)}` : "");
      const change = (x) => (x.change == null ? "" : `${x.change > 0 ? "+" : ""}${x.change.toFixed(2)}%`);
      if (compact) {
        const months = r.months.slice(-RATE_PRINT_MONTHS);
        const at = (x) => (x ? `${cost4(x.rate)} — ${where(x)}` : "");
        const cols = [L("কোড", "Code"), L("প্রোডাক্ট", "Product"), L("পরিমাণ", "Qty"), L("সর্বনিম্ন", "Lowest"), L("সর্বোচ্চ", "Highest"), L("শেষ", "Last"), L("গড়", "Average"),
          L("সবচেয়ে সস্তা সাপ্লায়ার", "Cheapest supplier"), ...months.map((m) => fmtPeriod(m)), L("পরিবর্তন", "Change")];
        return { title: L("ক্রয় রেট বিশ্লেষণ (প্রতি বেস ইউনিট ল্যান্ডিং কস্ট)", "PURCHASE RATE ANALYSIS (LANDING COST PER BASE UNIT)"),
          cols, num: [2, 6, ...months.map((_, i) => 8 + i), 8 + months.length],
          rows: r.rows.map((x) => [x.code, x.name, `${qf(x.qty)} ${x.unit}`.trim(), at(x.min), at(x.max), at(x.last), cost4(x.avg),
            x.cheapestSupplier ? `${x.cheapestSupplier.vendor} (${cost4(x.cheapestSupplier.avg)})` : "", ...months.map((m) => (x.byMonth[m] != null ? cost4(x.byMonth[m]) : "")), change(x)]),
          foot: null };
      }
      const months = full ? r.months : r.months.slice(-RATE_MONTHS);
      const cols = [L("কোড", "Code"), L("প্রোডাক্ট", "Product"), L("লাইন", "Lines"), L("সাপ্লায়ার", "Suppliers"), L("পরিমাণ (বেস ইউনিট)", "Qty (base unit)"),
        L("সর্বনিম্ন রেট", "Lowest rate"), L("সর্বনিম্ন — কে / কবে", "Lowest — from / when"), L("সর্বোচ্চ রেট", "Highest rate"), L("সর্বোচ্চ — কে / কবে", "Highest — from / when"),
        L("শেষ রেট", "Last rate"), L("শেষ — কে / কবে", "Last — from / when"), L("গড় রেট", "Average rate"), L("সবচেয়ে সস্তা সাপ্লায়ার (গড়)", "Cheapest supplier (average)"),
        ...months.map((m) => `${L("গড়", "Avg")} ${fmtPeriod(m)}`), L("পরিবর্তন", "Change")];
      return { title: L("ক্রয় রেট বিশ্লেষণ (প্রতি বেস ইউনিট ল্যান্ডিং কস্ট)", "PURCHASE RATE ANALYSIS (LANDING COST PER BASE UNIT)"),
        cols, num: [2, 3, 4, 5, 7, 9, 11, ...months.map((_, i) => 13 + i), 13 + months.length],
        rows: r.rows.map((x) => [x.code, x.name, String(x.lines), String(x.suppliers), `${qf(x.qty)} ${x.unit}`.trim(), cost4(x.min.rate), where(x.min), cost4(x.max.rate), where(x.max),
          cost4(x.last.rate), where(x.last), cost4(x.avg), x.cheapestSupplier ? `${x.cheapestSupplier.vendor} (${cost4(x.cheapestSupplier.avg)})` : "",
          ...months.map((m) => (x.byMonth[m] != null ? cost4(x.byMonth[m]) : "")), change(x)]),
        foot: null };
    }
    if (view === "vendorHistory" && canSeeCost) {
      const h = hist || { rows: [], summary: [], totals: { lines: 0, bills: 0, net: 0 } };
      const perBase = L("প্রতি বেস ইউনিট", "per base unit");
      const who = histVend ? histVend.name : item.trim() ? `${L("প্রোডাক্ট", "Product")}: ${item.trim()}` : "";
      return { title: `${L("সাপ্লায়ারের প্রোডাক্ট হিস্ট্রি", "SUPPLIER PRODUCT HISTORY")}${who ? ` — ${who}` : ""}`,
        cols: [L("তারিখ", "Date"), L("বিল নং", "Bill No"), L("সাপ্লায়ারের বিল নং", "Supplier bill no"), L("সাপ্লায়ার", "Supplier"), L("কোড", "Code"), L("প্রোডাক্ট", "Product"), L("পরিমাণ", "Qty"), L("ইউনিট", "Unit"),
          L("রেট", "Rate"), L("ডিসকাউন্ট", "Discount"), netCol, `${L("ল্যান্ডিং কস্ট", "Landing cost")} (${perBase})`, `${L("শেষ ল্যান্ডিং", "Last landing")} (${perBase})`, `${L("গড় ল্যান্ডিং", "Average landing")} (${perBase})`],
        num: [6, 8, 9, 10, 11, 12, 13],
        rows: h.rows.map((r) => [fmtDay(r.date), r.billNo, r.supplierBillNo, r.vendor, r.code, r.name, qf(r.qty), r.unit, money(r.rate), r.discount ? money(r.discount) : "", money(r.net), cost4(r.landing), cost4(r.lastLanding), cost4(r.avgLanding)]),
        foot: ["", L(`${h.totals.bills}টি বিল`, `${h.totals.bills} bill${h.totals.bills === 1 ? "" : "s"}`), "", "", "", L(`${h.totals.lines}টি লাইন`, `${h.totals.lines} line${h.totals.lines === 1 ? "" : "s"}`), "", "", "", "", money(h.totals.net), "", "", ""],
        extra: { title: histVend ? L("প্রোডাক্ট অনুযায়ী শেষ ও গড় ল্যান্ডিং কস্ট", "LAST AND AVERAGE LANDING COST BY PRODUCT") : L("সাপ্লায়ার অনুযায়ী শেষ ও গড় ল্যান্ডিং কস্ট", "LAST AND AVERAGE LANDING COST BY SUPPLIER"),
          cols: [L("সাপ্লায়ার", "Supplier"), L("কোড", "Code"), L("প্রোডাক্ট", "Product"), L("পরিমাণ (বেস ইউনিট)", "Qty (base unit)"), L("শেষ রেট", "Last rate"), L("শেষ বিল", "Last bill"), L("শেষ তারিখ", "Last date"),
            `${L("শেষ ল্যান্ডিং", "Last landing")} (${perBase})`, `${L("গড় ল্যান্ডিং", "Average landing")} (${perBase})`], num: [3, 4, 7, 8],
          rows: h.summary.map((x) => [x.vendor, x.code, x.name, `${qf(x.qty)} ${x.unit}`.trim(), `${money(x.lastRate)} / ${x.lastUnit}`, x.lastBill, fmtDay(x.lastDate), cost4(x.lastLanding), cost4(x.avgLanding)]) } };
    }
    if (view === "period") {
      return { title: a.unit === "day" ? L("দিন অনুযায়ী ক্রয়", "PURCHASES BY DAY") : L("মাস অনুযায়ী ক্রয়", "PURCHASES BY MONTH"),
        cols: [a.unit === "day" ? L("দিন", "Day") : L("মাস", "Month"), L("বিল", "Bills"), amountCol, "VAT", netCol, `${L("রিটার্ন (VAT সহ)", "Returns (incl. VAT)")} (${cur})`, `${L("নিট ক্রয় (রিটার্নের পরে)", "Net purchases (after returns)")} (${cur})`], num: [1, 2, 3, 4, 5, 6],
        rows: a.byPeriod.map((r) => [fmtPeriod(r.period), String(r.count), money(r.amount), money(r.vat), money(r.net), r.returns ? money(-r.returns) : "", money(r.netPurchases)]),
        foot: [L("মোট", "Total"), String(k.count), money(k.gross), money(k.vat), money(k.net), k.returnsTotal ? money(-k.returnsTotal) : "", money(k.netPurchases)] };
    }
    if (view === "vendor") {
      return { title: L("সাপ্লায়ার অনুযায়ী ক্রয়", "PURCHASES BY SUPPLIER"),
        cols: [L("সাপ্লায়ার", "Supplier"), L("বিল", "Bills"), amountCol, netCol, L("ভাগ", "Share"), ...(a.lineFilter ? [] : [`${L("এখনো দেনা", "Still payable")} (${cur})`])], num: [1, 2, 3, 4, 5],
        rows: a.byVendor.map((r) => [r.name, String(r.count), money(r.amount), money(r.net), pct(r.amount, k.gross), ...(a.lineFilter ? [] : [money(r.balance)])]),
        foot: [L("মোট", "Total"), String(k.count), money(k.gross), money(k.net), "", ...(a.lineFilter ? [] : [money(k.balance)])] };
    }
    if (view === "product") {
      return { title: L("প্রোডাক্ট অনুযায়ী ক্রয়", "PURCHASES BY PRODUCT"),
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
      return { title: L("ব্র্যান্ড / ক্যাটাগরি / গ্রুপ অনুযায়ী ক্রয়", "PURCHASES BY BRAND / CATEGORY / GROUP"), cols: [L("ধরন", "Group"), L("নাম", "Name"), L("পরিমাণ", "Qty"), netCol, L("ভাগ", "Share")], num: [2, 3, 4], rows: rowsOut, foot: null };
    }
    if (view === "payment") {
      const rowsOut = [
        ...a.byMethod.map((r) => [L("পেমেন্ট", "Payment"), methodName(r.key), String(r.count), money(r.amount), pct(r.amount, k.gross)]),
        ...a.byUser.map((r) => [L("ইউজার", "User"), r.key, String(r.count), money(r.amount), pct(r.amount, k.gross)]),
      ];
      return { title: L("পেমেন্ট / ইউজার অনুযায়ী ক্রয়", "PURCHASES BY PAYMENT / USER"), cols: [L("ধরন", "Group"), L("নাম", "Name"), L("বিল", "Bills"), amountCol, L("ভাগ", "Share")], num: [2, 3, 4], rows: rowsOut, foot: null };
    }
    return { title: L("ক্রয়ের বিল", "PURCHASE BILLS"),
      cols: [L("তারিখ", "Date"), L("নং", "No"), L("সাপ্লায়ারের বিল নং", "Supplier bill no"), L("সাপ্লায়ার", "Supplier"), L("পেমেন্ট", "Payment"), L("অবস্থা", "Status"), amountCol, "VAT", ...(a.lineFilter ? [] : [L("দেওয়া", "Paid"), L("দেনা", "Payable")])], num: [6, 7, 8, 9],
      rows: a.invoices.map((r) => [fmtDay(r.date), r.no, r.supplierNo, r.vendor, methodName(r.method), statusName(r.status), money(r.amount), money(r.vat), ...(a.lineFilter ? [] : [money(r.paid), money(r.balance)])]),
      foot: ["", `${a.invoices.length}`, "", "", "", "", money(k.gross), money(k.vat), ...(a.lineFilter ? [] : [money(k.paid), money(k.balance)])] };
  };

  const summaryRows = () => {
    const k = a.kpi;
    // the abstract carries its own totals block
    if (view === "abstract" || view === "graph") return [];
    if (view === "free") {
      const tt = fr?.totals || { lines: 0, bills: 0, qty: 0, value: 0 };
      return [[L("ফ্রি লাইন", "Free lines"), String(tt.lines)], [L("বিল", "Bills"), String(tt.bills)], [L("পরিমাণ (বেস ইউনিট)", "Qty (base units)"), qf(tt.qty)],
        ...(canSeeCost ? [[L("আজকের খরচে মূল্য", "Value at today's cost"), money(tt.value)]] : [])];
    }
    if (view === "adjustments") {
      const tt = adjr?.totals || adjustmentReport([]).totals;
      return [[L("বিল", "Bills"), String(tt.bills)], [L("ডিসকাউন্ট / অ্যাডজাস্টমেন্ট সহ বিল", "Bills with a discount / adjustment"), String(tt.adjusted)], [L("ডিসকাউন্ট পাওয়া", "Discount received"), money(tt.lineDisc)],
        [L("অ্যাডজাস্টমেন্ট যোগ", "Adjustment added"), money(tt.adjPlus)], [L("অ্যাডজাস্টমেন্ট বাদ", "Adjustment taken off"), money(tt.adjMinus)]];
    }
    if (view === "calendar") {
      const tt = (cal || monthGrid(curMonth, a.byDay, { from, to, today })).totals;
      return [[L("মাস", "Month"), fmtPeriod(curMonth)], [L("বিল", "Bills"), String(tt.count)], [L("মোট ক্রয় (VAT সহ)", "Gross purchases (incl. VAT)"), money(tt.amount)], ["VAT", money(tt.vat)],
        [L("পারচেজ রিটার্ন (VAT সহ)", "Purchase returns (incl. VAT)"), money(tt.returns)], [L("নিট ক্রয় (রিটার্নের পরে)", "Net purchases (after returns)"), money(tt.after)], [L("ক্রয়ের দিন", "Days with purchases"), String(tt.activeDays)]];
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
    if (view === "rateAnalysis" && canSeeCost) {
      return [[L("প্রোডাক্ট", "Products"), String(rates?.rows.length || 0)], [L("মাস", "Months"), String(rates?.months.length || 0)]];
    }
    if (view === "vendorHistory" && canSeeCost) {
      const tt = hist?.totals || { lines: 0, bills: 0, net: 0 };
      return [[L("সাপ্লায়ার", "Supplier"), histVend?.name || L("সব সাপ্লায়ার", "All suppliers")], ...(item.trim() ? [[L("প্রোডাক্ট", "Product"), item.trim()]] : []),
        [L("বিল", "Bills"), String(tt.bills)], [L("লাইন", "Lines"), String(tt.lines)], [L("নিট (VAT ছাড়া)", "Net (excl. VAT)"), money(tt.net)]];
    }
    return [
      [L("বিল", "Bills"), String(k.count)], [L("মোট ক্রয় (VAT সহ)", "Gross purchases (incl. VAT)"), money(k.gross)], [L("ক্রয়ের VAT", "VAT on purchases"), money(k.vat)],
      ...(k.discount != null ? [[L("পাওয়া ডিসকাউন্ট", "Discount received"), money(k.discount)]] : []),
      [L(`পারচেজ রিটার্ন (${k.returnsCount}টি)`, `Purchase returns (${k.returnsCount})`), money(k.returnsTotal)], [L("নিট ক্রয় (VAT ও রিটার্ন বাদে)", "Net purchases (excl. VAT, after returns)"), money(k.netPurchases)],
      [L("গড় বিল", "Average bill"), money(k.avgBill)],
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
    const t = table({ compact: true });
    const head = summaryRows().map(([label, v]) => [label, ...t.cols.slice(1).map((_, i) => (i === t.cols.length - 2 ? v : ""))]);
    // with a second table the first one's totals print right under it, not at the very end
    const more = extraRows(t);
    printWithSettings(generateStatementHTML({
      shopName, title: `${L("পারচেজ অ্যানালিটিক্স", "PURCHASE ANALYTICS")} — ${t.title}`, subtitle: period, partyLine: filterLine,
      cols: t.cols.map((label, i) => ({ label, align: t.num.includes(i) ? "right" : undefined })),
      rows: [...head, ...(head.length ? [t.cols.map(() => "")] : []), ...t.rows, ...(t.foot && more.length ? [t.foot] : []), ...more], ...(t.foot && !more.length ? { foot: t.foot } : {}),
    }), { lang });
  };

  const exportCsv = async () => {
    if (!a) return;
    const t = table({ full: true });
    const out = [[L("পারচেজ অ্যানালিটিক্স", "Purchase Analytics"), period], ...(filterLine ? [[L("ফিল্টার", "Filters"), filterLine]] : []), ...summaryRows(), [], [t.title], t.cols, ...t.rows, ...(t.foot ? [t.foot] : []),
      ...(t.extra && t.extra.rows.length ? [[], [t.extra.title], t.extra.cols, ...t.extra.rows] : [])];
    const text = "\uFEFF" + out.map((r) => r.map((c) => csvCell(String(c ?? "").trim())).join(",")).join("\r\n");
    try { await saveTextFile(`purchases-${view}-${from || "start"}_${to || "today"}.csv`, text); } catch (e) { toast?.(e.message || String(e), "err"); }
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
  const bar = (v, max) => <span className="pa-bar" style={{ width: `${max > 0 ? Math.max(2, Math.round((v / max) * 80)) : 0}px` }} />;
  const tableBox = { overflow: "auto", maxHeight: mobile ? undefined : 440 };
  // the Graph view's charts (Print / Excel and the table switch carry the same numbers)
  const graphCharts = () => {
    const c = chartSeries(a, { kind: "purchase", top: 10, from, to: to || today });
    const fmtAxis = (v, axis) => (axis ? Number(v).toLocaleString("en-US", { maximumFractionDigits: 2 }) : `${money(v)} ${cur}`);
    const empty = L("এই সময়ে কিছু নেই", "Nothing in this period");
    return (
      <AnalyticsCharts
        trend={{ title: L("সময় অনুযায়ী নিট ক্রয় (রিটার্নের পরে)", "Net purchases by period (after returns)"), sub: `${cur} · ${period}`, fmt: fmtAxis, empty,
          rows: c.trend.map((r) => ({ key: r.key, label: periodLabel(r.key), short: r.key.length === 10 ? r.key.slice(8) : periodLabel(r.key), value: r.value, lines: [L(`${r.count}টি বিল`, `${r.count} bill${r.count === 1 ? "" : "s"}`)] })) }}
        products={{ title: L("সেরা ১০ প্রোডাক্ট (নিট)", "Top 10 products (net)"), sub: cur, fmt: fmtAxis, empty,
          rows: c.products.map((r) => ({ key: r.key, label: r.label, value: r.value, lines: [`${L("পরিমাণ", "Qty")}: ${qf(r.qty)}`, ...(r.share == null ? [] : [`${L("ভাগ", "Share")}: ${r.share.toFixed(1)}%`])] })) }}
        parties={{ title: L("সেরা ১০ সাপ্লায়ার (নিট)", "Top 10 suppliers (net)"), sub: cur, fmt: fmtAxis, empty,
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
                <table className="pa-table">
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
    const barCol = view === "period" ? maxOf(a.byPeriod, "amount") : view === "vendor" ? maxOf(a.byVendor, "amount") : view === "product" ? maxOf(a.byProduct, "net") : 0;
    const retLines = view === "returns" && retGroup === "list";
    // a cancelled bill row is the bill itself (its id opens it)
    const cancelLines = view === "cancelled" && cancelGroup === "list";
    const open = ((view === "adjustments" && adjGroup === "bill") || (view === "free" && freeGroup === "line") || view === "invoices" || view === "vendorHistory" || view === "register" || retLines || cancelLines) && onOpenInvoice;
    const list = viewList();
    return (
      <table className="pa-table">
        <thead><tr>{t.cols.map((c, i) => <th key={c} className={t.num.includes(i) ? "num" : undefined}>{c}</th>)}{barCol > 0 && !mobile && <th />}</tr></thead>
        <tbody>
          {t.rows.map((r, ri) => {
            const src = list[ri] || null;
            const canOpen = open && src && (!retLines || !!src.invoiceId);
            // a user row lists that user's bills (the user filter is set)
            const canDrill = ((view === "adjustments" && adjGroup === "person") || (view === "free" && freeGroup === "person")) && src && src.key !== "-";
            return (
              <tr key={`${view}-${ri}`} className={canOpen || canDrill ? "is-link" : undefined}
                onClick={canOpen ? () => onOpenInvoice(src.invoiceId || src.id) : canDrill ? () => { setUser(src.key); if (view === "free") setFreeGroup("line"); else setAdjGroup("bill"); } : undefined}
                title={canOpen ? L("বিল খুলুন", "Open bill") : canDrill ? L("এই ইউজারের বিলগুলো দেখুন", "Show this user's bills") : undefined}>
                {r.map((c, i) => <td key={i} className={t.num.includes(i) ? "num" : undefined}>{c}</td>)}
                {barCol > 0 && !mobile && <td>{bar(view === "product" ? src.net : src.amount, barCol)}</td>}
              </tr>
            );
          })}
          {!t.rows.length && <tr><td colSpan={t.cols.length + 1} className="si-empty">{view === "cancelled" && !cb ? L("লোড হচ্ছে…", "Loading…") : view === "cancelled" && !vendor && !cancelBy ? L("এই সময়ে কোনো বিল বাতিল হয়নি", "No bills were cancelled in this period") : view === "cancelled" ? L("এই ফিল্টারে কিছু নেই", "Nothing matches these filters") : view === "returns" && !anyFilter ? L("এই সময়ে কোনো পারচেজ রিটার্ন নেই", "No purchase returns in this period") : view === "vendorHistory" && !histVend && !item.trim() ? L("উপরে একজন সাপ্লায়ার বাছুন বা প্রোডাক্ট ঘরে লিখুন", "Pick a supplier above or type a product in the product box") : anyFilter ? L("এই ফিল্টারে কিছু নেই", "Nothing matches these filters") : L("এই সময়ে কোনো ক্রয় নেই", "No purchases in this period")}</td></tr>}
        </tbody>
        {t.foot && t.rows.length > 0 && <tfoot><tr>{t.foot.map((c, i) => <td key={i} className={t.num.includes(i) ? "num" : undefined}>{c}</td>)}{barCol > 0 && !mobile && <td />}</tr></tfoot>}
      </table>
    );
  };

  return (
    <div ref={rootRef} className="si-root" style={fitH ? { height: fitH } : undefined}>
      <style>{PM_CSS}</style>
      <style>{SI_CSS}</style>
      <style>{PA_CSS}</style>
      <div className="pm-reference-title">
        <strong> {L("পারচেজ অ্যানালিটিক্স", "Purchase Analytics")}</strong>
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
        <input className="pm-input" style={{ width: mobile ? "100%" : 190 }} value={vendor} onChange={(e) => setVendor(e.target.value)} placeholder={L("সাপ্লায়ার নাম / মোবাইল / বিল নং", "Supplier name / mobile / bill no")} />
        <input className="pm-input" style={{ width: mobile ? "100%" : 170 }} value={item} onChange={(e) => setItem(e.target.value)} placeholder={L("প্রোডাক্ট কোড / নাম", "Product code / name")} />
        {a && a.options.brands.length > 0 && select(brand, setBrand, L("সব ব্র্যান্ড", "All brands"), a.options.brands)}
        {a && a.options.categories.length > 0 && select(category, setCategory, L("সব ক্যাটাগরি", "All categories"), a.options.categories)}
        {a && a.options.groups.length > 0 && select(productGroup, setProductGroup, L("সব প্রোডাক্ট গ্রুপ", "All product groups"), a.options.groups)}
        {a && (locs.length > 1 || a.options.locations.some((id) => id !== MAIN_LOCATION_ID)) && select(location, setLocation, L("সব লোকেশন", "All locations"), a.options.locations, (id) => locName(id), 150)}
        {a && a.options.areas.some((x) => x.key !== NO_AREA_KEY) && select(area, setArea, L("সব এলাকা", "All areas"), a.options.areas.map((x) => x.key), (k) => areaLabel(k, a.options.areas.find((x) => x.key === k)?.name), 150)}
        {a && a.options.methods.length > 1 && select(method, setMethod, L("সব পেমেন্ট", "All payments"), a.options.methods, methodName, 130)}
        {a && a.options.users.length > 1 && select(user, setUser, L("সব ইউজার", "All users"), a.options.users)}
        {select(status, setStatus, L("সব অবস্থা", "Any status"), ["paid", "partial", "unpaid"], statusName, 120)}
        {anyFilter && <button type="button" className="pm-btn-secondary" onClick={clearFilters}>{L("ফিল্টার সরান", "Clear filters")}</button>}
      </div>

      {a && (
        <div className="si-kpis pa-kpis">
          {kpi(L("বিল", "Bills"), String(a.kpi.count))}
          {kpi(L("মোট ক্রয় (VAT সহ)", "Gross purchases (incl. VAT)"), `${cur} ${money(a.kpi.gross)}`)}
          {kpi(L("নিট ক্রয় (VAT ও রিটার্ন বাদে)", "Net purchases (excl. VAT, after returns)"), `${cur} ${money(a.kpi.netPurchases)}`, "#b45309")}
          {kpi(L("গড় বিল", "Average bill"), money(a.kpi.avgBill))}
          {a.kpi.discount != null && kpi(L("পাওয়া ডিসকাউন্ট", "Discount received"), money(a.kpi.discount), "#15803d")}
          {kpi(L(`পারচেজ রিটার্ন (${a.kpi.returnsCount})`, `Purchase returns (${a.kpi.returnsCount})`), money(a.kpi.returnsTotal))}
          {a.kpi.balance != null && kpi(L("এই বিলগুলোতে দেনা", "Still payable on these bills"), money(a.kpi.balance), a.kpi.balance ? "#b91c1c" : undefined)}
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
                  <option value="party">{L("দেখান: সাপ্লায়ার ধরে", "Show: By supplier")}</option>
                  <option value="person">{L("দেখান: ইউজার ধরে", "Show: By user")}</option>
                </select>
              )}
              {view === "adjustments" && (
                <select className="pm-input" style={{ width: mobile ? "100%" : 200 }} value={adjGroup} onChange={(e) => setAdjGroup(e.target.value)} aria-label={L("দেখান", "Show")}>
                  <option value="bill">{L("দেখান: বিল ধরে", "Show: By bill")}</option>
                  <option value="person">{L("দেখান: ইউজার ধরে", "Show: By user")}</option>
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
              {view === "vendorHistory" && canSeeCost && (
                <select className="pm-input" style={{ width: mobile ? "100%" : 240 }} value={histVendor} onChange={(e) => setHistVendor(e.target.value)} aria-label={L("সাপ্লায়ার", "Supplier")}>
                  <option value="">{L("সব সাপ্লায়ার (একটা প্রোডাক্ট লিখুন)", "All suppliers (type a product)")}</option>
                  {vendOpts.map((o) => <option key={o.key} value={o.key}>{o.name || "-"}{o.vendorId ? "" : L(" (নাম দিয়ে)", " (by name)")} · {o.bills}</option>)}
                </select>
              )}
            </div>
            <fieldset className="pm-panel" style={{ margin: 0 }}>
              <legend className="pm-panel-legend">{table().title}</legend>
              <div className="si-panel-body" style={tableBox}>{view === "graph" && graphMode === "chart" ? graphCharts() : view === "calendar" ? calendarBody() : renderTable()}</div>
            </fieldset>
            {view === "vendorHistory" && hist && hist.summary.length > 0 && (() => {
              const x = table().extra;
              return (
                <fieldset className="pm-panel" style={{ margin: "4px 0 0" }}>
                  <legend className="pm-panel-legend">{x.title}</legend>
                  <div className="si-panel-body" style={tableBox}>
                    <table className="pa-table">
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
                  "সময়সীমার প্রতিটা বিলের প্রতিটা লাইন (শুধু confirmed / আংশিক / পরিশোধিত বিল, লাভ-ক্ষতি পেজের মতো)। নিট = বিলের নিট (ডিসকাউন্ট, অ্যাডজাস্টমেন্ট আর রাউন্ড অফের পরে, VAT ছাড়া) লাইনগুলোর নিটের অনুপাতে ভাগ; VAT = বিলের VAT লাইনগুলোর নিজের VAT-এর অনুপাতে ভাগ — ০% লাইনে VAT পড়ে না; পয়সার হেরফের বিলের শেষ লাইনে। তাই লাইনের যোগফল বিলের আর উপরের KPI-এর যোগফলের সমান। রেট আর ডিসকাউন্ট বিলে যেমন লেখা (লাইনের ইউনিটে); বেস পরিমাণ বেস ইউনিটে। রেট ক্রয়মূল্য, তাই শুধু খরচ দেখার অনুমতি থাকলে দেখায়। উপরের সব ফিল্টার কাজ করে; প্রোডাক্ট ফিল্টারে শুধু মেলা লাইন আসে। Excel-এ সব লাইন। লাইনে ক্লিক করলে বিল খোলে।",
                  "Every line of every bill in the period (confirmed / partial / paid bills only, as on the P&L page). Net = the bill's net (after discount, adjustment and round off, without VAT) shared over its lines by their net; VAT = the bill's VAT shared by the lines' own VAT — a 0% line carries none; the cents left over go on the bill's last line. So the lines add up to the bills and to the KPIs above. Rate and discount are as written on the bill (in the line's unit); base qty is in base units. The rate is the purchase cost, so it shows only with cost permission. All filters above apply; a product filter keeps only the matching lines. Excel has every line. Click a line to open its bill."
                )}
              </div>
            )}
            {view === "cancelled" && (
              <div className="si-note">
                {L(
                  "এই সময়ে বাতিল হওয়া সব পারচেজ বিল (ব্রাঞ্চ ট্রান্সফার আর ওপেনিং ব্যালেন্স বাদ)। কে আর কখন বাতিল করেছে তা অডিট লগ থেকে (বিলের সর্বশেষ 'বাতিল' এন্ট্রি); অডিট লগে না থাকলে বিলে যা লেখা আছে, সেটা 'বিল থেকে' দেখায়। সময়সীমা = যেদিন বাতিল হয়েছে। বাতিল বিল টাকা বা স্টক নাড়ায় না, তাই এই অঙ্ক বিলটা যা হতো তা — হিসাবে ধরা নেই। সাপ্লায়ার ঘরে নাম, মোবাইল, বিল নং বা সাপ্লায়ারের বিল নং লেখা যায়; 'কে বাতিল করেছে' আলাদা বাছা যায়। প্রোডাক্ট, পেমেন্ট, ইউজার আর অবস্থা ফিল্টার এখানে খাটে না। বিলের সারিতে ক্লিক করলে বিল খোলে।",
                  "Every purchase bill cancelled in the period (branch-transfer and opening-balance bills left out). Who cancelled it and when come from the audit log (the bill's latest 'cancel' entry); a bill missing from the log shows what the bill itself carries, marked 'From the bill'. The period is the day it was cancelled. A cancelled bill moves no money or stock, so these figures are what the bill would have been — they are not in the books. The supplier box takes a name, mobile, bill no or the supplier's bill no; 'Cancelled by' picks one person. The product, payment, user and status filters do not apply here. Click a bill row to open it."
                )}
              </div>
            )}
            {view === "free" && (
              <div className="si-note">
                {L(
                  "পারচেজ বিলে 'ফ্রি' টিক দেওয়া লাইনগুলো — সাপ্লায়ার বিনা দামে দিয়েছে: স্টক বাড়ে, খরচ ০, তাই প্রোডাক্টের গড় খরচ কমে; প্রোডাক্টের শেষ কেনা দাম বদলায় না। মূল্য = প্রোডাক্টের আজকের খরচ (গড়, না থাকলে ল্যান্ডিং) × পরিমাণ — ফ্রি মালের আনুমানিক মূল্য, বিলের টাকা নয়। লাইন, প্রোডাক্ট, সাপ্লায়ার বা ইউজার ধরে দেখা যায়; লাইনে ক্লিক করলে বিল খোলে, ইউজারের সারিতে ক্লিক করলে তার লাইনগুলো আসে। উপরের সব ফিল্টার কাজ করে। পরিমাণ বেস ইউনিটে।",
                  "Lines ticked 'Free' on purchase bills — given by the supplier at no charge: stock comes in at cost 0, which lowers the product's average cost; the product's last purchase cost does not change. Value = the product's cost today (average, else landing) x qty — an estimate of what the free goods are worth, not money on the bill. Show by line, product, supplier or user; click a line to open its bill, click a user to list their lines. All filters above apply. Quantities are in base units."
                )}
              </div>
            )}
            {view === "adjustments" && (
              <div className="si-note">
                {L(
                  "প্রতিটা পারচেজ বিলে লাইনের দাম থেকে মোট পর্যন্ত কী ছাড় বা যোগ হয়েছে: সাপ্লায়ারের দেওয়া ডিসকাউন্ট (লাইনে) আর অ্যাডজাস্টমেন্ট (+ বিলে যোগ, − বাদ; কারণ সহ) — বিলে যেমন সেভ আছে। পারচেজ বিলে বিল ডিসকাউন্ট বা রাউন্ড অফ নেই। সাবটোটাল − ডিসকাউন্ট + VAT + অ্যাডজাস্টমেন্ট = বিলের মোট। 'বিল ধরে' দেখায় শুধু যে বিলে এর কিছু আছে; সারিতে ক্লিক করলে বিল খোলে। 'ইউজার ধরে' সব বিল গোনে (যিনি বিল এন্ট্রি করেছেন); সারিতে ক্লিক করলে তার বিলগুলো আসে (ইউজার ফিল্টার বসে)। 'কারণ ধরে' শুধু অ্যাডজাস্টমেন্টের কারণ। উপরের সব ফিল্টার কাজ করে; প্রোডাক্ট ফিল্টারে সেই প্রোডাক্ট থাকা বিলগুলো আসে, অঙ্ক পুরো বিলের।",
                  "What each purchase bill got or added between its line prices and its total: the supplier's discount (on the lines) and the adjustment (+ added to the bill, − taken off; with its reason) — as saved on the bill. Purchase bills have no bill discount or round off. Subtotal − discount + VAT + adjustment = bill total. 'By bill' lists only bills with any of these; click a row to open the bill. 'By user' counts every bill (who entered it); click a row for their bills (the user filter is set). 'By reason' is the adjustment reasons only. All filters above apply; a product filter keeps the bills with that product, at whole-bill amounts."
                )}
              </div>
            )}
            {view === "calendar" && (
              <div className="si-note">
                {L(
                  "বাছা মাসের প্রতিটা দিন: ঘরে সেই দিনের ক্রয় (VAT সহ), বিলের সংখ্যা, আর রিটার্ন থাকলে লাল লেখায়; যত বেশি ক্রয়, ঘর তত গাঢ়। উপরের তারিখের বাইরের দিন হালকা, বাছা যায় না। দিনে ক্লিক করলে নিচে সেই দিনের বিল আসে; বিলের সারিতে ক্লিক করলে বিল খোলে। উপরের সব ফিল্টার কাজ করে। মাসের মোট এই মাসের যে দিনগুলো উপরের তারিখের ভেতরে সেগুলোর; তারিখ পুরো মাস হলে নিট ক্রয় উপরের KPI-এর সমান। Print / Excel-এ ক্রয় বা রিটার্ন থাকা দিনগুলো, আর একটা দিন বাছা থাকলে সেই দিনের বিল।",
                  "Each day of the picked month: the day's purchases (incl. VAT), the bill count, and returns in red when there are any; the more bought, the darker the cell. Days outside the dates above are dimmed and cannot be picked. Click a day to list its bills below; click a bill to open it. All filters above apply. The month totals cover the days of this month inside the dates above; when the dates are the whole month, net purchases equal the KPI above. Print / Excel list the days with purchases or returns, and the picked day's bills when a day is picked."
                )}
              </div>
            )}
            {view === "graph" && (
              <div className="si-note">
                {L(
                  "এই সময়ের তিনটা চার্ট: সময় অনুযায়ী নিট ক্রয় রিটার্নের পরে (লাভ-ক্ষতি পেজের হিসাব, তাই কলামগুলো যোগ করলে উপরের KPI), আর নিট অনুযায়ী সেরা ১০ প্রোডাক্ট ও সেরা ১০ সাপ্লায়ার। কলাম বা বারে মাউস রাখলে বা Tab দিয়ে গেলে সংখ্যা দেখায়। অনেক দিন হলে মাসে, অনেক মাস হলে বছরে ভাঁজ হয়। উপরের সব ফিল্টার কাজ করে। 'দেখান: টেবিল' বা Print / Excel-এ একই সংখ্যা টেবিলে।",
                  "Three charts for the period: net purchases by period after returns (the P&L figure, so the columns add up to the KPI above), and the top 10 products and top 10 suppliers by net. Point at a column or bar, or Tab to it, for its figures. Many days fold into months, many months into years. All filters above apply. 'Show: Table' and Print / Excel give the same numbers as a table."
                )}
              </div>
            )}
            {view === "abstract" && (
              <div className="si-note">
                {L(
                  "সময়সীমার এক পাতার সারসংক্ষেপ, প্রিন্টের জন্য: উপরে মোট হিসাব (KPI-এর সংখ্যা), তারপর পেমেন্ট পদ্ধতি, সময়, সেরা ৫ প্রোডাক্ট, সেরা ৫ সাপ্লায়ার, ইউজার, আর একাধিক লোকেশন বা এলাকা থাকলে সেগুলো। প্রতিটা অংশের বাকিগুলো 'অন্যান্য'-তে, আর প্রতিটা অংশের নিট (VAT ছাড়া, বিলের) যোগ করলে মোট নিটের সমান। অনেক দিন হলে মাসে, অনেক মাস হলে বছরে ভাঁজ হয় (সর্বোচ্চ ১২ সারি)। উপরের সব ফিল্টার কাজ করে।",
                  "One page for the period, made to print: the totals (the KPI figures), then payment method, period, the top 5 products, the top 5 suppliers, users, and location / area when there is more than one. Each section puts the rest in 'Others', and each section's net (bills, without VAT) adds up to the net in the totals. Many days fold into months, many months into years (12 rows at most). All filters above apply."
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
                  "সাপ্লায়ার মাস্টারে যে এলাকা লেখা (না থাকলে শহর, তারপর এমিরেট / অঞ্চল) সেই অনুযায়ী; বিলের সাপ্লায়ার id দিয়ে মেলানো, id না থাকলে মোবাইল দিয়ে। নাম ছাড়া বিল আর মাস্টারে এলাকা নেই এমন সাপ্লায়ার '(এলাকা নেই)'-তে। রিটার্ন তার বিলের সাপ্লায়ারর এলাকায়, তাই এলাকাগুলোর যোগফল উপরের KPI। এলাকা ফিল্টার বিল ধরে কাজ করে; রিটার্ন তার বিল অনুসরণ করে।",
                  "By the area on the supplier master (else its city, then its emirate / region), matched by the bill's supplier id, else by mobile. Walk-in bills and suppliers with no area on the master are under '(no area)'. A return counts under its bill's supplier, so the areas add up to the KPIs above. The area filter works on the bill; returns follow their bill."
                )}
              </div>
            )}
            {view === "location" && (
              <div className="si-note">
                {L(
                  "প্রতিটা বিল যে গুদাম / লোকেশনে মাল তোলে (বিলে বাছা লোকেশন; না থাকলে মূল দোকান) সেই অনুযায়ী। রিটার্ন তার বিলের লোকেশনে বসে (বিল না থাকলে রিটার্নের নিজের লোকেশনে), তাই লোকেশনগুলোর নিট যোগ করলে উপরের KPI হয়। লোকেশন × প্রোডাক্টে শুধু বিলের লাইন (রিটার্ন বাদ), লাইনের ভাগ প্রোডাক্ট view-এর মতো। উপরের লোকেশন ফিল্টার বিল ধরে কাজ করে, রিটার্ন তার বিল অনুসরণ করে। গুদাম না থাকলে সব মূল দোকানে।",
                  "By the godown / location each bill puts stock into (picked on the bill; none means the main store). A return counts under its bill's location (a return without a bill under its own), so the locations' net adds up to the KPIs above. Location x product has the bill lines only (no returns), shared as in the product view. The location filter above works on the bill; returns follow their bill. A shop without godowns has everything under the main store."
                )}
              </div>
            )}
            {view === "returns" && (
              <div className="si-note">
                {L(
                  "এই সময়ের সব পারচেজ রিটার্ন (বাতিল বাদে) — রিটার্ন, প্রোডাক্ট, সাপ্লায়ার বা কারণ ধরে। মোট = রিটার্নে লেখা মোট (VAT সহ), VAT = রিটার্নের VAT, মূল্য = মোট − VAT; লাভ-ক্ষতি পেজ ক্রয় থেকে ঠিক এটাই বাদ দেয়, তাই ফিল্টার ছাড়া মোট উপরের 'পারচেজ রিটার্ন'-এর সমান। প্রোডাক্টের ঘরে রিটার্নের মোট তার লাইনগুলোর টাকার অনুপাতে ভাগ, তাই প্রোডাক্টের যোগফল রিটার্নের যোগফলের সমান। মূল্যের নোট (শুধু টাকা, মাল নয়) আলাদা সারি, পরিমাণ নেই। পরিমাণ বেস ইউনিটে। সাপ্লায়ার ঘরে নাম, মোবাইল বা সাপ্লায়ারের বিল নং লেখা যায়। প্রোডাক্ট / ব্র্যান্ড / ক্যাটাগরি ফিল্টার দিলে শুধু মেলা লাইনের অংশ ধরা হয়। পেমেন্ট, ইউজার আর অবস্থা ফিল্টার রিটার্নের বিলের উপর খাটে। 'রিটার্ন ধরে' দেখালে সারিতে ক্লিক করলে যে বিলের রিটার্ন সেই বিল খোলে।",
                  "Every purchase return of the period (cancelled ones left out) — by return, product, supplier or reason. Total = the total on the return (incl. VAT), VAT = the return's VAT, value = total − VAT; this is exactly what the P&L takes off purchases, so without filters the total equals 'Purchase returns' above. On a product row the return's total is shared over its lines by their amounts, so the products add up to the returns. A value note (money only, no goods) is its own row and has no quantity. Quantities are in base units. The supplier box takes a name, mobile or the supplier's bill no. With a product / brand / category / group filter only the matching lines' share counts. The payment, user and status filters apply to the bill the return was made against. In 'By return', click a row to open the bill it was made against."
                )}
              </div>
            )}
            {view === "rateAnalysis" && (
              <div className="si-note">
                {L(
                  `প্রতি প্রোডাক্টের ক্রয় রেট — রেট মানে এক বেস ইউনিটের ল্যান্ডিং কস্ট (লাইনের ডিসকাউন্টের পরে, VAT ছাড়া; বিলের 'Lnd. Cost'), তাই বক্স আর পিস মেলানো যায়। সর্বনিম্ন / সর্বোচ্চ / শেষ রেটের পাশে কোন সাপ্লায়ার, কোন বিল, কবে। গড় = পরিমাণ দিয়ে ভারিত গড়। সবচেয়ে সস্তা সাপ্লায়ার = যার নিজের গড় রেট সবচেয়ে কম। মাসের কলামে সেই মাসের গড়; পরিবর্তন = প্রথম মাস থেকে শেষ মাসে কত % বদলেছে। স্ক্রিন আর প্রিন্টে শেষ ${RATE_MONTHS} মাস, Excel-এ সব মাস। উপরের প্রোডাক্ট, ব্র্যান্ড, ক্যাটাগরি আর তারিখ কাজ করে; বিনা দামের লাইন ধরা হয় না।`,
                  `Purchase rates per product — a rate is the landing cost of one base unit (after the line discount, without VAT; the bills' 'Lnd. Cost'), so boxes and pieces compare. Next to the lowest / highest / last rate: which supplier, which bill, when. Average = weighted by quantity. Cheapest supplier = the one with the lowest own average. Month columns hold that month's average; change = how much the rate moved from the first month to the last. The screen and the print show the last ${RATE_MONTHS} months, Excel every month. The product, brand, category, product group and dates above apply; lines with no cost are left out.`
                )}
              </div>
            )}
            {view === "vendorHistory" && (
              <div className="si-note">
                {L(
                  "সাপ্লায়ারের সব confirmed / আংশিক / পরিশোধিত ক্রয় বিলের প্রতিটা লাইন (draft, বাতিল, ব্রাঞ্চ ট্রান্সফার, ওপেনিং ব্যালেন্স বাদ)। রেট = বিলে লেখা দাম (লাইনের ইউনিটে)। নিট = লাইনের ডিসকাউন্টের পরে, VAT ছাড়া। ল্যান্ডিং কস্ট = এক বেস ইউনিটের দাম, ডিসকাউন্টের পরে VAT ছাড়া — বিলে যে 'Lnd. Cost' দেখায় সেটাই। শেষ ল্যান্ডিং = সবচেয়ে নতুন বিলের; গড় = পরিমাণ দিয়ে ভারিত গড়। সাপ্লায়ার না বাছলে প্রোডাক্ট ঘরে লেখা প্রোডাক্টটা সব সাপ্লায়ার থেকে দেখায়, নিচের টেবিলে প্রতি সাপ্লায়ারের দাম আলাদা। তারিখ উপরের মতোই। সারিতে ক্লিক করলে বিল খুলবে।",
                  "Every line of the supplier's confirmed / partial / paid purchase bills (no drafts, cancelled, branch-transfer or opening-balance bills). Rate = the cost on the bill (in the line's unit). Net = after the line discount, without VAT. Landing cost = the cost of one base unit after discount and without VAT — the 'Lnd. Cost' the bill screens show. Last landing = the newest bill's; average = weighted by quantity. With no supplier picked, the product typed in the product box is shown from every supplier, with each supplier's cost in the table below. The dates above apply. Click a row to open the bill."
                )}
              </div>
            )}
            <div className="si-note">
              {L(
                "শুধু confirmed / আংশিক / পরিশোধিত ক্রয় বিল ধরা হয়েছে — draft, বাতিল, ব্রাঞ্চ ট্রান্সফারের ভেতরের বিল আর পার্টির ওপেনিং ব্যালেন্স বিল নয়, লাভ-ক্ষতি পেজের মতোই। নিট ক্রয় = মোট ক্রয় − পারচেজ রিটার্ন − (ক্রয়ের VAT − রিটার্নের VAT), তাই একই সময় ও ফিল্টার ছাড়া লাভ-ক্ষতি পেজের 'নিট ক্রয়'-এর সাথে মিলবে। প্রোডাক্টের টাকা = বিলের নিট (VAT ছাড়া) লাইনগুলোর অনুপাতে ভাগ, তাই বিলের ডিসকাউন্ট / সমন্বয় সহ প্রোডাক্টের যোগফল বিলের যোগফলের সমান। পরিমাণ বেস ইউনিটে। প্রোডাক্ট / ব্র্যান্ড / ক্যাটাগরি ফিল্টার দিলে শুধু মেলা লাইনের অংশ ধরা হয়, তখন ডিসকাউন্ট ও দেনা দেখানো হয় না। 'দেনা' হলো আজকের অবস্থা; পেমেন্ট ভাউচারে চেকে পাওয়া ছাড় এখানে নয়, লাভ-ক্ষতি পেজে আলাদা দেখায়।",
                "Only confirmed / partial / paid purchase bills are counted — not drafts, cancelled bills, branch-transfer bills or party opening-balance bills, as on the P&L page. Net purchases = gross purchases − purchase returns − (VAT on purchases − VAT on returns), so with the same dates and no filters it matches 'Net purchases' on the P&L page. Product amounts = the bill's net (without VAT) shared over its lines, so with bill discount / adjustments the products still add up to the bills. Quantities are in base units. With a product / brand / category / group filter only the matching lines' share counts, and discount and payables are not shown. 'Payable' is as of today; discount received on payment vouchers is not here, the P&L page shows it separately."
              )}
            </div>
          </>
        )}
      </div>
      <div className="si-statusbar">
        {a && <span>{L("সাপ্লায়ার", "Suppliers")} <b>{a.byVendor.length}</b></span>}
        {a && <span>{L("প্রোডাক্ট", "Products")} <b>{a.byProduct.length}</b></span>}
        {a && <span>{L("পরিমাণ", "Qty")} <b>{qf(a.kpi.qty)}</b></span>}
        <span>{L("উইন্ডোতে ফিরলে নিজে থেকে রিফ্রেশ হয়", "Refreshes automatically when you come back to the window")}</span>
      </div>
    </div>
  );
}
