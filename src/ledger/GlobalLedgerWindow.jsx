// Global Ledger (Ctrl+L): every account of the shop in one window - customers, suppliers, cash & bank, sales,
// purchases, VAT, expenses, partners, journal accounts. Left: accounts with balances; right: the chosen account's
// statement, or the trial balance when none is chosen. Read-only, worked out from the saved documents.
// Multiple ledgers: tick several accounts for one combined statement (globalLedger.js combinedStatement).
// Group vouchers: pick an account group for the vouchers of all its accounts (groupVouchers.js).
// Negative ledgers: the accounts whose balance is on the wrong side as at the To date (negativeLedgers.js).
// embedded: shown as a page (menu / dashboard) instead of a window over the screen.
import React, { useEffect, useMemo, useRef, useState } from "react";
import { C, inp, lbl, btn, fmtDate } from "../sales-invoice/SalesInvoiceDesktopForm.jsx";
import { docModalTitleChrome } from "../sales-invoice/docDesktopLayout.js";
import { useEscapeKey, useWindowState, WindowButtons, MinimizedChip } from "../components/WindowChrome.jsx";
import { usePmFitHeight, usePmMobile } from "../sales-invoice/siSkin";
import { offlineList } from "../offline/offlineRepository";
import { loadInvoiceRows, rowsOf } from "../inventory/stockFromInvoices";
import { expenseCategoryLabel } from "../expenses/ExpensesTab.jsx";
import { printWithSettings } from "../print/printSettings.js";
import { generateStatementHTML } from "../print/printDesign.js";
import { accountNatureOf } from "./accountNature.js";
import { buildGlobalLedger, balances, accountStatement, combinedStatement, GROUPS } from "./globalLedger.js";
import { saveTextFile } from "../utils/saveTextFile.js";
import { accountGroupChoices } from "./groupVouchers.js";
import { negativeLedgers } from "./negativeLedgers.js";
import { ledgerOptsWithBranches, loadBranchMaster } from "../branch-transfer/branchLedgerOpts.js";
import { groupPath, normalizeGroups } from "./coaGroups.js";
import DateField from "../components/DateField.jsx";
import { useFindShortcut, usePrintShortcut } from "../utils/useDesktopFormShortcuts.js";
import { hintFind, hintPrint } from "../utils/desktopFormShortcuts.js";

const money = (v) => (Math.round((Number(v) || 0) * 100) / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const drCr = (v) => (Math.abs(v) < 0.005 ? "0.00" : `${money(Math.abs(v))} ${v > 0 ? "Dr" : "Cr"}`);
const csvCell = (v) => { const s = String(v ?? ""); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
const localDay = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

export const TYPE_LABEL = {
  sale: ["বিক্রয়", "Sales"], saleReceipt: ["বিলে জমা", "Paid on bill"], purchase: ["ক্রয়", "Purchase"], purchasePayment: ["বিলে পেমেন্ট", "Paid on bill"],
  opening: ["ওপেনিং", "Opening"], receipt: ["রসিদ", "Receipt"], payment: ["পেমেন্ট", "Payment"], salesReturn: ["সেলস রিটার্ন", "Sales return"],
  purchaseReturn: ["পারচেজ রিটার্ন", "Purchase return"], refundPaid: ["রিফান্ড দেওয়া", "Refund paid"], refundReceived: ["রিফান্ড পাওয়া", "Refund received"],
  expense: ["খরচ", "Expense"], journal: ["জার্নাল", "Journal"], contra: ["কন্ট্রা", "Contra"], capitalIn: ["মূলধন জমা", "Capital in"],
  capitalOut: ["মূলধন ফেরত", "Capital out"], drawing: ["ড্রয়িং", "Drawing"], payout: ["পার্টনারকে দেওয়া", "Paid to partner"],
  distribution: ["লাভ বণ্টন", "Profit share"], bank: ["ব্যাংক এন্ট্রি", "Bank entry"],
  stockAdjust: ["স্টক অ্যাডজাস্টমেন্ট", "Stock adjustment"], warrantyStock: ["ওয়ারেন্টি বদলি স্টক", "Warranty replacement"],
};

export default function GlobalLedgerWindow({ lang = "en", shopId = "", shop = null, shopName = "", cur = "AED", customers = [], vendors = [], products = [], valuation = "average", onClose, embedded = false, canPrint = false, chartOfAccounts = null, coaGroups = null, toast = null }) {
  const bn = lang === "bn";
  const L = (b, e) => (bn ? b : e);
  const win = useWindowState({ maximized: true });
  useEscapeKey(() => onClose?.(), { enabled: !embedded && !win.min, level: 2 });
  const pageRef = useRef(null);
  const mobile = usePmMobile();
  const fitH = usePmFitHeight(pageRef, mobile);
  const [data, setData] = useState(null);
  const [branchMaster, setBranchMaster] = useState([]);
  const [error, setError] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState(() => localDay());
  const [search, setSearch] = useState("");
  const [hideZero, setHideZero] = useState(false);
  const [selKey, setSelKey] = useState("");
  // Multiple ledgers: the accounts ticked for one combined statement, in the order they were ticked
  const [multiOn, setMultiOn] = useState(false);
  const [multi, setMulti] = useState([]);
  // Group vouchers: the account group whose vouchers are shown ("" = none)
  const [groupSel, setGroupSel] = useState("");
  // Negative ledgers: the list of accounts on the wrong side, in place of the statement
  const [negOn, setNegOn] = useState(false);
  const toggleMulti = (key) => setMulti((list) => (list.includes(key) ? list.filter((k) => k !== key) : [...list, key]));
  const searchRef = useRef(null);
  const listRef = useRef(null);

  useEffect(() => {
    let cancelled = false;
    Promise.all([
      loadInvoiceRows(), offlineList("salesReceipts"), offlineList("purchasePayments"), offlineList("expenses"),
      offlineList("accountVouchers").catch(() => []), offlineList("partnerEntries").catch(() => []), offlineList("bankReconciliations").catch(() => []),
    ]).then(([rows, rc, pm, ex, av, pe, br]) => {
      if (cancelled) return;
      setData({
        salesInvoices: rows.salesInvoices, purchaseInvoices: rows.purchaseInvoices, salesReturns: rows.extras?.salesReturns || [], purchaseReturns: rows.extras?.purchaseReturns || [], stockAdjustments: rows.extras?.stockAdjustments || [], warrantyClaims: rows.extras?.warrantyClaims || [],
        receipts: rowsOf(rc), payments: rowsOf(pm), expenses: rowsOf(ex), accountVouchers: rowsOf(av), partnerEntries: rowsOf(pe),
        bankEntries: rowsOf(br).filter((d) => d?.kind === "entry"),
      });
    }).catch((err) => { console.warn("[S4 Global Ledger] load failed", err); if (!cancelled) setError(String(err?.message || err)); });
    loadBranchMaster(shopId, shop).then((rows) => { if (!cancelled) setBranchMaster(rows || []); });
    return () => { cancelled = true; };
  }, [shopId, shop]);

  // Account codes from the chart of accounts, shown next to the name (the ledger itself is built from the documents).
  const codeOf = useMemo(() => new Map((Array.isArray(chartOfAccounts) ? chartOfAccounts : []).filter((a) => a?.code && a?.name).map((a) => [String(a.name).trim().toLowerCase(), a.code])), [chartOfAccounts]);
  // the shop's own sub-group of an account (CoA groups), shown under the name; the ledger groups stay as posted
  const subGroupOf = useMemo(() => {
    const groups = normalizeGroups(coaGroups);
    return new Map((Array.isArray(chartOfAccounts) ? chartOfAccounts : []).filter((a) => a?.groupId && a?.name).map((a) => [String(a.name).trim().toLowerCase(), groupPath(groups, a.groupId, lang === "bn")]).filter(([, p]) => p));
  }, [chartOfAccounts, coaGroups, lang]);
  const natureOf = useMemo(() => accountNatureOf(chartOfAccounts, coaGroups), [chartOfAccounts, coaGroups]);
  const branchLedgerOpts = useMemo(() => ledgerOptsWithBranches(shop, branchMaster), [shop, branchMaster]);
  const ledger = useMemo(() => (data ? buildGlobalLedger(data, { shopId, customers, vendors, products, natureOf, valuation, expenseLabel: (e) => expenseCategoryLabel(e, false), ...branchLedgerOpts }) : null), [data, shopId, customers, vendors, products, natureOf, valuation, branchLedgerOpts]);
  const bal = useMemo(() => (ledger ? balances(ledger.postings, to) : new Map()), [ledger, to]);

  // accounts by group, filtered by the search, zero balances hidden unless asked
  const groups = useMemo(() => {
    if (!ledger) return [];
    const q = search.trim().toLowerCase();
    return GROUPS.map((g) => ({
      ...g,
      accounts: [...ledger.accounts.values()]
        .filter((a) => a.group === g.id && (!q || a.name.toLowerCase().includes(q) || String(codeOf.get(a.name.toLowerCase()) || "").toLowerCase().includes(q)) && (!hideZero || Math.abs(bal.get(a.key) || 0) >= 0.005 || a.key === selKey || multi.includes(a.key)))
        .sort((a, b) => a.name.localeCompare(b.name)),
    })).filter((g) => g.accounts.length);
  }, [ledger, search, hideZero, bal, selKey, multi]);
  const flat = useMemo(() => groups.flatMap((g) => g.accounts), [groups]);
  const selected = ledger?.accounts.get(selKey) || null;
  const st = useMemo(() => (ledger && selKey ? accountStatement(ledger.postings, selKey, { from, to }) : null), [ledger, selKey, from, to]);

  // the combined statement of the ticked accounts (only accounts that still exist)
  const multiKeys = useMemo(() => (ledger ? multi.filter((k) => ledger.accounts.has(k)) : []), [ledger, multi]);
  // the ledger's own groups and the shop's chart-of-accounts groups that have accounts
  const groupChoices = useMemo(() => (ledger ? accountGroupChoices(ledger.accounts, chartOfAccounts, coaGroups, lang === "bn") : []), [ledger, chartOfAccounts, coaGroups, lang]);
  const groupPick = groupChoices.find((c) => c.id === groupSel) || null;
  // one combined statement serves both: a picked group's accounts, else the ticked ones
  const comboKeys = groupPick ? groupPick.keys : multiOn ? multiKeys : [];
  const combo = useMemo(() => (ledger && comboKeys.length ? combinedStatement(ledger.postings, comboKeys, { from, to }) : null), [ledger, comboKeys, from, to]);
  const nameOf = (key) => ledger?.accounts.get(key)?.name || key;

  const neg = useMemo(() => (ledger ? negativeLedgers(ledger.accounts, bal) : null), [ledger, bal]);
  // what a wrong-side balance means, by group
  const negMeaning = (r) => ({
    customer: L("অগ্রিম / বেশি পাওয়া — কাস্টমার আমাদের কাছে পাবে", "Advance / overpaid — we owe the customer"),
    vendor: L("অগ্রিম / বেশি দেওয়া — সাপ্লায়ারের কাছে আমরা পাব", "Advance / overpaid — the supplier owes us"),
    money: L("শূন্যের নিচে — জমার চেয়ে বেশি খরচ (এন্ট্রি বাদ পড়েছে বা ওভারড্রাফট)", "Below zero — more paid out than came in (a missing entry or an overdraft)"),
    income: L("আয়ের খাত ডেবিটে", "Income account in debit"),
    expense: L("খরচের খাত ক্রেডিটে", "Expense account in credit"),
    tax: r.normal === "cr" ? L("বিক্রির VAT ডেবিটে — রিটার্ন বিক্রির চেয়ে বেশি", "Output VAT in debit — returns exceed sales") : L("ক্রয়ের VAT ক্রেডিটে — রিটার্ন ক্রয়ের চেয়ে বেশি", "Input VAT in credit — returns exceed purchases"),
    equity: r.normal === "cr" ? L("মূলধন / পার্টনার ডেবিটে — জমার চেয়ে বেশি তোলা", "Capital / partner in debit — more drawn than put in") : L("ক্রেডিটে", "In credit"),
    asset: L("সম্পদের খাত ক্রেডিটে", "Asset account in credit"),
    liability: L("দেনার খাত ডেবিটে — বেশি পরিশোধ", "Liability account in debit — overpaid"),
  })[r.group] || "";
  const negTable = () => ({
    cols: [L("খাত", "Account"), L("গ্রুপ", "Group"), L("স্বাভাবিক দিক", "Normal side"), `${L("ব্যালেন্স", "Balance")} (${cur})`, L("এর মানে", "What it means")],
    rows: neg.rows.map((r) => [r.name, groupName(r.group), r.normal === "dr" ? "Dr" : "Cr", drCr(r.balance), negMeaning(r)]),
    foot: [L("মোট", "Total"), L(`${neg.count}টি খাত`, `${neg.count} account${neg.count === 1 ? "" : "s"}`), "", "", ""],
  });
  const negTitle = () => L("নেগেটিভ লেজার (উল্টো দিকের ব্যালেন্স)", "NEGATIVE LEDGERS (BALANCES ON THE WRONG SIDE)");
  const asAt = `${L("পর্যন্ত", "As at")} ${to ? fmtDate(to) : L("আজ", "today")}`;
  const exportNeg = async () => {
    if (!neg) return;
    const t = negTable();
    const text = "\uFEFF" + [[negTitle(), asAt], [], t.cols, ...t.rows, t.foot].map((r) => r.map((c) => csvCell(String(c ?? "").trim())).join(",")).join("\r\n");
    try { await saveTextFile(`negative-ledgers-${to || "today"}.csv`, text); } catch (e) { toast?.(e.message || String(e), "err"); }
  };

  const trial = useMemo(() => {
    if (!ledger) return null;
    const rows = [...ledger.accounts.values()].map((a) => ({ a, v: bal.get(a.key) || 0 })).filter((r) => Math.abs(r.v) >= 0.005)
      .sort((x, y) => GROUPS.findIndex((g) => g.id === x.a.group) - GROUPS.findIndex((g) => g.id === y.a.group) || x.a.name.localeCompare(y.a.name));
    const dr = rows.reduce((t, r) => t + Math.max(0, r.v), 0), cr = rows.reduce((t, r) => t + Math.max(0, -r.v), 0);
    return { rows, dr, cr };
  }, [ledger, bal]);

  useEffect(() => { if (!win.min) setTimeout(() => searchRef.current?.focus(), 0); }, [win.min, data]);
  useEffect(() => { listRef.current?.querySelector("[data-sel='1']")?.scrollIntoView({ block: "nearest" }); }, [selKey]);

  const onSearchKey = (e) => {
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    e.preventDefault();
    if (!flat.length) return;
    const i = flat.findIndex((a) => a.key === selKey);
    const next = e.key === "ArrowDown" ? (i < 0 ? 0 : Math.min(flat.length - 1, i + 1)) : (i <= 0 ? -1 : i - 1);
    setSelKey(next < 0 ? "" : flat[next].key);
  };

  const groupName = (id) => { const g = GROUPS.find((x) => x.id === id); return g ? (bn ? g.bn : g.en) : id; };
  const typeName = (t) => { const x = TYPE_LABEL[t]; return x ? (bn ? x[0] : x[1]) : t; };
  const period = `${from ? fmtDate(from) : L("শুরু", "Start")} — ${to ? fmtDate(to) : L("আজ", "Today")}`;

  // the combined statement as two tables: the accounts with their totals, then every line
  const comboTables = () => ({
    summary: {
      cols: [L("খাত", "Account"), L("গ্রুপ", "Group"), L("লাইন", "Lines"), L("ওপেনিং", "Opening"), `Debit (${cur})`, `Credit (${cur})`, L("শেষ ব্যালেন্স", "Closing")],
      rows: combo.accounts.map((a) => [nameOf(a.key), groupName(ledger.accounts.get(a.key)?.group), String(a.lines), drCr(a.opening), money(a.dr), money(a.cr), drCr(a.closing)]),
      foot: [L("মোট", "Total"), "", String(combo.lines.length), drCr(combo.opening), money(combo.dr), money(combo.cr), drCr(combo.closing)],
    },
    lines: {
      cols: ["Date", L("খাত", "Account"), "Type", "No", L("বিপরীত খাত", "Particulars"), L("বিবরণ", "Narration"), `Debit (${cur})`, `Credit (${cur})`, L("মোট ব্যালেন্স", "Combined balance")],
      rows: [
        ["", "", "", "", L("ওপেনিং ব্যালেন্স", "Opening balance"), "", "", "", drCr(combo.opening)],
        ...combo.lines.map((p) => [fmtDate(p.date), nameOf(p.key), typeName(p.type), p.no, p.against, p.narration, p.dr ? money(p.dr) : "", p.cr ? money(p.cr) : "", drCr(p.balance)]),
      ],
      foot: [L("মোট", "Total"), "", "", "", "", "", money(combo.dr), money(combo.cr), drCr(combo.closing)],
    },
  });
  const comboTitle = () => (groupPick
    ? L(`গ্রুপ ভাউচার — ${groupPick.label} (${combo.accounts.length}টি খাত)`, `GROUP VOUCHERS — ${groupPick.label} (${combo.accounts.length} accounts)`)
    : L(`একাধিক লেজার (${combo.accounts.length}টি খাত)`, `MULTIPLE LEDGERS (${combo.accounts.length} accounts)`));
  const exportCombo = async () => {
    if (!combo) return;
    const t = comboTables();
    const out = [[comboTitle(), period], [], t.summary.cols, ...t.summary.rows, t.summary.foot, [], t.lines.cols, ...t.lines.rows, t.lines.foot];
    const text = "\uFEFF" + out.map((r) => r.map((c) => csvCell(String(c ?? "").trim())).join(",")).join("\r\n");
    try { await saveTextFile(`${groupPick ? "group-vouchers" : "multiple-ledgers"}-${from || "start"}_${to || "today"}.csv`, text); } catch (e) { toast?.(e.message || String(e), "err"); }
  };

  const print = () => {
    if (negOn && neg) {
      const t = negTable();
      printWithSettings(generateStatementHTML({
        shopName, title: negTitle(), subtitle: asAt,
        cols: t.cols.map((label, i) => ({ label, align: i === 3 ? "right" : undefined })), rows: t.rows, foot: t.foot,
      }), { lang });
      return;
    }
    if (combo) {
      const t = comboTables();
      // one printed table: the lines and their total, a gap, then the accounts' totals (padded to the lines' columns)
      const width = t.lines.cols.length;
      const pad = (r) => [...r, ...Array(width).fill("")].slice(0, width);
      printWithSettings(generateStatementHTML({
        shopName, title: comboTitle(), subtitle: period, partyLine: groupPick ? groupPick.label : combo.accounts.map((a) => nameOf(a.key)).join(", "),
        cols: t.lines.cols.map((label, i) => ({ label, align: i >= 6 ? "right" : undefined })),
        rows: [...t.lines.rows, pad(t.lines.foot), pad([]), pad(t.summary.cols), ...t.summary.rows.map(pad), pad(t.summary.foot)],
      }), { lang });
      return;
    }
    if (selected && st) {
      const rows = [
        ["", "", "", L("ওপেনিং ব্যালেন্স", "Opening balance"), "", "", "", drCr(st.opening)],
        ...st.lines.map((p) => [fmtDate(p.date), typeName(p.type), p.no, p.against, p.narration, p.dr ? money(p.dr) : "", p.cr ? money(p.cr) : "", drCr(p.balance)]),
      ];
      printWithSettings(generateStatementHTML({
        shopName, title: L("লেজার", "LEDGER"), subtitle: period, partyLine: `${selected.name} (${groupName(selected.group)})`,
        cols: [{ label: "Date" }, { label: "Type" }, { label: "No" }, { label: "Particulars" }, { label: "Narration" }, { label: `Debit (${cur})`, align: "right" }, { label: `Credit (${cur})`, align: "right" }, { label: "Balance", align: "right" }],
        rows, foot: ["", "", "", L("মোট", "Total"), "", money(st.dr), money(st.cr), drCr(st.closing)],
      }), { lang });
    } else if (trial) {
      printWithSettings(generateStatementHTML({
        shopName, title: L("ট্রায়াল ব্যালেন্স", "TRIAL BALANCE"), subtitle: `${L("পর্যন্ত", "As at")} ${to ? fmtDate(to) : L("আজ", "today")}`,
        cols: [{ label: "Account" }, { label: "Group" }, { label: `Debit (${cur})`, align: "right" }, { label: `Credit (${cur})`, align: "right" }],
        rows: trial.rows.map((r) => [r.a.name, groupName(r.a.group), r.v > 0 ? money(r.v) : "", r.v < 0 ? money(-r.v) : ""]),
        foot: [L("মোট", "Total"), "", money(trial.dr), money(trial.cr)],
      }), { lang });
    }
  };
  useFindShortcut({ active: !win.min, onFind: () => searchRef.current?.focus() });
  usePrintShortcut({ active: canPrint, disabled: !ledger, onPrint: print });

  const th = { padding: "5px 6px", background: C.head, color: "#fff", fontSize: 12, fontWeight: 700, position: "sticky", top: 0, textAlign: "left", whiteSpace: "nowrap" };
  const td = { padding: "4px 6px", borderBottom: `1px solid ${C.border}`, fontSize: 12.5, verticalAlign: "top" };
  const num = { ...td, textAlign: "right", whiteSpace: "nowrap", fontVariantNumeric: "tabular-nums" };
  const winTitle = ` ${L("গ্লোবাল লেজার", "Global Ledger")} (Ctrl+L)${selected ? ` — ${selected.name}` : ""}`;

  const body = (
    <>

          <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap", padding: "8px 12px", borderBottom: `1px solid ${C.border}` }}>
            <span style={lbl}>From</span>
            <DateField style={inp({ width: 140 })} value={from} onChange={(e) => setFrom(e.target.value)} />
            <span style={lbl}>To</span>
            <DateField style={inp({ width: 140 })} value={to} onChange={(e) => setTo(e.target.value)} />
            {(from || to !== localDay()) && <button type="button"onClick={() => { setFrom(""); setTo(localDay()); }} style={btn()}>{L("আজ পর্যন্ত সব", "All till today")}</button>}
            <label style={{ ...lbl, fontWeight: 600, display: "flex", alignItems: "center", gap: 4, cursor: "pointer" }}>
              <input type="checkbox"checked={hideZero} onChange={(e) => setHideZero(e.target.checked)} /> {L("শূন্য ব্যালেন্স লুকান", "Hide zero balances")}
            </label>
            {groupChoices.length > 0 && (
              <select style={inp({ width: 230 })} value={groupPick ? groupSel : ""} onChange={(e) => setGroupSel(e.target.value)} aria-label={L("গ্রুপ ভাউচার", "Group vouchers")}
                title={L("একটা অ্যাকাউন্ট গ্রুপ বাছুন — তার সব খাতের ভাউচার একসাথে", "Pick an account group for the vouchers of all its accounts")}>
                <option value="">{L("গ্রুপ ভাউচার: —", "Group vouchers: —")}</option>
                {groupChoices.map((c) => <option key={c.id} value={c.id}>{`${c.label} (${c.keys.length})`}</option>)}
              </select>
            )}
            <label title={L("কয়েকটা খাতে টিক দিন — সবগুলোর একসাথে স্টেটমেন্ট", "Tick several accounts for one combined statement")} style={{ ...lbl, fontWeight: 700, display: "flex", alignItems: "center", gap: 4, cursor: "pointer" }}>
              <input type="checkbox"checked={multiOn} onChange={(e) => setMultiOn(e.target.checked)} /> {L("একাধিক লেজার", "Multiple ledgers")}{multiOn && multiKeys.length ? ` (${multiKeys.length})` : ""}
            </label>
            {multiOn && multi.length > 0 && <button type="button"onClick={() => setMulti([])} style={btn()}>{L("টিক সরান", "Clear ticks")}</button>}
            <label title={L("যে খাতগুলোর ব্যালেন্স উল্টো দিকে (To তারিখ পর্যন্ত)", "Accounts whose balance is on the wrong side (as at the To date)")} style={{ ...lbl, fontWeight: 700, display: "flex", alignItems: "center", gap: 4, cursor: "pointer", color: neg?.count ? C.red : undefined }}>
              <input type="checkbox"checked={negOn} onChange={(e) => setNegOn(e.target.checked)} /> {L("নেগেটিভ লেজার", "Negative ledgers")}{neg ? ` (${neg.count})` : ""}
            </label>
            <span style={{ marginLeft: "auto", display: "flex", gap: 8 }}>
              {canPrint && negOn && neg && <button type="button"onClick={exportNeg} style={btn()}>Excel</button>}
              {canPrint && !negOn && combo && <button type="button"onClick={exportCombo} style={btn()}>Excel</button>}
              {selected && <button type="button"onClick={() => setSelKey("")} style={btn()}> {L("ট্রায়াল ব্যালেন্স", "Trial balance")}</button>}
              {canPrint && <button type="button"title="Ctrl+P" onClick={print} disabled={!ledger} style={btn("#dbeafe", "#1e40af")}> {L("প্রিন্ট", "Print")}{hintPrint()}</button>}
            </span>
          </div>

          {error && <div style={{ padding: 12, color: C.red, fontWeight: 700 }}>{L("ডেটা পড়া যায়নি: ", "Could not load: ")}{error}</div>}
          {!ledger && !error && <div style={{ padding: 24, textAlign: "center", fontWeight: 700 }}>{L("লোড হচ্ছে…", "Loading…")}</div>}
          {ledger && (
            // Side-by-side needs real width for both panes; a phone doesn't have it, so stack
            // them full-width instead of squeezing the statement into a sliver next to the list.
            <div style={{ display: mobile ? "flex" : "grid", flexDirection: mobile ? "column" : undefined, gridTemplateColumns: mobile ? undefined : "minmax(240px, 320px) 1fr", gap: 10, padding: 10, flex: 1, minHeight: 0, overflow: mobile ? "auto" : undefined }}>
              <div style={{ display: "flex", flexDirection: "column", minHeight: 0, ...(mobile ? { maxHeight: 220, flexShrink: 0 } : {}), background: "#fff", border: `1px solid ${C.border}` }}>
                <div style={{ padding: 6, borderBottom: `1px solid ${C.border}` }}>
                  <input ref={searchRef} style={inp()} value={search} onChange={(e) => setSearch(e.target.value)} onKeyDown={onSearchKey}
                    placeholder={L(`খাত / পার্টির নাম${hintFind()} (↑ ↓ দিয়ে বাছুন)`, `Account / party name${hintFind()} (↑ ↓ to pick)`)} />
                </div>
                <div ref={listRef} style={{ overflow: "auto", flex: 1 }}>
                  {groups.map((g) => (
                    <div key={g.id}>
                      <div style={{ padding: "4px 8px", background: C.panel, fontSize: 11.5, fontWeight: 800, position: "sticky", top: 0 }}>{bn ? g.bn : g.en} ({g.accounts.length})</div>
                      {g.accounts.map((a) => {
                        const v = bal.get(a.key) || 0;
                        const on = multiOn ? multi.includes(a.key) : a.key === selKey;
                        return (
                          <div key={a.key} data-sel={on ? "1" : "0"} onClick={() => { if (negOn) { setNegOn(false); setGroupSel(""); setMultiOn(false); setSelKey(a.key); } else if (multiOn) toggleMulti(a.key); else setSelKey(a.key); }}
                            style={{ display: "flex", justifyContent: "space-between", gap: 8, padding: "4px 8px 4px 14px", cursor: "pointer", fontSize: 12.5, background: on ? C.sel : "transparent", fontWeight: on ? 800 : 500, borderBottom: "1px solid #eef2f7" }}>
                            <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{multiOn && <input type="checkbox"readOnly checked={multi.includes(a.key)} style={{ marginRight: 5, verticalAlign: "middle" }} aria-label={a.name} />}{codeOf.get(a.name.toLowerCase()) ? <span style={{ color: "#64748b" }}>{codeOf.get(a.name.toLowerCase())} </span> : null}{a.name}{subGroupOf.get(a.name.toLowerCase()) ? <span style={{ color: "#64748b", fontSize: "0.9em" }}> · {subGroupOf.get(a.name.toLowerCase())}</span> : null}</span>
                            <span style={{ whiteSpace: "nowrap", color: v > 0 ? C.label : v < 0 ? C.green : "#64748b", fontVariantNumeric: "tabular-nums" }}>{drCr(v)}</span>
                          </div>
                        );
                      })}
                    </div>
                  ))}
                  {!groups.length && <div style={{ padding: 16, textAlign: "center", color: "#64748b" }}>{L("কিছু পাওয়া যায়নি", "Nothing found")}</div>}
                </div>
              </div>

              <div style={{ display: "flex", flexDirection: "column", minHeight: mobile ? 320 : 0, gap: 6 }}>
                {negOn && neg ? (
                  <>
                    <div style={{ display: "flex", flexWrap: "wrap", gap: 14, alignItems: "baseline", padding: "6px 10px", background: "#fff7e6", border: `1px solid ${C.border}` }}>
                      <span style={{ fontSize: 15, fontWeight: 900 }}>{L("নেগেটিভ লেজার", "Negative ledgers")} — {L(`${neg.count}টি খাত`, `${neg.count} account${neg.count === 1 ? "" : "s"}`)}</span>
                      <span style={{ fontSize: 12 }}>{asAt}</span>
                      <span style={{ marginLeft: "auto", fontSize: 12.5 }}>{neg.byGroup.map((g) => `${groupName(g.group)}: ${g.count} · ${money(g.amount)}`).join("  |  ")}</span>
                    </div>
                    <div style={{ overflow: "auto", flex: 1, background: "#fff", border: `1px solid ${C.border}` }}>
                      {(() => {
                        const t = negTable();
                        return (
                          <table style={{ width: "100%", borderCollapse: "collapse" }}>
                            <thead><tr>{t.cols.map((h, i) => <th key={h} style={{ ...th, textAlign: i === 3 ? "right" : "left" }}>{h}</th>)}</tr></thead>
                            <tbody>
                              {t.rows.map((r, ri) => (
                                <tr key={neg.rows[ri].key} onClick={() => { setNegOn(false); setGroupSel(""); setMultiOn(false); setSelKey(neg.rows[ri].key); }} title={L("এই খাতের স্টেটমেন্ট খুলুন", "Open this account's statement")}
                                  style={{ cursor: "pointer", background: ri % 2 ? C.rowAlt : "#fff" }}>
                                  {r.map((c, i) => <td key={i} style={i === 3 ? { ...num, fontWeight: 700, color: C.red } : { ...td, fontWeight: i === 0 ? 600 : undefined }}>{c}</td>)}
                                </tr>
                              ))}
                              {!t.rows.length && <tr><td colSpan={5} style={{ ...td, textAlign: "center", color: "#15803d", fontWeight: 700, padding: 18 }}>{L("কোনো খাত উল্টো দিকে নেই", "No account is on the wrong side")}</td></tr>}
                            </tbody>
                            {t.rows.length > 0 && <tfoot><tr style={{ background: C.panel, fontWeight: 800 }}>{t.foot.map((c, i) => <td key={i} style={td}>{c}</td>)}</tr></tfoot>}
                          </table>
                        );
                      })()}
                    </div>
                    <div style={{ fontSize: 11.5, color: "#475569", padding: "0 2px" }}>
                      {L("To তারিখ পর্যন্ত যে খাতগুলোর ব্যালেন্স স্বাভাবিক দিকের উল্টো: কাস্টমার, ক্যাশ / ব্যাংক, খরচ আর সম্পদ সাধারণত Dr; সাপ্লায়ার, আয়, মূলধন আর দেনা সাধারণত Cr। Sales Return, Purchase Return, Drawings আর VAT Input / Output নিজের দিক ধরে। Opening Balance, Stock Adjustment, Goods in Transit আর 'অন্যান্য' গ্রুপের খাত দুই দিকেই যেতে পারে, তাই এখানে আসে না। সারিতে ক্লিক করলে সেই খাতের স্টেটমেন্ট খোলে।",
                        "Accounts whose balance as at the To date is the opposite of their normal side: customers, cash / bank, expenses and assets are normally Dr; suppliers, income, capital and liabilities normally Cr. Sales Return, Purchase Return, Drawings and VAT Input / Output keep their own side. Opening Balance, Stock Adjustment, Goods in Transit and accounts in 'Other' can rightly go either way and are not listed. Click a row to open that account's statement.")}
                    </div>
                  </>
                ) : multiOn || groupPick ? (combo ? (
                  <>
                    <div style={{ display: "flex", flexWrap: "wrap", gap: 14, alignItems: "baseline", padding: "6px 10px", background: "#fff7e6", border: `1px solid ${C.border}` }}>
                      <span style={{ fontSize: 15, fontWeight: 900 }}>{groupPick
                        ? L(`গ্রুপ ভাউচার — ${groupPick.label} (${combo.accounts.length}টি খাত)`, `Group vouchers — ${groupPick.label} (${combo.accounts.length} account${combo.accounts.length === 1 ? "" : "s"})`)
                        : L(`একাধিক লেজার — ${combo.accounts.length}টি খাত`, `Multiple ledgers — ${combo.accounts.length} account${combo.accounts.length === 1 ? "" : "s"}`)}</span>
                      <span style={{ fontSize: 12 }}>{period}</span>
                      <span style={{ marginLeft: "auto", fontSize: 13 }}>{L("ওপেনিং", "Opening")}: <b>{drCr(combo.opening)}</b> · {L("শেষ ব্যালেন্স", "Closing")}: <b>{drCr(combo.closing)}</b></span>
                    </div>
                    {(() => {
                      const t = comboTables();
                      // numFrom: the first right-aligned column; nameCol: the account name column
                      const table = (x, numFrom, nameCol) => (
                        <table style={{ width: "100%", borderCollapse: "collapse" }}>
                          <thead><tr>{x.cols.map((h, i) => <th key={h} style={{ ...th, textAlign: i >= numFrom ? "right" : "left" }}>{h}</th>)}</tr></thead>
                          <tbody>
                            {x.rows.map((r, ri) => (
                              <tr key={ri} style={{ background: ri % 2 ? C.rowAlt : "#fff" }}>
                                {r.map((c, i) => <td key={i} style={i >= numFrom ? { ...num, fontWeight: i === r.length - 1 ? 700 : undefined } : { ...td, fontWeight: i === nameCol ? 600 : undefined }}>{c}</td>)}
                              </tr>
                            ))}
                          </tbody>
                          <tfoot><tr style={{ background: C.panel, fontWeight: 800 }}>{x.foot.map((c, i) => <td key={i} style={i >= numFrom ? num : td}>{c}</td>)}</tr></tfoot>
                        </table>
                      );
                      return (
                        <>
                          <div style={{ overflow: "auto", maxHeight: "32%", flexShrink: 0, background: "#fff", border: `1px solid ${C.border}` }}>{table(t.summary, 2, 0)}</div>
                          <div style={{ overflow: "auto", flex: 1, background: "#fff", border: `1px solid ${C.border}` }}>{table(t.lines, 6, 1)}</div>
                        </>
                      );
                    })()}
                    <div style={{ fontSize: 11.5, color: "#475569", padding: "0 2px" }}>
                      {groupPick && L("এই গ্রুপের সব খাতের ভাউচার (দোকানের নিজের গ্রুপ হলে তার সাব-গ্রুপের খাতও)। ", "The vouchers of every account in this group (for one of the shop's own groups, its sub-groups' accounts too). ")}
                      {L("বাছা খাতগুলোর সব লাইন তারিখ অনুযায়ী একসাথে; 'মোট ব্যালেন্স' সবগুলো মিলিয়ে চলতি ব্যালেন্স (Dr ধনাত্মক)। উপরের টেবিলে প্রতিটা খাতের নিজের ওপেনিং, মোট আর শেষ ব্যালেন্স — এগুলোর যোগফলই নিচের মোট। দুটো বাছা খাতের মধ্যে লেনদেন (যেমন ক্যাশ থেকে ব্যাংক) দুই খাতেই দেখায়, মোট ব্যালেন্স বদলায় না।",
                        "Every line of the chosen accounts together in date order; 'Combined balance' is the running balance of them all (Dr positive). The table above has each account's own opening, totals and closing — they add up to the totals below. A voucher between two chosen accounts (cash to bank) shows on both and leaves the combined balance unchanged.")}
                    </div>
                  </>
                ) : (
                  <div style={{ padding: 24, textAlign: "center", color: "#475569", fontWeight: 700, background: "#fff", border: `1px solid ${C.border}` }}>
                    {L("বাঁ দিক থেকে দুই বা তার বেশি খাতে টিক দিন — সবগুলোর একসাথে স্টেটমেন্ট এখানে আসবে", "Tick two or more accounts on the left — their combined statement shows here")}
                  </div>
                )) : selected && st ? (
                  <>
                    <div style={{ display: "flex", flexWrap: "wrap", gap: 14, alignItems: "baseline", padding: "6px 10px", background: "#fff7e6", border: `1px solid ${C.border}` }}>
                      <span style={{ fontSize: 15, fontWeight: 900 }}>{selected.name}</span>
                      <span style={{ fontSize: 12 }}>{groupName(selected.group)} · {period}</span>
                      <span style={{ marginLeft: "auto", fontSize: 13 }}>{L("ওপেনিং", "Opening")}: <b>{drCr(st.opening)}</b> · {L("শেষ ব্যালেন্স", "Closing")}: <b>{drCr(st.closing)}</b></span>
                    </div>
                    <div style={{ overflow: "auto", flex: 1, background: "#fff", border: `1px solid ${C.border}` }}>
                      <table style={{ width: "100%", borderCollapse: "collapse" }}>
                        <thead><tr>
                          {["Date", "Type", "No", L("বিপরীত খাত", "Particulars"), L("বিবরণ", "Narration"), "Debit", "Credit", "Balance"].map((h, i) => <th key={h} style={{ ...th, textAlign: i >= 5 ? "right" : "left" }}>{h}</th>)}
                        </tr></thead>
                        <tbody>
                          <tr style={{ background: C.rowAlt }}>
                            <td style={td} colSpan={3} /><td style={{ ...td, fontWeight: 700 }}>{L("ওপেনিং ব্যালেন্স", "Opening balance")}</td><td style={td} /><td style={num} /><td style={num} />
                            <td style={{ ...num, fontWeight: 700 }}>{drCr(st.opening)}</td>
                          </tr>
                          {st.lines.map((p, i) => (
                            <tr key={`${p.col}:${p.docId}:${p.type}:${i}`} style={{ background: i % 2 ? C.rowAlt : "#fff" }}>
                              <td style={{ ...td, whiteSpace: "nowrap" }}>{fmtDate(p.date)}</td>
                              <td style={{ ...td, whiteSpace: "nowrap" }}>{typeName(p.type)}</td>
                              <td style={{ ...td, whiteSpace: "nowrap", fontWeight: 700 }}>{p.no}</td>
                              <td style={td}>{p.against}</td>
                              <td style={{ ...td, color: "#475569" }}>{p.narration}</td>
                              <td style={num}>{p.dr ? money(p.dr) : ""}</td>
                              <td style={num}>{p.cr ? money(p.cr) : ""}</td>
                              <td style={{ ...num, fontWeight: 700 }}>{drCr(p.balance)}</td>
                            </tr>
                          ))}
                          {!st.lines.length && <tr><td colSpan={8} style={{ ...td, textAlign: "center", color: "#64748b", padding: 16 }}>{L("এই সময়ে কোনো লেনদেন নেই", "No transactions in this period")}</td></tr>}
                        </tbody>
                        <tfoot><tr style={{ background: C.panel, fontWeight: 800 }}>
                          <td style={td} colSpan={5}>{L("মোট", "Total")} ({st.lines.length})</td>
                          <td style={num}>{money(st.dr)}</td><td style={num}>{money(st.cr)}</td><td style={num}>{drCr(st.closing)}</td>
                        </tr></tfoot>
                      </table>
                    </div>
                  </>
                ) : trial && (
                  <>
                    <div style={{ padding: "6px 10px", background: "#fff7e6", border: `1px solid ${C.border}`, fontSize: 13 }}>
                      <b style={{ fontSize: 15 }}> {L("ট্রায়াল ব্যালেন্স", "Trial balance")}</b> · {L("পর্যন্ত", "as at")} {to ? fmtDate(to) : L("আজ", "today")} · {L("বাঁ দিক থেকে যেকোনো খাত বাছুন", "pick any account on the left")}
                    </div>
                    <div style={{ overflow: "auto", flex: 1, background: "#fff", border: `1px solid ${C.border}` }}>
                      <table style={{ width: "100%", borderCollapse: "collapse" }}>
                        <thead><tr>{[L("খাত", "Account"), L("গ্রুপ", "Group"), "Debit", "Credit"].map((h, i) => <th key={h} style={{ ...th, textAlign: i >= 2 ? "right" : "left" }}>{h}</th>)}</tr></thead>
                        <tbody>
                          {trial.rows.map((r, i) => (
                            <tr key={r.a.key} onClick={() => setSelKey(r.a.key)} style={{ cursor: "pointer", background: i % 2 ? C.rowAlt : "#fff" }}>
                              <td style={{ ...td, fontWeight: 600 }}>{r.a.name}</td><td style={td}>{groupName(r.a.group)}</td>
                              <td style={num}>{r.v > 0 ? money(r.v) : ""}</td><td style={num}>{r.v < 0 ? money(-r.v) : ""}</td>
                            </tr>
                          ))}
                        </tbody>
                        <tfoot><tr style={{ background: C.panel, fontWeight: 800 }}>
                          <td style={td} colSpan={2}>{L("মোট", "Total")}{Math.abs(trial.dr - trial.cr) < 0.01 ? " " : `  ${money(trial.dr - trial.cr)}`}</td>
                          <td style={num}>{money(trial.dr)}</td><td style={num}>{money(trial.cr)}</td>
                        </tr></tfoot>
                      </table>
                    </div>
                  </>
                )}
              </div>
            </div>
          )}
    </>
  );
  const box = { display: "flex", flexDirection: "column", background: C.bg, border: `1px solid ${C.border}`, fontFamily: 'Tahoma, "MS Sans Serif", Arial, sans-serif', color: C.label };
  const titleBar = (buttons) => (
    <div onDoubleClick={win.toggleMax} style={{ ...docModalTitleChrome, minHeight: 22 }}>
      <strong style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", color: "#064e22" }}>{winTitle}</strong>
      {buttons}
    </div>
  );

  if (embedded) {
    return (
      // the page frame already has the title bar
      <div ref={pageRef} style={{ ...box, height: fitH || "calc(100vh - 120px)", minHeight: 420 }}>
        {body}
      </div>
    );
  }
  return (
    <>
      {win.min && <MinimizedChip title={winTitle} onRestore={win.restore} onClose={onClose} lang={lang} />}
      <div data-si-modal-open=""style={{ position: "fixed", inset: 0, zIndex: 1650, background: "rgba(10,25,55,0.35)", display: win.min ? "none" : "flex", alignItems: "center", justifyContent: "center", padding: win.max ? 0 : 8, boxSizing: "border-box" }}>
        <div style={{ ...box, width: "100%", maxWidth: win.max ? "none" : 1180, height: win.max ? "100%" : "92%", borderRadius: win.max ? 0 : 4, boxShadow: "0 18px 40px rgba(0,0,0,0.35)" }}>
          {titleBar(<WindowButtons win={win} onClose={onClose} lang={lang} light />)}
          {body}
        </div>
      </div>
    </>
  );
}
