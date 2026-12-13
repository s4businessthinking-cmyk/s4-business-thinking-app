// Cheque Register and PDC Calendar inside the PDC screen: every cheque - received and issued, expenses paid by
// cheque too - in one read-only list with filters, totals, Print and Excel, and the same cheques on a month calendar
// by cheque date (money to bank / money that will be drawn each day). Rules: chequeRegister.js. Posting a cheque
// (cleared / bounced) stays on the PDC view.
import React, { useMemo, useState } from "react";
import { C, inp, lbl, btn, th, td, todayIso, fmtDate } from "../sales-invoice/SalesInvoiceDesktopForm.jsx";
import { printWithSettings } from "../print/printSettings.js";
import { generateStatementHTML } from "../print/printDesign.js";
import { saveTextFile } from "../utils/saveTextFile.js";
import DateField from "../components/DateField.jsx";
import { nextMonth, prevMonth } from "../reports/calendar.js";
import { chequeCalendar, chequeRegister, chequeRegisterFileName, chequeRegisterRows, chequeRows } from "./chequeRegister.js";

const f2 = (v) => (Math.round((parseFloat(v) || 0) * 100) / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const csvCell = (v) => { const s = String(v ?? ""); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
const WEEKDAYS = { en: ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"], bn: ["সোম", "মঙ্গল", "বুধ", "বৃহঃ", "শুক্র", "শনি", "রবি"] };
const monthName = (m, bn) => new Date(`${m}-01T00:00:00`).toLocaleString(bn ? "bn-BD" : "en-GB", { month: "long", year: "numeric" });

const CAL_CSS = `
.chq-cal { display: grid; grid-template-columns: repeat(7, minmax(0, 1fr)); gap: 3px; }
.chq-head { font-size: 11px; font-weight: 700; color: #4b5f86; text-align: center; padding: 2px 0; }
.chq-cell { min-height: 66px; border: 1px solid #b8c4d8; border-radius: 4px; padding: 3px 5px; text-align: left; font: inherit; color: #1f2937; background: #fff;
  display: flex; flex-direction: column; gap: 1px; cursor: pointer; min-width: 0; }
.chq-cell:hover { border-color: #2a78d6; }
.chq-cell:focus-visible { outline: 2px solid #2a78d6; outline-offset: 1px; }
.chq-cell.is-picked { border: 2px solid #2a78d6; padding: 2px 4px; }
.chq-cell.is-past { background: #f5f6f8; }
.chq-cell.is-due { border-color: #b45309; }
.chq-blank { min-height: 66px; }
.chq-date { font-size: 11px; color: #4b5f86; }
.chq-cell.is-today .chq-date { font-weight: 800; color: #111827; text-decoration: underline; }
.chq-line { font-size: 11.5px; font-variant-numeric: tabular-nums; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.chq-line b { font-weight: 700; }
.chq-due { font-size: 10.5px; font-weight: 700; color: #b45309; }
@media (max-width: 760px) { .chq-cell, .chq-blank { min-height: 50px; } .chq-line { font-size: 10px; } }
`;

export default function ChequeRegisterPanel({ lang = "en", cur = "AED", shopId, shopName = "", data, view = "register", canPrint = false }) {
  const bn = lang === "bn";
  const L = (b, e) => (bn ? b : e);
  const today = todayIso();
  const [dir, setDir] = useState("");
  const [status, setStatus] = useState("");
  const [bank, setBank] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [month, setMonth] = useState(today.slice(0, 7));
  const [picked, setPicked] = useState("");
  const calendar = view === "calendar";

  const all = useMemo(() => chequeRows(data, shopId), [data, shopId]);
  // the calendar shows whole months, so the date range is the register's only
  const reg = useMemo(() => chequeRegister(all, { dir, status, bank, today, ...(calendar ? {} : { from, to }) }), [all, dir, status, bank, today, calendar, from, to]);
  const cal = useMemo(() => (calendar ? chequeCalendar(reg.rows, month, { today }) : null), [calendar, reg, month, today]);
  const pickedRows = calendar && picked ? cal.days.find((d) => d.day === picked)?.rows || [] : [];

  const sideName = (r) => `${r.dir === "received" ? L("পাওয়া", "Received") : L("দেওয়া", "Issued")}${r.source === "expense" ? ` (${L("খরচ", "expense")})` : ""}`;
  const stateName = (r) => (r.overdue ? L("সময় হয়েছে", "Due") : r.status === "cleared" ? L("ক্লিয়ার", "Cleared") : r.status === "bounced" ? L("বাউন্স", "Bounced") : L("পেন্ডিং", "Pending"));
  const stateColor = (r) => (r.status === "cleared" ? C.green : r.status === "bounced" ? C.red : r.overdue ? "#b45309" : C.label);
  const period = calendar ? monthName(month, false) : from || to ? `${from ? fmtDate(from) : "Start"} - ${to ? fmtDate(to) : "End"}` : "All cheque dates";
  // what Print and Excel take: the list on screen (the calendar's month when the calendar is open)
  const outReg = () => (calendar ? chequeRegister(all, { dir, status, bank, today, from: `${month}-01`, to: `${month}-31` }) : reg);

  const print = () => {
    const rows = chequeRegisterRows(outReg());
    printWithSettings(generateStatementHTML({
      shopName, title: calendar ? "PDC CALENDAR - CHEQUES OF THE MONTH" : "CHEQUE REGISTER", subtitle: `${period}${bank ? ` · ${bank}` : ""}`,
      cols: rows[0].map((label, i) => ({ label, align: i === 7 ? "right" : undefined })), rows: rows.slice(1),
    }), { lang });
  };
  const exportCsv = async () => {
    const rows = chequeRegisterRows(outReg());
    const text = "﻿" + [[calendar ? "PDC CALENDAR - CHEQUES OF THE MONTH" : "CHEQUE REGISTER", period], [], ...rows].map((r) => r.map(csvCell).join(",")).join("\r\n");
    try { await saveTextFile(calendar ? `pdc-calendar-${month}.csv` : chequeRegisterFileName(from, to), text); } catch (e) { alert(e?.message || String(e)); }
  };

  const table = (rows) => (
    <table style={{ width: "100%", borderCollapse: "collapse" }}>
      <thead><tr>
        {[L("চেকের তারিখ", "Cheque Date"), L("দিক", "Side"), L("ভাউচার নং", "Vchr No"), L("ভাউচারের তারিখ", "Voucher Date"), L("পার্টি", "Party"), L("ব্যাংক", "Bank"), L("চেক নং", "Cheque No"), L("টাকা", "Amount"), L("অবস্থা", "Status"), L("পোস্টের তারিখ", "Post Date")]
          .map((h, i) => <th key={h} style={{ ...th, textAlign: i === 7 ? "right" : "left" }}>{h}</th>)}
      </tr></thead>
      <tbody>
        {rows.length === 0 && <tr><td colSpan={10} style={{ ...td, textAlign: "center", color: "#64748b", padding: 16 }}>{L("কোনো চেক নেই", "No cheques")}</td></tr>}
        {rows.map((r) => (
          <tr key={r.id} style={{ background: r.overdue ? "#fff7ed" : "#fff" }}>
            <td style={{ ...td, fontWeight: r.overdue ? 800 : 400 }}>{fmtDate(r.chequeDate)}</td>
            <td style={{ ...td, textAlign: "left" }}>{sideName(r)}</td>
            <td style={{ ...td, fontWeight: 700 }}>{r.no}</td>
            <td style={td}>{fmtDate(r.date)}</td>
            <td style={{ ...td, textAlign: "left" }}>{r.party}</td>
            <td style={{ ...td, textAlign: "left" }}>{r.bank}</td>
            <td style={td}>{r.chequeNo}</td>
            <td style={{ ...td, textAlign: "right", fontWeight: 700 }}>{f2(r.amount)}</td>
            <td style={{ ...td, color: stateColor(r), fontWeight: 800 }}>{stateName(r)}</td>
            <td style={td}>{r.postDate ? fmtDate(r.postDate) : ""}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );

  const sideTotal = (label, t) => (
    <span style={{ fontSize: 12 }}>
      <b>{label}</b> {t.count} · {cur} <b>{f2(t.amount)}</b>
      <span style={{ color: "#4b5f86" }}> ({L("পেন্ডিং", "pending")} {f2(t.pending)}, {L("ক্লিয়ার", "cleared")} {f2(t.cleared)}{t.bouncedCount ? `, ${L("বাউন্স", "bounced")} ${f2(t.bounced)}` : ""})</span>
      {t.overdueCount > 0 && <b style={{ color: "#b45309" }}> · {L(`${t.overdueCount}টির সময় হয়েছে`, `${t.overdueCount} due`)} {f2(t.overdue)}</b>}
    </span>
  );

  return (
    <div style={{ padding: "10px 12px", display: "grid", gap: 8, minHeight: 0, overflow: "auto" }}>
      <style>{CAL_CSS}</style>
      <div style={{ display: "flex", alignItems: "flex-end", gap: 10, flexWrap: "wrap" }}>
        <div>
          <div style={lbl}>{L("দিক", "Side")}</div>
          <select style={inp({ width: 150, fontWeight: 700 })} value={dir} onChange={(e) => setDir(e.target.value)}>
            <option value="">{L("পাওয়া + দেওয়া", "Received + Issued")}</option>
            <option value="received">{L("পাওয়া চেক", "Received")}</option>
            <option value="issued">{L("দেওয়া চেক", "Issued")}</option>
          </select>
        </div>
        <div>
          <div style={lbl}>{L("অবস্থা", "Status")}</div>
          <select style={inp({ width: 130 })} value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="">{L("সব", "All")}</option>
            <option value="pending">{L("পেন্ডিং", "Pending")}</option>
            <option value="cleared">{L("ক্লিয়ার", "Cleared")}</option>
            <option value="bounced">{L("বাউন্স", "Bounced")}</option>
          </select>
        </div>
        <div>
          <div style={lbl}>{L("ব্যাংক", "Bank")}</div>
          <select style={inp({ width: 180 })} value={bank} onChange={(e) => setBank(e.target.value)}>
            <option value="">{L("সব", "All")}</option>
            {reg.banks.map((b) => <option key={b} value={b}>{b}</option>)}
          </select>
        </div>
        {calendar ? (
          <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
            <button type="button" style={btn()} onClick={() => { setMonth(prevMonth(month)); setPicked(""); }} aria-label={L("আগের মাস", "Previous month")}>&lt;</button>
            <b style={{ minWidth: 130, textAlign: "center" }}>{monthName(month, bn)}</b>
            <button type="button" style={btn()} onClick={() => { setMonth(nextMonth(month)); setPicked(""); }} aria-label={L("পরের মাস", "Next month")}>&gt;</button>
            <button type="button" style={btn()} onClick={() => { setMonth(today.slice(0, 7)); setPicked(""); }}>{L("এই মাস", "This month")}</button>
          </div>
        ) : (
          <>
            <div>
              <div style={lbl}>{L("চেকের তারিখ থেকে", "Cheque Date From")}</div>
              <DateField style={inp({ width: 140 })} value={from} onChange={(e) => setFrom(e.target.value)} />
            </div>
            <div>
              <div style={lbl}>{L("পর্যন্ত", "To")}</div>
              <DateField style={inp({ width: 140 })} value={to} onChange={(e) => setTo(e.target.value)} />
            </div>
          </>
        )}
        <div style={{ marginLeft: "auto", display: "flex", gap: 6 }}>
          {canPrint && <button type="button" style={btn()} onClick={print} disabled={!outReg().rows.length}>{L("প্রিন্ট", "Print")}</button>}
          {canPrint && <button type="button" style={btn()} onClick={exportCsv} disabled={!outReg().rows.length}>Excel</button>}
        </div>
      </div>

      {calendar ? (
        <>
          <div style={{ display: "flex", gap: 16, flexWrap: "wrap", fontSize: 12 }}>
            <span><b>{L("জমা হবে", "In")}</b> {cal.totals.inCount} · {cur} <b>{f2(cal.totals.inAmount)}</b></span>
            <span><b>{L("কাটবে", "Out")}</b> {cal.totals.outCount} · {cur} <b>{f2(cal.totals.outAmount)}</b></span>
            {cal.totals.overdueCount > 0 && <b style={{ color: "#b45309" }}>{L(`${cal.totals.overdueCount}টি চেকের সময় হয়েছে, পোস্ট হয়নি`, `${cal.totals.overdueCount} cheque(s) due and not posted`)}</b>}
          </div>
          <div className="chq-cal" role="grid" aria-label={monthName(month, false)}>
            {WEEKDAYS[bn ? "bn" : "en"].map((w) => <div key={w} className="chq-head" role="columnheader">{w}</div>)}
            {cal.weeks.flat().map((c, i) => {
              if (!c) return <div key={`b${i}`} className="chq-blank" />;
              const label = `${fmtDate(c.day)}: ${L("জমা", "in")} ${f2(c.inAmount)} (${c.inCount}), ${L("কাটবে", "out")} ${f2(c.outAmount)} (${c.outCount})`;
              return (
                <button key={c.day} type="button" role="gridcell" aria-pressed={picked === c.day} aria-label={label} title={label}
                  className={["chq-cell", c.isPast ? "is-past" : "", c.isToday ? "is-today" : "", c.overdueCount ? "is-due" : "", picked === c.day ? "is-picked" : ""].filter(Boolean).join(" ")}
                  onClick={() => setPicked(picked === c.day ? "" : c.day)}>
                  <span className="chq-date">{c.date}</span>
                  {c.inCount > 0 && <span className="chq-line">{L("জমা", "In")} <b>{f2(c.inAmount)}</b> ({c.inCount})</span>}
                  {c.outCount > 0 && <span className="chq-line">{L("কাটবে", "Out")} <b>{f2(c.outAmount)}</b> ({c.outCount})</span>}
                  {c.overdueCount > 0 && <span className="chq-due">{L(`${c.overdueCount}টি পোস্ট হয়নি`, `${c.overdueCount} not posted`)}</span>}
                </button>
              );
            })}
          </div>
          {picked && (
            <div>
              <div style={{ ...lbl, marginBottom: 3 }}>{fmtDate(picked)} - {L(`${pickedRows.length}টি চেক`, `${pickedRows.length} cheque(s)`)}</div>
              <div style={{ border: `1px solid ${C.border}`, background: "#fff", overflow: "auto" }}>{table(pickedRows)}</div>
            </div>
          )}
        </>
      ) : (
        <>
          <div style={{ border: `1px solid ${C.border}`, maxHeight: "58vh", overflow: "auto", background: "#fff" }}>{table(reg.rows)}</div>
          <div style={{ display: "flex", gap: 18, flexWrap: "wrap" }}>
            {dir !== "issued" && sideTotal(L("পাওয়া:", "Received:"), reg.totals.received)}
            {dir !== "received" && sideTotal(L("দেওয়া:", "Issued:"), reg.totals.issued)}
          </div>
        </>
      )}
      <div style={{ fontSize: 11.5, color: "#4b5f86" }}>
        {calendar
          ? L("চেকের গায়ের তারিখ অনুযায়ী: জমা = কাস্টমারের চেক যা ব্যাংকে দেওয়া যাবে, কাটবে = সাপ্লায়ার বা খরচের চেক যা আপনার হিসাব থেকে যাবে। বাউন্স চেক টাকায় ধরা হয় না, দিনে ক্লিক করলে তালিকায় দেখায়। কমলা বর্ডার = তারিখ এসে গেছে কিন্তু চেক এখনো পোস্ট হয়নি। ক্লিয়ার / বাউন্স করতে PDC ভিউতে যান।",
            "By the date written on the cheque: In = customer cheques that can be banked, Out = supplier and expense cheques that will leave your account. A bounced cheque is not in the money; click a day to list it. An orange border = the date has come and a cheque is still not posted. Clear / bounce a cheque on the PDC view.")
          : L("সব চেক এক তালিকায়: কাস্টমারের রিসিট (পাওয়া), সাপ্লায়ারের পেমেন্ট আর চেকে দেওয়া খরচ (দেওয়া) - পেন্ডিং, ক্লিয়ার, বাউন্স সব। বাউন্স চেক সংখ্যায় ধরা, টাকার মোটে নয়। 'সময় হয়েছে' = তারিখ এসে গেছে, এখনো পোস্ট হয়নি। শুধু দেখার জন্য - ক্লিয়ার / বাউন্স করতে PDC ভিউতে যান।",
            "Every cheque in one list: customer receipts (received), supplier payments and expenses paid by cheque (issued) - pending, cleared and bounced. A bounced cheque is counted, not in the money total. 'Due' = the date has come and it is still not posted. Read only - clear / bounce a cheque on the PDC view.")}
      </div>
    </div>
  );
}
