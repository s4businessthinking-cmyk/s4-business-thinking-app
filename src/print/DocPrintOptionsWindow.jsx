import React, { useState } from "react";
import { Modal, C, btn, inp, lbl } from "../sales-invoice/SalesInvoiceDesktopForm.jsx";
import { defaultDocPrintTexts, loadDocPrintOptions, saveDocPrintOptions } from "./docPrintOptions.js";
import { loadPrintSettings } from "./printSettings.js";

const TITLES = {
  po: ["পারচেজ অর্ডার", "Purchase Order"],
  grn: ["মাল গ্রহণ", "Goods Received"],
  so: ["সেলস অর্ডার", "Sales Order"],
  quote: ["কোটেশন", "Quotation"],
};

/** Print Options for one kind of document: what to leave off the page, plus the covering letter and terms. */
export default function DocPrintOptionsWindow({ kind = "po", lang = "en", onClose, onSaved }) {
  const bn = lang === "bn";
  const L = (b, e) => (bn ? b : e);
  const supplierSide = kind === "po" || kind === "grn";
  const [opt, setOpt] = useState(() => {
    const o = loadDocPrintOptions(kind);
    return { ...o, showPreview: o.showPreview ?? loadPrintSettings().showPreview !== false };
  });
  const set = (k, v) => setOpt((o) => ({ ...o, [k]: v }));

  const checks = [
    ["showPreview", L("প্রিন্ট প্রিভিউ দেখান", "Display Print Preview"), null],
    ["hideCompany", L("কোম্পানির নাম ও ঠিকানা লুকান", "Hide Company Name & Address"), L("লেটারহেডে ছাপলে এটা টিক দিন", "Tick this option when the company's letter head is used for printing")],
    ["hideParty", supplierSide ? L("সাপ্লায়ারের নাম ও ঠিকানা লুকান", "Hide Supplier Name & Address") : L("কাস্টমারের নাম ও ঠিকানা লুকান", "Hide Customer Name & Address"), null],
    ["hideBrand", L("ব্র্যান্ড লুকান", "Hide Brand"), null],
    ["hideCode", L("কোড / মডেল লুকান", "Hide Code / Model"), null],
    ...(kind === "grn" ? [] : [["hideTax", L("ট্যাক্স % ও ট্যাক্স টাকা লুকান", "Hide Tax% and Tax Amount"), null]]),
    ["hideRateAmount", L("দাম ও টাকার অঙ্ক লুকান", "Hide Rate and Amount"), null],
    ["hideRemarks", L("মন্তব্য লুকান", "Hide Remarks"), null],
    ["printCurrency", L("মোটের সাথে কারেন্সি লিখুন", "Print Currency Symbol"), null],
  ];

  const loadDefaults = () => setOpt((o) => ({ ...o, ...defaultDocPrintTexts(kind, lang) }));
  const ok = () => {
    // Preview only becomes this document's own choice when it differs from Print Settings; otherwise it keeps following them.
    const globalPreview = loadPrintSettings().showPreview !== false;
    const saved = saveDocPrintOptions(kind, { ...opt, showPreview: opt.showPreview === globalPreview ? null : opt.showPreview });
    onSaved?.(saved);
    onClose?.();
  };

  const area = { ...inp(), height: 90, padding: 6, resize: "vertical", fontFamily: "inherit", lineHeight: 1.35, width: "100%" };
  const panel = { border: `1px solid ${C.border}`, background: "#fbf3df", borderRadius: 3, padding: 10, display: "flex", flexDirection: "column", gap: 8 };
  const heading = { fontSize: 11, fontWeight: 800, letterSpacing: 0.4, textTransform: "uppercase", color: "#1e3a8a", borderBottom: `1px solid ${C.border}`, paddingBottom: 4 };

  return (
    <Modal title={`${L("প্রিন্ট অপশন", "PRINT OPTIONS")} [${TITLES[kind]?.[bn ? 0 : 1] || ""}]`} onClose={onClose} width={860}>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(290px, 1fr))", gap: 12, alignItems: "stretch" }}>
        {/* Left: what to print */}
        <div style={panel}>
          <div style={heading}>{L("কী ছাপবে", "What to print")}</div>
          {checks.map(([key, label, hint]) => (
            <div key={key}>
              <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 12.5, fontWeight: 700, color: C.label, cursor: "pointer" }}>
                <input type="checkbox" checked={!!opt[key]} onChange={(e) => set(key, e.target.checked)} />
                {label}
              </label>
              {hint && <div style={{ marginLeft: 24, fontSize: 11, color: "#1e3a8a" }}>{hint}</div>}
            </div>
          ))}
        </div>

        {/* Right: covering letter and terms */}
        <div style={panel}>
          <div style={{ ...heading, display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <span>{L("চিঠি ও শর্তাবলী", "Letter and terms")}</span>
            <button type="button" style={btn("#e7eef9", C.label, { height: 22 })} onClick={loadDefaults}>{L("ডিফল্ট দিন", "Load Default Values")}</button>
          </div>
          <div>
            <div style={{ ...lbl, fontSize: 12, marginBottom: 2 }}>{L("সম্বোধন", "Salutation")}</div>
            <input style={{ ...inp(), width: "100%" }} value={opt.salutation} onChange={(e) => set("salutation", e.target.value)} />
          </div>
          <div>
            <div style={{ ...lbl, fontSize: 12, marginBottom: 2 }}>{L("কভারিং লেটারের লেখা", "Body of Covering Letter")}</div>
            <textarea style={area} value={opt.body} onChange={(e) => set("body", e.target.value)} />
          </div>
          <div>
            <div style={{ ...lbl, fontSize: 12, marginBottom: 2 }}>{L("শর্তাবলী (যদি থাকে)", "Terms and Conditions if any")}</div>
            <textarea style={{ ...area, height: 110 }} value={opt.terms} onChange={(e) => set("terms", e.target.value)} />
          </div>
        </div>
      </div>

      <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 10 }}>
        <button type="button" style={btn("#15803d", "#fff", { width: 90 })} onClick={ok}>OK</button>
        <button type="button" style={btn("#e7eef9", C.label, { width: 90 })} onClick={onClose}>{L("বাতিল", "Cancel")}</button>
      </div>
    </Modal>
  );
}
