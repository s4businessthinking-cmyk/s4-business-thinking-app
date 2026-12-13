// Statistics report: counts of the shop's masters (customers, suppliers, products, employees) and of the documents
// entered in a period (bills, orders, returns, vouchers, expenses ...) - numbers of records only, no money.
// Rules in statistics.js. Print and Excel.
import { defaultReportRange } from "../settings/reportSettings.js";
import React, { useEffect, useMemo, useRef, useState } from "react";
import { PM_CSS } from "../product-master/pmStyles";
import { SI_CSS, usePmFitHeight, usePmMobile } from "../sales-invoice/siSkin";
import { offlineList } from "../offline/offlineRepository";
import { rowsOf } from "../inventory/stockFromInvoices";
import { printWithSettings } from "../print/printSettings.js";
import { generateStatementHTML } from "../print/printDesign.js";
import { saveTextFile } from "../utils/saveTextFile.js";
import DateField from "../components/DateField.jsx";
import { STAT_DOCS, STAT_MASTERS, buildStatistics, statisticsFileName, statisticsRows } from "./statistics.js";

const localDay = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const monthStart = () => { const d = new Date(); return localDay(new Date(d.getFullYear(), d.getMonth(), 1)); };
const fmtDay = (d) => (d ? String(d).slice(0, 10).split("-").reverse().join("/") : "");
const csvCell = (v) => { const s = String(v ?? ""); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
// the document lists read from this device (masters come from the app shell, employees are read here too)
const LISTS = [...new Set(STAT_DOCS.map((d) => d.list)), "employees"];

export default function StatisticsReport({ lang = "en", shopId, customers = [], vendors = [], products = [], shopName = "", toast, canPrint = false, isOwner = false, shop = null }) {
  const bn = lang === "bn";
  const L = (b, e) => (bn ? b : e);
  // the shop's default report period (Settings -> Report settings); month to date unless the owner chose another
  const [from, setFrom] = useState(() => defaultReportRange(shop).from);
  const [to, setTo] = useState(() => defaultReportRange(shop).to);
  const [lists, setLists] = useState(null);
  const [error, setError] = useState("");
  const [tick, setTick] = useState(0);
  const mobile = usePmMobile();
  const rootRef = useRef(null);
  const fitH = usePmFitHeight(rootRef, mobile);

  useEffect(() => {
    let cancelled = false;
    setError("");
    Promise.all(LISTS.map((c) => offlineList(c).catch(() => []))).then((res) => {
      if (!cancelled) setLists(Object.fromEntries(LISTS.map((c, i) => [c, rowsOf(res[i])])));
    }).catch((err) => { console.warn("[S4 Statistics] load failed", err); if (!cancelled) setError(String(err?.message || err)); });
    return () => { cancelled = true; };
  }, [shopId, tick]);
  useEffect(() => {
    const refresh = () => { if (document.visibilityState !== "hidden") setTick((v) => v + 1); };
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => { window.removeEventListener("focus", refresh); document.removeEventListener("visibilitychange", refresh); };
  }, []);

  const badRange = !!(from && to && from > to);
  const stats = useMemo(
    () => (lists && !badRange ? buildStatistics({ ...lists, customers, vendors, products }, { shopId, from, to }) : null),
    [lists, customers, vendors, products, shopId, from, to, badRange],
  );

  const today = localDay();
  const quick = [
    ["today", L("আজ", "Today"), today, today],
    ["month", L("এই মাস", "This month"), monthStart(), today],
    ["year", L("এই বছর", "This year"), `${today.slice(0, 4)}-01-01`, today],
    ["all", L("সব সময়", "All time"), "", ""],
  ];
  const activeQuick = quick.find(([, , f, t]) => f === from && t === to)?.[0];
  const period = `${from ? fmtDay(from) : L("শুরু", "Start")} - ${to ? fmtDay(to) : L("আজ", "Today")}`;
  const periodEn = `${from ? fmtDay(from) : "Start"} - ${to ? fmtDay(to) : "Today"}`;

  const print = () => {
    if (!stats) return;
    const rows = statisticsRows(stats).filter((r) => r.length);
    printWithSettings(generateStatementHTML({
      shopName, title: "STATISTICS", subtitle: periodEn,
      partyLine: "Counts of records, no money. Masters: as of now, with those added in the period. Documents: dated in the period.",
      cols: ["Item", "Total", "Active / Live", "Inactive / Draft", "Added / Cancelled"].map((label, i) => ({ label, align: i ? "right" : undefined })),
      rows,
    }), { lang });
  };
  const exportCsv = async () => {
    if (!stats) return;
    const text = "﻿" + [["STATISTICS", periodEn], [], ...statisticsRows(stats)].map((r) => r.map(csvCell).join(",")).join("\r\n");
    try { await saveTextFile(statisticsFileName(from, to), text); } catch (e) { toast?.(e.message || String(e), "err"); }
  };

  const label = (list, key) => { const x = list.find((r) => r.key === key); return x ? L(x.bn, x.en) : key; };
  const z = (v) => (v ? v : "");

  return (
    <div ref={rootRef} className="si-root" style={fitH ? { height: fitH } : undefined}>
      <style>{PM_CSS}</style>
      <style>{SI_CSS}</style>
      <div className="pm-reference-title">
        <strong>{L("পরিসংখ্যান", "Statistics")}</strong>
        <span>{period}</span>
      </div>
      <div className="si-toolbar">
        {canPrint && <button type="button" className="pm-btn pm-btn--primary" onClick={print} disabled={!stats}>{L("প্রিন্ট", "Print")}</button>}
        {canPrint && <button type="button" className="pm-btn-secondary" onClick={exportCsv} disabled={!stats}>Excel</button>}
        <button type="button" className="pm-btn-secondary" onClick={() => setTick((v) => v + 1)}>{L("রিফ্রেশ", "Refresh")}</button>
        <span className="si-toolbar-gap" />
        <div className="si-pills">
          {quick.map(([key, text, f, t]) => <button key={key} type="button" className={`pm-btn-secondary${activeQuick === key ? " is-active" : ""}`} onClick={() => { setFrom(f); setTo(t); }}>{text}</button>)}
        </div>
        <DateField className="pm-input" style={{ width: mobile ? "48%" : 130 }} value={from} onChange={(e) => setFrom(e.target.value)} title={L("থেকে", "From")} />
        <DateField className="pm-input" style={{ width: mobile ? "48%" : 130 }} value={to} onChange={(e) => setTo(e.target.value)} title={L("পর্যন্ত", "To")} />
      </div>
      {stats && (
        <div className="si-kpis">
          <div className="si-kpi"><span>{L("কাস্টমার / সাপ্লায়ার", "Customers / Suppliers")}</span><b>{stats.masters[0].total} / {stats.masters[1].total}</b></div>
          <div className="si-kpi"><span>{L("প্রোডাক্ট", "Products")}</span><b>{stats.masters[2].total}</b></div>
          <div className="si-kpi"><span>{L("এই সময়ে ডকুমেন্ট", "Documents in the period")}</span><b>{stats.totals.docs}</b></div>
          <div className="si-kpi"><span>{L("চালু / ড্রাফট / বাতিল", "Live / Draft / Cancelled")}</span><b>{stats.totals.live} / {stats.totals.draft} / {stats.totals.cancelled}</b></div>
        </div>
      )}
      <div className="si-body">
        {error && <div className="si-paid-box is-due">{L("ডেটা পড়া যায়নি: ", "Could not load: ")}{error}</div>}
        {badRange && <div className="si-paid-box is-due">{L("তারিখ সীমা ভুল - From To-এর পরে হতে পারে না।", "Bad date range - From cannot be after To.")}</div>}
        {!stats && !error && !badRange && <div className="si-empty">{L("লোড হচ্ছে…", "Loading…")}</div>}
        {stats && (
          <div style={{ display: "grid", gridTemplateColumns: mobile ? "1fr" : "minmax(0, 1fr) minmax(0, 1fr)", gap: 6, alignItems: "start" }}>
            <div className="pm-table-wrap">
              <table className="pm-table">
                <thead><tr>
                  <th style={{ width: "34%" }}>{L("মাস্টার", "Masters")}</th><th className="si-num">{L("এখন মোট", "Total now")}</th><th className="si-num">{L("চালু", "Active")}</th>
                  <th className="si-num">{L("বন্ধ", "Inactive")}</th><th className="si-num">{L("এই সময়ে যোগ", "Added in the period")}</th>
                </tr></thead>
                <tbody>
                  {stats.masters.map((r) => (
                    <tr key={r.key}><td>{label(STAT_MASTERS, r.key)}</td><td className="si-num"><b>{r.total}</b></td><td className="si-num">{z(r.active)}</td><td className="si-num">{z(r.inactive)}</td><td className="si-num">{z(r.added)}</td></tr>
                  ))}
                </tbody>
                <tfoot><tr><td><b>{L("মোট", "Total")}</b></td><td className="si-num"><b>{stats.totals.masters}</b></td><td /><td /><td className="si-num"><b>{stats.totals.added}</b></td></tr></tfoot>
              </table>
            </div>
            <div className="pm-table-wrap">
              <table className="pm-table">
                <thead><tr>
                  <th style={{ width: "46%" }}>{L("ডকুমেন্ট", "Documents")}</th><th className="si-num">{L("মোট", "Total")}</th><th className="si-num">{L("চালু", "Live")}</th>
                  <th className="si-num">{L("ড্রাফট", "Draft")}</th><th className="si-num">{L("বাতিল", "Cancelled")}</th>
                </tr></thead>
                <tbody>
                  {stats.docs.map((r) => (
                    <tr key={r.key} style={r.total ? undefined : { color: "#94a3b8" }}><td>{label(STAT_DOCS, r.key)}</td><td className="si-num"><b>{r.total}</b></td><td className="si-num">{z(r.live)}</td><td className="si-num">{z(r.draft)}</td><td className="si-num">{z(r.cancelled)}</td></tr>
                  ))}
                </tbody>
                <tfoot><tr><td><b>{L("মোট", "Total")}</b></td><td className="si-num"><b>{stats.totals.docs}</b></td><td className="si-num"><b>{stats.totals.live}</b></td><td className="si-num"><b>{stats.totals.draft}</b></td><td className="si-num"><b>{stats.totals.cancelled}</b></td></tr></tfoot>
              </table>
            </div>
          </div>
        )}
        {stats && (
          <div className="si-note">
            {L("শুধু সংখ্যা, টাকা নয়। মাস্টার: এখন কয়টা আছে (তারিখের সাথে বদলায় না), আর এই সময়ে কয়টা যোগ হয়েছে। মার্জ হয়ে বন্ধ হওয়া পার্টি 'বন্ধ'-এ ধরা। ডকুমেন্ট: যেগুলোর তারিখ এই সময়ের মধ্যে - চালু, ড্রাফট, বাতিল আলাদা। মুছে ফেলা রেকর্ড ধরা হয় না।",
              "Counts only, no money. Masters: how many there are now (does not change with the dates) and how many were added in the period. A party closed by a merge counts as inactive. Documents: those dated in the period - live, draft and cancelled apart. Deleted records are not counted.")}
            {!isOwner && L(" স্টাফ লগইনে শুধু সেই ডকুমেন্ট গোনা হয় যেগুলো এই ডিভাইসে আছে।", " On a staff login only the documents this device holds are counted.")}
          </div>
        )}
      </div>
      <div className="si-statusbar">
        <span><b>{L("পরিসংখ্যান", "Statistics")}</b></span>
        <span>{L("উইন্ডোতে ফিরলে নিজে থেকে রিফ্রেশ হয়", "Refreshes automatically when you come back to the window")}</span>
      </div>
    </div>
  );
}
