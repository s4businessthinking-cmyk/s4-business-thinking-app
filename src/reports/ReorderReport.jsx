// Reorder / low stock: the buying list. Products at or below their reorder point (stock already ordered counts, stock
// promised to customers does not), with how long they will last, a supplier, a rate and a quantity to buy. The buyer ticks
// the rows, adjusts them and creates one purchase order per supplier. Rules: inventory/replenish.js and purchase/poFromReorder.js;
// stock is the same count as the Stock Hub.
import React, { useMemo, useRef, useState } from "react";
import { PM_CSS } from "../product-master/pmStyles";
import { SI_CSS, usePmFitHeight, usePmMobile } from "../sales-invoice/siSkin";
import { printWithSettings } from "../print/printSettings.js";
import { generateStatementHTML } from "../print/printDesign.js";
import { saveTextFile } from "../utils/saveTextFile.js";
import { csvText } from "./vatExport.js";
import { offlineCreate, offlineList } from "../offline/offlineRepository";
import { saveShopRecord } from "../offline/shopService";
import { logAudit } from "../utils/auditLog.js";
import { useLowStock } from "../inventory/useLowStock.js";
import { reorderFileName, reorderRows, reorderText } from "../inventory/reorder.js";
import { POLICY_DEFAULTS } from "../inventory/replenish.js";
import { daysLeftText, urgencyColor, urgencyLabel, whyText } from "../inventory/replenishText.js";
import { createOrders, planOrders, vendorKeyOf } from "../purchase/poFromReorder.js";
import { approvalLimitOf } from "../purchase/poApproval.js";

const localDay = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const fmtDay = (d) => (d ? String(d).slice(0, 10).split("-").reverse().join("/") : "");
const num = (v) => { const x = parseFloat(String(v ?? "").replace(/,/g, "")); return Number.isFinite(x) ? x : 0; };
const fm = (v) => num(v).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const OTHER = "__other";
const RO_CSS = `
.ro-table { width: 100%; border-collapse: collapse; font-size: 12.5px; }
.ro-table th { text-align: left; background: #e8eef7; padding: 4px 6px; border-bottom: 1px solid #8797a9; white-space: nowrap; position: sticky; top: 0; z-index: 1; }
.ro-table td { padding: 3px 6px; border-bottom: 1px solid #e2e8f0; vertical-align: middle; }
.ro-table .num { text-align: right; white-space: nowrap; font-variant-numeric: tabular-nums; }
.ro-table tr.is-off td { opacity: 0.5; }
.ro-table tr.is-bad td { background: #fef2f2; }
.ro-table a.ro-open { color: #1d4ed8; cursor: pointer; text-decoration: underline; background: none; border: 0; padding: 0; font: inherit; font-weight: 600; text-align: left; }
.ro-table input.ro-in, .ro-table select.ro-in { font-size: 12.5px; padding: 2px 4px; border: 1px solid #94a3b8; border-radius: 3px; background: #fff; max-width: 100%; }
.ro-table input.ro-in.num { width: 74px; text-align: right; }
.ro-badge { display: inline-block; padding: 1px 7px; border-radius: 9px; font-size: 11px; font-weight: 700; color: #fff; }
.ro-panel { border: 1px solid #b6c3d4; background: #f6f9fd; border-radius: 4px; padding: 8px 10px; margin: 6px 0; font-size: 12.5px; }
.ro-panel label { display: inline-flex; flex-direction: column; gap: 2px; margin-right: 12px; font-size: 12px; }
.ro-panel input.ro-in { width: 90px; padding: 3px 5px; border: 1px solid #94a3b8; border-radius: 3px; }
.ro-sub { font-size: 11px; opacity: 0.7; }
`;

export default function ReorderReport({
  lang = "en", shopId, products = [], vendors = [], shop = null, shopName = "", cur = "AED", toast, canPrint = false, onOpenProduct = null,
  user = null, profile = null, isOwner = false, canCreateOrder = false, makeNo = null, onOpenOrders = null, onShopUpdated = null,
}) {
  const bn = lang === "bn";
  const L = (b, e) => (bn ? b : e);
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("");
  const [onlyOut, setOnlyOut] = useState(false);
  const [sortBy, setSortBy] = useState("urgency");
  const [edit, setEdit] = useState({});
  const [badIds, setBadIds] = useState(() => new Set());
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);
  const [bulkVendor, setBulkVendor] = useState("");
  const [showCovered, setShowCovered] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const mobile = usePmMobile();
  const rootRef = useRef(null);
  const fitH = usePmFitHeight(rootRef, mobile);
  const today = localDay();
  const { rows, covered, policy, loaded, watchedCount, error, refresh } = useLowStock(products, shopId, { intervalMs: 60 * 1000, shop, vendors });
  const productById = useMemo(() => new Map(products.map((p) => [p.id, p])), [products]);
  const vendorList = useMemo(() => (vendors || []).filter((v) => v?.id && !v.isDeleted && v.vendorName).slice().sort((a, b) => String(a.vendorName).localeCompare(String(b.vendorName))), [vendors]);
  const vendorByName = useMemo(() => new Map(vendorList.map((v) => [String(v.vendorName).trim().toLowerCase(), v])), [vendorList]);

  const categories = useMemo(() => [...new Set(rows.map((r) => r.category).filter(Boolean))].sort(), [rows]);
  const q = search.trim().toLowerCase();

  // ---- what the buyer has typed, on top of the suggestion --------------------------------------------------------------
  const setRow = (id, patch) => setEdit((e) => ({ ...e, [id]: { ...(e[id] || {}), ...patch } }));
  const isChecked = (r) => (edit[r.id]?.checked ?? true);
  const vendorOf = (r) => {
    const e = edit[r.id];
    if (e && (e.vendorId !== undefined || e.vendorName !== undefined)) return { vendorId: e.vendorId || "", vendorName: e.vendorName || "" };
    return { vendorId: r.vendorId, vendorName: r.vendorName };
  };
  const costFor = (r, v) => {
    const e = edit[r.id];
    if (e?.cost !== undefined) return e.cost;
    const hit = r.suppliers.find((o) => (v.vendorId && o.vendorId === v.vendorId) || (!v.vendorId && v.vendorName && o.vendorName.toLowerCase() === v.vendorName.trim().toLowerCase()));
    if (hit) return String(hit.cost);
    return r.cost ? String(r.cost) : "";
  };
  const qtyOf = (r) => (edit[r.id]?.qty ?? String(r.suggest || ""));
  const pickOf = (r) => { const v = vendorOf(r); return { row: r, qty: qtyOf(r), vendorId: v.vendorId, vendorName: v.vendorName, unitCost: costFor(r, v) }; };

  const shown = useMemo(() => {
    const list = rows.filter((r) => (!onlyOut || r.out) && (!category || r.category === category)
      && (!q || [r.name, r.code, r.brand, r.rack].some((v) => String(v || "").toLowerCase().includes(q))));
    if (sortBy === "name") return list.slice().sort((a, b) => a.name.localeCompare(b.name));
    if (sortBy === "supplier") {
      const nameOf = (r) => { const e = edit[r.id]; return String((e && e.vendorName !== undefined ? e.vendorName : r.vendorName) || "~").toLowerCase(); };
      return list.slice().sort((a, b) => nameOf(a).localeCompare(nameOf(b)) || a.name.localeCompare(b.name));
    }
    return list;
  }, [rows, onlyOut, category, q, sortBy, edit]);
  const outCount = rows.filter((r) => r.out).length;
  const urgentCount = rows.filter((r) => r.urgency === "out" || r.urgency === "urgent").length;
  const checkedRows = shown.filter(isChecked);
  const plan = useMemo(() => planOrders(checkedRows.map(pickOf), { products, vendors, today }), [checkedRows, edit, products, vendors, today]); // eslint-disable-line react-hooks/exhaustive-deps
  const estimate = plan.groups.reduce((s, g) => s + g.totals.sub, 0);
  const approvalLimit = approvalLimitOf(shop);

  // ---- supplier choice per row ------------------------------------------------------------------------------------------
  const choicesFor = (r) => {
    const list = [];
    const seen = new Set();
    const add = (vendorId, vendorName, label) => {
      const key = vendorKeyOf(vendorId, vendorName);
      if (!vendorName || seen.has(key)) return;
      seen.add(key);
      list.push({ key, vendorId, vendorName, label });
    };
    r.suppliers.forEach((o) => add(o.vendorId, o.vendorName, `${o.vendorName} - ${cur} ${fm(o.cost)} (${fmtDay(o.date)})${o.cheapest ? ` - ${L("সবচেয়ে সস্তা", "cheapest")}` : ""}`));
    if (r.vendorName) add(r.vendorId, r.vendorName, `${r.vendorName}${r.vendorSource === "preferred" ? ` - ${L("পছন্দের", "preferred")}` : ""}`);
    const v = vendorOf(r);
    if (v.vendorName) add(v.vendorId, v.vendorName, v.vendorName);
    return list;
  };
  const resolveTyped = (name) => {
    const m = vendorByName.get(String(name).trim().toLowerCase());
    return m ? { vendorId: m.id, vendorName: m.vendorName } : { vendorId: "", vendorName: String(name).trim() };
  };
  const chooseSupplier = (r, value) => {
    if (value === OTHER) { setRow(r.id, { other: true }); return; }
    const hit = choicesFor(r).find((c) => c.key === value);
    setRow(r.id, { other: false, vendorId: hit?.vendorId || "", vendorName: hit?.vendorName || "", cost: undefined });
  };
  const typeSupplier = (r, name) => { const v = resolveTyped(name); setRow(r.id, { other: true, vendorId: v.vendorId, vendorName: name, cost: undefined }); };

  const checkAll = (on) => setEdit((e) => { const next = { ...e }; shown.forEach((r) => { next[r.id] = { ...(next[r.id] || {}), checked: on }; }); return next; });
  const applyBulkVendor = () => {
    const name = bulkVendor.trim();
    if (!name) return toast?.(L("সাপ্লায়ারের নাম দিন", "Enter a supplier"), "err");
    const v = resolveTyped(name);
    const targets = checkedRows;
    if (!targets.length) return toast?.(L("কোনো সারি টিক করা নেই", "No rows are ticked"), "err");
    setEdit((e) => {
      const next = { ...e };
      targets.forEach((r) => { next[r.id] = { ...(next[r.id] || {}), other: false, vendorId: v.vendorId, vendorName: v.vendorName, cost: undefined }; });
      return next;
    });
    toast?.(L(`${targets.length}টি সারিতে ${v.vendorName} বসানো হয়েছে`, `${v.vendorName} set on ${targets.length} row(s)`));
  };

  // ---- print / Excel / copy follow what is on screen ---------------------------------------------------------------------
  const pick = (r) => ({ qty: qtyOf(r), supplier: vendorOf(r).vendorName });
  const print = () => {
    const t = reorderRows(shown, pick);
    printWithSettings(generateStatementHTML({
      shopName, title: L("স্টক কম - রি-অর্ডার তালিকা", "LOW STOCK - REORDER LIST"), subtitle: fmtDay(today),
      partyLine: L(`${shown.length}টি পণ্য রি-অর্ডার লেভেলে বা তার নিচে`, `${shown.length} product(s) at or below the reorder level`),
      cols: t[0].map((label, i) => ({ label, align: i >= 6 && i !== 12 ? "right" : undefined })), rows: t.slice(1),
    }), { lang });
  };
  const exportCsv = async () => {
    try { await saveTextFile(reorderFileName(today), csvText(reorderRows(shown, pick))); } catch (e) { toast?.(e.message || String(e), "err"); }
  };
  const copyList = async () => {
    try {
      await navigator.clipboard.writeText(reorderText(shown, { shopName, day: fmtDay(today), bn, pick }));
      toast?.(L("তালিকা কপি হয়েছে - মেসেজে পেস্ট করুন", "List copied - paste it into a message"));
    } catch { toast?.(L("কপি করা গেল না", "Could not copy the list"), "err"); }
  };

  // ---- purchase orders -------------------------------------------------------------------------------------------------
  const reasonText = (reason) => (reason === "qty" ? L("পরিমাণ দিন", "quantity missing") : reason === "supplier" ? L("সাপ্লায়ার দিন", "supplier missing") : L("রেট মাইনাস", "negative rate"));
  const createPurchaseOrders = async () => {
    if (busy) return;
    if (!canCreateOrder || !makeNo) return toast?.(L("পারচেজ অর্ডার বানানোর অনুমতি নেই", "You do not have permission to create purchase orders"), "err");
    if (!checkedRows.length) return toast?.(L("কোনো সারি টিক করা নেই", "No rows are ticked"), "err");
    if (plan.problems.length) {
      setBadIds(new Set(plan.problems.map((p) => p.id)));
      const first = plan.problems.slice(0, 3).map((p) => `${p.name}: ${reasonText(p.reason)}`).join("; ");
      return toast?.(L(`${plan.problems.length}টি সারি ঠিক করুন - ${first}`, `Fix ${plan.problems.length} row(s) first - ${first}`), "err");
    }
    setBadIds(new Set());
    const lines = plan.groups.map((g) => `${g.vendorName}: ${g.items.length} ${L("পণ্য", "item(s)")}, ${cur} ${fm(g.totals.grand)}`).join("\n");
    const waits = !isOwner && approvalLimit > 0 && plan.groups.some((g) => g.totals.grand > approvalLimit);
    if (!window.confirm(L(`${plan.groups.length}টি পারচেজ অর্ডার তৈরি হবে:\n\n${lines}${waits ? `\n\n${cur} ${fm(approvalLimit)}-এর বেশি অর্ডার মালিকের অনুমোদনের অপেক্ষায় থাকবে।` : ""}\n\nতৈরি করবেন?`,
      `${plan.groups.length} purchase order(s) will be created:\n\n${lines}${waits ? `\n\nOrders above ${cur} ${fm(approvalLimit)} will wait for the owner's approval.` : ""}\n\nCreate them?`))) return;
    setBusy(true);
    try {
      const existing = await offlineList("purchaseOrders").catch(() => []);
      const existingNos = (Array.isArray(existing) ? existing : existing?.records || []).map((r) => (r.data || r).orderNo).filter(Boolean);
      const res = await createOrders(plan.groups, {
        makeNo, create: offlineCreate, audit: logAudit, existingNos, shopId, user, profile, isOwner, approvalLimit, today,
        note: L("রি-অর্ডার তালিকা থেকে", "From the reorder list"),
      });
      setResult(res);
      if (res.created.length) {
        setEdit((e) => { const next = { ...e }; plan.groups.forEach((g) => g.productIds.forEach((id) => { delete next[id]; })); return next; });
        if (navigator.onLine) window.S4Offline?.syncNow?.().catch(() => {});
        refresh();
      }
      if (res.failed.length) toast?.(L(`${res.failed.length}টি অর্ডার সেভ হয়নি: ${res.failed[0].error}`, `${res.failed.length} order(s) were not saved: ${res.failed[0].error}`), "err");
      else toast?.(L(`${res.created.length}টি পারচেজ অর্ডার তৈরি হয়েছে`, `${res.created.length} purchase order(s) created`));
    } catch (e) {
      toast?.(e?.message || String(e), "err");
    } finally {
      setBusy(false);
    }
  };

  // ---- shop settings ---------------------------------------------------------------------------------------------------------
  const [form, setForm] = useState(null);
  const openSettings = () => {
    setForm({ ...Object.fromEntries(["leadDays", "safetyDays", "cycleDays", "lookbackDays"].map((k) => [k, String(policy[k])])), earlyWarning: policy.earlyWarning === true, approvalLimit: approvalLimit ? String(approvalLimit) : "" });
    setShowSettings(true);
  };
  const saveSettings = async () => {
    const lim = { leadDays: [0, 365], safetyDays: [0, 365], cycleDays: [1, 365], lookbackDays: [14, 730] };
    const names = { leadDays: L("সাপ্লায়ার আনতে দিন", "Supplier lead days"), safetyDays: L("নিরাপত্তা দিন", "Safety days"), cycleDays: L("কত দিনের মাল কিনবেন", "Days of stock to buy"), lookbackDays: L("বিক্রির হিসাব", "Sales history (days)") };
    const next = {};
    for (const k of Object.keys(lim)) {
      const v = String(form[k]).trim();
      if (!/^\d+$/.test(v) || Number(v) < lim[k][0] || Number(v) > lim[k][1]) return toast?.(L(`${names[k]}: ${lim[k][0]} থেকে ${lim[k][1]} এর মধ্যে পূর্ণসংখ্যা দিন`, `${names[k]}: enter a whole number from ${lim[k][0]} to ${lim[k][1]}`), "err");
      next[k] = Number(v);
    }
    const limit = String(form.approvalLimit).trim() === "" ? 0 : Number(String(form.approvalLimit).replace(/,/g, ""));
    if (!Number.isFinite(limit) || limit < 0) return toast?.(L("অনুমোদন সীমা ০ বা তার বেশি দিন", "The approval limit must be 0 or more"), "err");
    try {
      const updated = await saveShopRecord(shopId, { reorderPolicy: { ...next, earlyWarning: form.earlyWarning === true }, poApprovalLimit: limit }, { ownerUid: user?.uid || shop?.ownerUid, profile, user });
      onShopUpdated?.(updated);
      toast?.(L("সেটিং সেভ হয়েছে", "Settings saved"));
      setShowSettings(false);
      refresh();
    } catch (e) { toast?.(e?.message || String(e), "err"); }
  };
  const setF = (k, v) => setForm((f) => ({ ...f, [k]: v }));
  const defaults = POLICY_DEFAULTS;

  const canEditRows = canCreateOrder && !!makeNo;
  return (
    <div ref={rootRef} className="si-root" style={fitH ? { height: fitH } : undefined}>
      <style>{PM_CSS}</style>
      <style>{SI_CSS}</style>
      <style>{RO_CSS}</style>
      <datalist id="ro-vendors">{vendorList.map((v) => <option key={v.id} value={v.vendorName} />)}</datalist>
      <div className="pm-reference-title">
        <strong> {L("স্টক কম / রি-অর্ডার", "Low Stock / Reorder")}</strong>
        <span>{fmtDay(today)}</span>
      </div>
      <div className="si-toolbar">
        {canEditRows && <button type="button" className="pm-btn pm-btn--primary" onClick={createPurchaseOrders} disabled={busy || !checkedRows.length}>{busy ? L("তৈরি হচ্ছে…", "Creating…") : L(`পারচেজ অর্ডার তৈরি (${checkedRows.length})`, `Create purchase orders (${checkedRows.length})`)}</button>}
        {canPrint && <button type="button" className="pm-btn-secondary" onClick={print} disabled={!shown.length}> {L("প্রিন্ট", "Print")}</button>}
        {canPrint && <button type="button" className="pm-btn-secondary" onClick={exportCsv} disabled={!shown.length}> Excel</button>}
        <button type="button" className="pm-btn-secondary" onClick={copyList} disabled={!shown.length}>{L("তালিকা কপি", "Copy list")}</button>
        <button type="button" className="pm-btn-secondary" onClick={refresh}> {L("রিফ্রেশ", "Refresh")}</button>
        {isOwner && <button type="button" className="pm-btn-secondary" onClick={() => (showSettings ? setShowSettings(false) : openSettings())}>{L("সেটিং", "Settings")}</button>}
        <span className="si-toolbar-gap" />
        <input className="pm-input" style={{ width: mobile ? "100%" : 200 }} value={search} onChange={(e) => setSearch(e.target.value)} placeholder={L("নাম, কোড, ব্র্যান্ড বা র‍্যাক", "Name, code, brand or rack")} />
        {categories.length > 0 && (
          <select className="pm-input" style={{ width: mobile ? "100%" : 150 }} value={category} onChange={(e) => setCategory(e.target.value)}>
            <option value="">{L("সব ক্যাটাগরি", "All categories")}</option>
            {categories.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
        )}
        <select className="pm-input" style={{ width: mobile ? "100%" : 150 }} value={sortBy} onChange={(e) => setSortBy(e.target.value)} title={L("সাজানো", "Sort")}>
          <option value="urgency">{L("জরুরি আগে", "Most urgent first")}</option>
          <option value="supplier">{L("সাপ্লায়ার অনুযায়ী", "By supplier")}</option>
          <option value="name">{L("নাম অনুযায়ী", "By name")}</option>
        </select>
        <label className="pm-check"><input type="checkbox" checked={onlyOut} onChange={(e) => setOnlyOut(e.target.checked)} /> {L("শুধু স্টক শেষ", "Out of stock only")}</label>
      </div>
      {showSettings && form && (
        <div className="ro-panel">
          <div style={{ fontWeight: 700, marginBottom: 6 }}>{L("কেনার পরিকল্পনা - দোকানের সেটিং", "Buying plan - shop settings")}</div>
          <label>{L("সাপ্লায়ার আনতে দিন", "Supplier lead days")}<input className="ro-in" inputMode="numeric" value={form.leadDays} onChange={(e) => setF("leadDays", e.target.value)} /><span className="ro-sub">{L("ডিফল্ট", "default")} {defaults.leadDays}</span></label>
          <label>{L("নিরাপত্তা দিন", "Safety days")}<input className="ro-in" inputMode="numeric" value={form.safetyDays} onChange={(e) => setF("safetyDays", e.target.value)} /><span className="ro-sub">{L("ডিফল্ট", "default")} {defaults.safetyDays}</span></label>
          <label>{L("কত দিনের মাল কিনবেন", "Days of stock to buy")}<input className="ro-in" inputMode="numeric" value={form.cycleDays} onChange={(e) => setF("cycleDays", e.target.value)} /><span className="ro-sub">{L("ডিফল্ট", "default")} {defaults.cycleDays}</span></label>
          <label>{L("বিক্রির হিসাব কত দিনের", "Sales history (days)")}<input className="ro-in" inputMode="numeric" value={form.lookbackDays} onChange={(e) => setF("lookbackDays", e.target.value)} /><span className="ro-sub">{L("ডিফল্ট", "default")} {defaults.lookbackDays}</span></label>
          <label>{L(`অনুমোদন সীমা (${cur})`, `Approval limit (${cur})`)}<input className="ro-in" inputMode="decimal" value={form.approvalLimit} onChange={(e) => setF("approvalLimit", e.target.value)} placeholder="0" /><span className="ro-sub">{L("০ = দরকার নেই", "0 = not needed")}</span></label>
          <div style={{ margin: "6px 0" }}>
            <label className="pm-check" style={{ flexDirection: "row", alignItems: "center", gap: 6, fontSize: 12.5 }}><input type="checkbox" checked={form.earlyWarning} onChange={(e) => setF("earlyWarning", e.target.checked)} />
              {L("লেভেলের উপরে থাকলেও তালিকায় আনুন, যদি বিক্রির হারে নতুন মাল আসার আগেই স্টক শেষ হয়ে যায়", "Also list a product above its level when, at the current sales rate, it runs out before a new order can arrive")}</label>
          </div>
          <button type="button" className="pm-btn pm-btn--primary" onClick={saveSettings}>{L("সেভ", "Save")}</button>{" "}
          <button type="button" className="pm-btn-secondary" onClick={() => setShowSettings(false)}>{L("বন্ধ", "Close")}</button>
          <div className="ro-sub" style={{ marginTop: 6 }}>{L("অটোমেটিক পণ্যের রি-অর্ডার পয়েন্ট = গড় দৈনিক বিক্রি x (আনতে দিন + নিরাপত্তা দিন)। পণ্যের নিজস্ব দিন থাকলে সেটাই চলে। অনুমোদন সীমার বেশি টাকার অর্ডার মালিক ছাড়া অন্য কেউ বানালে মালিকের অনুমোদন লাগে।", "An automatic product's reorder point = average daily sales x (lead days + safety days); days set on the product win. An order above the approval limit made by anyone but the owner needs the owner's approval.")}</div>
        </div>
      )}
      {loaded && (
        <div className="si-kpis">
          <div className="si-kpi"><span>{L("রি-অর্ডার দরকার", "To reorder")}</span><b style={{ color: rows.length ? "#b45309" : "#15803d" }}>{rows.length}</b></div>
          <div className="si-kpi"><span>{L("জরুরি", "Urgent")}</span><b style={{ color: urgentCount ? "#b91c1c" : undefined }}>{urgentCount}</b></div>
          <div className="si-kpi"><span>{L("স্টক শেষ", "Out of stock")}</span><b style={{ color: outCount ? "#b91c1c" : undefined }}>{outCount}</b></div>
          <div className="si-kpi"><span>{L("অর্ডার দেওয়া আছে", "Already on order")}</span><b>{covered.length}</b></div>
          <div className="si-kpi"><span>{L("টিক করা অর্ডারের মূল্য", "Ticked order value")}</span><b>{cur} {fm(estimate)}</b></div>
        </div>
      )}
      <div className="si-body">
        {error && <div className="si-paid-box is-due">{L("স্টক পড়া যায়নি: ", "Could not read stock: ")}{error}</div>}
        {result && (
          <div className="ro-panel">
            <div style={{ fontWeight: 700 }}>{L("ফলাফল", "Result")}</div>
            {result.created.map((o) => (
              <div key={o.id}>{o.orderNo} - {o.vendorName} - {o.items.length} {L("পণ্য", "item(s)")} - {cur} {fm(o.grandTotal)}{o.approval === "pending" ? ` - ${L("মালিকের অনুমোদনের অপেক্ষায়", "waiting for the owner's approval")}` : ""}</div>
            ))}
            {result.failed.map((f, i) => <div key={i} style={{ color: "#b91c1c" }}>{f.group.vendorName}: {L("সেভ হয়নি", "not saved")} - {f.error}</div>)}
            <div style={{ marginTop: 6 }}>
              {onOpenOrders && result.created.length > 0 && <button type="button" className="pm-btn pm-btn--primary" onClick={onOpenOrders}>{L("পারচেজ অর্ডার খুলুন", "Open Purchase Orders")}</button>}{" "}
              <button type="button" className="pm-btn-secondary" onClick={() => setResult(null)}>{L("বন্ধ", "Close")}</button>
            </div>
          </div>
        )}
        {!loaded && !error && <div className="si-empty">{L("লোড হচ্ছে…", "Loading…")}</div>}
        {loaded && !watchedCount && <div className="si-empty">{L("কোনো পণ্যে রি-অর্ডার লেভেল দেওয়া নেই। প্রোডাক্ট মাস্টারে \"Reorder Level\" থেকে সর্বনিম্ন স্টক দিন, অথবা অটোমেটিক মোড বেছে নিন।", "No product has a reorder level yet. Set the minimum stock under \"Reorder Level\" on the product master, or choose the automatic mode.")}</div>}
        {loaded && watchedCount > 0 && !shown.length && <div className="si-empty">{rows.length ? L("এই ফিল্টারে কিছু নেই", "Nothing matches the filter") : L("সব পণ্য রি-অর্ডার লেভেলের উপরে আছে", "Every product is above its reorder level")}</div>}
        {shown.length > 0 && canEditRows && (
          <div className="ro-panel" style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center" }}>
            <button type="button" className="pm-btn-secondary" onClick={() => checkAll(true)}>{L("সব টিক", "Tick all")}</button>
            <button type="button" className="pm-btn-secondary" onClick={() => checkAll(false)}>{L("সব বাদ", "Untick all")}</button>
            <span className="ro-sub">|</span>
            <span>{L("টিক করা সারির সাপ্লায়ার:", "Supplier for the ticked rows:")}</span>
            <input className="pm-input" list="ro-vendors" style={{ width: mobile ? "100%" : 200 }} value={bulkVendor} onChange={(e) => setBulkVendor(e.target.value)} placeholder={L("সাপ্লায়ারের নাম", "Supplier name")} />
            <button type="button" className="pm-btn-secondary" onClick={applyBulkVendor}>{L("বসান", "Apply")}</button>
            {plan.groups.length > 0 && <span className="ro-sub">{L(`${plan.groups.length}টি অর্ডার: `, `${plan.groups.length} order(s): `)}{plan.groups.map((g) => `${g.vendorName} (${g.items.length})`).join(", ")}</span>}
          </div>
        )}
        {shown.length > 0 && (
          <div style={{ overflow: "auto" }}>
            <table className="ro-table">
              <thead><tr>
                {canEditRows && <th />}
                {!mobile && <th>{L("কোড", "Code")}</th>}<th>{L("পণ্য", "Product")}</th><th>{L("অবস্থা", "Status")}</th>
                <th className="num">{L("স্টক", "In stock")}</th>{!mobile && <th className="num">{L("অর্ডারে আছে", "On order")}</th>}
                <th className="num">{L("কতদিন চলবে", "Lasts")}</th>{!mobile && <th className="num">{L("রি-অর্ডার লেভেল", "Reorder level")}</th>}
                {canEditRows && <th>{L("সাপ্লায়ার", "Supplier")}</th>}{canEditRows && !mobile && <th className="num">{L("রেট", "Rate")}</th>}
                <th className="num">{L("কিনুন", "Buy")}</th>
              </tr></thead>
              <tbody>
                {shown.map((r) => {
                  const v = vendorOf(r);
                  const e = edit[r.id] || {};
                  const choices = canEditRows ? choicesFor(r) : [];
                  const key = vendorKeyOf(v.vendorId, v.vendorName);
                  const known = choices.some((c) => c.key === key);
                  const typed = e.other === true || (v.vendorName && !known);
                  return (
                    <tr key={r.id} className={`${canEditRows && !isChecked(r) ? "is-off" : ""} ${badIds.has(r.id) ? "is-bad" : ""}`} title={whyText(r, bn)}>
                      {canEditRows && <td><input type="checkbox" checked={isChecked(r)} onChange={(ev) => setRow(r.id, { checked: ev.target.checked })} aria-label={r.name} /></td>}
                      {!mobile && <td>{r.code}</td>}
                      <td className="si-strong">
                        {onOpenProduct ? <button type="button" className="ro-open" onClick={() => onOpenProduct(r.id)} title={L("পণ্য খুলুন", "Open the product")}>{r.name}</button> : r.name}
                        {r.reserved > 0 && <div className="ro-sub">{L(`${r.reserved} ${r.unit} সেলস অর্ডারে বরাদ্দ`, `${r.reserved} ${r.unit} promised on sales orders`)}</div>}
                        {r.onOrderNos.length > 0 && <div className="ro-sub">{L("অর্ডারে:", "On order:")} {r.onOrderNos.join(", ")}</div>}
                      </td>
                      <td><span className="ro-badge" style={{ background: urgencyColor(r.urgency) }}>{urgencyLabel(r.urgency, bn)}</span></td>
                      <td className="num" style={{ color: r.out ? "#b91c1c" : "#b45309", fontWeight: 700 }}>{r.stock} {r.unit}</td>
                      {!mobile && <td className="num">{r.onOrder > 0 ? `${r.onOrder} ${r.unit}` : ""}</td>}
                      <td className="num" style={{ color: urgencyColor(r.urgency), fontWeight: 600 }}>{r.out ? "-" : daysLeftText(r, bn)}</td>
                      {!mobile && <td className="num">{r.min}{r.mode === "auto" ? <div className="ro-sub">{L("অটো", "auto")}</div> : null}</td>}
                      {canEditRows && (
                        <td>
                          {typed ? (
                            <span style={{ whiteSpace: "nowrap" }}><input className="ro-in" list="ro-vendors" value={v.vendorName} onChange={(ev) => typeSupplier(r, ev.target.value)} placeholder={L("সাপ্লায়ার", "Supplier")} style={{ width: 130 }} /> <button type="button" className="ro-open" onClick={() => setRow(r.id, { other: false })} title={L("তালিকা থেকে বাছুন", "Pick from the list")}>{L("তালিকা", "List")}</button></span>
                          ) : (
                            <select className="ro-in" value={known ? key : ""} onChange={(ev) => chooseSupplier(r, ev.target.value)} style={{ width: 170 }}>
                              <option value="">{L("- সাপ্লায়ার বাছুন -", "- pick supplier -")}</option>
                              {choices.map((c) => <option key={c.key} value={c.key}>{c.label}</option>)}
                              <option value={OTHER}>{L("অন্য সাপ্লায়ার...", "Another supplier...")}</option>
                            </select>
                          )}
                        </td>
                      )}
                      {canEditRows && !mobile && <td className="num"><input className="ro-in num" inputMode="decimal" value={costFor(r, v)} onChange={(ev) => setRow(r.id, { cost: ev.target.value })} aria-label={L("রেট", "Rate")} /></td>}
                      <td className="num">
                        {canEditRows ? <input className="ro-in num" inputMode="decimal" value={qtyOf(r)} onChange={(ev) => setRow(r.id, { qty: ev.target.value })} aria-label={L("পরিমাণ", "Quantity")} /> : <b>{r.suggest}</b>}
                        <span className="ro-sub"> {r.unit}</span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        {covered.length > 0 && (
          <div style={{ marginTop: 10 }}>
            <button type="button" className="pm-btn-secondary" onClick={() => setShowCovered((v) => !v)}>
              {showCovered ? L("লুকান", "Hide") : L("দেখুন", "Show")}: {L(`অর্ডার দেওয়া আছে (${covered.length})`, `Already on order (${covered.length})`)}
            </button>
            {showCovered && (
              <table className="ro-table" style={{ marginTop: 6 }}>
                <thead><tr><th>{L("পণ্য", "Product")}</th><th className="num">{L("স্টক", "In stock")}</th><th className="num">{L("অর্ডারে আছে", "On order")}</th><th>{L("অর্ডার নং", "Order no.")}</th><th className="num">{L("কতদিন চলবে", "Lasts")}</th></tr></thead>
                <tbody>
                  {covered.map((r) => (
                    <tr key={r.id}>
                      <td className="si-strong">{productById.get(r.id)?.name || r.name}</td>
                      <td className="num">{r.stock} {r.unit}</td><td className="num">{r.onOrder} {r.unit}</td><td>{r.onOrderNos.join(", ")}</td>
                      <td className="num">{r.out ? "-" : daysLeftText(r, bn)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        )}
        <div className="si-note">
          {L(
            "স্টক = স্টক হাবের একই হিসাব। যে মাল অর্ডার দেওয়া আছে কিন্তু আসেনি তা হিসাবে ধরা হয় (তাই একই পণ্য দ্বিতীয়বার আসে না); সেলস অর্ডারে বরাদ্দ মাল বাদ যায়। \"কতদিন চলবে\" = গত কয়েক মাসের গড় বিক্রি থেকে। কিনুন = পণ্যের রি-অর্ডার Qty, না থাকলে সর্বোচ্চ লেভেল পর্যন্ত, না থাকলে হিসাব করা পরিমাণ। টিক করে সাপ্লায়ার ও পরিমাণ ঠিক করুন, তারপর \"পারচেজ অর্ডার তৈরি\" - সাপ্লায়ার অনুযায়ী আলাদা অর্ডার হবে; অর্ডার তৈরি হলেই কিছু পাঠানো হয় না। \"তালিকা কপি\" শুধু কপি করে।",
            "Stock = the same count as the Stock Hub. Goods already ordered but not yet received count (so a product is not suggested twice); goods promised on sales orders do not. \"Lasts\" comes from the average sales of the last months. Buy = the product's reorder quantity, else up to its maximum level, else the calculated quantity. Tick the rows, set the supplier and quantity, then \"Create purchase orders\" - one order per supplier. Creating an order sends nothing to the supplier. \"Copy list\" only copies."
          )}
        </div>
      </div>
    </div>
  );
}
