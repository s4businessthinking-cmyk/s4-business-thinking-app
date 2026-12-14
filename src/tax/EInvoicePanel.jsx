// UAE e-invoice tab of the Tax screen: tax invoices and credit notes of the period with their e-invoice status,
// readiness reasons, the PINT AE fields, the UBL XML payload download, queueing, and sending to the shop's own
// Accredited Service Provider once the owner has added and tested it (ASP connection). A document shows submitted /
// accepted only from the ASP's real reply; nothing goes to the FTA from S4. Rules in uaeEInvoice.js / uaeEInvoiceAsp.js.
import React, { useEffect, useMemo, useState } from "react";
import { offlineUpdate } from "../offline/offlineRepository";
import { loadInvoiceRows } from "../inventory/stockFromInvoices";
import { printWithSettings } from "../print/printSettings.js";
import { generateStatementHTML } from "../print/printDesign.js";
import { saveTextFile } from "../utils/saveTextFile.js";
import { logAudit } from "../utils/auditLog.js";
import { csvText } from "../reports/vatExport.js";
import { REGISTER_COLS, eInvoiceDocs, eInvoiceRecord, eInvoiceState, reasonText, registerRows } from "./uaeEInvoice.js";
import { aspState, isDesktopTransport, normalizeAspConfig, submissionRecord, submitEInvoiceXml } from "./uaeEInvoiceAsp.js";
import AspConnectionPanel, { ASP_STATE_LABEL } from "./AspConnectionPanel.jsx";
import ReceivedEInvoicesPanel from "./ReceivedEInvoicesPanel.jsx";

const money = (v) => (Math.round(((Number(v) || 0) + Number.EPSILON) * 100) / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const localDay = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const fmtDay = (d) => (d ? String(d).slice(0, 10).split("-").reverse().join("/") : "");
const STATUS = {
  draft: ["যাচাই হয়নি", "Not checked", "#64748b"], ready: ["প্রস্তুত", "Ready", "#15803d"], blocked: ["আটকে আছে", "Blocked", "#b91c1c"], queued: ["ASP-র জন্য সারিতে", "Queued for ASP", "#1d4ed8"],
  submitted: ["ASP-তে জমা হয়েছে", "Submitted to ASP", "#0f766e"], accepted: ["ASP গ্রহণ করেছে", "Accepted by ASP", "#15803d"],
  rejected: ["ASP ফেরত দিয়েছে", "Rejected by ASP", "#b91c1c"], outOfScope: ["B2C - এই পর্যায়ের বাইরে", "B2C - not in this phase", "#64748b"],
};
// Implementation phases: Ministerial Decision 244 of 2025 as amended by 66 of 2026. For the owner's information only.
const PHASES = [
  ["আয় AED ৫ কোটি বা বেশি: ASP নিয়োগ ৩০-অক্টো-২০২৬-এর মধ্যে, চালু ১-জানু-২০২৭", "Revenue AED 50 million or more: appoint an ASP by 30-Oct-2026, go live by 1-Jan-2027"],
  ["আয় AED ৫ কোটির কম: ASP নিয়োগ ৩১-মার্চ-২০২৭-এর মধ্যে, চালু ১-জুলাই-২০২৭", "Revenue under AED 50 million: appoint an ASP by 31-Mar-2027, go live by 1-Jul-2027"],
  ["সরকারি প্রতিষ্ঠান: ASP ৩১-মার্চ-২০২৭, চালু ১-অক্টো-২০২৭; স্বেচ্ছায় ১-জুলাই-২০২৬ থেকে", "Government entities: ASP by 31-Mar-2027, go live by 1-Oct-2027; voluntary use from 1-Jul-2026"],
];

export default function EInvoicePanel({ lang = "en", shopId, shop, secretsReady = false, vendors = [], customers = [], user, profile, isOwner = false, canPrint = false, from, to, shopName = "", toast, onShopUpdated }) {
  const bn = lang === "bn";
  const L = (b, e) => (bn ? b : e);
  const today = localDay();
  const who = profile?.personName || profile?.username || user?.email || "";
  const [rows, setRows] = useState(null);
  const [tick, setTick] = useState(0);
  const [filter, setFilter] = useState("all");
  const [open, setOpen] = useState("");
  const [busy, setBusy] = useState(false);
  const [aspOpen, setAspOpen] = useState(false);
  const [inboxOpen, setInboxOpen] = useState(false);
  const aspRaw = shop?.taxSettings?.eInvoiceAsp || null;
  const asp = aspState(aspRaw);
  const aspCfg = normalizeAspConfig(aspRaw);

  useEffect(() => {
    let off = false;
    loadInvoiceRows().then((r) => { if (!off) setRows({ salesInvoices: r.salesInvoices || [], salesReturns: r.extras?.salesReturns || [], purchaseInvoices: r.purchaseInvoices || [], purchaseReturns: r.extras?.purchaseReturns || [] }); }).catch((e) => { if (!off) { setRows({ salesInvoices: [], salesReturns: [] }); toast?.(e?.message || String(e), "err"); } });
    return () => { off = true; };
  }, [shopId, tick]); // eslint-disable-line react-hooks/exhaustive-deps

  const items = useMemo(() => (rows ? eInvoiceDocs({ ...rows, customers, shopId, from, to }).map((x) => ({ ...x, state: eInvoiceState({ ...x, shop, today }) })) : []), [rows, customers, shopId, from, to, shop, today]);
  const shown = items.filter((x) => filter === "all" || (filter === x.state.status) || (filter === "blockedNow" && x.state.live === "blocked"));
  const count = (k) => items.filter((x) => x.state.status === k).length;
  const keyOf = (x) => `${x.kind}:${x.doc.id}`;

  const save = async (x, action) => {
    const rec = eInvoiceRecord(x.state, { action, uid: user?.uid || "", by: who });
    if (rec.error) {
      toast?.(rec.error === "outOfScope" ? L("সাধারণ ভোক্তার বিক্রি (B2C) - ই-ইনভয়েস লাগে না", "Sale to a consumer (B2C) - no e-invoice is due")
        : rec.error === "sent" ? L("এটা ASP-তে চলে গেছে - বদলাতে ক্রেডিট নোট দিন", "This already went to the ASP - correct it with a credit note") : L("আগে সমস্যাগুলো ঠিক করুন", "Fix the reasons first"), "err");
      return false;
    }
    await offlineUpdate(x.state.edoc.source.collection, x.doc.id, { eInvoice: rec });
    return rec;
  };
  const run = async (fn) => { if (busy) return; setBusy(true); try { await fn(); } catch (e) { toast?.(e?.message || String(e), "err"); } finally { setBusy(false); setTick((v) => v + 1); } };
  const validate = (x) => run(async () => {
    const rec = await save(x, "validate");
    if (!rec) return;
    toast?.(rec.status === "ready" ? L(`${x.state.edoc.id} প্রস্তুত`, `${x.state.edoc.id} is ready`) : L(`${x.state.edoc.id} আটকে আছে - কারণ দেখুন`, `${x.state.edoc.id} is blocked - see the reasons`), rec.status === "ready" ? undefined : "err");
  });
  const validateAll = () => run(async () => {
    // a queued or sent document is left as it is; a B2C sale has nothing to check
    const list = items.filter((x) => !["queued", "submitted", "accepted", "outOfScope"].includes(x.state.status));
    let ready = 0;
    for (const x of list) { const rec = eInvoiceRecord(x.state, { action: "validate", uid: user?.uid || "", by: who }); if (rec.error) continue; await offlineUpdate(x.state.edoc.source.collection, x.doc.id, { eInvoice: rec }); if (rec.status === "ready") ready += 1; }
    toast?.(L(`${list.length}টি যাচাই হয়েছে: ${ready} প্রস্তুত, ${list.length - ready} আটকে`, `${list.length} checked: ${ready} ready, ${list.length - ready} blocked`));
  });
  const queue = (x, on) => run(async () => {
    const rec = await save(x, on ? "queue" : "unqueue");
    if (!rec) return;
    logAudit({ shopId, user, profile, action: on ? "create" : "cancel", collection: x.state.edoc.source.collection, docId: x.doc.id, docNo: x.state.edoc.id, note: on ? "e-Invoice queued for ASP" : "e-Invoice taken off the ASP queue" });
    toast?.(on ? L("ASP-র জন্য সারিতে রাখা হয়েছে - এখনো পাঠানো হয়নি", "Queued for the ASP - not sent yet") : L("সারি থেকে সরানো হয়েছে", "Taken off the queue"));
  });
  const download = async (x) => {
    try { await saveTextFile(`${x.kind === "credit" ? "credit-note" : "invoice"}-${String(x.state.edoc.id).replace(/[^\w.-]+/g, "_")}.xml`, x.state.xml, "application/xml;charset=utf-8"); } catch (e) { toast?.(e?.message || String(e), "err"); }
  };
  const printRegister = () => printWithSettings(generateStatementHTML({
    shopName, title: "UAE E-INVOICE STATUS REGISTER", subtitle: `${fmtDay(from) || "Start"} - ${fmtDay(to) || "Today"}`,
    partyLine: "Format: Peppol PINT AE (UBL 2.1). S4 sends nothing to the FTA - e-invoices go out through the shop's Accredited Service Provider. Sales to consumers (B2C) are outside this phase.",
    cols: REGISTER_COLS.map((label, i) => ({ label, align: i >= 5 && i <= 7 ? "right" : undefined })), rows: registerRows(shown),
  }), { lang });
  // Send to the ASP: only a Ready / Queued document whose XML is unchanged since it was checked, only when connected.
  const canSend = (x) => isOwner && asp === "connected" && x.state.scope === "in" && !x.state.cancelled && ["ready", "queued"].includes(x.state.status) && !x.state.problems.length;
  const sendOne = async (x) => {
    const res = await submitEInvoiceXml({ config: aspRaw, xml: x.state.xml });
    const rec = submissionRecord(x.doc.eInvoice, x.state, res, { aspName: aspCfg.displayName, by: who, uid: user?.uid || "" });
    await offlineUpdate(x.state.edoc.source.collection, x.doc.id, { eInvoice: rec });
    const reply = [res.httpStatus ? `HTTP ${res.httpStatus}` : "no answer", res.aspRef && `ref ${res.aspRef}`, res.aspStatus && `status ${res.aspStatus}`].filter(Boolean).join(", ");
    logAudit({ shopId, user, profile, action: "edit", collection: x.state.edoc.source.collection, docId: x.doc.id, docNo: x.state.edoc.id,
      note: res.ok ? `e-Invoice ${rec.status} to ASP ${aspCfg.displayName} (${reply})` : `e-Invoice send to ASP ${aspCfg.displayName} failed (${reply}): ${String(res.message || res.outcome).slice(0, 200)}` });
    return { res, rec };
  };
  const failText = (res) => (res.network && !isDesktopTransport() ? `${res.message} - ${L("ব্রাউজার থেকে ASP অনুরোধ আটকাতে পারে (CORS); ডেস্কটপ অ্যাপ থেকে পাঠান", "the ASP may block requests from a browser (CORS); send from the desktop app")}` : res.message);
  const send = (x) => run(async () => {
    if (!canSend(x)) return;
    const { res, rec } = await sendOne(x);
    if (res.ok) toast?.(rec.status === "accepted" ? L(`${x.state.edoc.id}: ASP গ্রহণ করেছে`, `${x.state.edoc.id}: accepted by the ASP`) : L(`${x.state.edoc.id}: ASP-তে জমা হয়েছে (HTTP ${res.httpStatus})`, `${x.state.edoc.id}: submitted to the ASP (HTTP ${res.httpStatus})`));
    else toast?.(res.outcome === "rejected" ? L(`${x.state.edoc.id}: ASP ফেরত দিয়েছে - ${res.message || res.aspStatus}`, `${x.state.edoc.id}: rejected by the ASP - ${res.message || res.aspStatus}`) : L(`${x.state.edoc.id} পাঠানো যায়নি: ${failText(res)}`, `${x.state.edoc.id} not sent: ${failText(res)}`), "err");
  });
  const sendQueued = () => run(async () => {
    const list = items.filter((x) => x.state.status === "queued" && canSend(x));
    let ok = 0, lastFail = null;
    for (const x of list) { const { res } = await sendOne(x); if (res.ok) ok += 1; else lastFail = res; }
    toast?.(L(`${list.length}টির মধ্যে ${ok}টি ASP-তে জমা হয়েছে, ${list.length - ok}টি হয়নি`, `${ok} of ${list.length} submitted to the ASP, ${list.length - ok} not`) + (lastFail ? ` - ${failText(lastFail)}` : ""), lastFail ? "err" : undefined);
  });
  const exportCsv = async () => { try { await saveTextFile(`e-invoice-register-${from || "start"}_${to || "today"}.csv`, csvText([REGISTER_COLS, ...registerRows(shown)])); } catch (e) { toast?.(e?.message || String(e), "err"); } };

  const aspLabel = ASP_STATE_LABEL[asp] || ASP_STATE_LABEL.none;
  const queuedCount = items.filter((x) => x.state.status === "queued").length;
  const aspBlockReason = asp === "none" ? L("আগে ASP যোগ করুন", "Add your ASP first") : asp === "portal" ? L("ASP-র API তথ্য যোগ করলে পাঠানো যাবে", "Add the ASP's API details to send from here")
    : asp === "off" ? L("ASP বন্ধ রাখা আছে", "The ASP is switched off") : asp === "invalid" ? L("ASP-র API তথ্য অসম্পূর্ণ", "The ASP's API details are incomplete")
    : asp === "failed" ? L(`সংযোগ পরীক্ষা ব্যর্থ: ${aspCfg.lastError || ""}`, `Connection test failed: ${aspCfg.lastError || ""}`) : asp === "untested" ? L("আগে সংযোগ পরীক্ষা করুন", "Test the connection first") : "";
  const badge = (k) => { const s = STATUS[k] || STATUS.draft; return <span style={{ color: s[2], fontWeight: 700 }}>{bn ? s[0] : s[1]}</span>; };
  const field = (label, value) => <div style={{ minWidth: 0, whiteSpace: "normal", overflowWrap: "anywhere" }}><span className="si-muted">{label}: </span><b>{value || "-"}</b></div>;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
      <div className="si-paid-box" style={{ background: "#eff6ff", borderColor: "#bfdbfe", color: "#1e3a8a" }}>
        {L(
          "UAE ই-ইনভয়েস (Peppol PINT AE): S4 প্রতিটি ট্যাক্স ইনভয়েস আর ক্রেডিট নোটের e-invoice XML বানায় আর যাচাই করে। ই-ইনভয়েস পাঠানো আর পাওয়া - দুটোই হয় দোকানের নিজের Accredited Service Provider (ASP) দিয়ে; ASP-ই ক্রেতার কাছে পৌঁছায় আর FTA-তে রিপোর্ট করে। S4 FTA-তে কিছু পাঠায় না, কোনো ফাইলিং বা জরিমানা মেটায় না। মালিক \"ASP সংযোগ\"-এ ASP যোগ করে পরীক্ষা করলে এখান থেকে পাঠানো যায়; অবস্থা \"জমা হয়েছে\" / \"গ্রহণ করেছে\" / \"ফেরত দিয়েছে\" দেখায় শুধু ASP-র আসল উত্তর থেকে। ব্যবসার কাছে বিক্রি (B2B / সরকার) ই-ইনভয়েসের ভেতরে - ক্রেতা VAT-নিবন্ধিত না হলেও; সাধারণ ভোক্তার কাছে বিক্রি (B2C) এই পর্যায়ের বাইরে। পাঠানো ই-ইনভয়েস বাতিল হয় না - ভুল হলে ক্রেডিট নোট। QR কোড লাগে না, তাই বানানো হয় না।",
          "UAE e-invoicing (Peppol PINT AE): S4 builds and checks the e-invoice XML of every tax invoice and credit note. Sending and receiving both go through the shop's own Accredited Service Provider (ASP); the ASP delivers to the buyer and reports to the FTA. S4 sends nothing to the FTA and settles no filing or penalty. Once the owner adds and tests the ASP under \"ASP connection\", documents are sent from here; \"Submitted\" / \"Accepted\" / \"Rejected\" show only from the ASP's real reply. Sales to a business or government body are in scope even when the buyer is not VAT-registered; sales to a consumer (B2C) are outside this phase. An e-invoice that went out cannot be cancelled - a mistake is corrected with a credit note. No QR code is required, so none is produced.",
        )}
      </div>
      <div className="si-toolbar">
        <span style={{ fontSize: 12.5 }}>ASP: <b style={{ color: aspLabel[2] }}>{bn ? aspLabel[0] : aspLabel[1]}</b>{aspCfg.displayName && asp !== "none" ? ` · ${aspCfg.displayName}` : ""}</span>
        <button type="button" className={`pm-btn-secondary${aspOpen ? " is-active" : ""}`} onClick={() => setAspOpen((v) => !v)}>
          {asp === "none" && isOwner ? L("ASP যোগ করুন", "Add ASP") : L("ASP সংযোগ", "ASP connection")}
        </button>
        <button type="button" className={`pm-btn-secondary${inboxOpen ? " is-active" : ""}`} onClick={() => setInboxOpen((v) => !v)}>{L("পাওয়া ই-ইনভয়েস", "Received e-invoices")}</button>
        {!isOwner && asp === "none" && <span className="si-muted">{L("ASP যোগ করবেন দোকানের মালিক", "The shop owner adds the ASP")}</span>}
      </div>
      {aspOpen && <AspConnectionPanel lang={lang} shopId={shopId} shop={shop} secretsReady={secretsReady} user={user} profile={profile} isOwner={isOwner} onShopUpdated={onShopUpdated} toast={toast} onClose={() => setAspOpen(false)} />}
      {inboxOpen && <ReceivedEInvoicesPanel lang={lang} shopId={shopId} shop={shop} rows={rows} vendors={vendors} user={user} profile={profile} isOwner={isOwner} toast={toast} onChanged={() => setTick((v) => v + 1)} />}
      <div className="si-toolbar">
        <div className="si-pills">
          {[["all", L("সব", "All")], ["draft", L("যাচাই হয়নি", "Not checked")], ["ready", L("প্রস্তুত", "Ready")], ["blocked", L("আটকে", "Blocked")], ["queued", L("সারিতে", "Queued")], ["submitted", L("জমা হয়েছে", "Submitted")], ["accepted", L("গ্রহণ করেছে", "Accepted")], ["rejected", L("ফেরত", "Rejected")], ["outOfScope", "B2C"], ["blockedNow", L("এখন সমস্যা", "Problems now")]].map(([k, label]) => (
            <button key={k} type="button" className={`pm-btn-secondary${filter === k ? " is-active" : ""}`} onClick={() => setFilter(k)}>{label}{k !== "all" && k !== "blockedNow" ? ` (${count(k)})` : ""}</button>
          ))}
        </div>
        <span className="si-toolbar-gap" />
        {isOwner && <button type="button" className="pm-btn pm-btn--primary" onClick={validateAll} disabled={busy || !items.length}>{L("সব যাচাই করুন", "Check all")}</button>}
        {isOwner && asp === "connected" && <button type="button" className="pm-btn pm-btn--primary" onClick={sendQueued} disabled={busy || !queuedCount}>{L(`সারির সব ASP-তে পাঠান (${queuedCount})`, `Send queued to ASP (${queuedCount})`)}</button>}
        {isOwner && asp !== "connected" && <button type="button" className="pm-btn-secondary" onClick={() => setAspOpen(true)} title={aspBlockReason}>{asp === "none" ? L("পাঠাতে আগে ASP যোগ করুন", "Add ASP to send") : `${L("এখনো পাঠানো যাবে না", "Cannot send yet")}: ${aspBlockReason}`}</button>}
        {canPrint && <button type="button" className="pm-btn-secondary" onClick={printRegister} disabled={!shown.length}>{L("রেজিস্টার প্রিন্ট", "Print register")}</button>}
        {canPrint && <button type="button" className="pm-btn-secondary" onClick={exportCsv} disabled={!shown.length}>Excel</button>}
      </div>
      {!rows ? <div className="si-empty">{L("লোড হচ্ছে…", "Loading…")}</div> : !shown.length ? <div className="si-empty">{L("এই সময়ে কোনো ট্যাক্স ইনভয়েস বা ক্রেডিট নোট নেই", "No tax invoices or credit notes in this period")}</div> : (
        <div className="si-box" style={{ overflow: "auto" }}>
          <table className="pm-table" style={{ minWidth: 900 }}>
            <thead><tr>
              <th>{L("ধরন", "Type")}</th><th>{L("নং", "No")}</th><th>{L("তারিখ", "Date")}</th><th>{L("কাস্টমার", "Customer")}</th><th>TRN</th>
              <th className="si-num">{L("মোট", "Total")}</th><th>{L("অবস্থা", "Status")}</th><th style={{ width: 300 }} />
            </tr></thead>
            <tbody>
              {shown.map((x) => {
                const s = x.state, k = keyOf(x), e = s.edoc;
                return (
                  <React.Fragment key={k}>
                    <tr>
                      <td>{x.kind === "credit" ? L("ক্রেডিট নোট", "Credit note") : L("ট্যাক্স ইনভয়েস", "Tax invoice")}</td>
                      <td className="si-strong">{e.id}{e.billingRef ? <span className="si-muted"> · {e.billingRef.id}</span> : null}</td>
                      <td>{fmtDay(e.issueDate)}</td><td>{e.buyer.name || (s.scope === "b2c" ? L("নগদ কাস্টমার", "Walk-in") : "")}</td><td style={{ fontFamily: "monospace" }}>{e.buyer.trn || "-"}</td>
                      <td className="si-num">{money(e.totals.taxInclusive)}</td>
                      <td style={{ whiteSpace: "normal", overflowWrap: "anywhere" }}>{badge(s.status)}{s.stale && !["submitted", "accepted", "outOfScope"].includes(s.status) && <div className="si-muted" style={{ fontSize: 11.5 }}>{L("যাচাইয়ের পরে বদলেছে", "Changed since it was checked")}</div>}
                        {s.notes.filter((n) => n === "cancelledAfterSend" || n === "changedAfterSend").map((n) => <div key={n} style={{ fontSize: 11.5, color: "#b91c1c", fontWeight: 700, maxWidth: 320, whiteSpace: "normal" }}>{reasonText(n, bn)}</div>)}
                        {x.doc.eInvoice?.lastError && ["ready", "queued", "rejected"].includes(s.status) && <div style={{ fontSize: 11.5, color: "#b91c1c" }}>ASP: {String(x.doc.eInvoice.lastError).slice(0, 160)}</div>}
                        {x.doc.eInvoice?.aspRef && <div className="si-muted" style={{ fontSize: 11.5 }}>ref {x.doc.eInvoice.aspRef}</div>}
                        {s.status === "draft" && <div className="si-muted" style={{ fontSize: 11.5 }}>{s.live === "ready" ? L("এখন প্রস্তুত দেখাচ্ছে", "Looks ready now") : L(`${s.problems.length}টি সমস্যা`, `${s.problems.length} problem(s)`)}</div>}
                      </td>
                      <td style={{ whiteSpace: "normal", overflow: "visible" }}>
                        <button type="button" className="pm-btn-secondary" onClick={() => setOpen(open === k ? "" : k)}>{open === k ? L("বন্ধ", "Close") : L("দেখুন", "Preview")}</button>
                        {isOwner && !["queued", "submitted", "accepted", "outOfScope"].includes(s.status) && <button type="button" className="pm-btn-secondary" onClick={() => validate(x)} disabled={busy}>{s.status === "rejected" ? L("আবার যাচাই", "Check again") : L("যাচাই", "Check")}</button>}
                        {s.scope === "in" && <button type="button" className="pm-btn-secondary" onClick={() => download(x)}>XML</button>}
                        {x.doc.eInvoice?.sentXml && <button type="button" className="pm-btn-secondary" title={L("ASP-তে যে XML গিয়েছিল", "The XML that went to the ASP")} onClick={() => saveTextFile(`sent-${String(s.edoc.id).replace(/[^\w.-]+/g, "_")}.xml`, x.doc.eInvoice.sentXml, "application/xml;charset=utf-8").catch((e) => toast?.(e?.message || String(e), "err"))}>{L("পাঠানো XML", "Sent XML")}</button>}
                        {isOwner && s.status === "ready" && <button type="button" className="pm-btn-secondary" onClick={() => queue(x, true)} disabled={busy}>{L("সারিতে রাখুন", "Queue for ASP")}</button>}
                        {isOwner && s.status === "queued" && <button type="button" className="pm-btn-secondary" onClick={() => queue(x, false)} disabled={busy}>{L("সারি থেকে সরান", "Take off queue")}</button>}
                        {canSend(x) && <button type="button" className="pm-btn-secondary" style={{ fontWeight: 700 }} onClick={() => send(x)} disabled={busy}>{L("ASP-তে পাঠান", "Send to ASP")}</button>}
                      </td>
                    </tr>
                    {open === k && (
                      <tr><td colSpan={8} style={{ background: "#f8fafc" }}>
                        {s.problems.length > 0 && <div style={{ marginBottom: 6 }}>{s.problems.map((p) => <div key={p} style={{ color: "#b91c1c", fontWeight: 700, fontSize: 12.5 }}>{reasonText(p, bn)}</div>)}</div>}
                        {s.scope === "b2c" && <div style={{ color: "#475569", fontWeight: 700, fontSize: 12.5, marginBottom: 6 }}>{reasonText("b2c", bn)}. {L("কাস্টমার ব্যবসা হলে কাস্টমার মাস্টারে TRN / TIN / ট্রেড লাইসেন্স দিন আর 'সাধারণ ভোক্তা' টিক তুলে দিন।", "If the customer is a business, add its TRN / TIN / trade licence on the customer master and untick 'Individual consumer'.")}</div>}
                        {s.scope === "in" && !s.problems.length && <div style={{ color: "#15803d", fontWeight: 700, fontSize: 12.5, marginBottom: 6 }}>{L("সব দরকারি তথ্য আছে - XML ASP-কে দেওয়া যায়", "All required fields are present - the XML can go to the ASP")}</div>}
                        {s.notes.length > 0 && <div style={{ marginBottom: 6 }}>{s.notes.map((n) => <div key={n} style={{ color: n.endsWith("AfterSend") ? "#b91c1c" : "#b45309", fontWeight: 700, fontSize: 12.5 }}>{reasonText(n, bn)}</div>)}</div>}
                        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))", gap: 4, fontSize: 12.5 }}>
                          {field(L("ফরম্যাট", "Format"), `PINT AE · ${x.kind === "credit" ? "CreditNote 381" : "Invoice 380"}`)}
                          {field(L("লেনদেনের ফ্ল্যাগ", "Transaction flags"), `${e.flags}${e.isExport ? ` (${L("রপ্তানি", "export")})` : ""}`)}
                          {field("UUID", e.uuid)}
                          {!e.billingRef && field(L("পরিশোধের শেষ তারিখ", "Payment due date"), fmtDay(e.dueDate))}
                          {e.paymentMeans && field(L("পরিশোধের মাধ্যম", "Payment means"), `${e.paymentMeans.code} ${e.paymentMeans.name}`)}
                          {e.creditReason && field(L("ক্রেডিট নোটের কারণ", "Credit note reason"), e.creditReason)}
                          {field(L("ক্রেতার ইলেকট্রনিক ঠিকানা", "Buyer electronic address"), `${e.buyer.endpoint.scheme}:${e.buyer.endpoint.id}`)}
                          {field(L("বিক্রেতা", "Seller"), `${e.seller.name} · TRN ${e.seller.trn || "-"} · TIN ${e.seller.tin || "-"} · ${e.seller.emirate || "-"}`)}
                          {field(L("ক্রেতা", "Buyer"), `${e.buyer.name} · TRN ${e.buyer.trn || "-"}${!e.buyer.trn && e.buyer.tin ? ` · TIN ${e.buyer.tin}` : ""} · ${e.buyer.country === "AE" ? e.buyer.emirate || "-" : e.buyer.country || "-"}`)}
                          {field(L("মুদ্রা", "Currency"), e.currency)}
                          {e.billingRef && field(L("মূল বিল", "Original bill"), `${e.billingRef.id} (${fmtDay(e.billingRef.issueDate)})`)}
                          {field(L("VAT ছাড়া", "Without VAT"), money(e.totals.taxExclusive))}
                          {field("VAT", money(e.totals.tax))}
                          {field(L("মোট", "Total"), money(e.totals.taxInclusive))}
                          {e.allowance && field(e.allowance.charge ? L("সমন্বয় (চার্জ)", "Adjustment (charge)") : L("বিলের ছাড়", "Bill discount"), money(e.allowance.amount))}
                          {field(L("VAT ভাগ", "VAT breakdown"), e.breakdown.map((b) => `${b.category} ${b.vatPerc}%: ${money(b.taxable)} / ${money(b.tax)}`).join(" · "))}
                          {field("QR", L("লাগে না - বানানো হয়নি", "Not required - not produced"))}
                        </div>
                        <table className="pm-table" style={{ marginTop: 6 }}>
                          <thead><tr><th>#</th><th>{L("আইটেম", "Item")}</th><th className="si-num">{L("পরিমাণ", "Qty")}</th><th className="si-num">{L("দাম", "Price")}</th><th className="si-num">{L("নিট", "Net")}</th><th>{L("VAT ধরন", "VAT cat.")}</th><th className="si-num">VAT</th></tr></thead>
                          <tbody>{e.lines.map((l) => <tr key={l.id}><td>{l.id}</td><td>{l.name}{l.code ? ` (${l.code})` : ""}</td><td className="si-num">{l.qty}</td><td className="si-num">{l.price}</td><td className="si-num">{money(l.net)}</td><td>{l.category || "?"} {l.vatPerc}%</td><td className="si-num">{money(l.vat)}</td></tr>)}</tbody>
                        </table>
                        {x.doc.eInvoice?.submittedAt && <div className="si-muted" style={{ marginTop: 4 }}>{L("ASP-তে পাঠানো", "Sent to ASP")}: {String(x.doc.eInvoice.submittedAt).slice(0, 16).replace("T", " ")} · {x.doc.eInvoice.aspName || ""} · HTTP {x.doc.eInvoice.httpStatus || "-"}{x.doc.eInvoice.aspStatus ? ` · ${x.doc.eInvoice.aspStatus}` : ""}{x.doc.eInvoice.submittedBy ? ` · ${x.doc.eInvoice.submittedBy}` : ""}</div>}
                        {x.doc.eInvoice?.validatedAt && <div className="si-muted" style={{ marginTop: 4 }}>{L("শেষ যাচাই", "Last checked")}: {String(x.doc.eInvoice.validatedAt).slice(0, 16).replace("T", " ")} · {x.doc.eInvoice.by || ""}</div>}
                      </td></tr>
                    )}
                  </React.Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <div className="si-note">
        {L(
          "শুধু ট্যাক্স ইনভয়েস আর তার রিটার্ন / ভ্যালু নোট (ক্রেডিট নোট) এখানে আসে। মাস্টারে নেই এমন নগদ কাস্টমার, বা 'সাধারণ ভোক্তা (B2C)' টিক দেওয়া কাস্টমারের বিল \"B2C\" দেখায় - পাঠাতে হয় না। TRN ছাড়া ব্যবসা-কাস্টমারের বিলও ই-ইনভয়েসের ভেতরে: কাস্টমার মাস্টারে TIN (১০ সংখ্যা) বা ট্রেড লাইসেন্স দিন। \"সারিতে রাখুন\" মানে বিলটা ASP-কে দেওয়ার জন্য তৈরি; পাঠানো হয় শুধু \"ASP-তে পাঠান\" চাপলে (বিল সেভ করলে নিজে থেকে যায় না)। ASP ফেরত দিলে কারণ দেখে বিল / মাস্টার ঠিক করে আবার যাচাই করে পাঠান। বিলের তারিখ থেকে ১৪ কর্মদিবসের মধ্যে ই-ইনভয়েস পাঠাতে হয়। ০% লাইন 'Zero rated' হিসেবে যায়; Exempt / Out of scope, AED ছাড়া মুদ্রা, ফ্রি জোন / মার্জিন স্কিম / এজেন্ট বিলিং-এর বিল S4 বানায় না - ASP-র পোর্টালে করুন।",
          "Only tax invoices and their returns / value notes (credit notes) are listed. A cash customer who is not in the master, or a customer ticked 'Individual consumer (B2C)', shows \"B2C\" - nothing is sent. A business customer without a TRN is still in scope: add its TIN (10 digits) or trade licence on the customer master. \"Queue for ASP\" means the bill is ready to hand over; it is sent only with \"Send to ASP\" (saving a bill does not send it). When the ASP rejects a document, read the reason, correct the bill / master, check again and send again. An e-invoice is due within 14 business days of the transaction date. A 0% line goes out as zero-rated; S4 does not build exempt / out-of-scope bills, bills in a currency other than AED, or free zone / margin scheme / agent billing bills - issue those on the ASP's portal.",
        )}
      </div>
      <div className="si-note">
        <b>{L("কবে থেকে (অর্থ মন্ত্রণালয়ের সিদ্ধান্ত ২৪৪/২০২৫, সংশোধন ৬৬/২০২৬)", "From when (Ministerial Decision 244 of 2025, amended by 66 of 2026)")}:</b>
        {PHASES.map((p) => <div key={p[1]}>- {bn ? p[0] : p[1]}</div>)}
        <div>{L("দেরি হলে (ASP নিয়োগে দেরিও) জরিমানা AED ৫,০০০ প্রতি মাস বা তার অংশ (ক্যাবিনেট সিদ্ধান্ত ১৭৩/২০২৬)। কোন পর্যায় আপনার দোকানের, তা নিজের হিসাব / পরামর্শকের সাথে মিলিয়ে নিন - S4 এটা ঠিক করে না।", "Delay (late ASP appointment included) is fined AED 5,000 per month or part of one (Cabinet Decision 173 of 2026). Which phase applies to your shop is for you / your adviser to confirm - S4 does not decide it.")}</div>
      </div>
    </div>
  );
}
