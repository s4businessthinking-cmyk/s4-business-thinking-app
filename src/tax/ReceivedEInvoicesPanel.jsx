// Received e-invoices (Tax -> e-Invoice -> Received): the supplier's e-invoice XML that the shop's ASP delivered,
// imported from the file the owner saved from the ASP, read, checked against the purchase bill already entered and
// kept on that bill. Rules in uaeEInvoiceInbox.js. Nothing here claims a network delivery: it records an import.
import React, { useMemo, useRef, useState } from "react";
import { offlineUpdate } from "../offline/offlineRepository";
import { saveTextFile } from "../utils/saveTextFile.js";
import { logAudit } from "../utils/auditLog.js";
import { MAX_RECEIVED_XML, addressedToShop, inboxProblemText, matchReceived, parseReceivedXml, receivedRecord } from "./uaeEInvoiceInbox.js";

const money = (v) => (Math.round(((Number(v) || 0) + Number.EPSILON) * 100) / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const fmtDay = (d) => (d ? String(d).slice(0, 10).split("-").reverse().join("/") : "");
// a purchase return also carries the number of the bill it was made against: show its own number
const docNo = (d) => (d?.returnNo || d?.invoiceNo || "");
const MATCH = {
  matched: ["বিলের সাথে মিলেছে", "Matches the bill", "#15803d"],
  amountDiffers: ["বিল পাওয়া গেছে, মোট মেলে না", "Bill found, total differs", "#b45309"],
  supplierDiffers: ["বিল নম্বর মিলেছে, সাপ্লায়ারের TRN মেলে না", "Bill number found, supplier TRN differs", "#b91c1c"],
  alreadyLinked: ["এই বিলে অন্য একটা ই-ইনভয়েস আগে থেকে যুক্ত", "Another e-invoice is already linked to this bill", "#b91c1c"],
  notEntered: ["এই বিল এখনো এন্ট্রি হয়নি", "This bill is not entered yet", "#64748b"],
};

export default function ReceivedEInvoicesPanel({ lang = "en", shopId, shop, rows, vendors = [], user, profile, isOwner = false, toast, onChanged }) {
  const bn = lang === "bn";
  const L = (b, e) => (bn ? b : e);
  const who = profile?.personName || profile?.username || user?.email || "";
  const fileRef = useRef(null);
  const [files, setFiles] = useState([]);
  const [busy, setBusy] = useState(false);
  const ctx = useMemo(() => ({ purchaseInvoices: rows?.purchaseInvoices || [], purchaseReturns: rows?.purchaseReturns || [], vendors, shopId }), [rows, vendors, shopId]);
  const linked = useMemo(() => [...ctx.purchaseInvoices.map((d) => ({ d, collection: "purchaseInvoices" })), ...ctx.purchaseReturns.map((d) => ({ d, collection: "purchaseReturns" }))]
    .filter((x) => x.d?.receivedEInvoice?.id && !x.d.isDeleted).sort((a, b) => String(b.d.receivedEInvoice.importedAt).localeCompare(String(a.d.receivedEInvoice.importedAt))), [ctx]);

  const pick = async (list) => {
    const out = [];
    for (const file of [...(list || [])].slice(0, 50)) {
      let text = "";
      try { text = file.size > MAX_RECEIVED_XML ? "x".repeat(MAX_RECEIVED_XML + 1) : await file.text(); } catch { text = ""; }
      const parsed = parseReceivedXml(text);
      out.push({ name: file.name, raw: text, ...parsed, forShop: parsed.doc ? addressedToShop(parsed.doc, shop) : null });
    }
    setFiles(out);
  };
  const link = async (f, m) => {
    if (busy || !isOwner || !m.target) return;
    if (m.state === "amountDiffers" && !window.confirm(L(
      `ই-ইনভয়েসের মোট ${money(f.doc.totals.taxInclusive)}, বিলের মোট থেকে ${money(Math.abs(m.difference))} ${m.difference > 0 ? "বেশি" : "কম"}। তবু এই বিলের সাথে যুক্ত করবেন? বিলের অঙ্ক বদলাবে না।`,
      `The e-invoice total is ${money(f.doc.totals.taxInclusive)}, ${money(Math.abs(m.difference))} ${m.difference > 0 ? "more" : "less"} than the bill. Link it to this bill anyway? The bill's figures do not change.`))) return;
    setBusy(true);
    try {
      await offlineUpdate(m.collection, m.target.id, { receivedEInvoice: receivedRecord(f.doc, f.raw, { by: who, uid: user?.uid || "", fileName: f.name }) });
      logAudit({ shopId, user, profile, action: "edit", collection: m.collection, docId: m.target.id, docNo: docNo(m.target), note: `Received e-invoice ${f.doc.id} (${f.doc.seller.name}) imported from file ${f.name}${m.state === "amountDiffers" ? `; total differs by ${m.difference}` : ""}` });
      toast?.(L(`${f.doc.id} যুক্ত হয়েছে ${docNo(m.target)}-এর সাথে`, `${f.doc.id} linked to ${docNo(m.target)}`));
      setFiles((list) => list.filter((x) => x !== f));
      onChanged?.();
    } catch (e) { toast?.(e?.message || String(e), "err"); } finally { setBusy(false); }
  };
  const download = async (rec) => { try { await saveTextFile(`received-${String(rec.id).replace(/[^\w.-]+/g, "_")}.xml`, rec.xml || "", "application/xml;charset=utf-8"); } catch (e) { toast?.(e?.message || String(e), "err"); } };

  return (
    <div className="si-box" style={{ padding: 8, display: "flex", flexDirection: "column", gap: 6 }}>
      <div style={{ fontWeight: 800, fontSize: 13 }}>{L("পাওয়া ই-ইনভয়েস (সাপ্লায়ারের কাছ থেকে)", "Received e-invoices (from suppliers)")}</div>
      <div className="si-note" style={{ margin: 0 }}>
        {L(
          "ব্যবসাকে একই ASP দিয়ে ই-ইনভয়েস পাঠাতেও হয়, পেতেও হয়। সাপ্লায়ারের ই-ইনভয়েস আপনার ASP-র কাছে আসে; ASP-র পোর্টাল থেকে XML ফাইল নামিয়ে এখানে দিন। S4 ফাইলটা পড়ে, এটা আপনার দোকানের নামে কিনা দেখে, আর এন্ট্রি করা পারচেজ বিলের সাথে (সাপ্লায়ারের বিল নম্বর, TRN, মোট) মেলায়। যুক্ত করলে XML বিলের সাথে রাখা থাকে। S4 নিজে Peppol থেকে কিছু আনে না - আপনার ASP তার API-র কাগজ দিলে সরাসরি আনা যোগ করা যাবে।",
          "A business both sends and receives e-invoices through the same ASP. Your suppliers' e-invoices arrive at your ASP; download the XML from the ASP's portal and choose it here. S4 reads the file, checks it is addressed to your shop and matches it to the purchase bill you entered (supplier bill number, TRN, total). Once linked, the XML is kept with the bill. S4 fetches nothing from Peppol itself - direct fetching can be added when your ASP gives its API document.",
        )}
      </div>
      <div className="si-toolbar">
        <input ref={fileRef} type="file" accept=".xml,application/xml,text/xml" multiple aria-label="Received e-invoice XML files" style={{ display: "none" }} onChange={(e) => { pick(e.target.files); e.target.value = ""; }} />
        <button type="button" className="pm-btn pm-btn--primary" onClick={() => fileRef.current?.click()}>{L("XML ফাইল বাছুন", "Choose XML files")}</button>
        {files.length > 0 && <button type="button" className="pm-btn-secondary" onClick={() => setFiles([])}>{L("তালিকা খালি করুন", "Clear the list")}</button>}
        {!isOwner && <span className="si-muted">{L("বিলের সাথে যুক্ত করবেন মালিক", "The owner links a file to a bill")}</span>}
      </div>
      {files.length > 0 && (
        <div style={{ overflow: "auto" }}>
          <table className="pm-table" style={{ minWidth: 500 }}>
            <thead><tr><th style={{ width: "17%" }}>{L("ফাইল", "File")}</th><th style={{ width: "19%", whiteSpace: "normal" }}>{L("ধরন / নং / তারিখ", "Type / No / Date")}</th><th style={{ width: "24%", whiteSpace: "normal" }}>{L("সাপ্লায়ার / TRN", "Supplier / TRN")}</th><th className="si-num" style={{ width: 84 }}>{L("মোট", "Total")}</th><th>{L("মিল", "Match")}</th></tr></thead>
            <tbody>
              {files.map((f, i) => {
                if (!f.ok) return <tr key={i}><td style={{ whiteSpace: "normal", overflowWrap: "anywhere" }}>{f.name}</td><td colSpan={4} style={{ color: "#b91c1c", fontWeight: 700, whiteSpace: "normal" }}>{f.errors.map((e) => inboxProblemText(e, bn)).join("; ")}</td></tr>;
                const m = matchReceived(f.doc, ctx);
                const label = MATCH[m.state];
                const blocked = f.forShop === false;
                return (
                  <tr key={i}>
                    <td style={{ whiteSpace: "normal", overflowWrap: "anywhere" }}>{f.name}</td>
                    <td style={{ whiteSpace: "normal", overflowWrap: "anywhere" }}>
                      <div className="si-muted" style={{ fontSize: 11.5 }}>{f.doc.kind === "credit" ? L("ক্রেডিট নোট", "Credit note") : L("ইনভয়েস", "Invoice")} {f.doc.typeCode}</div>
                      <span className="si-strong">{f.doc.id}</span>{f.doc.billingRef ? <span className="si-muted"> · {f.doc.billingRef}</span> : null}
                      <div className="si-muted" style={{ fontSize: 11.5 }}>{fmtDay(f.doc.issueDate)}</div>
                    </td>
                    <td style={{ whiteSpace: "normal", overflowWrap: "anywhere" }}>{f.doc.seller.name}<div style={{ fontFamily: "monospace", fontSize: 11.5 }}>{f.doc.seller.trn || f.doc.seller.tin || "-"}</div></td>
                    <td className="si-num" style={{ whiteSpace: "normal" }}>{money(f.doc.totals.taxInclusive)} {f.doc.currency !== "AED" ? f.doc.currency : ""}</td>
                    <td style={{ whiteSpace: "normal", overflow: "visible" }}>
                      {blocked ? <b style={{ color: "#b91c1c" }}>{inboxProblemText("notForShop", bn)}</b> : <b style={{ color: label[2] }}>{bn ? label[0] : label[1]}</b>}
                      {m.target && !blocked && <div className="si-muted" style={{ fontSize: 11.5 }}>{docNo(m.target)} · {money(m.collection === "purchaseReturns" ? m.target.total : m.target.grandTotal)}{m.state === "amountDiffers" ? ` · ${L("পার্থক্য", "difference")} ${money(m.difference)}` : ""}</div>}
                      {m.state === "notEntered" && !blocked && <div className="si-muted" style={{ fontSize: 11.5 }}>{f.doc.kind === "credit" ? L(`মূল বিল ${f.doc.billingRef || "-"}-এর পারচেজ রিটার্ন আগে এন্ট্রি করুন, তারপর ফাইলটা আবার দিন`, `Enter the purchase return of bill ${f.doc.billingRef || "-"} first, then choose the file again`) : L(`সাপ্লায়ারের বিল নম্বর "${f.doc.id}" দিয়ে পারচেজ বিল এন্ট্রি করুন, তারপর ফাইলটা আবার দিন`, `Enter the purchase bill with supplier bill number "${f.doc.id}", then choose the file again`)}</div>}
                      {f.warnings.map((w) => <div key={w} style={{ fontSize: 11.5, color: "#b45309" }}>{inboxProblemText(w, bn)}</div>)}
                      {isOwner && !blocked && ["matched", "amountDiffers"].includes(m.state) && <div style={{ marginTop: 3 }}><button type="button" className="pm-btn-secondary" style={{ fontWeight: 700, whiteSpace: "normal", maxWidth: "100%" }} disabled={busy} onClick={() => link(f, m)}>{L("বিলের সাথে যুক্ত করুন", "Link to the bill")}</button></div>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <div style={{ fontWeight: 700, fontSize: 12.5, marginTop: 2 }}>{L("বিলের সাথে রাখা ই-ইনভয়েস", "E-invoices kept with bills")} ({linked.length})</div>
      {!linked.length ? <div className="si-muted" style={{ fontSize: 12.5 }}>{L("এখনো কোনোটা নেই", "None yet")}</div> : (
        <div style={{ overflow: "auto", maxHeight: 260 }}>
          <table className="pm-table" style={{ minWidth: 500 }}>
            <thead><tr><th style={{ width: "16%", whiteSpace: "normal" }}>{L("আমাদের বিল", "Our bill")}</th><th style={{ width: "18%", whiteSpace: "normal" }}>{L("সাপ্লায়ারের নং / তারিখ", "Supplier no / Date")}</th><th style={{ width: "24%" }}>{L("সাপ্লায়ার", "Supplier")}</th><th className="si-num" style={{ width: 84 }}>{L("মোট", "Total")}</th><th>{L("আনা হয়েছে", "Imported")}</th><th style={{ width: 56 }} /></tr></thead>
            <tbody>
              {linked.map(({ d }) => { const r = d.receivedEInvoice; return (
                <tr key={d.id}><td className="si-strong" style={{ whiteSpace: "normal", overflowWrap: "anywhere" }}>{docNo(d)}</td><td style={{ whiteSpace: "normal", overflowWrap: "anywhere" }}>{r.id}<div className="si-muted" style={{ fontSize: 11.5 }}>{fmtDay(r.issueDate)}</div></td><td style={{ whiteSpace: "normal", overflowWrap: "anywhere" }}>{r.sellerName}</td><td className="si-num">{money(r.taxInclusive)}</td>
                  <td className="si-muted" style={{ whiteSpace: "normal" }}>{String(r.importedAt || "").slice(0, 16).replace("T", " ")} · {r.importedBy || ""} · {L("ফাইল থেকে", "from a file")}</td>
                  <td style={{ overflow: "visible" }}><button type="button" className="pm-btn-secondary" onClick={() => download(r)}>XML</button></td></tr>
              ); })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
