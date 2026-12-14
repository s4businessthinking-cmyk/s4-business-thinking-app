import { useEffect, useRef, useState } from "react";
import { loadPrintSettings, savePrintSettings, hydratePrintSettingsFromDisk, PAPER_SIZES, canPickPrinter, listPrinters, printHtmlDocument } from "./printSettings.js";
import { loadWhatsappShareSettings, saveWhatsappShareSettings } from "../share/whatsappShareSettings.js";
import { useEscapeKey } from "../components/WindowChrome.jsx";
import { DESIGN_DOCS, TEMPLATES, SAMPLE_DATA, loadPrintDesign, savePrintDesign, savePrintDesignBestEffort, extractShopPrintDesign, hydratePrintDesignFromShop, renderLayoutDocument, imageFileToDataUrl } from "./printDesign.js";
import { saveShopRecord } from "../offline/shopService";
import PrintDesigner from "./PrintDesigner.jsx";
import { PM_COLORS } from "../product-master/pmStyles.js";
import { docModalTitleChrome } from "../sales-invoice/docDesktopLayout.js";

const C = {
  bg: PM_COLORS.body,
  panel: "#fffdf6",
  tab: PM_COLORS.body,
  border: PM_COLORS.border,
  bar: PM_COLORS.bar,
  text: PM_COLORS.text,
  legend: PM_COLORS.bar,
};
const font = "Tahoma, 'Segoe UI', Arial, sans-serif";

function Check({ checked, onChange, children, hint, disabled }) {
  return (
    <label style={{ display: "flex", alignItems: "flex-start", gap: 6, fontSize: 12, color: disabled ? "#6b7280" : C.text, cursor: disabled ? "default" : "pointer", padding: "3px 0", lineHeight: 1.35 }}>
      <input type="checkbox"checked={!!checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} style={{ width: 15, height: 15, margin: "1px 0 0", flexShrink: 0 }} />
      <span>{children}{hint && <b style={{ color: "#9a3412", marginLeft: 6 }}>{hint}</b>}</span>
    </label>
  );
}

// Two columns side by side on a desktop window; one under the other when the window is too narrow for both.
function Cols({ children }) {
  return <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(340px, 100%), 1fr))", gap: "0 10px", alignItems: "start" }}>{children}</div>;
}

function Group({ title, children }) {
  return (
    <fieldset style={{ border: `1px solid ${C.border}`, borderRadius: 2, padding: "6px 8px 8px", margin: "0 0 8px", background: C.panel }}>
      <legend style={{ fontSize: 12, fontWeight: 700, color: C.legend, padding: "0 4px" }}>{title}</legend>
      {children}
    </fieldset>
  );
}

const tabBtn = (active) => ({
  padding: "6px 14px", fontSize: 13, fontFamily: font, cursor: "pointer",
  borderTop: `1px solid ${C.border}`, borderLeft: `1px solid ${C.border}`, borderRight: `1px solid ${C.border}`,
  borderBottom: active ? `1px solid ${C.tab}` : `1px solid ${C.border}`,
  background: active ? C.tab : C.panel, color: C.text, fontWeight: active ? 700 : 400,
  borderRadius: "3px 3px 0 0", marginRight: 2, position: "relative", top: 1,
});

const winBtn = (primary) => ({
  minWidth: 84, padding: "7px 14px", fontSize: 13, fontFamily: font, cursor: "pointer", borderRadius: 3,
  border: "1px solid #41658e", color: C.text, fontWeight: primary ? 700 : 400,
  background: "linear-gradient(180deg,#f8fbff 0%,#d4e3f4 49%,#a8c5e6 51%,#e4effa 100%)",
});

function PaperPreview({ paper }) {
  const thermal = paper === "80mm" || paper === "58mm";
  const landscape = paper === "8x6";
  const w = thermal ? 46 : landscape ? 110 : 82;
  const h = thermal ? 120 : landscape ? 82 : 110;
  return (
    <div style={{ width: 120, height: 128, display: "flex", alignItems: "center", justifyContent: "center", background: "#fff", border: `1px solid ${C.border}`, flexShrink: 0 }}>
      <div style={{ width: w, height: h, border: "1px solid #6b7280", padding: 4, boxSizing: "border-box", display: "flex", flexDirection: "column", gap: 3 }}>
        <div style={{ height: 8, background: "#9ca3af" }} />
        {Array.from({ length: thermal ? 10 : 7 }).map((_, i) => <div key={i} style={{ height: 3, background: i % 3 === 0 ? "#cbd5e1" : "#e5e7eb" }} />)}
        <div style={{ marginTop: "auto", height: 6, width: "50%", alignSelf: "flex-end", background: "#9ca3af" }} />
      </div>
    </div>
  );
}

function PrinterSetup({ bn, billPrinter, barcodePrinter, chequePrinter, drawerPrinter, drawerPin, openDrawerAfterCash, onSet, onClose }) {
  const [printers, setPrinters] = useState(null);
  const [bill, setBill] = useState(billPrinter);
  const [barcode, setBarcode] = useState(barcodePrinter);
  const [cheque, setCheque] = useState(chequePrinter);
  const [drawer, setDrawer] = useState(drawerPrinter || "");
  const [pin, setPin] = useState(Number(drawerPin) === 5 ? 5 : 2);
  const [autoDrawer, setAutoDrawer] = useState(openDrawerAfterCash === true);
  const supported = canPickPrinter();
  useEscapeKey(onClose, { level: 4 });
  useEffect(() => { if (supported) listPrinters().then(setPrinters); }, [supported]);

  const testPrint = () => {
    const now = new Date().toLocaleString();
    printHtmlDocument(`<html><head><meta charset="UTF-8"></head><body style="font-family:Arial;padding:10px"><h3>S4 Business Thinking</h3><p>Printer test — ${bill}</p><p>${now}</p></body></html>`, { preview: false, printer: bill });
  };

  const select = (value, onChange) => (
    <select value={value} onChange={(e) => onChange(e.target.value)}
      style={{ width: "100%", height: 28, border: "1px solid #8797a9", fontFamily: font, fontSize: 13, background: "#fff" }}>
      <option value="">{bn ? "— প্রতিবার জিজ্ঞেস করো (প্রিন্ট ডায়ালগ) —" : "— Ask every time (print dialog) —"}</option>
      {(printers || []).map((p) => <option key={p.name} value={p.name}>{p.displayName}{p.isDefault ? (bn ? " (ডিফল্ট)" : " (default)") : ""}</option>)}
      {value && printers && !printers.some((p) => p.name === value) && <option value={value}>{value} {bn ? "(পাওয়া যাচ্ছে না)" : "(not found)"}</option>}
    </select>
  );

  return (
    <div style={{ position: "fixed", inset: 0, zIndex: 5100, background: "rgba(10,25,55,0.35)", display: "flex", alignItems: "center", justifyContent: "center", padding: 12 }}>
      <div style={{ width: "min(500px, 100%)", background: C.bg, border: `1px solid ${C.border}`, boxShadow: "0 16px 40px rgba(2,6,23,0.5)", fontFamily: font, color: C.text }}>
        <div style={{ ...docModalTitleChrome, padding: "4px 8px" }}>
          <strong style={{ color: "#064e22" }}>{bn ? "প্রিন্টার সেটআপ (PRINTER SETUP)" : "PRINTER SETUP"}</strong>
        </div>
        <div style={{ padding: 14, display: "grid", gap: 14 }}>
          {!supported ? (
            <div style={{ fontSize: 13, lineHeight: 1.5, background: "#fff7ed", border: "1px solid #f59e0b", padding: 10 }}>
              {bn
                ? "সরাসরি প্রিন্টার বেছে রাখা শুধু পিসির S4 অ্যাপে (Windows) কাজ করে। ওয়েবসাইট বা মোবাইলে প্রিন্ট করার সময় যে ডায়ালগ আসে সেখান থেকে প্রিন্টার বাছুন।"
                : "Choosing a printer works only in the S4 desktop app (Windows). On the website or mobile, pick the printer in the print dialog."}
            </div>
          ) : (
            <>
              <div style={{ display: "flex", gap: 12, alignItems: "center" }}>
                <div style={{ fontSize: 34, width: 56, textAlign: "center" }}></div>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontSize: 12, fontWeight: 700, marginBottom: 4 }}>{bn ? "বিল প্রিন্টার বাছুন" : "Select Bill Printer"}</div>
                  {printers === null ? <div style={{ fontSize: 12 }}>…</div> : select(bill, setBill)}
                </div>
              </div>
              <div style={{ display: "flex", gap: 12, alignItems: "center" }}>
                <div style={{ fontSize: 34, width: 56, textAlign: "center" }}></div>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontSize: 12, fontWeight: 700, marginBottom: 4 }}>{bn ? "বারকোড প্রিন্টার বাছুন" : "Select Barcode Printer"}</div>
                  {printers === null ? <div style={{ fontSize: 12 }}>…</div> : select(barcode, setBarcode)}
                </div>
              </div>
              <div style={{ display: "flex", gap: 12, alignItems: "center" }}>
                <div style={{ fontSize: 34, width: 56, textAlign: "center" }}></div>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontSize: 12, fontWeight: 700, marginBottom: 4 }}>{bn ? "চেক প্রিন্টার বাছুন" : "Select Cheque Printer"}</div>
                  {printers === null ? <div style={{ fontSize: 12 }}>…</div> : select(cheque, setCheque)}
                  <div style={{ fontSize: 11, color: "#1f2937", marginTop: 3 }}>
                    {bn ? "বেছে রাখলে চেক সরাসরি এই প্রিন্টারে চেকের মাপেই যাবে। খালি রাখলে আগের মতো প্রিন্ট ডায়ালগ আসবে।" : "When set, cheques go straight to this printer at the cheque's own size. Leave blank to get the print dialog as before."}
                  </div>
                </div>
              </div>
              <div style={{ display: "flex", gap: 12, alignItems: "flex-start" }}>
                <div style={{ fontSize: 34, width: 56, textAlign: "center" }}></div>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontSize: 12, fontWeight: 700, marginBottom: 4 }}>{bn ? "ক্যাশ ড্রয়ার প্রিন্টার (ESC/POS)" : "Cash drawer printer (ESC/POS)"}</div>
                  {printers === null ? <div style={{ fontSize: 12 }}>…</div> : select(drawer, setDrawer)}
                  <div style={{ display: "flex", flexWrap: "wrap", gap: 10, marginTop: 6, alignItems: "center" }}>
                    <label style={{ fontSize: 12, fontWeight: 700 }}>
                      {bn ? "কিক পিন" : "Kick pin"}{" "}
                      <select value={pin} onChange={(e) => setPin(Number(e.target.value) === 5 ? 5 : 2)}
                        style={{ height: 26, border: "1px solid #8797a9", fontFamily: font, fontSize: 12, marginLeft: 4 }}>
                        <option value={2}>2 (default)</option>
                        <option value={5}>5</option>
                      </select>
                    </label>
                    <label style={{ fontSize: 12, fontWeight: 700, display: "inline-flex", alignItems: "center", gap: 4 }}>
                      <input type="checkbox" checked={autoDrawer} onChange={(e) => setAutoDrawer(e.target.checked)} />
                      {bn ? "ক্যাশ সেলস সেভের পর ড্রয়ার খোলার চেষ্টা" : "Try open drawer after cash sales save"}
                    </label>
                  </div>
                  <div style={{ fontSize: 11, color: "#1f2937", marginTop: 3, lineHeight: 1.45 }}>
                    {bn
                      ? "খালি রাখলে বিল প্রিন্টার ব্যবহার হয়। ড্রয়ার শুধু Windows ডেস্কটপ অ্যাপে ESC/POS দিয়ে খোলে — ব্যর্থ হলে সত্যি এরর দেখাবে, মিথ্যা সফল নয়। বারকোড স্ক্যানার: Code বক্সে স্ক্যান + Enter; লাইন যোগের পর ফোকাস Code-এ ফিরে আসে।"
                      : "Leave blank to use the bill printer. Drawer opens only in the Windows desktop app via ESC/POS — failures show a real error, never a fake success. Barcode wedge: scan into Code + Enter; focus returns to Code after each line."}
                  </div>
                </div>
              </div>
              <div style={{ fontSize: 11, color: "#1f2937", lineHeight: 1.45 }}>
                {bn
                  ? "দ্রুত প্রিন্ট: বিল প্রিন্টার বেছে নিন এবং \"প্রিন্টের আগে বিল দেখাও\"টিক তুলে দিন — তাহলে প্রতিবার Windows প্রিন্ট ডায়ালগ (প্রিন্টার খোঁজা/কানেক্ট) আসবে না; বিল সরাসরি এই প্রিন্টারে যাবে। প্রিভিউ চালু থাকলে প্রতি বিলে ডায়ালগ খোলে, তাই সময় লাগে।"
                  : "Faster printing: pick the bill printer and turn off \"Show Bill Preview\" — then Windows will not open the print dialog (and re-scan/connect printers) on every bill; jobs go straight to this printer. With preview on, each bill opens the dialog, which is why it feels slow."}
              </div>
            </>
          )}
          <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, borderTop: "3px double #6b8f7a", paddingTop: 10 }}>
            {supported && bill && <button type="button"style={winBtn(false)} onClick={testPrint}>{bn ? "টেস্ট প্রিন্ট" : "Test Print"}</button>}
            {supported && <button type="button"style={winBtn(true)} onClick={() => { onSet({ billPrinter: bill, barcodePrinter: barcode, chequePrinter: cheque, drawerPrinter: drawer, drawerPin: pin, openDrawerAfterCash: autoDrawer }); onClose(); }}><u>S</u>et</button>}
            <button type="button"style={winBtn(false)} onClick={onClose}><u>C</u>lose</button>
          </div>
        </div>
      </div>
    </div>
  );
}

function DocTab({ title, doc, setDoc, isTax, bn }) {
  const set = (k, v) => setDoc({ ...doc, [k]: v });
  return (
    <Cols>
      <Group title={bn ? `${title} — প্রিন্ট অপশন` : `Print Options for ${title}`}>
        <Check checked={doc.preprinted} onChange={(v) => set("preprinted", v)}>
          {bn ? "আগে থেকে ছাপানো প্যাড (Pre-printed form) ব্যবহার করি — দোকানের নাম/ঠিকানা প্রিন্ট হবে না" : "Tick if Pre-Printed form is used (company information is not printed)"}
        </Check>
        <Check checked={doc.fullPage !== false} onChange={(v) => set("fullPage", v)}>
          {bn ? "আইটেম কম হলেও বিল পুরো পাতা জুড়ে প্রিন্ট হবে (টোটাল ও স্বাক্ষর পাতার নিচে) — থার্মাল রোলে প্রযোজ্য নয়" : "Print the bill on the full page even with few items (totals and signatures at the bottom); not for thermal rolls"}
        </Check>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "flex-end", gap: 8, marginTop: 6 }}>
          <span style={{ fontSize: 12, fontWeight: 700 }}>{bn ? "কয়টা কপি প্রিন্ট হবে:" : "No. of Copies to Print :"}</span>
          <input type="number"min={1} max={10} value={doc.copies}
            onChange={(e) => set("copies", Math.max(1, Math.min(10, parseInt(e.target.value, 10) || 1)))}
            style={{ width: 70, height: 26, border: "1px solid #8797a9", textAlign: "right", fontFamily: font, fontSize: 13, padding: "0 6px" }} />
        </div>
      </Group>
      <Group title={bn ? "প্রিন্ট সেটিংস" : "Windows Print Settings"}>
        <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 10 }}>
          <span style={{ fontSize: 12, fontWeight: 700, minWidth: 80 }}>{bn ? "কাগজের মাপ:" : "Paper Size :"}</span>
          <select value={doc.paper} onChange={(e) => set("paper", e.target.value)}
            style={{ flex: 1, height: 28, border: "1px solid #8797a9", fontFamily: font, fontSize: 13, background: "#fff" }}>
            {PAPER_SIZES.map((p) => <option key={p.key} value={p.key}>{p.label}</option>)}
          </select>
        </div>
        <div style={{ display: "flex", gap: 12, flexWrap: "wrap" }}>
          <PaperPreview paper={doc.paper} />
          <div style={{ flex: "1 1 180px", minWidth: 0 }}>
            <div style={{ fontSize: 12, fontWeight: 700, marginBottom: 4 }}>{bn ? "ইনভয়েসের ভাষা" : "Invoice Language"}</div>
            <div style={{ border: "1px solid #8797a9", background: "#fff" }}>
              {[["app", bn ? "অ্যাপের ভাষা অনুযায়ী" : "Same as app"], ["en", "English Only"], ["bn", "বাংলা (Bangla Only)"]].map(([k, label]) => (
                <button key={k} type="button"onClick={() => set("language", k)}
                  style={{ display: "block", width: "100%", textAlign: "left", padding: "5px 8px", border: 0, fontFamily: font, fontSize: 13, cursor: "pointer", background: doc.language === k ? "#0a64d8" : "#fff", color: doc.language === k ? "#fff" : C.text }}>
                  {label}
                </button>
              ))}
            </div>
            <div style={{ marginTop: 10 }}>
              {isTax && (
                <Check checked={doc.hideVatDiscCols} onChange={(v) => set("hideVatDiscCols", v)}>
                  {bn ? "VAT ও ছাড়ের কলাম লুকান, মোট VAT ও মোট ছাড় নিচে দেখান" : "Hide VAT and Discount Columns and Print Total VAT and Total Discount in the Bottom"}
                </Check>
              )}
              <Check checked={doc.printDiscount !== false} onChange={(v) => set("printDiscount", v)}>
                {bn ? "বিলে ছাড় (Discount) দেখাও" : "Print Discount in Bill"}
              </Check>
              <Check checked={doc.printRoundOff !== false} onChange={(v) => set("printRoundOff", v)}>
                {bn ? "বিলে Round Off দেখাও" : "Print Round Off in Bill"}
              </Check>
            </div>
          </div>
        </div>
      </Group>
    </Cols>
  );
}

function DesignPreview({ html }) {
  return (
    <div style={{ width: 410, height: 560, overflow: "hidden", background: "#fff", border: `1px solid ${C.border}`, flexShrink: 0, position: "relative" }}>
      <iframe title="preview"srcDoc={html.replace("</head>", "<style>.no-print{display:none!important}body{padding:10px!important}</style></head>")} sandbox=""
        style={{ width: 820, height: 1120, border: 0, transform: "scale(0.5)", transformOrigin: "0 0", pointerEvents: "none" }} />
    </div>
  );
}

function DesignTab({ bn, design, setDesign, previewHtml, onOpenDesigner }) {
  const [doc, setDoc] = useState("invoice");
  const style = design.style[doc];
  const layout = design.layout[doc];
  const setStyle = (k, v) => setDesign((d) => ({ ...d, style: { ...d.style, [doc]: { ...d.style[doc], [k]: v } } }));
  const tpl = TEMPLATES.find((t) => t.key === style.template) || TEMPLATES[0];

  const uploadLogo = async (file) => {
    if (!file) return;
    try { setStyle("logo", await imageFileToDataUrl(file, { maxW: 400, type: "image/png" })); }
    catch { alert(bn ? "ছবিটা পড়া যায়নি" : "Could not read the image"); }
  };
  const copyToAll = () => setDesign((d) => {
    const s = { ...d.style };
    DESIGN_DOCS.forEach(({ key }) => { s[key] = { ...d.style[doc] }; });
    return { ...d, style: s };
  });

  const html = layout.enabled
    ? renderLayoutDocument(layout, doc, { ...SAMPLE_DATA[doc], logo: style.logo }, { bn })
    : previewHtml?.(doc, style) || "";

  return (
    <>
      <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginBottom: 10 }}>
        {DESIGN_DOCS.map((d) => (
          <button key={d.key} type="button"onClick={() => setDoc(d.key)}
            style={{ ...winBtn(doc === d.key), minWidth: 0, background: doc === d.key ? "#0a64d8" : winBtn(false).background, color: doc === d.key ? "#fff" : C.text }}>
            {bn ? d.bn : d.en}
          </button>
        ))}
      </div>
      <div style={{ display: "flex", gap: 12, flexWrap: "wrap", alignItems: "flex-start" }}>
        <div style={{ flex: "1 1 360px", minWidth: 0 }}>
          <Group title={bn ? "পুরো ডিজাইন নিজের মতো (Designer / Pre-printed)" : "Custom layout (Designer / Pre-printed)"}>
            <div style={{ fontSize: 12, lineHeight: 1.5, marginBottom: 8 }}>
              {layout.enabled
                ? <b style={{ color: "#15803d" }}> {bn ? `চালু — ${layout.preprinted ? "Pre-printed কাগজে শুধু তথ্য" : "নিজের বানানো ডিজাইন"} প্রিন্ট হচ্ছে` : `On — printing ${layout.preprinted ? "data only on pre-printed paper" : "your own layout"}`}</b>
                : (bn ? "বন্ধ — নিচের রেডিমেড টেমপ্লেট দিয়ে প্রিন্ট হচ্ছে।" : "Off — the ready-made template below is used.")}
            </div>
            <button type="button"style={{ ...winBtn(true), minWidth: 180 }} onClick={() => onOpenDesigner(doc)}>
               {bn ? "ডিজাইনার খুলুন" : "Open Designer"}
            </button>
            <div style={{ fontSize: 11, color: "#374151", marginTop: 6, lineHeight: 1.45 }}>
              {bn
                ? "কাগজের উপর নাম, তারিখ, আইটেম টেবিল, টোটাল — যেটা যেখানে চান মাউস দিয়ে বসান। বাঁ পাশ থেকে ফিল্ড যোগ করুন। Print Settings-এর অপশন (বিক্রেতা, সময়, নোট, বাকির মেয়াদ, কাস্টমারের বাকি, VAT সারাংশ) ডিজাইনারেও একইভাবে কাজ করবে — বন্ধ থাকলে সেই ঘর খালি থাকবে। আগে থেকে ছাপানো প্যাড থাকলে \"Pre-printed\"টিক দিন।"
                : "Place name, date, item table, totals anywhere on the paper. Add fields from the left. Print Settings options (salesman, time, note, credit period, customer balance, VAT summary) also apply in the designer — off means that field prints blank. For a pre-printed pad tick \"Pre-printed\"."}
            </div>
          </Group>

          <Group title={bn ? "রেডিমেড টেমপ্লেট" : "Ready-made template"}>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill,minmax(96px,1fr))", gap: 6, opacity: layout.enabled ? 0.5 : 1 }}>
              {TEMPLATES.map((t) => (
                <button key={t.key} type="button"onClick={() => setStyle("template", t.key)}
                  style={{ padding: 5, border: style.template === t.key ? "2px solid #0a64d8" : `1px solid ${C.border}`, background: "#fff", cursor: "pointer", fontFamily: font, fontSize: 11, textAlign: "center" }}>
                  <div style={{ height: 44, border: "1px solid #d1d5db", marginBottom: 4, display: "flex", flexDirection: "column" }}>
                    <div style={{ height: 12, background: t.sample[0], borderBottom: `2px solid ${t.sample[2]}` }} />
                    <div style={{ flex: 1, background: t.sample[1], padding: 3, display: "grid", gap: 2 }}>
                      <div style={{ height: 3, background: "#d1d5db" }} /><div style={{ height: 3, background: "#e5e7eb" }} /><div style={{ height: 4, width: "45%", justifySelf: "end", background: t.sample[2] }} />
                    </div>
                  </div>
                  {bn ? t.bn : t.en}
                </button>
              ))}
            </div>
          </Group>

          <Group title={bn ? "রং, লোগো, লেখা" : "Colour, logo, text"}>
            <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 8, flexWrap: "wrap" }}>
              <span style={{ fontSize: 12, fontWeight: 700, minWidth: 70 }}>{bn ? "মূল রং:" : "Colour:"}</span>
              <input type="color"value={style.accent || tpl.accent || "#16a34a"} onChange={(e) => setStyle("accent", e.target.value)} style={{ width: 44, height: 26, border: "1px solid #8797a9", padding: 0 }} />
              {style.accent && <button type="button"style={{ ...winBtn(false), minWidth: 0 }} onClick={() => setStyle("accent", "")}>{bn ? "ডিফল্ট" : "Default"}</button>}
              <span style={{ fontSize: 12, fontWeight: 700, marginLeft: 8 }}>{bn ? "লেখার সাইজ:" : "Text size:"}</span>
              <input type="range"min={80} max={130} step={5} value={style.fontScale} onChange={(e) => setStyle("fontScale", parseInt(e.target.value, 10))} />
              <span style={{ fontSize: 12 }}>{style.fontScale}%</span>
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 8, flexWrap: "wrap" }}>
              <span style={{ fontSize: 12, fontWeight: 700, minWidth: 70 }}>{bn ? "লোগো:" : "Logo:"}</span>
              {style.logo && <img src={style.logo} alt=""style={{ height: 32, maxWidth: 100, objectFit: "contain", background: "#fff", border: "1px solid #d1d5db" }} />}
              <label style={{ ...winBtn(false), minWidth: 0, display: "inline-block" }}>
                {style.logo ? (bn ? "বদলান" : "Change") : (bn ? "লোগো দিন" : "Upload")}
                <input type="file"accept="image/*"style={{ display: "none" }} onChange={(e) => { uploadLogo(e.target.files?.[0]); e.target.value = ""; }} />
              </label>
              {style.logo && (
                <>
                  <button type="button"style={{ ...winBtn(false), minWidth: 0 }} onClick={() => setStyle("logo", "")}>✕</button>
                  <input type="range"min={20} max={280} value={style.logoSize || 56} onChange={(e) => setStyle("logoSize", parseInt(e.target.value, 10))} title={bn ? "লোগোর সাইজ" : "Logo size"} />
                  <span style={{ fontSize: 12, minWidth: 36 }}>{style.logoSize || 56}px</span>
                </>
              )}
            </div>
            {style.logo && (
              <div style={{ display: "grid", gap: 6, margin: "0 0 10px", padding: "8px", background: "#fff", border: `1px solid ${C.border}` }}>
                <div style={{ fontSize: 12, fontWeight: 700 }}>{bn ? "লোগোর জায়গা — বাটন বা স্লাইড দিয়ে সরান" : "Logo place — move with buttons or sliders"}</div>
                <div style={{ display: "flex", gap: 4, flexWrap: "wrap" }}>
                  {[["left", bn ? "বাঁয়ে" : "Left"], ["center", bn ? "মাঝে" : "Center"], ["right", bn ? "ডানে" : "Right"]].map(([k, label]) => (
                    <button key={k} type="button"onClick={() => setStyle("logoAlign", k)}
                      style={{ ...winBtn(style.logoAlign === k), minWidth: 0, background: style.logoAlign === k ? "#0a64d8" : winBtn(false).background, color: style.logoAlign === k ? "#fff" : C.text }}>
                      {label}
                    </button>
                  ))}
                </div>
                <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 12 }}>
                  <span style={{ minWidth: 70 }}>{bn ? "বাঁ / ডান" : "Left / Right"}</span>
                  <input type="range"min={-160} max={220} value={style.logoX || 0} onChange={(e) => setStyle("logoX", parseInt(e.target.value, 10))} style={{ flex: 1 }} />
                  <span style={{ width: 28, textAlign: "right" }}>{style.logoX || 0}</span>
                </label>
                <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 12 }}>
                  <span style={{ minWidth: 70 }}>{bn ? "উপর / নিচ" : "Up / Down"}</span>
                  <input type="range"min={-80} max={140} value={style.logoY || 0} onChange={(e) => setStyle("logoY", parseInt(e.target.value, 10))} style={{ flex: 1 }} />
                  <span style={{ width: 28, textAlign: "right" }}>{style.logoY || 0}</span>
                </label>
                <div style={{ fontSize: 11, color: "#374151" }}>
                  {bn ? "আরও স্বাধীনভাবে সরাতে Design ট্যাবে \"ডিজাইনার খুলুন\"চাপুন — সেখানে লোগো মাউস দিয়ে টেনে রাখা যায়।" : "For free drag-and-drop, open the Designer — you can pull the logo anywhere."}
                </div>
              </div>
            )}
            <div style={{ fontSize: 12, fontWeight: 700, marginBottom: 3 }}>{bn ? "দোকানের নামের নিচে লেখা (যেমন: সব ধরনের গাড়ির পার্টস পাওয়া যায়)" : "Text under shop name (e.g. dealer of all spare parts)"}</div>
            <textarea rows={2} value={style.headerNote} onChange={(e) => setStyle("headerNote", e.target.value)} style={{ width: "100%", boxSizing: "border-box", border: "1px solid #8797a9", fontFamily: font, fontSize: 12, padding: 4, marginBottom: 8 }} />
            <div style={{ fontSize: 12, fontWeight: 700, marginBottom: 3 }}>{bn ? "নিচের লেখা / শর্তাবলী (খালি রাখলে ডিফল্ট) — OK/Apply চাপলে দোকানে স্থায়ী সেভ" : "Footer / terms (blank = default) — OK/Apply saves them on the shop"}</div>
            <textarea rows={8} value={style.footerText} onChange={(e) => setStyle("footerText", e.target.value)} style={{ width: "100%", boxSizing: "border-box", border: "1px solid #8797a9", fontFamily: font, fontSize: 12, padding: 4, whiteSpace: "pre-wrap" }} placeholder={bn ? "যেমন: TERMS & CONDITIONS..." : "e.g. TERMS & CONDITIONS..."} />
            <Check checked={style.showSignatures} onChange={(v) => setStyle("showSignatures", v)}>{bn ? "স্বাক্ষরের জায়গা প্রিন্ট করো" : "Print signature lines"}</Check>
            <button type="button"style={{ ...winBtn(false), marginTop: 6 }} onClick={copyToAll}>
              {bn ? "এই ডিজাইন সব প্রিন্টে লাগাও" : "Use this style for all documents"}
            </button>
          </Group>
        </div>
        <div>
          <div style={{ fontSize: 12, fontWeight: 700, marginBottom: 4 }}>{bn ? "নমুনা (লাইভ প্রিভিউ)" : "Live preview"}</div>
          <DesignPreview html={html} />
        </div>
      </div>
    </>
  );
}

export default function PrintSettingsWindow({ lang, onClose, showCode, setShowCode, colorPrint, setColorPrint, isDesktop, toast, previewHtml, shopId, shop, user, profile, onShopUpdated, isOwner = false }) {
  const bn = lang === "bn";
  const [tab, setTab] = useState("general");
  const [draft, setDraft] = useState(loadPrintSettings);
  const [ready, setReady] = useState(() => !window.S4Desktop?.printing?.loadSettings);
  const dirtyRef = useRef(false);
  const [hideCode, setHideCode] = useState(!showCode);
  const [color, setColor] = useState(!!colorPrint);
  const [setupOpen, setSetupOpen] = useState(false);
  const [design, setDesign] = useState(() => hydratePrintDesignFromShop(shop).design);
  const [designerDoc, setDesignerDoc] = useState(null);
  const [saving, setSaving] = useState(false);
  const [waShare, setWaShare] = useState(loadWhatsappShareSettings);
  useEscapeKey(onClose, { level: 3 });
  useEffect(() => {
    let alive = true;
    hydratePrintSettingsFromDisk().then((s) => {
      if (!alive) return;
      if (!dirtyRef.current) setDraft(s);
      setReady(true);
    }).catch(() => { if (alive) setReady(true); });
    return () => { alive = false; };
  }, []);

  const set = (k, v) => { dirtyRef.current = true; setDraft((d) => ({ ...d, [k]: v })); };
  const apply = async () => {
    if (saving) return false;
    savePrintSettings(draft);
    saveWhatsappShareSettings(waShare);
    setShowCode?.(!hideCode);
    setColorPrint?.(color);
    const stored = loadPrintDesign();
    const nextDesign = { ...stored, style: design.style };
    if (!savePrintDesignBestEffort(nextDesign)) {
      toast?.(bn ? "ডিজাইন সেভ হয়নি — লোগো/ছবি অনেক বড়" : "Design not saved — logo/image too large", "err");
      return false;
    }
    // The shop's print design is on the shop record, which only the owner may change (erp-server shops rule); a staff
    // member's design stays on this device.
    if (!isOwner) {
      toast?.(bn ? "প্রিন্ট সেটিংস শুধু এই ডিভাইসে সেভ হয়েছে — দোকানের ডিজাইন মালিক বদলাতে পারবেন" : "Print settings saved on this device only — the owner sets the shop's design");
      return true;
    }
    if (shopId) {
      setSaving(true);
      try {
        const updated = await saveShopRecord(shopId, { printDesign: extractShopPrintDesign(nextDesign) }, { ownerUid: user?.uid || shop?.ownerUid, profile, user });
        onShopUpdated?.(updated);
      } catch (error) {
        toast?.(bn ? "দোকানে সেভ হয়নি — আবার Apply চাপুন" : "Could not save on the shop — press Apply again", "err");
        setSaving(false);
        return false;
      }
      setSaving(false);
    }
    toast?.(bn ? "প্রিন্ট সেটিংস দোকানে সেভ হয়েছে — logout-এও থাকবে" : "Print settings saved on the shop — they stay after logout");
    return true;
  };
  const saveLayout = (kind, layout) => {
    const stored = loadPrintDesign();
    if (!savePrintDesignBestEffort({ ...stored, layout: { ...stored.layout, [kind]: layout } })) {
      toast?.(bn ? "সেভ হয়নি — প্যাডের ছবি অনেক বড়, ছোট ছবি দিন" : "Not saved — form image too large", "err");
      return false;
    }
    setDesign((d) => ({ ...d, layout: { ...d.layout, [kind]: layout } }));
    toast?.(bn ? "ডিজাইন সেভ হয়েছে" : "Layout saved");
    return true;
  };

  return (
    <div style={{ position: "fixed", inset: 0, zIndex: 5000, background: "rgba(10,25,55,0.45)", display: "flex", alignItems: isDesktop ? "center" : "stretch", justifyContent: "center", padding: isDesktop ? 12 : 0 }}>
      <div style={{ width: isDesktop ? (tab === "design" ? "min(980px, 100%)" : "min(940px, 100%)") : "100%", maxHeight: "100%", display: "flex", flexDirection: "column", background: C.bg, border: `1px solid ${C.border}`, boxShadow: "0 18px 44px rgba(2,6,23,0.5)", fontFamily: font, color: C.text }}>
        <div style={docModalTitleChrome}>
          <strong style={{ color: "#064e22" }}> {bn ? "প্রিন্ট সেটিংস (Print Settings)" : "Print Settings"}</strong>
          <button type="button"onClick={onClose} title={bn ? "বন্ধ করুন (Esc)" : "Close (Esc)"}
            style={{ width: 30, height: 22, border: "1px solid #e8806f", borderRadius: 3, background: "#c42b1c", color: "#fff", fontWeight: 900, cursor: "pointer" }}>✕</button>
        </div>

        <div style={{ padding: "6px 8px 0", overflowY: "auto", flex: 1 }}>
          <div style={{ display: "flex", flexWrap: "wrap" }}>
            <button type="button"style={tabBtn(tab === "general")} onClick={() => setTab("general")}>{bn ? "সাধারণ" : "General"}</button>
            <button type="button"style={tabBtn(tab === "retail")} onClick={() => setTab("retail")}>{bn ? "রিটেইল ইনভয়েস" : "Retail Invoice"}</button>
            <button type="button"style={tabBtn(tab === "tax")} onClick={() => setTab("tax")}>{bn ? "ট্যাক্স ইনভয়েস" : "Tax Invoice"}</button>
            <button type="button"style={tabBtn(tab === "design")} onClick={() => setTab("design")}> {bn ? "ডিজাইন" : "Design"}</button>
          </div>
          <div style={{ border: `1px solid ${C.border}`, background: C.tab, padding: 8 }}>
            {tab === "general" && (
              <>
                <Cols>
                <div>
                <Group title={bn ? "প্রিন্টার" : "Printers"}>
                  <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
                    <div style={{ flex: "1 1 220px", minWidth: 0, fontSize: 12, lineHeight: 1.6 }}>
                      <div> {bn ? "বিল:" : "Bill:"} <b>{draft.billPrinter || (bn ? "প্রতিবার জিজ্ঞেস করবে" : "Ask every time")}</b></div>
                      <div> {bn ? "বারকোড:" : "Barcode:"} <b>{draft.barcodePrinter || (bn ? "প্রতিবার জিজ্ঞেস করবে" : "Ask every time")}</b></div>
                      <div> {bn ? "চেক:" : "Cheque:"} <b>{draft.chequePrinter || (bn ? "প্রতিবার জিজ্ঞেস করবে" : "Ask every time")}</b></div>
                      <div> {bn ? "ড্রয়ার:" : "Drawer:"} <b>{draft.drawerPrinter || draft.billPrinter || (bn ? "বিল প্রিন্টার" : "Bill printer")}</b>
                        {draft.openDrawerAfterCash ? (bn ? " · ক্যাশ সেলসের পর খোলার চেষ্টা" : " · try after cash sale") : ""}</div>
                    </div>
                    <button type="button"style={{ ...winBtn(true), minWidth: 130 }} onClick={() => setSetupOpen(true)}>
                      {bn ? "প্রিন্টার সেটআপ" : "Printer Setup"}
                    </button>
                  </div>
                </Group>
                <Group title={bn ? "সাধারণ সেটিংস" : "General Settings"}>
                  <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 6 }}>
                    <span style={{ fontSize: 12, fontWeight: 700, minWidth: 70 }}>{bn ? "বিলের ধরন:" : "Bill Type :"}</span>
                    <select value={draft.defaultBillType} onChange={(e) => set("defaultBillType", e.target.value)}
                      style={{ flex: 1, height: 28, border: "1px solid #8797a9", fontFamily: font, fontSize: 13, background: "#fff" }}>
                      <option value="tax">{bn ? "ট্যাক্স ইনভয়েস (Tax Invoice)" : "Tax Invoice"}</option>
                      <option value="regular">{bn ? "রিটেইল ইনভয়েস (Retail Invoice)" : "Retail Invoice"}</option>
                    </select>
                  </div>
                  <Check checked={draft.showPreview} onChange={(v) => set("showPreview", v)}>
                    {bn ? "প্রিন্টের আগে বিল দেখাও (Show Bill Preview)" : "Show Bill Preview"}
                  </Check>
                  <Check checked={hideCode} onChange={setHideCode}>
                    {bn ? "বিলে পণ্যের Code/Model/Brand প্রিন্ট করবে না" : "Don't Print Code/Model/Size in the Bill"}
                  </Check>
                  <Check checked={draft.printVatSummary} onChange={(v) => set("printVatSummary", v)}>
                    {bn ? "বিলে VAT সারাংশ প্রিন্ট করো" : "Print VAT Summary in Bill"}
                  </Check>
                  <Check checked={color} onChange={setColor}>
                    {bn ? "রঙিন হেডার দিয়ে প্রিন্ট করো" : "Print with Color Header"}
                  </Check>
                </Group>
                </div>
                <div>
                <Group title="WhatsApp">
                  <Check checked={waShare.whatsappAutoPaste} onChange={(v) => setWaShare((s) => ({ ...s, whatsappAutoPaste: v }))}>
                    {bn
                      ? "Windows অ্যাপে WhatsApp খোলার পর PDF নিজে পেস্ট করার চেষ্টা (Ctrl+V ছাড়া)"
                      : "On Windows app, try to paste the PDF into WhatsApp after it opens (no manual Ctrl+V)"}
                  </Check>
                  <div style={{ fontSize: 11, color: "#374151", lineHeight: 1.45, marginTop: 4 }}>
                    {bn
                      ? "ইনভয়েস, স্টেটমেন্ট, রিসিট ইত্যাদিতে WhatsApp বাটন বা সেভের পর WhatsApp — এখানে চেক থাকলে PDF ক্লিপবোর্ড থেকে চ্যাটে যুক্ত করার চেষ্টা হবে; Send আপনি চাপবেন। মোবাইল অ্যাপে Android শেয়ার শীটই PDF দেয়।"
                      : "For invoice, statement, receipt WhatsApp (button or after save): when ticked, tries to attach the PDF from the clipboard; you still press Send. On mobile, the Android share sheet already attaches the PDF."}
                  </div>
                </Group>
                <Group title={bn ? "বিলে কী কী প্রিন্ট হবে" : "Print in Bill"}>
                  <Check checked={draft.printSalesman} onChange={(v) => set("printSalesman", v)}>{bn ? "বিক্রেতা/Salesman-এর নাম" : "Print Name of Salesman/Executive in Bill"}</Check>
                  <Check checked={draft.printCustomerBalance} onChange={(v) => set("printCustomerBalance", v)}>{bn ? "বাকির বিলে কাস্টমারের মোট বাকি" : "Print total Credit Balance of Customer in Credit Bill"}</Check>
                  <Check checked={draft.printCreditPeriod} onChange={(v) => set("printCreditPeriod", v)}>{bn ? "বাকির মেয়াদ (Credit Period)" : "Print Credit Period in Bill"}</Check>
                  <Check checked={draft.printUserName} onChange={(v) => set("printUserName", v)}>{bn ? "যে ইউজার বিল বানিয়েছে তার নাম" : "Print User name in Bill"}</Check>
                  <Check checked={draft.printNarration} onChange={(v) => set("printNarration", v)}>{bn ? "বিলের নোট (Narration)" : "Print Sales Narration in Bill"}</Check>
                  <Check checked={draft.printTime} onChange={(v) => set("printTime", v)}>{bn ? "বিলের সময়" : "Print Time in Bill"}</Check>
                </Group>
                </div>
                </Cols>
                <div style={{ fontSize: 11, color: "#374151", lineHeight: 1.45 }}>
                  {bn
                    ? "বিলের নিচের শর্তাবলী, লোগো আর টেমপ্লেট দোকানে সেভ হয় — logout করলেও থাকে, অন্য পিসি/মোবাইলেও আসবে। প্রিন্টার বেছে রাখা শুধু এই পিসিতে থাকে।"
                    : "Invoice terms, logo and template are saved on the shop — they stay after logout and reach other PCs/phones. The chosen printer stays on this PC only."}
                </div>
              </>
            )}
            {tab === "retail" && (
              <DocTab title={bn ? "রিটেইল ইনভয়েস" : "Retail Invoice"} bn={bn} isTax={false}
                doc={draft.retail} setDoc={(d) => set("retail", d)} />
            )}
            {tab === "tax" && (
              <DocTab title={bn ? "ট্যাক্স ইনভয়েস" : "Tax Invoice"} bn={bn} isTax
                doc={draft.tax} setDoc={(d) => set("tax", d)} />
            )}
            {tab === "design" && (
              <DesignTab bn={bn} design={design} setDesign={setDesign} previewHtml={previewHtml} onOpenDesigner={setDesignerDoc} />
            )}
          </div>
        </div>

        {designerDoc && (
          <PrintDesigner kind={designerDoc} layout={design.layout[designerDoc]} lang={lang} logo={design.style[designerDoc]?.logo || ""}
            onSave={(layout) => saveLayout(designerDoc, layout)} onClose={() => setDesignerDoc(null)} />
        )}

        {setupOpen && (
          <PrinterSetup bn={bn} billPrinter={draft.billPrinter} barcodePrinter={draft.barcodePrinter} chequePrinter={draft.chequePrinter}
            drawerPrinter={draft.drawerPrinter} drawerPin={draft.drawerPin} openDrawerAfterCash={draft.openDrawerAfterCash}
            onClose={() => setSetupOpen(false)}
            onSet={(patch) => {
              const next = { ...draft, ...patch };
              dirtyRef.current = true;
              setDraft(next);
              savePrintSettings({ ...loadPrintSettings(), ...patch });
              toast?.(bn ? "প্রিন্টার সেট হয়েছে" : "Printers set");
            }} />
        )}
        <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, padding: "6px 8px", background: "#eef2f7", borderTop: `1px solid ${C.border}` }}>
          <button type="button"style={winBtn(true)} disabled={saving || !ready} onClick={async () => { if (await apply()) onClose(); }}>OK</button>
          <button type="button"style={winBtn(false)} onClick={onClose}>{bn ? "বাতিল" : "Cancel"}</button>
          <button type="button"style={winBtn(false)} disabled={saving || !ready} onClick={apply}>{saving ? (bn ? "সেভ হচ্ছে..." : "Saving...") : (bn ? "প্রয়োগ" : "Apply")}</button>
        </div>
      </div>
    </div>
  );
}
