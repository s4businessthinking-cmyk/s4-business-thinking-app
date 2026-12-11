// Sales Analytics: one screen over the live sales bills and returns for a period, with filters and export,
// broken down by period, customer, product, brand / category, payment method and salesman.
import React, { useEffect, useMemo, useRef, useState } from "react";
import { PM_CSS } from "../product-master/pmStyles";
import { SI_CSS, usePmFitHeight, usePmMobile } from "../sales-invoice/siSkin";
import { loadInvoiceRows } from "../inventory/stockFromInvoices";
import { printWithSettings } from "../print/printSettings.js";
import { generateStatementHTML } from "../print/printDesign.js";
import { saveTextFile } from "../utils/saveTextFile.js";
import { r2 } from "./reportFilters.js";
import { buildSalesAnalytics, sortMarginRows } from "./salesAnalytics.js";
import DateField from "../components/DateField.jsx";

const money = (v) => r2(v).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const qf = (v) => (Math.round((Number(v) || 0) * 1000) / 1000).toLocaleString("en-US", { maximumFractionDigits: 3 });
const localDay = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const monthStart = () => { const d = new Date(); return localDay(new Date(d.getFullYear(), d.getMonth(), 1)); };
const fmtDay = (d) => (d ? String(d).slice(0, 10).split("-").reverse().join("/") : "");
const fmtPeriod = (p) => (p.length === 7 ? `${p.slice(5, 7)}/${p.slice(0, 4)}` : fmtDay(p));
const csvCell = (v) => { const s = String(v ?? ""); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };

const VIEWS = [
  { id: "period", bn: "সময় অনুযায়ী", en: "By period" },
  { id: "customer", bn: "কাস্টমার", en: "Customers" },
  { id: "product", bn: "প্রোডাক্ট", en: "Products" },
  { id: "group", bn: "ব্র্যান্ড / ক্যাটাগরি", en: "Brand / category" },
  { id: "payment", bn: "পেমেন্ট / সেলসম্যান", en: "Payment / salesman" },
  { id: "invoices", bn: "বিল তালিকা", en: "Bills" },
  { id: "billMargin", bn: "বিল অনুযায়ী মার্জিন", en: "Bill margin", cost: true },
  { id: "productMargin", bn: "প্রোডাক্ট অনুযায়ী মার্জিন", en: "Product margin", cost: true },
];
// "" keeps the built order: bills newest first, products by net sales
const MARGIN_SORTS = [
  { id: "", bill: ["তারিখ", "Date"], product: ["বিক্রি বেশি আগে", "Highest sales first"] },
  { id: "high", bill: ["মার্জিন বেশি আগে", "Highest margin first"], product: ["মার্জিন বেশি আগে", "Highest margin first"] },
  { id: "margin", bill: ["মার্জিন কম আগে", "Lowest margin first"], product: ["মার্জিন কম আগে", "Lowest margin first"] },
  { id: "pct", bill: ["মার্জিন % কম আগে", "Lowest margin % first"], product: ["মার্জিন % কম আগে", "Lowest margin % first"] },
];
const isMarginView = (v) => v === "billMargin" || v === "productMargin";
const METHOD_LABEL = { cash: ["নগদ", "Cash"], cheque: ["চেক", "Cheque"], bank_transfer: ["ব্যাংক ট্রান্সফার", "Bank transfer"], card: ["কার্ড", "Card"], credit: ["বাকি", "Credit"] };
const STATUS_LABEL = { paid: ["পরিশোধিত", "Paid"], partial: ["আংশিক", "Partial"], unpaid: ["বাকি", "Unpaid"] };
const TYPE_LABEL = { tax: ["ট্যাক্স ইনভয়েস", "Tax invoice"], regular: ["সাধারণ বিল", "Regular bill"] };
// Summary figures wrap instead of being cut off with an ellipsis.
const SA_CSS = `
.sa-kpis { grid-template-columns: repeat(auto-fit, minmax(130px, 1fr)); }
.sa-kpis .si-kpi b { white-space: normal; overflow: visible; text-overflow: clip; overflow-wrap: anywhere; font-variant-numeric: tabular-nums; }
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

export default function SalesAnalyticsReport({ lang = "en", shopId, products = [], shopName = "", cur = "AED", toast, canPrint = false, canSeeCost = false, onOpenInvoice }) {
  const bn = lang === "bn";
  const L = (b, e) => (bn ? b : e);
  const [from, setFrom] = useState(monthStart);
  const [to, setTo] = useState(() => localDay());
  const [view, setView] = useState("period");
  const [marginSort, setMarginSort] = useState("");
  const [customer, setCustomer] = useState("");
  const [item, setItem] = useState("");
  const [brand, setBrand] = useState("");
  const [category, setCategory] = useState("");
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
    loadInvoiceRows()
      .then((r) => { if (!cancelled) setRows(r); })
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
  const filters = { shopId, from, to, today, customer, item, brand, category, method, salesman, type, status };
  const a = useMemo(() => (rows && !badRange ? buildSalesAnalytics({ salesInvoices: rows.salesInvoices, salesReturns: rows.extras?.salesReturns || [], products }, filters) : null),
    [rows, products, badRange, shopId, from, to, today, customer, item, brand, category, method, salesman, type, status]); // eslint-disable-line react-hooks/exhaustive-deps
  const anyFilter = !!(customer || item || brand || category || method || salesman || type || status);
  const clearFilters = () => { setCustomer(""); setItem(""); setBrand(""); setCategory(""); setMethod(""); setSalesman(""); setType(""); setStatus(""); };

  const pick = (map, k) => { const x = map[k]; return x ? L(x[0], x[1]) : k || "-"; };
  const methodName = (k) => pick(METHOD_LABEL, k);
  const statusName = (k) => pick(STATUS_LABEL, k);
  const typeName = (k) => pick(TYPE_LABEL, k);
  const period = `${from ? fmtDay(from) : L("শুরু", "Start")} — ${to ? fmtDay(to) : L("আজ", "Today")}`;
  const filterLine = [customer && `${L("কাস্টমার", "Customer")}: ${customer}`, item && `${L("প্রোডাক্ট", "Product")}: ${item}`, brand && `${L("ব্র্যান্ড", "Brand")}: ${brand}`,
    category && `${L("ক্যাটাগরি", "Category")}: ${category}`, method && methodName(method), salesman && `${L("সেলসম্যান", "Salesman")}: ${salesman}`, type && typeName(type), status && statusName(status)].filter(Boolean).join(" · ");
  const pct = (v, total) => (total > 0 ? `${((v / total) * 100).toFixed(1)}%` : "");
  const views = VIEWS.filter((v) => !v.cost || canSeeCost);
  const marginPct = (v) => (v == null ? "" : `${v.toFixed(2)}%`);
  const costBasis = (r) => (r.unknown ? L("খরচ জানা নেই", "Cost unknown") : r.estimated ? L("আনুমানিক", "Estimated") : L("বিক্রির দিনের", "At sale"));
  // rows of the open view in the order shown (the margin views can be re-sorted)
  const viewList = () => (view === "billMargin" ? sortMarginRows(a.invoices, marginSort) : view === "productMargin" ? sortMarginRows(a.byProduct, marginSort) : view === "period" ? a.byPeriod : view === "customer" ? a.byCustomer : view === "product" ? a.byProduct : view === "invoices" ? a.invoices : []);

  // The table of the open view, shared by screen, print and CSV: { title, cols, num, rows, foot }
  const table = () => {
    const k = a.kpi;
    const amountCol = `${L("টাকা (VAT সহ)", "Amount (incl. VAT)")} (${cur})`, netCol = `${L("নিট (VAT ছাড়া)", "Net (excl. VAT)")} (${cur})`;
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
      ];
      return { title: L("ব্র্যান্ড / ক্যাটাগরি অনুযায়ী বিক্রি", "SALES BY BRAND / CATEGORY"), cols: [L("ধরন", "Group"), L("নাম", "Name"), L("পরিমাণ", "Qty"), netCol, L("ভাগ", "Share")], num: [2, 3, 4], rows: rowsOut, foot: null };
    }
    if (view === "payment") {
      const rowsOut = [
        ...a.byMethod.map((r) => [L("পেমেন্ট", "Payment"), methodName(r.key), String(r.count), money(r.amount), pct(r.amount, k.gross)]),
        ...a.bySalesman.map((r) => [L("সেলসম্যান", "Salesman"), r.key, String(r.count), money(r.amount), pct(r.amount, k.gross)]),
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
      cols: [L("তারিখ", "Date"), L("নং", "No"), L("কাস্টমার", "Customer"), L("পেমেন্ট", "Payment"), L("অবস্থা", "Status"), amountCol, "VAT", ...(a.lineFilter ? [] : [L("পাওয়া", "Paid"), L("বাকি", "Due")])], num: [5, 6, 7, 8],
      rows: a.invoices.map((r) => [fmtDay(r.date), r.no, r.customer, methodName(r.method), statusName(r.status), money(r.amount), money(r.vat), ...(a.lineFilter ? [] : [money(r.paid), money(r.balance)])]),
      foot: ["", `${a.invoices.length}`, "", "", "", money(k.gross), money(k.vat), ...(a.lineFilter ? [] : [money(k.paid), money(k.balance)])] };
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
    return [
      [L("বিল", "Bills"), String(k.count)], [L("মোট বিক্রি (VAT সহ)", "Gross sales (incl. VAT)"), money(k.gross)], [L("বিক্রির VAT", "VAT on sales"), money(k.vat)],
      ...(k.discount != null ? [[L("ডিসকাউন্ট", "Discount given"), money(k.discount)]] : []),
      [L(`সেলস রিটার্ন (${k.returnsCount}টি)`, `Sales returns (${k.returnsCount})`), money(k.returnsTotal)], [L("নিট বিক্রি (VAT ও রিটার্ন বাদে)", "Net sales (excl. VAT, after returns)"), money(k.netSales)],
      [L("গড় বিল", "Average bill"), money(k.avgBill)],
      ...(canSeeCost ? marginRows(k) : []),
    ];
  };

  const print = () => {
    if (!a) return;
    const t = table();
    const head = summaryRows().map(([label, v]) => [label, ...t.cols.slice(1).map((_, i) => (i === t.cols.length - 2 ? v : ""))]);
    printWithSettings(generateStatementHTML({
      shopName, title: `${L("সেলস অ্যানালিটিক্স", "SALES ANALYTICS")} — ${t.title}`, subtitle: period, partyLine: filterLine,
      cols: t.cols.map((label, i) => ({ label, align: t.num.includes(i) ? "right" : undefined })), rows: [...head, t.cols.map(() => ""), ...t.rows], ...(t.foot ? { foot: t.foot } : {}),
    }), { lang });
  };

  const exportCsv = async () => {
    if (!a) return;
    const t = table();
    const out = [[L("সেলস অ্যানালিটিক্স", "Sales Analytics"), period], ...(filterLine ? [[L("ফিল্টার", "Filters"), filterLine]] : []), ...summaryRows(), [], [t.title], t.cols, ...t.rows, ...(t.foot ? [t.foot] : [])];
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

  const renderTable = () => {
    const t = table();
    const maxOf = (list, key) => list.reduce((m, r) => Math.max(m, r[key] || 0), 0);
    const barCol = view === "period" ? maxOf(a.byPeriod, "amount") : view === "customer" ? maxOf(a.byCustomer, "amount") : view === "product" ? maxOf(a.byProduct, "net") : 0;
    const open = (view === "invoices" || view === "billMargin") && onOpenInvoice;
    const list = viewList();
    return (
      <table className="sa-table">
        <thead><tr>{t.cols.map((c, i) => <th key={c} className={t.num.includes(i) ? "num" : undefined}>{c}</th>)}{barCol > 0 && !mobile && <th />}</tr></thead>
        <tbody>
          {t.rows.map((r, ri) => {
            const src = list[ri] || null;
            const loss = isMarginView(view) && src && src.margin < 0;
            return (
              <tr key={`${view}-${ri}`} className={[open ? "is-link" : "", loss ? "is-loss" : ""].filter(Boolean).join(" ") || undefined} onClick={open ? () => onOpenInvoice(src.id) : undefined} title={open ? L("বিল খুলুন", "Open bill") : undefined}>
                {r.map((c, i) => <td key={i} className={t.num.includes(i) ? "num" : undefined}>{c}</td>)}
                {barCol > 0 && !mobile && <td>{bar(view === "product" ? src.net : src.amount, barCol)}</td>}
              </tr>
            );
          })}
          {!t.rows.length && <tr><td colSpan={t.cols.length + 1} className="si-empty">{anyFilter ? L("এই ফিল্টারে কিছু নেই", "Nothing matches these filters") : L("এই সময়ে কোনো বিক্রি নেই", "No sales in this period")}</td></tr>}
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
        {a && a.options.methods.length > 1 && select(method, setMethod, L("সব পেমেন্ট", "All payments"), a.options.methods, methodName, 130)}
        {a && a.options.salesmen.length > 1 && select(salesman, setSalesman, L("সব সেলসম্যান", "All salesmen"), a.options.salesmen)}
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
              {isMarginView(view) && (
                <select className="pm-input" style={{ width: mobile ? "100%" : 190 }} value={marginSort} onChange={(e) => setMarginSort(e.target.value)} aria-label={L("সাজান", "Sort")}>
                  {MARGIN_SORTS.map((o) => { const lab = view === "billMargin" ? o.bill : o.product; return <option key={o.id} value={o.id}>{L("সাজান: ", "Sort: ")}{L(lab[0], lab[1])}</option>; })}
                </select>
              )}
            </div>
            <fieldset className="pm-panel" style={{ margin: 0 }}>
              <legend className="pm-panel-legend">{table().title}</legend>
              <div className="si-panel-body" style={tableBox}>{renderTable()}</div>
            </fieldset>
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
                "Only confirmed / partial / paid sales bills are counted — not drafts, cancelled bills, quotations, delivery notes or party opening-balance bills, as on the P&L page. Net sales = gross sales − sales returns − (VAT on sales − VAT on returns), so with the same dates and no filters it matches 'Net sales' on the P&L page. Product amounts = the bill's net (without VAT) shared over its lines, so with bill discount / round off the products still add up to the bills. Quantities are in base units. With a product / brand / category filter only the matching lines' share counts, and discount and dues are not shown. 'Due' is as of today."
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
