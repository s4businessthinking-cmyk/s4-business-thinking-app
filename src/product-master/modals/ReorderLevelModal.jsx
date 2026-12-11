import React, { useMemo, useState } from "react";
import Modal from "../Modal";
import { reorderPolicyOf } from "../../inventory/replenish.js";

// Reorder settings of one product: the levels, how the reorder point is decided (typed by hand, or worked out from
// the sales rate and the supplier lead time), and the supplier the purchase suggestion starts with.
export default function ReorderLevelModal({ form, upd, onClose, notify, lang = "en", vendors = [], shop = null }) {
  const L = (bn, en) => (lang === "bn" ? bn : en);
  const policy = useMemo(() => reorderPolicyOf(shop), [shop]);
  const [mode, setMode] = useState(form.reorderMode === "auto" ? "auto" : "manual");
  const [minLevel, setMinLevel] = useState(form.reorderMin || "");
  const [maxLevel, setMaxLevel] = useState(form.reorderMax || "");
  const [reorderQty, setReorderQty] = useState(form.reorderQty || "");
  const [lead, setLead] = useState(form.leadTimeDays ?? "");
  const [safety, setSafety] = useState(form.safetyDays ?? "");
  const [vendorId, setVendorId] = useState(form.preferredVendorId || "");
  const vendorList = useMemo(() => (vendors || []).filter((v) => v?.id && !v.isDeleted && v.vendorName).slice().sort((a, b) => String(a.vendorName).localeCompare(String(b.vendorName))), [vendors]);
  const known = !vendorId || vendorList.some((v) => v.id === vendorId);

  function save() {
    const parse = (v) => (String(v).trim() === "" ? 0 : Number(String(v).trim()));
    const min = parse(minLevel), max = parse(maxLevel), qty = parse(reorderQty);
    if ([min, max, qty].some((n) => !Number.isFinite(n) || n < 0)) return notify(L("০ বা তার বেশি সংখ্যা দিন", "Enter numbers of 0 or more"), "err");
    if (max > 0 && min > max) return notify(L("সর্বনিম্ন স্টক সর্বোচ্চ স্টকের বেশি হতে পারবে না", "Min Stock Level cannot be more than Max Stock Level"), "err");
    const days = (v) => String(v).trim();
    for (const v of [lead, safety]) {
      const d = days(v);
      if (d !== "" && (!/^\d+$/.test(d) || Number(d) > 365)) return notify(L("দিনের সংখ্যা ০ থেকে ৩৬৫ এর মধ্যে পূর্ণসংখ্যা দিন", "Days must be a whole number from 0 to 365"), "err");
    }
    if (mode === "manual" && min <= 0 && (max > 0 || qty > 0)) return notify(L("ম্যানুয়াল মোডে সর্বনিম্ন স্টক লেভেল দিন, না হলে পণ্যটি তালিকায় আসবে না", "In manual mode enter a Min Stock Level, otherwise the product is never listed"), "err");
    const vendor = vendorList.find((v) => v.id === vendorId);
    upd("reorderMode", mode);
    upd("reorderMin", String(minLevel).trim());
    upd("reorderMax", String(maxLevel).trim());
    upd("reorderQty", String(reorderQty).trim());
    upd("leadTimeDays", days(lead));
    upd("safetyDays", days(safety));
    upd("preferredVendorId", vendorId);
    upd("preferredVendorName", vendor ? vendor.vendorName : (vendorId ? form.preferredVendorName || "" : ""));
    notify(L("রি-অর্ডার সেটিং বসানো হয়েছে - সংরক্ষণ করতে Save চাপুন", "Reorder settings set - press Save to store them"));
    onClose();
  }

  const pick = (value, bn, en, hintBn, hintEn) => (
    <label style={{ display: "flex", gap: 8, alignItems: "flex-start", padding: "6px 0", cursor: "pointer" }}>
      <input type="radio" name="reorder-mode" checked={mode === value} onChange={() => setMode(value)} style={{ marginTop: 3 }} />
      <span><b>{L(bn, en)}</b><br /><span style={{ fontSize: 12, opacity: 0.75 }}>{L(hintBn, hintEn)}</span></span>
    </label>
  );
  const hint = { fontSize: 12, opacity: 0.7, marginTop: 3 };

  return (
    <Modal title={L("রি-অর্ডার সেটিং", "Reorder settings")} onClose={onClose} width="sm">
      <div className="pm-field">
        {pick("manual", "ম্যানুয়াল", "Manual", "আমি নিজে সর্বনিম্ন স্টক ঠিক করি।", "I type the minimum stock myself.")}
        {pick("auto", "অটোমেটিক (বিক্রির হার থেকে)", "Automatic (from sales)", "গড় দৈনিক বিক্রি x (সাপ্লাইয়ারের সময় + নিরাপত্তা দিন)। নিচের সর্বনিম্ন স্টক তার নিচে নামবে না।", "Average daily sales x (supplier days + safety days). The Min Stock Level below is the floor.")}
      </div>
      <div className="pm-field">
        <label className="pm-label">{mode === "auto" ? L("সর্বনিম্ন স্টক (এর নিচে নামবে না)", "Min Stock Level (never below)") : L("সর্বনিম্ন স্টক লেভেল", "Min Stock Level")}</label>
        <input className="pm-input" inputMode="decimal" value={minLevel} onChange={(e) => setMinLevel(e.target.value)} autoFocus />
      </div>
      <div className="pm-field">
        <label className="pm-label">{L("সর্বোচ্চ স্টক লেভেল", "Max Stock Level")}</label>
        <input className="pm-input" inputMode="decimal" value={maxLevel} onChange={(e) => setMaxLevel(e.target.value)} />
      </div>
      <div className="pm-field">
        <label className="pm-label">{L("রি-অর্ডার পরিমাণ", "Reorder Quantity")}</label>
        <input className="pm-input" inputMode="decimal" value={reorderQty} onChange={(e) => setReorderQty(e.target.value)} />
        <div style={hint}>{L("ফাঁকা রাখলে সর্বোচ্চ স্টক পর্যন্ত, না থাকলে অটো হিসাব।", "Leave empty to buy up to the Max level, or the automatic quantity.")}</div>
      </div>
      {mode === "auto" && (
        <div className="pm-field" style={{ display: "flex", gap: 10 }}>
          <div style={{ flex: 1 }}>
            <label className="pm-label">{L("সাপ্লাইয়ার আনতে কত দিন", "Supplier lead days")}</label>
            <input className="pm-input" inputMode="numeric" value={lead} placeholder={String(policy.leadDays)} onChange={(e) => setLead(e.target.value)} />
          </div>
          <div style={{ flex: 1 }}>
            <label className="pm-label">{L("নিরাপত্তা দিন", "Safety days")}</label>
            <input className="pm-input" inputMode="numeric" value={safety} placeholder={String(policy.safetyDays)} onChange={(e) => setSafety(e.target.value)} />
          </div>
        </div>
      )}
      {mode === "auto" && <div style={{ ...hint, margin: "-4px 0 8px" }}>{L(`ফাঁকা রাখলে দোকানের সেটিং (${policy.leadDays} + ${policy.safetyDays} দিন) ধরা হবে।`, `Left empty, the shop setting (${policy.leadDays} + ${policy.safetyDays} days) is used.`)}</div>}
      <div className="pm-field">
        <label className="pm-label">{L("পছন্দের সাপ্লাইয়ার", "Preferred supplier")}</label>
        <select className="pm-input" value={vendorId} onChange={(e) => setVendorId(e.target.value)}>
          <option value="">{L("- কেউ নয় (সর্বশেষ কেনা সাপ্লাইয়ার) -", "- None (the supplier of the last bill) -")}</option>
          {!known && <option value={vendorId}>{form.preferredVendorName || vendorId}</option>}
          {vendorList.map((v) => <option key={v.id} value={v.id}>{v.vendorName}</option>)}
        </select>
      </div>
      <div className="pm-window-foot">
        <button type="button" className="pm-btn-secondary" onClick={onClose}>{L("বাতিল", "Cancel")}</button>
        <button type="button" className="pm-btn" onClick={save}>{L("সংরক্ষণ", "Save")}</button>
      </div>
    </Modal>
  );
}
