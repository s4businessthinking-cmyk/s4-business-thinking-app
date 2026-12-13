import { entryDay } from "../utils/workingDate.js";
import React, { useEffect, useMemo, useRef, useState } from "react";
import { PM_CSS } from "../product-master/pmStyles";
import { SI_CSS, usePmFitHeight, usePmMobile } from "../sales-invoice/siSkin";
import { offlineGetById, offlineList, offlinePatch, offlineRemove } from "../offline/offlineRepository";
import { subscribeShopCollection } from "../offline/realtimeSync";
import { printWithSettings } from "../print/printSettings.js";
import WhatsAppButton from "../share/WhatsAppButton.jsx";
import { docMessage, pdfFileName } from "../share/whatsappDocShare.js";
import { generateStatementHTML } from "../print/printDesign.js";
import { logAudit } from "../utils/auditLog.js";
import { useEscapeKey } from "../components/WindowChrome.jsx";
import { isBranchTransferBill } from "../branch-transfer/branchTransferDomain.js";
import { savedAverageCost } from "../reports/averageCost.js";
import { rowsOf } from "../inventory/stockFromInvoices";
import { livePurchasesOf, liveReturnsOf } from "../reports/reportFilters.js";
import { persistOfflineDb } from "../offline/sqliteDb.js";
import { RETURN_KINDS, RETURNABLE_STATUSES, billHaystack, isAdvanceRefund, isValueNote as isValueNoteDoc, billVatPerc, grnLabel, planPartyReturnSettlement, returnedQtyByLine, valueNoteRoom, valueNoteTotals } from "./returnsDomain.js";
import { convertRefundToAdvance, lineValue, payReturnAdvance, refundConvertBlock, reverseReturnEffects, saveReturn } from "./returnsPost.js";
import { clearClaimReturnLink, purchaseReturnCancelBlock, salesReturnCancelCheck } from "./warrantyMoney.js";
import { normalizeAdjustments, reasonsFor, rowName } from "../masters/simpleMasters.js";
import BillLocationPicker from "../inventory/BillLocationPicker.jsx";
import { billLocationFields, billLocationId, billLocationsOf, hasGodowns } from "../inventory/billLocation.js";

export { RETURN_KINDS, returnedQtyByLine, returnsAsLedgerVouchers } from "./returnsDomain.js";
import DateField from "../components/DateField.jsx";
import { returnListCsvRows, returnListFileName, returnListTotals, returnSettlement } from "./returnList.js";
import { saveTextFile } from "../utils/saveTextFile.js";
import { csvText } from "../reports/vatExport.js";
import { useFormSaveShortcut } from "../utils/useDesktopFormShortcuts.js";
import { hintSave } from "../utils/desktopFormShortcuts.js";

const n2 = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const r2 = (v) => Math.round((n2(v) + Number.EPSILON) * 100) / 100;
const f2 = (v) => r2(v).toFixed(2);
const localDay = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

const REFUND_METHODS = [
  { key: "cash", bn: "নগদ", en: "Cash" },
  { key: "bank_transfer", bn: "ব্যাংক ট্রান্সফার", en: "Bank Transfer" },
  { key: "cheque", bn: "চেক", en: "Cheque" },
  { key: "card", bn: "কার্ড", en: "Card" },
];

export default function ReturnsTab({
  kind = "sales", lang = "en", th, shopId, user, profile, isOwner, canManage, canDelete = false, canPrint = false, canConvertRefund = false,
  cur = "AED", isDesktop, toast, shopName = "", shop = null, products = [], makeNo, leaveGuard = null,
  openInvoiceId = null, onOpenInvoiceHandled = null,
}) {
  const K = RETURN_KINDS[kind];
  const bn = lang === "bn";
  const L = (b, e) => (bn ? b : e);

  const [returns, setReturns] = useState([]);
  const [invoices, setInvoices] = useState([]);
  const [view, setView] = useState("list");
  const [sel, setSel] = useState(null);
  const [search, setSearch] = useState("");
  const [showCancelled, setShowCancelled] = useState(false);
  const [saving, setSaving] = useState(false);

  const [date, setDate] = useState(entryDay());
  const [invQ, setInvQ] = useState("");
  const [itemQ, setItemQ] = useState("");
  const [inv, setInv] = useState(null);
  const [qtys, setQtys] = useState({});
  const [serials, setSerials] = useState({});
  const [reason, setReason] = useState("");
  const [refundMethod, setRefundMethod] = useState("cash");
  // "paid" = refund handed over now (voucher); "advance" = kept on the party, paid out / received later from the return
  const [refundMode, setRefundMode] = useState("paid");
  const [payMethod, setPayMethod] = useState("cash");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [editOf, setEditOf] = useState(null);
  // "goods" = a return of items; "value" = a credit / debit note for money only (no goods, see returnsDomain.js)
  const [noteMode, setNoteMode] = useState("goods");
  const [valueAmt, setValueAmt] = useState("");
  const [valueVat, setValueVat] = useState("");
  const [returnLocationId, setReturnLocationId] = useState("");
  const locations = useMemo(() => billLocationsOf(shop), [shop]);
  const godownsOn = hasGodowns(locations);
  const mobile = usePmMobile();
  const rootRef = useRef(null);
  const fitH = usePmFitHeight(rootRef, mobile, view);
  const openHandledRef = useRef(null);

  useEffect(() => {
    if (!shopId) return undefined;
    const u1 = subscribeShopCollection({ collectionName: K.col, shopId, onRows: (list) => setReturns(list || []) });
    const u2 = subscribeShopCollection({ collectionName: K.invCol, shopId, onRows: (list) => setInvoices(list || []) });
    return () => { u1?.(); u2?.(); };
  }, [shopId, K.col, K.invCol]);

  useEffect(() => {
    if (!openInvoiceId) {
      openHandledRef.current = null;
      return;
    }
    if (openHandledRef.current === openInvoiceId) return;
    if (!invoices.length) return;
    openHandledRef.current = openInvoiceId;
    const found = invoices.find((i) => i.id === openInvoiceId);
    if (!found || found.isDeleted || found.deleted || !RETURNABLE_STATUSES.includes(found.status) || isBranchTransferBill(found)) {
      onOpenInvoiceHandled?.();
      toast?.(L("এই বিল থেকে রিটার্ন করা যাচ্ছে না", "This bill can't be returned"), "err");
      return;
    }
    setDate(entryDay());
    setInvQ("");
    setItemQ("");
    setQtys({});
    setSerials({});
    setReason("");
    setRefundMethod("cash");
    setRefundMode("paid");
    setEditOf(null);
    setNoteMode("goods"); setValueAmt(""); setValueVat("");
    setInv(found);
    setSel(null);
    setView("form");
    onOpenInvoiceHandled?.();
  // eslint-disable-next-line react-hooks/exhaustive-deps -- open once per openInvoiceId
  }, [openInvoiceId, invoices]);

  const formDirty = () => view === "form" && !!inv && (Object.values(qtys).some((q) => n2(q) > 0) || n2(valueAmt) > 0);
  const leaveOk = () => !formDirty() || window.confirm(L("এই রিটার্ন সেভ হয়নি। তবুও চলে যাবেন?", "This return is not saved. Leave anyway?"));
  useEffect(() => {
    if (!leaveGuard || view === "list") return undefined;
    const guard = {
      leave: () => leaveOk(),
      back: () => { if (leaveOk()) { setSel(null); setView("list"); } return true; },
    };
    leaveGuard.current = guard;
    return () => { if (leaveGuard.current === guard) leaveGuard.current = null; };
  });
  useEscapeKey(() => { if (leaveOk()) { setSel(null); setView("list"); } }, { enabled: view !== "list", level: view === "form" ? 2 : 1 });

  const ownOnly = kind === "sales" && !isOwner;
  const myInvoiceIds = useMemo(() => new Set(invoices.filter((i) => i.createdBy === user?.uid).map((i) => i.id)), [invoices, user?.uid]);
  const visibleReturns = useMemo(() => ownOnly ? returns.filter((r) => r.createdBy === user?.uid || myInvoiceIds.has(r.invoiceId)) : returns, [returns, ownOnly, user?.uid, myInvoiceIds]);
  const sortedReturns = useMemo(() => [...visibleReturns].sort((a, b) => String(b.returnDate || b.createdAt || "").localeCompare(String(a.returnDate || a.createdAt || ""))), [visibleReturns]);
  // Memoized: re-renders on every keystroke anywhere in the form, not just search/filters.
  const filtered = useMemo(() => sortedReturns.filter((r) => {
    if (!showCancelled && r.status === "cancelled") return false;
    const day = String(r.returnDate || r.createdAt || "").slice(0, 10);
    if ((from && day < from) || (to && day > to)) return false;
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return [r.returnNo, r.invoiceNo, r.supplierInvoiceNo, r.partyName, ...(r.items || []).map((it) => `${it.name} ${it.code || ""}`)].join(" ").toLowerCase().includes(q);
  }), [sortedReturns, showCancelled, from, to, search]);
  const activeTotal = useMemo(() => visibleReturns.filter((r) => r.status !== "cancelled").reduce((t, r) => t + n2(r.total), 0), [visibleReturns]);

  const invMatches = useMemo(() => {
    const q = invQ.trim().toLowerCase();
    return invoices
      .filter((i) => !i.isDeleted && !i.deleted && i.docKind !== "quotation" && !isBranchTransferBill(i) && RETURNABLE_STATUSES.includes(i.status) && (i.items || []).length)
      .filter((i) => !ownOnly || i.createdBy === user?.uid)
      .filter((i) => !q || billHaystack(i, K.partyName, K.partyMobile).includes(q))
      .sort((a, b) => String(b.invoiceDate || b.createdAt || "").localeCompare(String(a.invoiceDate || a.createdAt || "")))
      .slice(0, 40);
  }, [invoices, invQ, K.partyName, K.partyMobile, ownOnly, user?.uid]);

  const returnedMap = useMemo(() => (inv ? returnedQtyByLine(returns, inv.id, editOf?.id || null) : new Map()), [returns, inv, editOf?.id]);
  const lines = useMemo(() => {
    if (!inv) return [];
    return (inv.items || []).map((it, idx) => {
      const sold = n2(it.qty);
      const already = returnedMap.get(idx) || 0;
      const returnable = Math.max(0, r2(sold - already));
      const qty = Math.min(Math.max(n2(qtys[idx]), 0), returnable);
      const val = lineValue(inv, idx, qty, K.vatKey);
      return { it, idx, sold, already, returnable, qty, ...val };
    });
  }, [inv, qtys, returnedMap, K.vatKey]);
  const visibleLines = useMemo(() => {
    const q = itemQ.trim().toLowerCase();
    if (!q) return lines;
    return lines.filter((l) => `${l.it.name || ""} ${l.it.code || ""} ${l.it.brand || ""}`.toLowerCase().includes(q));
  }, [lines, itemQ]);
  const isValueNote = noteMode === "value";
  const valueTotals = valueNoteTotals({ amount: valueAmt, vatPerc: valueVat === "" ? billVatPerc(inv, kind) : valueVat });
  const total = isValueNote ? valueTotals.total : r2(lines.reduce((t, l) => t + l.amount, 0));
  const totalVat = isValueNote ? valueTotals.totalVat : r2(lines.reduce((t, l) => t + l.vat, 0));
  const valueRoom = inv && isValueNote ? valueNoteRoom(inv, returns, editOf?.id || null) : 0;
  const reasonChoices = useMemo(() => reasonsFor(normalizeAdjustments(shop?.adjustmentReasons), kind === "purchase" ? "purchase" : "sales").map((a) => rowName(a, bn)), [shop?.adjustmentReasons, kind, bn]);
  // Settle against source bill + other open bills of the same party (so cheque/last balance shrinks).
  const settlementPreview = useMemo(() => {
    if (!inv) return { appliedToInvoice: 0, refundAmount: 0, appliedAllocations: [] };
    let bills = invoices || [];
    if (editOf && editOf.status !== "cancelled") {
      const allocs = (editOf.appliedAllocations || []).length
        ? editOf.appliedAllocations
        : (n2(editOf.appliedToInvoice) > 0.009 ? [{ invoiceId: editOf.invoiceId, amount: editOf.appliedToInvoice }] : []);
      const back = new Map(allocs.map((a) => [a.invoiceId, n2(a.amount)]));
      bills = bills.map((i) => {
        const add = back.get(i.id) || 0;
        if (!add) return i;
        const amountPaid = Math.max(0, r2(n2(i.amountPaid) - add));
        return { ...i, amountPaid, balanceDue: Math.max(0, r2(n2(i.grandTotal) - amountPaid)) };
      });
    }
    const source = bills.find((i) => i.id === inv.id) || inv;
    return planPartyReturnSettlement({
      sourceInvoice: source,
      returnTotal: total,
      invoices: bills,
      partyIdKey: K.partyId,
      partyNameKey: K.partyName,
    });
  }, [inv, invoices, total, editOf, K.partyId, K.partyName]);
  const due = (() => {
    if (!inv) return 0;
    let addBack = 0;
    if (editOf && editOf.status !== "cancelled") {
      const allocs = (editOf.appliedAllocations || []).length
        ? editOf.appliedAllocations
        : (n2(editOf.appliedToInvoice) > 0.009 ? [{ invoiceId: editOf.invoiceId, amount: editOf.appliedToInvoice }] : []);
      addBack = n2(allocs.find((a) => a.invoiceId === inv.id)?.amount || 0);
    }
    return Math.max(0, r2(n2(inv.grandTotal) - n2(inv.amountPaid) + addBack));
  })();
  const applied = settlementPreview.appliedToInvoice;
  const refund = settlementPreview.refundAmount;

  const resetForm = () => {
    setDate(entryDay()); setInvQ(""); setItemQ(""); setInv(null); setQtys({}); setSerials({});
    setReason(""); setRefundMethod("cash"); setRefundMode("paid"); setEditOf(null);
    setNoteMode("goods"); setValueAmt(""); setValueVat("");
    setReturnLocationId("");
  };
  const pickInvoice = (bill) => {
    setInv(bill);
    setReturnLocationId(bill.locationId || "");
    setQtys({});
    setSerials(Object.fromEntries((bill.items || []).map((it, idx) => [idx, it.serialNo || ""]).filter(([, v]) => v)));
    setItemQ("");
    setEditOf(null);
  };
  const openNew = () => { resetForm(); setView("form"); };

  const loadReturnIntoForm = (r, bill) => {
    setDate(String(r.returnDate || localDay()).slice(0, 10));
    setInvQ("");
    setItemQ("");
    setInv(bill);
    const q = {};
    const s = {};
    (r.items || []).forEach((it) => {
      q[it.lineIndex] = String(it.qty);
      if (it.serialNo) s[it.lineIndex] = String(it.serialNo);
    });
    setQtys(q);
    setSerials(s);
    setNoteMode(isValueNoteDoc(r) ? "value" : "goods");
    setValueAmt(isValueNoteDoc(r) ? String(r.subtotal ?? "") : "");
    setValueVat(isValueNoteDoc(r) ? String(r.vatPerc ?? "") : "");
    setReason(r.reason || "");
    setRefundMethod(r.refundMethod || "cash");
    setRefundMode(isAdvanceRefund(r) ? "advance" : "paid");
    setReturnLocationId(r.locationId || bill.locationId || "");
    setEditOf(r);
    setSel(null);
    setView("form");
  };

  const refreshPurchaseAvgCosts = async (productIds, returnList) => {
    if (kind !== "purchase" || !shopId) return;
    const ids = [...new Set((productIds || []).filter(Boolean))];
    if (!ids.length) return;
    const live = livePurchasesOf(invoices, shopId).filter((inv) => inv.source !== "openingBalance");
    const livePr = liveReturnsOf(returnList, shopId);
    const adjustments = rowsOf(await offlineList("stockAdjustments").catch(() => []));
    for (const pid of ids) {
      try {
        const rec = await offlineGetById("products", pid).catch(() => null);
        const prod = rec?.data || (products || []).find((p) => p.id === pid);
        if (!prod) continue;
        const avg = savedAverageCost({ ...prod, id: pid }, live, livePr, adjustments, shopId);
        if (avg == null) continue;
        const next = String(parseFloat(avg.toFixed(4)));
        if (Math.abs(avg - (Number(prod.averageCost) || 0)) < 0.0001) continue;
        await offlinePatch("products", pid, { averageCost: next, updatedAt: new Date().toISOString() }, prod, { deferPersist: true });
      } catch (err) {
        console.warn("[S4 Return] average cost update failed", pid, err);
      }
    }
    persistOfflineDb().catch(() => {});
  };

  const postCtx = { kind, shopId, user, profile, isOwner, invoices };

  const saveErrorText = (e) => {
    if (e?.code === "OVER") return L(`নোট বিলের বাকি অংশের (${cur} ${f2(e.room)}) বেশি হতে পারে না`, `The note can't be more than what is left of the bill (${cur} ${f2(e.room)})`);
    if (e?.code === "NOT_RETURNABLE") return L("এই বিল এখন আর ফেরতযোগ্য নয় (বাতিল/ড্রাফট)", "This bill can no longer be returned (cancelled/draft)");
    if (e?.code === "INVALID") return L("রিটার্নের পরিমাণ সঠিক নয়", "Return quantities are not valid");
    return e?.message || e;
  };

  const save = async () => {
    if (saving) return;
    if (!inv) return toast?.(L("আগে বিল বেছে নিন", "Pick the bill first"), "err");
    if (!date) return toast?.(L("রিটার্নের তারিখ দিন", "Pick the return date"), "err");
    const billDay = String(inv.invoiceDate || "").slice(0, 10);
    if (billDay && date < billDay) return toast?.(L(`রিটার্নের তারিখ বিলের তারিখের (${billDay}) আগে হতে পারে না`, `The return date can't be before the bill date (${billDay})`), "err");
    const picked = isValueNote ? [] : lines.filter((l) => l.qty > 0);
    if (!isValueNote && !picked.length) return toast?.(L("কোন পণ্য কতটা ফেরত, সেটা লিখুন", "Enter the quantity to return"), "err");
    if (isValueNote && !(total > 0)) return toast?.(L("নোটের অঙ্ক দিন", "Enter the note amount"), "err");
    const over = lines.find((l) => n2(qtys[l.idx]) > l.returnable + 1e-9);
    if (over) return toast?.(L(` "${over.it.name}": সর্বোচ্চ ${over.returnable} ফেরত দেওয়া যায়`, ` "${over.it.name}": at most ${over.returnable} can be returned`), "err");
    setSaving(true);
    const editing = editOf && editOf.status !== "cancelled" ? editOf : null;
    try {
      const { saved, core } = await saveReturn(postCtx, {
        inv, editing, returnDate: date, picked, serials,
        valueNote: isValueNote ? { vatPerc: valueTotals.vatPerc } : null, total, totalVat,
        refundMethod, refundMode, reason, returns,
        locationFields: !isValueNote && godownsOn ? billLocationFields(returnLocationId, locations, { prior: editing }) : {},
        nextReturnNo: () => makeNo(K.serial, K.prefix, returns.map((r) => r.returnNo)),
      });
      const returnNo = core.returnNo;

      logAudit({ shopId, user, profile, action: editing ? "edit" : "create", collection: K.col, docId: saved.id, docNo: returnNo, amount: total, note: `${core.partyName} · ${core.invoiceNo}` });
      const list = editing
        ? returns.map((r) => (r.id === saved.id ? saved : r))
        : [saved, ...returns.filter((r) => r.id !== saved.id)];
      setReturns(list);
      await refreshPurchaseAvgCosts(core.items.map((it) => it.productId), list);
      toast?.(L(` ${returnNo} সেভ হয়েছে`, ` ${returnNo} saved`));
      if (navigator.onLine) window.S4Offline?.syncNow?.().catch(() => {});
      setEditOf(null);
      setSel(saved); setView("detail");
    } catch (e) {
      if (e?.restored) setReturns((list) => list.map((r) => (r.id === e.restored.id ? e.restored : r)));
      toast?.(` ${saveErrorText(e)}`, "err");
    } finally {
      setSaving(false);
    }
  };
  const returnDateBad = useMemo(() => {
    if (!inv) return true;
    const billDay = String(inv.invoiceDate || "").slice(0, 10);
    return !date || (billDay && date < billDay);
  }, [inv, date]);
  useFormSaveShortcut({ active: view === "form", saving, disabled: saving || !inv || total <= 0 || returnDateBad, onSave: save });

  const canCancel = (r) => r.status !== "cancelled" && (isOwner || (canManage && r.createdBy === user?.uid));

  const cancelReturn = async (r, { silent = false } = {}) => {
    if (!canCancel(r)) return false;
    // A guarantee claim's Purchase Return (old unit back to the company) cannot go while the claim is replaced and the
    // customer's Sales Return is still live: stock would end one too high. Checked before anything is written.
    if (kind === "purchase" && r.warrantyClaimId) {
      let block = null;
      try {
        block = await purchaseReturnCancelBlock(r);
      } catch (err) {
        console.warn("[S4 Return] guarantee claim check failed", err);
        toast?.(L("গ্যারান্টি ক্লেইম যাচাই করা যায়নি — আবার চেষ্টা করুন", "Could not check the guarantee claim — try again"), "err");
        return false;
      }
      if (block) {
        toast?.(L(
          `${r.returnNo} বাতিল করা যাবে না: এটা গ্যারান্টি ক্লেইম ${block.claimNo}-এর পুরনো পণ্য কোম্পানিতে ফেরতের রেকর্ড। কোম্পানি নতুন পণ্য দিয়েছে আর কাস্টমারের সেলস রিটার্ন ${block.salesReturnNo} চালু আছে, তাই এটা বাতিল করলে স্টক ১টি বেশি দেখাবে। আগে সেলস রিটার্ন ${block.salesReturnNo} বাতিল করুন, তারপর এটা।`,
          `${r.returnNo} can't be cancelled: it records the old unit of guarantee claim ${block.claimNo} going back to the company. The company already replaced the unit and the customer's Sales Return ${block.salesReturnNo} is live, so cancelling this would leave stock one too high. Cancel Sales Return ${block.salesReturnNo} first, then this one.`,
        ), "err");
        return false;
      }
    }
    // A guarantee claim's Sales Return with its Purchase Return still live: allowed, but stock runs one short until that
    // Purchase Return is cancelled too - say so before and after.
    let lowStock = null;
    if (kind === "sales" && r.warrantyClaimId) {
      try {
        lowStock = await salesReturnCancelCheck(r);
      } catch (err) {
        console.warn("[S4 Return] guarantee claim check failed", err);
      }
    }
    const lowStockText = lowStock
      ? L(`\n\nসতর্কতা: পারচেজ রিটার্ন ${lowStock.purchaseReturnNo} বাতিল না করা পর্যন্ত স্টক ১টি কম দেখাবে।`, `\n\nWarning: stock will show one too low until you also cancel the Purchase Return ${lowStock.purchaseReturnNo}.`)
      : "";
    if (!silent && !window.confirm(L(`${r.returnNo} বাতিল করবেন? স্টক আর বিলের বাকি আগের মতো হয়ে যাবে।`, `Cancel ${r.returnNo}? Stock and the bill balance go back to before.`) + lowStockText)) return false;
    setSaving(true);
    try {
      const nowIso = new Date().toISOString();
      await reverseReturnEffects(postCtx, r, nowIso);
      const patch = { status: "cancelled", cancelledAt: nowIso, cancelledBy: user?.uid || "", updatedAt: nowIso, updatedBy: user?.uid || "" };
      await offlinePatch(K.col, r.id, patch, r);
      const updated = { ...r, ...patch };
      const nextReturns = returns.map((x) => (x.id === r.id ? updated : x));
      setReturns(nextReturns);
      setSel((s) => (s?.id === r.id ? updated : s));
      await refreshPurchaseAvgCosts((r.items || []).map((it) => it.productId), nextReturns);
      logAudit({ shopId, user, profile, action: "cancel", collection: K.col, docId: r.id, docNo: r.returnNo, amount: r.total, note: `${r.partyName} · ${r.invoiceNo}` });
      // A guarantee claim's return: free the claim so its money step can be done again.
      try {
        const claim = await clearClaimReturnLink(kind, r, { user });
        if (claim) logAudit({ shopId, user, profile, action: "update", collection: "warrantyClaims", docId: claim.id, docNo: claim.claimNo, note: `${r.returnNo} cancelled · return link cleared` });
      } catch (err) {
        console.warn("[S4 Return] guarantee claim link clear failed", err);
      }
      if (lowStock) {
        toast?.(L(`রিটার্ন বাতিল হয়েছে। মনে রাখুন: পারচেজ রিটার্ন ${lowStock.purchaseReturnNo} এখনও চালু — সেটাও বাতিল করুন, না হলে স্টক ১টি কম দেখাবে।`,
          `Return cancelled. Reminder: Purchase Return ${lowStock.purchaseReturnNo} is still live — cancel it too, or stock stays one too low.`), "err");
      } else if (!silent) toast?.(L("রিটার্ন বাতিল হয়েছে", "Return cancelled"), "err");
      if (navigator.onLine) window.S4Offline?.syncNow?.().catch(() => {});
      return true;
    } catch (e) {
      toast?.(` ${e?.message || e}`, "err");
      return false;
    } finally {
      setSaving(false);
    }
  };

  const startEdit = async (r) => {
    if (!canCancel(r)) return;
    const bill = invoices.find((i) => i.id === r.invoiceId)
      || (await offlineGetById(K.invCol, r.invoiceId).catch(() => null))?.data;
    const fresh = bill ? { ...bill, id: r.invoiceId } : null;
    if (!fresh) return toast?.(L("মূল বিল পাওয়া যায়নি", "Source bill not found"), "err");
    if (!window.confirm(L(`${r.returnNo} এডিট করবেন? একই রিটার্ন আপডেট হবে — বাতিল হয়ে নতুন নম্বর তৈরি হবে না।`, `Edit ${r.returnNo}? The same return is updated — it is not cancelled into a new number.`))) return;
    loadReturnIntoForm(r, fresh);
  };

  const deleteReturn = async (r) => {
    if (!canDelete || r.status !== "cancelled") return;
    if (!window.confirm(L(`${r.returnNo} একেবারে মুছে ফেলবেন?`, `Delete ${r.returnNo} permanently?`))) return;
    try {
      await offlineRemove(K.col, r.id);
      setReturns((list) => list.filter((x) => x.id !== r.id));
      logAudit({ shopId, user, profile, action: "delete", collection: K.col, docId: r.id, docNo: r.returnNo, amount: r.total, note: `${r.partyName} · ${r.invoiceNo}` });
      toast?.(L("মুছে ফেলা হয়েছে", "Deleted"), "err");
      setSel(null); setView("list");
      if (navigator.onLine) window.S4Offline?.syncNow?.().catch(() => {});
    } catch (e) {
      toast?.(` ${e?.message || e}`, "err");
    }
  };

  const fmtDay = (d) => (d ? String(d).slice(0, 10).split("-").reverse().join("/") : "");
  const methodName = (key) => (REFUND_METHODS.find((m) => m.key === key) || {})[bn ? "bn" : "en"] || key || "";
  const advanceLabel = kind === "sales"
    ? L("কাস্টমারের অগ্রিম (এখনো দেওয়া হয়নি)", "Customer advance (not paid yet)")
    : L("সাপ্লায়ারের কাছে অগ্রিম (এখনো পাওয়া যায়নি)", "Supplier advance (not received yet)");
  // Old refund recorded as paid but never handed over: turn it into an advance (permission convertReturnRefund).
  const canConvert = (r) => canConvertRefund && !refundConvertBlock(r);
  const convertToAdvance = async (r) => {
    if (!canConvert(r) || saving) return;
    const who = kind === "sales" ? L("কাস্টমার", "customer") : L("সাপ্লায়ার", "supplier");
    const ok = window.confirm(L(
      `${r.returnNo}: রিফান্ড ${cur} ${f2(r.refundAmount)} অগ্রিমে বদলাবেন?\n\nশুধু তখনই করুন যখন টাকা আসলে দেওয়া/নেওয়া হয়নি। রিফান্ড ভাউচার${r.refundVoucherNo ? ` ${r.refundVoucherNo}` : ""} বাতিল হবে, ক্যাশ/ব্যাংক থেকে টাকা উঠে যাবে, আর টাকাটা ${who}-এর অগ্রিম হিসেবে থাকবে।`,
      `${r.returnNo}: convert the refund of ${cur} ${f2(r.refundAmount)} to an advance?\n\nOnly do this if the money was never actually handed over. Refund voucher${r.refundVoucherNo ? ` ${r.refundVoucherNo}` : ""} is cancelled, the amount comes off cash/bank, and it stays as the ${who}'s advance.`,
    ));
    if (!ok) return;
    setSaving(true);
    try {
      const updated = await convertRefundToAdvance(postCtx, r);
      setReturns((list) => list.map((x) => (x.id === updated.id ? updated : x)));
      setSel(updated);
      logAudit({ shopId, user, profile, action: "edit", collection: K.col, docId: r.id, docNo: r.returnNo, amount: r.refundAmount,
        note: `refund converted to advance${r.refundVoucherNo ? ` · voucher ${r.refundVoucherNo} cancelled` : ""}` });
      toast?.(L(`${r.returnNo}: রিফান্ড এখন অগ্রিম`, `${r.returnNo}: refund is now an advance`));
      if (navigator.onLine) window.S4Offline?.syncNow?.().catch(() => {});
    } catch (e) {
      const msg = e?.code ? L("এই রিটার্নের রিফান্ড অগ্রিমে বদলানো যায় না", "This return's refund can't be converted to an advance") : (e?.message || e);
      toast?.(` ${msg}`, "err");
    } finally {
      setSaving(false);
    }
  };
  const canPayAdvance = (r) => canManage && r.status !== "cancelled" && isAdvanceRefund(r) && n2(r.refundAmount) > 0.009;
  const payAdvance = async (r) => {
    if (!canPayAdvance(r) || saving) return;
    const label = kind === "sales" ? L("কাস্টমারকে দেবেন", "Pay out to the customer") : L("সাপ্লায়ার থেকে নেবেন", "Receive from the supplier");
    if (!window.confirm(`${r.returnNo}: ${label} ${cur} ${f2(r.refundAmount)} (${methodName(payMethod)})?`)) return;
    setSaving(true);
    try {
      const updated = await payReturnAdvance(postCtx, r, { method: payMethod, payDate: localDay() });
      setReturns((list) => list.map((x) => (x.id === updated.id ? updated : x)));
      setSel(updated);
      logAudit({ shopId, user, profile, action: "edit", collection: K.col, docId: r.id, docNo: r.returnNo, amount: r.refundAmount, note: `advance settled · ${updated.refundVoucherNo}` });
      toast?.(L(`অগ্রিম নিষ্পন্ন · ${updated.refundVoucherNo}`, `Advance settled · ${updated.refundVoucherNo}`));
      if (navigator.onLine) window.S4Offline?.syncNow?.().catch(() => {});
    } catch (e) {
      const msg = e?.code === "NOT_ADVANCE" ? L("এই রিটার্নে বাকি অগ্রিম নেই", "No advance left on this return")
        : e?.code === "METHOD" ? L("মাধ্যম বেছে নিন", "Pick a method") : (e?.message || e);
      toast?.(` ${msg}`, "err");
    } finally {
      setSaving(false);
    }
  };

  const returnHtml = (r) => {
    const cols = [
      { label: "#" }, { label: "Item" }, { label: "Qty", align: "right" },
      { label: "Rate", align: "right" }, { label: `Amount (${cur})`, align: "right" },
    ];
    const rows = isValueNoteDoc(r)
      ? [["1", `Value adjustment (no goods)${r.reason ? ` - ${r.reason}` : ""}`, "", n2(r.vatPerc) ? `VAT ${n2(r.vatPerc)}%` : "", f2(r.subtotal)]]
      : (r.items || []).map((it, i) => [
        String(i + 1), [it.name, it.code, it.serialNo && `S/N ${it.serialNo}`].filter(Boolean).join(" · "),
        `${it.qty} ${it.unit || ""}`, f2(it.rate), f2(it.amount),
      ]);
    const shopLabel = [
      shopName || shop?.companyName || "",
      shop?.trnNumber ? `TRN: ${shop.trnNumber}` : "",
      shop?.mobile || "",
    ].filter(Boolean).join(" · ");
    const partyLine = [
      `${K.party.en}: ${r.partyName || "—"}`,
      r.partyMobile || "",
      `Against invoice: ${r.invoiceNo || "—"}${r.supplierInvoiceNo ? ` (${r.supplierInvoiceNo})` : ""}`,
      r.invoiceDate ? `Bill date: ${String(r.invoiceDate).slice(0, 10)}` : "",
      r.purchaseOrderNo ? `PO: ${r.purchaseOrderNo}` : "",
      grnLabel(r) ? `GRN: ${grnLabel(r)}` : "",
    ].filter(Boolean).join(" · ");
    const subtitle = [r.returnNo, r.returnDate, r.status === "cancelled" ? "CANCELLED" : ""].filter(Boolean).join(" · ");
    const summaryLines = [
      n2(r.totalVat) > 0.009 ? `VAT: ${cur} ${f2(r.totalVat)}` : "",
      n2(r.appliedToInvoice) > 0.009 ? `Applied to bill: ${cur} ${f2(r.appliedToInvoice)}` : "",
      n2(r.refundAmount) > 0.009 ? (isAdvanceRefund(r)
        ? `Advance, not paid yet: ${cur} ${f2(r.refundAmount)}`
        : `Refund (${methodName(r.refundMethod)})${r.refundVoucherNo ? ` · ${r.refundVoucherNo}` : ""}: ${cur} ${f2(r.refundAmount)}`) : "",
      r.reason ? `Reason: ${r.reason}` : "",
      `Return total: ${cur} ${f2(r.total)}`,
    ].filter(Boolean);
    return generateStatementHTML({
      shopName: shopLabel,
      title: K.printTitle,
      subtitle,
      partyLine,
      cols,
      rows,
      foot: ["", "", "", "TOTAL", f2(r.total)],
      summaryLines,
    });
  };
  const print = (r) => printWithSettings(returnHtml(r), { lang });
  const returnWhatsAppDoc = (r) => ({
    html: returnHtml(r), fileName: pdfFileName(r.returnNo, r.partyName), phone: r.partyMobile || "",
    text: docMessage({ bn, shop: shopName || shop?.companyName || "", docType: kind === "sales" ? L("সেলস রিটার্ন", "Sales return") : L("পারচেজ রিটার্ন", "Purchase return"),
      no: [r.returnNo, r.invoiceNo && `(${r.invoiceNo})`].filter(Boolean).join(" "), date: r.returnDate, total: r.total, cur, party: r.partyName || "" }),
  });
  const backToList = () => { if (leaveOk()) { setSel(null); setView("list"); } };
  const statusBadge = (r) => (
    <span className="si-badge"style={{ color: r.status === "cancelled" ? "#6b7280" : K.accent }}>
      {r.status === "cancelled" ? L("বাতিল", "Cancelled") : L("সম্পন্ন", "Done")}
    </span>
  );
  const vRow = (label, value, opts = {}) => (
    <div className="pm-form-row">
      <span className="pm-label">{label}</span>
      <div className={`si-val${opts.strong ? " is-strong" : ""}`} style={opts.color ? { color: opts.color } : undefined}>{value}</div>
    </div>
  );
  const totalRow = (label, value, opts = {}) => (
    <div className={`si-total-row${opts.grand ? " is-grand" : ""}`} style={opts.color ? { color: opts.color } : undefined}>
      <span>{label}</span><b>{value}</b>
    </div>
  );
  const shell = (titleLeft, titleRight, children) => (
    <div ref={rootRef} className="si-root"style={fitH ? { height: fitH } : undefined}>
      <style>{PM_CSS}</style>
      <style>{SI_CSS}</style>
      <div className="pm-reference-title">
        <strong style={{ color: K.accent }}>{titleLeft}</strong>
        <span>{titleRight}</span>
      </div>
      {children}
    </div>
  );

  if (view === "form") {
    const billDay = inv ? String(inv.invoiceDate || "").slice(0, 10) : "";
    const dateBad = !!inv && (!date || (billDay && date < billDay));
    return shell(L("নতুন রিটার্ন", "New Return"), K.title[bn ? "bn" : "en"], (
      <>
        <div className="si-body">
          <fieldset className="pm-panel"style={{ margin: 0 }}>
            <legend className="pm-panel-legend">{L("বিল", "Bill")}</legend>
            <div className="si-panel-body">
              <div className={mobile ? "si-panel-body" : "si-grid2"} style={mobile ? { padding: 0 } : { gridTemplateColumns: "150px minmax(0,1fr)" }}>
                <div className="si-field">
                  <span className="pm-label">{L("রিটার্নের তারিখ", "Return date")} *</span>
                  <DateField className="pm-input"value={date} onChange={(e) => setDate(e.target.value)} style={dateBad ? { borderColor: "#b91c1c" } : undefined} />
                </div>
                <div className="si-field">
                  <span className="pm-label">{L("কোন বিলের মাল ফেরত", "Return against bill")} *</span>
                  {inv ? (
                    <div className="si-val is-strong"style={{ justifyContent: "space-between", gap: 6 }}>
                      <span>{inv.invoiceNo}{inv.supplierInvoiceNo ? ` (${inv.supplierInvoiceNo})` : ""} · {inv[K.partyName] || "—"}</span>
                      <button type="button"className="pm-btn-secondary"onClick={() => { setInv(null); setQtys({}); }} title={L("অন্য বিল", "Another bill")}>✕</button>
                    </div>
                  ) : (
                    <input className="pm-input"value={invQ} onChange={(e) => setInvQ(e.target.value)} autoFocus={!mobile} placeholder={L(`বিল নং, ${K.party.bn}, পণ্যের নাম/কোড…`, `Bill no, ${K.party.en.toLowerCase()}, product name/code…`)} />
                  )}
                </div>
              </div>
              {dateBad && <div className="si-due">{!date ? L("তারিখ দিন", "Pick a date") : L(`বিলের তারিখ ${fmtDay(billDay)} — রিটার্ন এর আগে হতে পারে না`, `Bill date is ${fmtDay(billDay)} — the return can't be earlier`)}</div>}
              {inv && (
                <div className={mobile ? "si-panel-body" : "si-grid2"} style={mobile ? { padding: 0 } : { gridTemplateColumns: "repeat(4, minmax(0,1fr))" }}>
                  {vRow(L("বিলের তারিখ", "Bill date"), fmtDay(billDay) || "—")}
                  {vRow(K.party[bn ? "bn" : "en"], inv[K.partyName] || "—")}
                  {vRow(L("বিলের মোট", "Bill total"), `${cur} ${f2(inv.grandTotal)}`)}
                  {vRow(L("বিলের বাকি", "Bill due"), `${cur} ${f2(due)}`, { color: due > 0 ? "#b91c1c" : "#15803d" })}
                </div>
              )}
            </div>
          </fieldset>

          {!inv && (
            <div className="si-box"style={{ flex: mobile ? undefined : 1, minHeight: 160 }}>
              {mobile ? invMatches.map((i) => (
                <button key={i.id} type="button"className="si-mrow"onClick={() => pickInvoice(i)}>
                  <div className="si-mrow-top"><span>{i.invoiceNo}{i.supplierInvoiceNo ? ` (${i.supplierInvoiceNo})` : ""}</span><span>{cur} {f2(i.grandTotal)}</span></div>
                  <div className="si-mrow-sub"><span>{i[K.partyName] || "—"}</span><span>{fmtDay(i.invoiceDate)}</span></div>
                </button>
              )) : (
                <table className="pm-table">
                  <thead><tr>
                    <th style={{ width: 84 }}>{L("তারিখ", "Date")}</th>
                    <th style={{ width: 120 }}>{L("বিল নং", "Bill No")}</th>
                    <th>{K.party[bn ? "bn" : "en"]}</th>
                    <th style={{ width: 70 }} className="si-center">{L("আইটেম", "Items")}</th>
                    <th style={{ width: 100 }} className="si-num">{L("মোট", "Total")}</th>
                    <th style={{ width: 90 }} className="si-num">{L("বাকি", "Due")}</th>
                  </tr></thead>
                  <tbody>
                    {invMatches.map((i) => {
                      const iDue = Math.max(0, r2(n2(i.grandTotal) - n2(i.amountPaid)));
                      return (
                        <tr key={i.id} className="pm-clickable"onClick={() => pickInvoice(i)}>
                          <td>{fmtDay(i.invoiceDate)}</td>
                          <td className="si-strong">{i.invoiceNo}{i.supplierInvoiceNo ? ` (${i.supplierInvoiceNo})` : ""}</td>
                          <td>{i[K.partyName] || "—"}</td>
                          <td className="si-center">{(i.items || []).length}</td>
                          <td className="si-num">{f2(i.grandTotal)}</td>
                          <td className={`si-num${iDue > 0 ? " si-due" : ""}`}>{f2(iDue)}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              )}
              {!invMatches.length && <div className="si-empty">{L("কোনো বিল পাওয়া যায়নি (শুধু কনফার্ম/পেইড বিল ফেরত হয়)", "No bill found (only confirmed/paid bills can be returned)")}</div>}
            </div>
          )}

          {inv && !isValueNote && godownsOn && (
            <fieldset className="pm-panel" style={{ margin: 0 }}>
              <legend className="pm-panel-legend">{L("মাল কোন গুদামে ফিরবে", "Goods return to which godown")}</legend>
              <div className="si-panel-body">
                <BillLocationPicker
                  side={kind === "purchase" ? "purchase" : "sale"}
                  bn={bn}
                  locations={locations}
                  value={billLocationId({ locationId: returnLocationId }, locations)}
                  onChange={(v) => setReturnLocationId(v)}
                />
                <div className="si-hint" style={{ marginLeft: 0 }}>
                  {L("খালি রেখে দিলে স্টক যে গুদাম থেকে বিক্রি হয়েছিল সেখানেই ফিরবে। অন্য গুদাম বেছে দিলে সেখানে যাবে।",
                    "Leave as picked from the bill to return stock to the same godown it left. Choose another godown to receive it there instead.")}
                </div>
              </div>
            </fieldset>
          )}
          {inv && (
            <div className="si-pills" style={{ margin: "2px 0" }}>
              {[["goods", L("মাল ফেরত", "Goods return")], ["value", L("শুধু দামের নোট (মাল ছাড়া)", "Value note (no goods)")]].map(([k, label]) => (
                <button key={k} type="button" disabled={!!editOf} className={`pm-btn-secondary${noteMode === k ? " is-active" : ""}`}
                  onClick={() => { setNoteMode(k); setQtys({}); setValueAmt(""); setValueVat(""); }}>{label}</button>
              ))}
            </div>
          )}
          {inv && isValueNote && (
            <fieldset className="pm-panel" style={{ margin: 0 }}>
              <legend className="pm-panel-legend">{L("নোটের অঙ্ক", "Note amount")}</legend>
              <div className="si-panel-body">
                <div className="si-grid2">
                  <div className="si-field"><span className="pm-label">{L("অঙ্ক (VAT ছাড়া)", "Amount (before VAT)")} *</span>
                    <input className="pm-input" inputMode="decimal" value={valueAmt} onChange={(e) => setValueAmt(e.target.value)} style={{ textAlign: "right" }} autoFocus={!mobile} />
                  </div>
                  <div className="si-field"><span className="pm-label">VAT %</span>
                    <input className="pm-input" inputMode="decimal" value={valueVat} placeholder={String(billVatPerc(inv, kind))} onChange={(e) => setValueVat(e.target.value)} style={{ textAlign: "right" }} />
                  </div>
                </div>
                <div className="si-hint" style={{ marginLeft: 0 }}>
                  {L(`দামের পার্থক্য, বিলের পরে ছাড় বা কম মাল আসার মতো ক্ষেত্রে - মাল ফেরত হয় না, স্টক নড়ে না। VAT বিলের হারে (${billVatPerc(inv, kind)}%) ধরা হয়, দরকার হলে বদলান। এই বিলে সর্বোচ্চ ${cur} ${f2(valueRoom)}।`,
                    `For a rate difference, a discount after the bill or short supply - no goods come back and stock does not move. VAT is taken at the bill's rate (${billVatPerc(inv, kind)}%) unless you change it. At most ${cur} ${f2(valueRoom)} on this bill.`)}
                </div>
              </div>
            </fieldset>
          )}
          {inv && (
            <>
              {!isValueNote && <fieldset className="pm-panel"style={{ margin: 0 }}>
                <legend className="pm-panel-legend">{L("কোন পণ্য কতটা ফেরত", "Items to return")}</legend>
                <div className="si-field"style={{ marginBottom: 8 }}>
                  <input className="pm-input"value={itemQ} onChange={(e) => setItemQ(e.target.value)} placeholder={L("এই বিলে পণ্য খুঁজুন (নাম/কোড)…", "Filter items on this bill (name/code)…")} />
                </div>
                {mobile ? (
                  <div className="si-box">
                    {visibleLines.map((l) => (
                      <div key={l.idx} className="si-mrow"style={{ cursor: "default", background: l.qty > 0 ? "#f0fdf4" : undefined }}>
                        <div className="si-mrow-top"><span>{l.it.name}</span><span style={{ color: K.accent }}>{l.qty > 0 ? f2(l.amount) : "—"}</span></div>
                        <div className="si-mrow-sub">
                          <span>{[l.it.code, `${L("বিলে", "Billed")} ${l.sold} ${l.it.unit || ""}`, l.already ? `${L("আগে ফেরত", "Returned")} ${l.already}` : "", `@ ${f2(l.rate)}`].filter(Boolean).join(" · ")}</span>
                        </div>
                        <div className="si-grid2"style={{ marginTop: 4, alignItems: "center" }}>
                          <span className="si-muted">{L("ফেরতযোগ্য", "Can return")}: <b>{l.returnable}</b></span>
                          <input type="number"min="0"step="any"inputMode="decimal"className="pm-input"disabled={l.returnable <= 0} value={qtys[l.idx] ?? ""}
                            placeholder="0"onChange={(e) => setQtys((q) => ({ ...q, [l.idx]: e.target.value }))} style={{ textAlign: "right" }} />
                        </div>
                        {l.qty > 0 && (
                          <input className="pm-input"style={{ marginTop: 4 }} value={serials[l.idx] ?? l.it.serialNo ?? ""}
                            placeholder={L("সিরিয়াল / IMEI (ঐচ্ছিক)", "Serial / IMEI (optional)")}
                            onChange={(e) => setSerials((s) => ({ ...s, [l.idx]: e.target.value }))} />
                        )}
                      </div>
                    ))}
                    {!visibleLines.length && <div className="si-empty">{L("এই সার্চে কোনো পণ্য নেই", "No items match this filter")}</div>}
                  </div>
                ) : (
                  <div className="si-box">
                    <table className="pm-table">
                      <thead><tr>
                        <th style={{ width: 28 }} className="si-center">#</th>
                        <th>{L("পণ্য", "Item")}</th>
                        <th style={{ width: 80 }} className="si-num">{L("বিলে", "Billed")}</th>
                        <th style={{ width: 80 }} className="si-num">{L("আগে ফেরত", "Returned")}</th>
                        <th style={{ width: 84 }} className="si-num">{L("ফেরতযোগ্য", "Can return")}</th>
                        <th style={{ width: 90 }} className="si-num">{L("ফেরত", "Return qty")}</th>
                        <th style={{ width: 110 }}>{L("সিরিয়াল/IMEI", "Serial/IMEI")}</th>
                        <th style={{ width: 84 }} className="si-num">{L("দাম", "Rate")}</th>
                        <th style={{ width: 96 }} className="si-num">{L("টাকা", "Amount")}</th>
                      </tr></thead>
                      <tbody>
                        {visibleLines.map((l, i) => (
                          <tr key={l.idx} className={l.qty > 0 ? "is-editing" : undefined}>
                            <td className="si-center">{i + 1}</td>
                            <td title={l.it.name}><b>{l.it.name}</b>{l.it.code ? <span className="si-muted"> · {l.it.code}</span> : null}</td>
                            <td className="si-num">{l.sold} {l.it.unit || ""}</td>
                            <td className="si-num">{l.already || "—"}</td>
                            <td className="si-num si-strong">{l.returnable}</td>
                            <td className="si-num"style={{ padding: "1px 2px" }}>
                              <input type="number"min="0"step="any"inputMode="decimal"className="pm-input"disabled={l.returnable <= 0} value={qtys[l.idx] ?? ""}
                                placeholder="0"onChange={(e) => setQtys((q) => ({ ...q, [l.idx]: e.target.value }))} style={{ textAlign: "right" }} />
                            </td>
                            <td style={{ padding: "1px 2px" }}>
                              <input className="pm-input"disabled={!(l.qty > 0)} value={serials[l.idx] ?? l.it.serialNo ?? ""}
                                placeholder="—"onChange={(e) => setSerials((s) => ({ ...s, [l.idx]: e.target.value }))} />
                            </td>
                            <td className="si-num">{f2(l.rate)}</td>
                            <td className="si-num si-strong"style={{ color: K.accent }}>{l.qty > 0 ? f2(l.amount) : "—"}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                    {!visibleLines.length && <div className="si-empty">{L("এই সার্চে কোনো পণ্য নেই", "No items match this filter")}</div>}
                  </div>
                )}
                <div className="si-line-tools">
                  <button type="button"className="pm-btn-secondary"onClick={() => setQtys(Object.fromEntries(lines.filter((l) => l.returnable > 0).map((l) => [l.idx, String(l.returnable)])))}>{L("সব ফেরত", "Return all")}</button>
                  <button type="button"className="pm-btn-secondary"onClick={() => setQtys({})}>{L("সব মুছুন", "Clear")}</button>
                </div>
              </fieldset>}

              <div className="si-cols">
                <fieldset className="pm-panel"style={{ margin: 0 }}>
                  <legend className="pm-panel-legend">{L("কারণ", "Reason")}</legend>
                  <div className="si-panel-body">
                    <input className="pm-input"value={reason} list={isValueNote ? "vn-reasons" : undefined} onChange={(e) => setReason(e.target.value)} placeholder={isValueNote ? L("যেমন: রেট পার্থক্য / পরে ছাড়", "e.g. rate difference / discount after the bill") : L("যেমন: নষ্ট মাল / ভুল পণ্য", "e.g. damaged / wrong item")} />
                    {isValueNote && <datalist id="vn-reasons">{reasonChoices.map((r) => <option key={r} value={r} />)}</datalist>}
                    {refund > 0.009 && (
                      <div className="si-field">
                        <span className="pm-label">{K.refund[bn ? "bn" : "en"]} — {L("কখন", "when")}</span>
                        <select className="pm-input"value={refundMode} onChange={(e) => setRefundMode(e.target.value)}>
                          <option value="paid">{L("এখনই টাকা দেওয়া/নেওয়া", "Paid now")}</option>
                          <option value="advance">{L("অগ্রিম রাখুন — পরে দেওয়া/নেওয়া", "Keep as advance — settle later")}</option>
                        </select>
                      </div>
                    )}
                    {refund > 0.009 && refundMode === "paid" && (
                      <div className="si-field">
                        <span className="pm-label">{K.refund[bn ? "bn" : "en"]} — {L("কীভাবে", "how")}</span>
                        <select className="pm-input"value={refundMethod} onChange={(e) => setRefundMethod(e.target.value)}>
                          {REFUND_METHODS.map((m) => <option key={m.key} value={m.key}>{bn ? m.bn : m.en}</option>)}
                        </select>
                      </div>
                    )}
                  </div>
                </fieldset>
                <fieldset className="pm-panel"style={{ margin: 0 }}>
                  <legend className="pm-panel-legend">{L("হিসাব", "Summary")}</legend>
                  <div className="si-panel-body">
                    {totalVat > 0 && totalRow("VAT", `${cur} ${f2(totalVat)}`)}
                    {totalRow(L("বিলের বাকি থেকে কাটা যাবে", "Taken off the bill balance"), `${cur} ${f2(applied)}`)}
                    {(settlementPreview.appliedAllocations || []).length > 1 && (
                      <div style={{ fontSize: 11, color: "#64748b", marginTop: 2 }}>
                        {L(`একই ${K.party.bn}-এর অন্য বাকি বিলও কাটা হবে — পরের চেক/বাকিতে কম দেখাবে`, `Also nets other open bills of this ${K.party.en.toLowerCase()} — next cheque / balance will be lower`)}
                      </div>
                    )}
                    {refund > 0.009 && totalRow(refundMode === "advance" ? advanceLabel : K.refund[bn ? "bn" : "en"], `${cur} ${f2(refund)}`, { color: "#b91c1c" })}
                    {totalRow(L("ফেরতের মোট", "Return total"), `${cur} ${f2(total)}`, { grand: true, color: K.accent })}
                  </div>
                </fieldset>
              </div>
            </>
          )}
        </div>
        <div className={`si-actions${mobile ? " si-sticky-actions" : ""}`}>
          <button type="button"className="pm-btn-secondary"disabled={saving} onClick={backToList}>← {L("তালিকা", "List")}</button>
          <span className="si-toolbar-gap" />
          <button type="button"title="Ctrl+S" className="pm-btn pm-btn--primary"disabled={saving || !inv || total <= 0 || dateBad} onClick={save}>
            {saving ? L("সেভ হচ্ছে…", "Saving…") : ` ${editOf ? L("এডিট সেভ", "Save Edit") : isValueNote ? L("নোট সেভ", "Save Note") : L("রিটার্ন সেভ", "Save Return")}${hintSave(saving)}`}
          </button>
        </div>
      </>
    ));
  }

  if (view === "detail" && sel) {
    const r = returns.find((x) => x.id === sel.id) || sel;
    return shell(<>{r.returnNo} {statusBadge(r)}</>, K.title[bn ? "bn" : "en"], (
      <>
        <div className="si-body">
          <div className="si-cols">
            <fieldset className="pm-panel"style={{ margin: 0 }}>
              <legend className="pm-panel-legend">{L("তথ্য", "Details")}</legend>
              <div className="si-panel-body">
                {vRow(L("রিটার্ন নং", "Return No"), r.returnNo, { strong: true, color: K.accent })}
                {vRow(L("তারিখ", "Date"), fmtDay(r.returnDate))}
                {vRow(K.party[bn ? "bn" : "en"], r.partyName || "—", { strong: true })}
                {vRow(L("বিল", "Bill"), `${r.invoiceNo}${r.supplierInvoiceNo ? ` (${r.supplierInvoiceNo})` : ""}${r.invoiceDate ? ` · ${fmtDay(r.invoiceDate)}` : ""}`)}
                {r.purchaseOrderNo && vRow("PO", r.purchaseOrderNo)}
                {grnLabel(r) && vRow("GRN", grnLabel(r))}
                {isValueNoteDoc(r) && vRow(L("ধরন", "Type"), L(`শুধু দামের নোট - মাল ছাড়া${n2(r.vatPerc) ? `, VAT ${n2(r.vatPerc)}%` : ""}`, `Value note - no goods${n2(r.vatPerc) ? `, VAT ${n2(r.vatPerc)}%` : ""}`), { strong: true })}
                {r.reason && vRow(L("কারণ", "Reason"), r.reason)}
                {r.refundVoucherNo && vRow(L("রিফান্ড ভাউচার", "Refund voucher"), r.refundVoucherNo)}
                {vRow(L("লিখেছেন", "By"), r.createdByName || "—")}
                {r.status === "cancelled" && vRow(L("বাতিল", "Cancelled"), fmtDay(r.cancelledAt), { color: "#b91c1c" })}
              </div>
            </fieldset>
            <fieldset className="pm-panel"style={{ margin: 0 }}>
              <legend className="pm-panel-legend">{L("হিসাব", "Summary")}</legend>
              <div className="si-panel-body">
                {n2(r.totalVat) > 0 && totalRow("VAT", `${cur} ${f2(r.totalVat)}`)}
                {totalRow(L("বিলের বাকি থেকে কাটা হয়েছে", "Taken off the bill balance"), `${cur} ${f2(r.appliedToInvoice)}`)}
                {n2(r.refundAmount) > 0 && totalRow(isAdvanceRefund(r) ? advanceLabel : `${K.refund[bn ? "bn" : "en"]} (${methodName(r.refundMethod)})`, `${cur} ${f2(r.refundAmount)}`, { color: "#b91c1c" })}
                {canPayAdvance(r) && (
                  <div className="si-field"style={{ marginTop: 6 }}>
                    <span className="pm-label">{kind === "sales" ? L("অগ্রিম কাস্টমারকে দিন — কীভাবে", "Pay out the advance — how") : L("অগ্রিম সাপ্লায়ার থেকে নিন — কীভাবে", "Receive the advance — how")}</span>
                    <div style={{ display: "flex", gap: 6 }}>
                      <select className="pm-input"value={payMethod} onChange={(e) => setPayMethod(e.target.value)}>
                        {REFUND_METHODS.map((m) => <option key={m.key} value={m.key}>{bn ? m.bn : m.en}</option>)}
                      </select>
                      <button type="button"className="pm-btn pm-btn--primary"disabled={saving} onClick={() => payAdvance(r)}>
                        {kind === "sales" ? L("টাকা দিলাম", "Paid out") : L("টাকা পেলাম", "Received")}
                      </button>
                    </div>
                  </div>
                )}
                {totalRow(L("ফেরতের মোট", "Return total"), `${cur} ${f2(r.total)}`, { grand: true, color: K.accent })}
              </div>
            </fieldset>
          </div>
          <div className="si-box">
            {mobile ? (r.items || []).map((it, i) => (
              <div key={i} className="si-mrow"style={{ cursor: "default" }}>
                <div className="si-mrow-top"><span>{i + 1}. {it.name}</span><span style={{ color: K.accent }}>{f2(it.amount)}</span></div>
                <div className="si-mrow-sub"><span>{[it.code, it.serialNo && `S/N ${it.serialNo}`].filter(Boolean).join(" · ") || "—"}</span><span>{it.qty} {it.unit || ""} × {f2(it.rate)}</span></div>
              </div>
            )) : (
              <table className="pm-table">
                <thead><tr>
                  <th style={{ width: 28 }} className="si-center">#</th>
                  <th>{L("পণ্য", "Item")}</th>
                  <th style={{ width: 90 }}>{L("কোড", "Code")}</th>
                  <th style={{ width: 110 }}>{L("সিরিয়াল/IMEI", "Serial/IMEI")}</th>
                  <th style={{ width: 90 }} className="si-num">{L("পরিমাণ", "Qty")}</th>
                  <th style={{ width: 90 }} className="si-num">{L("দাম", "Rate")}</th>
                  <th style={{ width: 80 }} className="si-num">VAT</th>
                  <th style={{ width: 100 }} className="si-num">{L("মোট", "Total")}</th>
                </tr></thead>
                <tbody>
                  {(r.items || []).map((it, i) => (
                    <tr key={i}>
                      <td className="si-center">{i + 1}</td>
                      <td className="si-strong"title={it.name}>{it.name}</td>
                      <td>{it.code || ""}</td>
                      <td>{it.serialNo || "—"}</td>
                      <td className="si-num">{it.qty} {it.unit || ""}</td>
                      <td className="si-num">{f2(it.rate)}</td>
                      <td className="si-num">{f2(it.vatAmt)}</td>
                      <td className="si-num si-strong"style={{ color: K.accent }}>{f2(it.amount)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>
        <div className={`si-actions${mobile ? " si-sticky-actions" : ""}`}>
          <button type="button"className="pm-btn-secondary"onClick={backToList}>← {L("তালিকা", "List")}</button>
          {canPrint && <button type="button"className="pm-btn-secondary"onClick={() => print(r)}> {L("প্রিন্ট", "Print")}</button>}
          {canPrint && r.status !== "cancelled" && <WhatsAppButton lang={lang} toast={toast} className="pm-btn-secondary" build={() => returnWhatsAppDoc(r)} />}
          {canCancel(r) && <button type="button"className="pm-btn"disabled={saving} onClick={() => startEdit(r)}> {L("এডিট", "Edit")}</button>}
          {canConvert(r) && <button type="button"className="pm-btn-secondary"disabled={saving} onClick={() => convertToAdvance(r)}>{L("রিফান্ড অগ্রিমে বদলান", "Convert refund to advance")}</button>}
          <span className="si-toolbar-gap" />
          {canCancel(r) && <button type="button"className="pm-btn-secondary pm-btn--danger"disabled={saving} onClick={() => cancelReturn(r)}> {L("রিটার্ন বাতিল", "Cancel Return")}</button>}
          {canDelete && r.status === "cancelled" && <button type="button"className="pm-btn-secondary pm-btn--danger"onClick={() => deleteReturn(r)}> {L("মুছুন", "Delete")}</button>}
        </div>
      </>
    ));
  }

  const today = localDay();
  const d0 = new Date();
  const monthStart = `${d0.getFullYear()}-${String(d0.getMonth() + 1).padStart(2, "0")}-01`;
  const quick = [
    ["all", L("সব", "All"), "", ""],
    ["today", L("আজ", "Today"), today, today],
    ["month", L("এই মাস", "This month"), monthStart, today],
    ["year", L("এই বছর", "This year"), `${d0.getFullYear()}-01-01`, today],
  ];
  const activeQuick = quick.find(([, , f, t]) => f === from && t === to)?.[0];
  const liveShown = filtered.filter((r) => r.status !== "cancelled");
  const shownTotal = liveShown.reduce((t, r) => t + n2(r.total), 0);
  const shownApplied = liveShown.reduce((t, r) => t + n2(r.appliedToInvoice), 0);
  const shownRefund = liveShown.filter((r) => !isAdvanceRefund(r)).reduce((t, r) => t + n2(r.refundAmount), 0);
  // list report of the shown returns: quantity, VAT and how each was settled (returnList.js)
  const listRows = filtered.map((r) => ({ ret: r, ...returnSettlement(r) }));
  const listTot = returnListTotals(listRows);
  const printList = () => {
    const qn = (v) => (v ? String(v) : ""), mn = (v) => (v ? f2(v) : "");
    const num = (label) => ({ label, align: "right" });
    printWithSettings(generateStatementHTML({
      shopName: shopName || shop?.companyName || "", shop, lang, title: kind === "sales" ? L("সেলস রিটার্ন তালিকা", "SALES RETURNS") : L("পারচেজ রিটার্ন তালিকা", "PURCHASE RETURNS"),
      subtitle: from || to ? `${from ? fmtDay(from) : L("শুরু", "Start")} - ${to ? fmtDay(to) : L("আজ", "Today")}` : L("সব তারিখ", "All dates"),
      partyLine: [showCancelled && L("বাতিলসহ", "Cancelled shown"), search.trim() && `${L("খোঁজ", "Search")}: ${search.trim()}`].filter(Boolean).join(" · "),
      cols: [{ label: L("তারিখ", "Date") }, { label: L("রিটার্ন নং", "Return No") }, { label: L("বিল নং", "Bill No") }, { label: K.party[bn ? "bn" : "en"] }, { label: L("কারণ", "Reason") },
        num(L("পরিমাণ", "Qty")), num(L("VAT ছাড়া", "Before VAT")), num("VAT"), num(`${L("মোট", "Total")} (${cur})`), num(L("বাকি থেকে কাটা", "Off balance")), num(L("ফেরত", "Refunded")),
        num(L("অগ্রিম রাখা", "Kept as advance")), { label: L("অবস্থা", "Status") }],
      rows: listRows.map((x) => [fmtDay(x.ret.returnDate), x.ret.returnNo || "", `${x.ret.invoiceNo || ""}${x.ret.supplierInvoiceNo ? ` (${x.ret.supplierInvoiceNo})` : ""}`, x.ret.partyName || "", x.ret.reason || "",
        x.valueNote ? L("দামের নোট", "Value note") : qn(x.qty), f2(x.subtotal), f2(x.vat), f2(x.total), mn(x.offBill), mn(x.refunded), mn(x.advance), x.state === "cancelled" ? L("বাতিল", "Cancelled") : ""]),
      foot: [L("মোট", "Total"), L(`${listTot.liveCount}টি`, `${listTot.liveCount} return(s)`), "", "", "", String(listTot.qty), f2(listTot.subtotal), f2(listTot.vat), f2(listTot.total), f2(listTot.offBill), f2(listTot.refunded), f2(listTot.advance), ""],
    }), { lang });
  };
  const exportList = async () => {
    try { await saveTextFile(returnListFileName(kind, from, to), csvText(returnListCsvRows(listRows))); } catch { /* the save dialog was closed */ }
  };
  const openDetail = (r) => { setSel(r); setView("detail"); };

  return shell(K.title[bn ? "bn" : "en"], `${L("মোট", "Total")} ${cur} ${f2(activeTotal)}`, (
    <>
      <div className="si-toolbar">
        {canManage && <button type="button"className="pm-btn pm-btn--primary"onClick={openNew}>+ {L("নতুন রিটার্ন", "New Return")}</button>}
        {canPrint && <button type="button"className="pm-btn-secondary"onClick={printList} disabled={!listRows.length}>{L("প্রিন্ট", "Print")}</button>}
        {canPrint && <button type="button"className="pm-btn-secondary"onClick={exportList} disabled={!listRows.length}>Excel</button>}
        <span className="si-toolbar-gap" />
        <div className="si-pills">
          {quick.map(([key, label, f, t]) => (
            <button key={key} type="button"className={`pm-btn-secondary${activeQuick === key ? " is-active" : ""}`} onClick={() => { setFrom(f); setTo(t); }}>{label}</button>
          ))}
        </div>
        <DateField className="pm-input"style={{ width: mobile ? "calc(50% - 2px)" : 120 }} value={from} onChange={(e) => setFrom(e.target.value)} />
        <DateField className="pm-input"style={{ width: mobile ? "calc(50% - 2px)" : 120 }} value={to} onChange={(e) => setTo(e.target.value)} />
      </div>
      <div className="si-kpis"style={listTot.advance > 0.009 && !mobile ? { gridTemplateColumns: "repeat(5, minmax(0, 1fr))" } : undefined}>
        <div className="si-kpi"><span>{L("রিটার্ন", "Returns")}</span><b>{liveShown.length}</b></div>
        <div className="si-kpi"><span>{L("মোট টাকা", "Total value")}</span><b style={{ color: K.accent }}>{cur} {f2(shownTotal)}</b></div>
        <div className="si-kpi"><span>{L("বিলের বাকি থেকে কাটা", "Off bill balances")}</span><b>{f2(shownApplied)}</b></div>
        <div className="si-kpi"><span>{kind === "sales" ? L("কাস্টমারকে ফেরত", "Refunded") : L("সাপ্লায়ার থেকে ফেরত", "Refund received")}</span><b style={{ color: shownRefund > 0 ? "#b91c1c" : undefined }}>{f2(shownRefund)}</b></div>
        {listTot.advance > 0.009 && <div className="si-kpi"><span>{kind === "sales" ? L("অগ্রিম রাখা (দিতে হবে)", "Kept as advance (to pay)") : L("অগ্রিম রাখা (পাওনা)", "Kept as advance (to receive)")}</span><b style={{ color: "#b45309" }}>{f2(listTot.advance)}</b></div>}
      </div>
      <div className="si-filters">
        <div className="si-search">
          <input className="pm-input"value={search} onChange={(e) => setSearch(e.target.value)} placeholder={L("রিটার্ন নং, বিল নং, নাম বা পণ্য…", "Return no, bill no, name or item…")} />
          {search && <button type="button"onClick={() => setSearch("")}>✕</button>}
        </div>
        <label className="pm-check"><input type="checkbox"checked={showCancelled} onChange={(e) => setShowCancelled(e.target.checked)} /> {L("বাতিলগুলোও দেখাও", "Show cancelled")}</label>
      </div>
      <div className="si-main is-all">
        <div className="si-box">
          {mobile ? filtered.map((r) => (
            <button key={r.id} type="button"className="si-mrow"onClick={() => openDetail(r)} style={r.status === "cancelled" ? { opacity: 0.6 } : undefined}>
              <div className="si-mrow-top"><span style={{ color: K.accent }}>{r.returnNo}</span><span>{cur} {f2(r.total)}</span></div>
              <div className="si-mrow-sub"><span>{fmtDay(r.returnDate)} · {L("বিল", "Bill")} {r.invoiceNo}</span>{statusBadge(r)}</div>
              <div className="si-mrow-sub"><span>{r.partyName || "—"} · {isValueNoteDoc(r) ? L("দামের নোট", "Value note") : `${(r.items || []).length} ${L("টি পণ্য", "items")}`}</span>{n2(r.refundAmount) > 0 && <span>{L("ফেরত", "Refund")} <b>{f2(r.refundAmount)}</b></span>}</div>
            </button>
          )) : filtered.length > 0 && (
            <table className="pm-table">
              <thead><tr>
                <th style={{ width: 80 }}>{L("তারিখ", "Date")}</th>
                <th style={{ width: 92 }}>{L("রিটার্ন নং", "Return No")}</th>
                <th style={{ width: 120 }}>{L("বিল নং", "Bill No")}</th>
                <th>{K.party[bn ? "bn" : "en"]}</th>
                <th style={{ width: 56 }} className="si-center" title={L("ফেরত আসা মোট পরিমাণ", "Total quantity returned")}>{L("পরিমাণ", "Qty")}</th>
                <th>{L("কারণ", "Reason")}</th>
                <th style={{ width: 80 }} className="si-num">VAT</th>
                <th style={{ width: 92 }} className="si-num">{L("বাকি থেকে কাটা", "Off balance")}</th>
                <th style={{ width: 86 }} className="si-num">{L("ফেরত", "Refund")}</th>
                <th style={{ width: 96 }} className="si-num">{L("মোট", "Total")}</th>
                <th style={{ width: 76 }} className="si-center">{L("অবস্থা", "Status")}</th>
              </tr></thead>
              <tbody>
                {filtered.map((r) => (
                  <tr key={r.id} className="pm-clickable"onClick={() => openDetail(r)} style={r.status === "cancelled" ? { color: "#6b7280" } : undefined}>
                    <td>{fmtDay(r.returnDate)}</td>
                    <td className="si-strong"style={{ color: r.status === "cancelled" ? undefined : K.accent }}>{r.returnNo}</td>
                    <td>{r.invoiceNo}{r.supplierInvoiceNo ? ` (${r.supplierInvoiceNo})` : ""}</td>
                    <td title={r.partyName || ""}>{r.partyName || "—"}</td>
                    <td className="si-center" title={isValueNoteDoc(r) ? "" : L(`${(r.items || []).length}টি পণ্য`, `${(r.items || []).length} item(s)`)}>{isValueNoteDoc(r) ? L("নোট", "Note") : returnSettlement(r).qty}</td>
                    <td title={r.reason || ""}>{r.reason || ""}</td>
                    <td className="si-num">{f2(r.totalVat)}</td>
                    <td className="si-num">{f2(r.appliedToInvoice)}</td>
                    <td className="si-num">{n2(r.refundAmount) > 0 ? `${f2(r.refundAmount)}${isAdvanceRefund(r) ? ` ${L("অগ্রিম", "adv.")}` : ""}` : "—"}</td>
                    <td className="si-num si-strong"style={r.status === "cancelled" ? { textDecoration: "line-through" } : undefined}>{f2(r.total)}</td>
                    <td className="si-center">{statusBadge(r)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="si-strong">
                  <td colSpan={4}>{L(`মোট · ${listTot.liveCount}টি রিটার্ন`, `Total · ${listTot.liveCount} return(s)`)}{listTot.count > listTot.liveCount ? L(` (বাতিল ${listTot.count - listTot.liveCount}টি বাদ)`, ` (${listTot.count - listTot.liveCount} cancelled left out)`) : ""}</td>
                  <td className="si-center">{listTot.qty}</td>
                  <td />
                  <td className="si-num">{f2(listTot.vat)}</td>
                  <td className="si-num">{f2(listTot.offBill)}</td>
                  <td className="si-num" title={listTot.advance > 0.009 ? L(`অগ্রিম রাখা ${f2(listTot.advance)}`, `Kept as advance ${f2(listTot.advance)}`) : undefined}>{f2(listTot.refunded + listTot.advance)}</td>
                  <td className="si-num">{f2(listTot.total)}</td>
                  <td />
                </tr>
              </tfoot>
            </table>
          )}
          {!filtered.length && (
            <div className="si-empty">
              {visibleReturns.length ? L("এই ফিল্টারে কোনো রিটার্ন নেই", "No returns match these filters") : L("এখনো কোনো রিটার্ন নেই", "No returns yet")}
            </div>
          )}
        </div>
      </div>
      <div className="si-statusbar">
        <span>{L("দেখাচ্ছে", "Showing")} <b>{filtered.length}</b> / {visibleReturns.length}</span>
        <span>{L("মোট", "Total")} <b>{cur} {f2(shownTotal)}</b></span>
        {ownOnly && <span>{L("শুধু আপনার বিলের রিটার্ন দেখাচ্ছে", "Showing returns on your bills only")}</span>}
      </div>
    </>
  ));
}
