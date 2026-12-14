import { SENT_STATUSES } from "../tax/uaeEInvoice.js";
import { manualVoucherNo } from "../settings/optionRules.js";
import { shopOptionsOf } from "../settings/shopOptions.js";
import AgainstInvoiceVoucherWindow from "../vouchers/AgainstInvoiceVoucherWindow.jsx";
import { bankChoicesForShop, shopBankAccountName } from "../ledger/ledgerShopOpts.js";
import PartyLedgerWindow from "../vouchers/PartyLedgerWindow.jsx";
import { UAE_BANKS } from "../cheque/chequeConfig.js";
import { applyInvoiceStockEffect, deviceSerialTag, reserveShopSerial, toVoucherView, voucherParties } from "../shared/appShared.jsx";
import { isOpeningBill } from "../utils/openingBill.js";
import { logAudit } from "../utils/auditLog.js";
import { offlineCreate, offlineGetById, offlineList, offlinePatch, offlineRemove, offlineUpdate } from "../offline/offlineRepository";
import { persistOfflineDb } from "../offline/sqliteDb.js";
import { generatePaymentVoucherHTML, printPaymentVoucher, siFmt2, siN2 } from "./salesInvoiceShared.js";
import { voucherShareDoc, countryCodeOf } from "../share/whatsappDocShare.js";
import { returnsAsLedgerVouchers } from "../returns/ReturnsTab.jsx";
import { refundVoucherStatementFields } from "../returns/returnsDomain.js";
import { entryDay } from "../utils/workingDate.js";

import { partyLedgerKey, partyLedgerKeyFromInvoice } from "../vouchers/partyLedgerMeta.js";

export function createSiReceiptActions({ COL, billReturns, canCancelInv, canPrintInv = false, cashRcptSaving, cashReceiptWin, customers, invoices, isDN, isOwner, isQuote, kind, lang, ledgerWin, profile, rcptSaving, receiptWin, receipts, setCashReceiptWin, setCashRcptSaving, setInvoices, setLedgerWin, setRcptSaving, setReceiptWin, setReceipts, setSelInv, setSiNavReturn, setSiLedgerPartyKey, siLedgerPartyKey, setSiView, shop, shopId, siNavReturn, t, team, toast, user }) {
  // ── Receipts against Bill ── (credit bills only — a "partial cash"bill is settled via the Cash Receipt Voucher instead)
  const getCustomerOpenInvoices = (partyId, partyName) => invoices
    .filter(inv => ["confirmed","partial"].includes(inv.status) && siN2(inv.balanceDue)>0.01 && inv.paymentMethod!=="cash"
      && (partyId ? inv.customerId===partyId : !inv.customerId && String(inv.customerName||"").trim()===String(partyName||"").trim()))
    .sort((a,b) => String(a.invoiceDate||"").localeCompare(String(b.invoiceDate||"")));

  // ── Cash Receipt Voucher — only "partial cash"bills (paymentMethod:"cash"with a real balanceDue), never credit ──
  const getCustomerCashOpenInvoices = (partyId, partyName) => invoices
    .filter(inv => ["confirmed","partial"].includes(inv.status) && siN2(inv.balanceDue)>0.01 && inv.paymentMethod==="cash" && inv.cashPartial
      && (partyId ? inv.customerId===partyId : !inv.customerId && String(inv.customerName||"").trim()===String(partyName||"").trim()))
    .sort((a,b) => String(a.invoiceDate||"").localeCompare(String(b.invoiceDate||"")));

  const rcptMaxLocalSerial = () => receipts.reduce((mx, r) => {
    const m = String(r.receiptNo || "").match(/RCT-?(\d+)(?:-[A-Z]{2})?$/i);
    return m ? Math.max(mx, Number(m[1])) : mx;
  }, Number(shop?.lastReceiptSerial || 0));
  const rcptFormatNo = (serial) => `RCT-${String(serial).padStart(4, "0")}`;
  const genReceiptNo = async () => {
    const local = rcptMaxLocalSerial();
    const serial = await reserveShopSerial(shopId, "lastReceiptSerial", local);
    if (serial) return rcptFormatNo(serial);
    return isOwner ? rcptFormatNo(local + 1) : `${rcptFormatNo(local + 1)}-${deviceSerialTag()}`;
  };

  // All bills of one receipt are patched in memory, written to disk once and shown at once (a disk write and a
  // re-render per bill made a 20-bill receipt tick down bill by bill).
  const applyInvoicePayments = async (changes, nowIso) => {
    const updatedById = new Map();
    try {
      for (const { invoice, newAmountPaid } of changes) {
        const grand = siN2(invoice.grandTotal);
        const newBalance = Math.max(0, parseFloat(siFmt2(grand - newAmountPaid)));
        const newStatus = newBalance < 0.01 ? "paid" : (newAmountPaid > 0 ? "partial" : "confirmed");
        // Cash/receipt close clears return-settle mark so the badge says Paid again.
        const result = await offlinePatch("salesInvoices", invoice.id, { amountPaid:newAmountPaid, balanceDue:newBalance, status:newStatus, settleKind: "", updatedAt:nowIso, updatedBy:user?.uid || "" }, invoice, { deferPersist:true });
        updatedById.set(invoice.id, { ...invoice, ...result.data, id: invoice.id });
      }
    } finally {
      if (updatedById.size) {
        await persistOfflineDb();
        setInvoices(prev => prev.map(x => updatedById.get(x.id) || x));
        setSelInv(prev => (prev && updatedById.get(prev.id)) || prev);
      }
    }
  };

  const siSaveReceipt = async (d) => {
    const allocations = (d.allocations||[]).filter(a => siN2(a.amount) > 0);
    if (!d.partyName || !allocations.length) return null;
    if (d.discountAmount != null && siN2(d.discountAmount) > 0) {
      const allocTotal = allocations.reduce((s,a)=>s+siN2(a.amount),0);
      if (siN2(d.discountAmount) > allocTotal + 0.001) {
        toast(lang==="bn" ? "ছাড় মোট টাকার চেয়ে বেশি হতে পারবে না" : "Discount cannot exceed the total", "err");
        return null;
      }
    }
    const prior = d.editId ? receipts.find((r) => r.id === d.editId) : null;
    if (d.editId && (!prior || prior.status === "cancelled")) {
      toast(lang==="bn" ? "এডিটের রিসিট পাওয়া যায়নি বা বাতিল" : "Receipt to edit was not found or is cancelled", "err");
      return null;
    }
    if (prior?.method === "cheque" && prior.chequeStatus === "cleared") {
      toast(lang==="bn" ? "ক্লিয়ার চেক এডিট করা যাবে না" : "Cannot edit a cleared cheque receipt", "err");
      return null;
    }
    setRcptSaving(true);
    try {
      const nowIso = new Date().toISOString();
      const priorByInv = new Map();
      for (const a of (prior?.allocations || [])) {
        priorByInv.set(a.invoiceId, siN2(a.amount) + (priorByInv.get(a.invoiceId) || 0));
      }
      const changes = [];
      const seen = new Set();
      for (const a of allocations) {
        const cur = invoices.find(inv => inv.id === a.invoiceId);
        if (!cur) throw new Error(lang==="bn" ? `বিল ${a.invoiceNo} পাওয়া যায়নি` : `Bill ${a.invoiceNo} not found`);
        const credit = priorByInv.get(a.invoiceId) || 0;
        const okStatus = ["confirmed","partial"].includes(cur.status) || (credit > 0 && cur.status === "paid");
        if (!okStatus) throw new Error(lang==="bn" ? `${a.invoiceNo}-এ টাকা নেওয়া যাবে না` : `${a.invoiceNo} cannot take a receipt`);
        const balance = Math.max(0, siN2(cur.grandTotal) - siN2(cur.amountPaid)) + credit;
        if (siN2(a.amount) > balance + 0.01) throw new Error(lang==="bn" ? `${a.invoiceNo}-এর বাকির চেয়ে বেশি` : `Amount for ${a.invoiceNo} exceeds its balance`);
        seen.add(a.invoiceId);
        changes.push({ invoice: cur, newAmountPaid: parseFloat(siFmt2(siN2(cur.amountPaid) - credit + siN2(a.amount))) });
      }
      for (const [invId, credit] of priorByInv) {
        if (seen.has(invId) || credit <= 0) continue;
        const cur = invoices.find((inv) => inv.id === invId);
        if (!cur || cur.status === "cancelled") continue;
        changes.push({ invoice: cur, newAmountPaid: Math.max(0, parseFloat(siFmt2(siN2(cur.amountPaid) - credit))) });
      }

      const totalAmount = parseFloat(siFmt2(allocations.reduce((s,a)=>s+siN2(a.amount),0)));
      const body = {
        customerId: d.partyId || null, customerName: d.partyName, customerMobile: d.partyMobile || "",
        receiptDate: d.date || entryDay(), method: d.method, paymentModeName: d.paymentModeName || "",
        totalAmount,
        chequeNo: d.chequeNo || "", chequeBank: d.chequeBank || "", chequeDate: d.chequeDate || "",
        chequeStatus: d.method === "cheque" ? (prior?.chequeStatus || "pending") : null,
        refNo: d.refNo || "", refBank: d.refBank || "", refDate: d.refDate || "",
        collectedById: d.collectedById || "", collectedByName: d.collectedByName || "",
        note: d.note || "",
        discountAmount: d.discountAmount != null && siN2(d.discountAmount) > 0 ? parseFloat(siFmt2(d.discountAmount)) : 0,
        allocations: allocations.map(a => ({ invoiceId:a.invoiceId, invoiceNo:a.invoiceNo, invoiceDate:a.invoiceDate||"", amount:parseFloat(siFmt2(a.amount)) })),
        status: "active",
        updatedAt: nowIso, updatedBy: user?.uid || "",
      };

      if (prior) {
        const result = await offlinePatch("salesReceipts", prior.id, body, prior);
        const updated = { ...prior, ...result.data, id: prior.id };
        setReceipts(prev => prev.map((r) => (r.id === prior.id ? updated : r)));
        await applyInvoicePayments(changes, nowIso);
        if (navigator.onLine) window.S4Offline?.syncNow?.().catch(err => console.warn("[S4 Sync] sales receipt update sync failed", err));
        toast(lang==="bn" ? `রিসিট ${prior.receiptNo} আপডেট হয়েছে` : `Receipt ${prior.receiptNo} updated`);
        logAudit({ shopId, user, profile, action:"edit", collection:"salesReceipts", docId:prior.id, docNo:prior.receiptNo, amount:totalAmount, note:d.partyName });
        return updated;
      }

      const typedNo = shopOptionsOf(shop).manualVoucherNo ? manualVoucherNo(d.manualNo, receipts.map((r) => r.receiptNo)) : { no: "" };
      if (typedNo.error) {
        toast(typedNo.error === "used" ? (lang==="bn" ? "এই ভাউচার নম্বর আগে ব্যবহার হয়েছে" : "That voucher number is already used") : (lang==="bn" ? "ভাউচার নম্বরে শুধু অক্ষর, সংখ্যা, - আর / দিন (২০ ঘর পর্যন্ত)" : "A voucher number takes letters, digits, - and / only (up to 20)"), "err");
        return null;
      }
      const receiptNo = typedNo.no || await genReceiptNo();
      const payload = {
        shopId, receiptNo,
        ...body,
        createdBy: user.uid, createdByName: profile.personName,
        createdAt: nowIso,
      };
      if (!(payload.discountAmount > 0)) delete payload.discountAmount;
      const result = await offlineCreate("salesReceipts", payload);
      const created = { ...result.data, id: result.documentId, createdAt: nowIso };
      setReceipts(prev => [created, ...prev]);
      await applyInvoicePayments(changes, nowIso);
      if (navigator.onLine) window.S4Offline?.syncNow?.().catch(err => console.warn("[S4 Sync] sales receipt save sync failed", err));
      toast(lang==="bn" ? `রিসিট ${receiptNo} সেভ হয়েছে` : `Receipt ${receiptNo} saved`);
      return created;
    } catch (e) { toast(e.message, "err"); return null; }
    finally { setRcptSaving(false); }
  };

  const siReverseReceipt = async (receipt, patch) => {
    const nowIso = new Date().toISOString();
    const changes = (receipt.allocations||[]).map(a => {
      const cur = invoices.find(inv => inv.id === a.invoiceId);
      if (!cur || cur.status === "cancelled") return null;
      return { invoice: cur, newAmountPaid: Math.max(0, parseFloat(siFmt2(siN2(cur.amountPaid) - siN2(a.amount)))) };
    }).filter(Boolean);
    await applyInvoicePayments(changes, nowIso);
    const result = await offlinePatch("salesReceipts", receipt.id, { status:"cancelled", cancelledAt:nowIso, cancelledBy:user?.uid || "", updatedAt:nowIso, updatedBy:user?.uid || "", ...patch }, receipt);
    const updated = { ...receipt, ...result.data, id: receipt.id };
    setReceipts(prev => prev.map(r => r.id === receipt.id ? updated : r));
    if (navigator.onLine) window.S4Offline?.syncNow?.().catch(err => console.warn("[S4 Sync] sales receipt cancel sync failed", err));
    return updated;
  };

  const siCancelReceipt = async (receipt) => {
    if (receipt.status === "cancelled") return null;
    if (!window.confirm(lang==="bn" ? "এই রিসিট বাতিল করবেন? বিলগুলোর বাকি আবার ফিরে আসবে।" : "Cancel this receipt? The bills'balances will be restored.")) return null;
    try {
      const updated = await siReverseReceipt(receipt, {});
      toast(lang==="bn" ? "রিসিট বাতিল হয়েছে" : "Receipt cancelled", "err");
      logAudit({ shopId, user, profile, action:"cancel", collection:"salesReceipts", docId:receipt.id, docNo:receipt.receiptNo, amount:receipt.totalAmount, note:receipt.customerName });
      return updated;
    } catch (e) { toast(e.message, "err"); return null; }
  };

  // Only cancelled receipts can be removed: cancelling already gave the money back to the bills.
  const siDeleteReceipt = async (receipt) => {
    if (!isOwner || receipt?.status !== "cancelled") return false;
    if (!window.confirm(lang==="bn" ? `রিসিট ${receipt.receiptNo||""} একেবারে মুছে ফেলবেন?` : `Delete receipt ${receipt.receiptNo||""} permanently?`)) return false;
    try {
      await offlineRemove("salesReceipts", receipt.id);
      setReceipts(prev => prev.filter(r => r.id !== receipt.id));
      toast(lang==="bn" ? "রিসিট মুছে ফেলা হয়েছে" : "Receipt deleted", "err");
      logAudit({ shopId, user, profile, action:"delete", collection:"salesReceipts", docId:receipt.id, docNo:receipt.receiptNo, amount:receipt.totalAmount, note:receipt.customerName });
      if (navigator.onLine) window.S4Offline?.syncNow?.().catch(err => console.warn("[S4 Sync] sales receipt delete sync failed", err));
      return true;
    } catch (e) { toast(e.message, "err"); return false; }
  };

  const siSetReceiptCheque = async (receipt, chequeStatus, extra = {}) => {
    try {
      if (chequeStatus === "bounced") {
        if (!window.confirm(lang==="bn" ? "চেক বাউন্স? রিসিট বাতিল হবে আর বিলের বাকি ফিরে আসবে।" : "Cheque bounced? The receipt is cancelled and the bills'balances restored.")) return null;
        const updated = await siReverseReceipt(receipt, { chequeStatus:"bounced", cancelReason:"cheque_bounced" });
        toast(lang==="bn" ? "চেক বাউন্স" : "Cheque bounced", "err");
        return updated;
      }
      const nowIso = new Date().toISOString();
      const result = await offlinePatch("salesReceipts", receipt.id, { chequeStatus, ...(chequeStatus==="cleared" ? { clearedAt:extra.clearedAt || nowIso, clearedBy:user?.uid || "" } : {}), updatedAt:nowIso, updatedBy:user?.uid || "" }, receipt);
      const updated = { ...receipt, ...result.data, id: receipt.id };
      setReceipts(prev => prev.map(r => r.id === receipt.id ? updated : r));
      if (navigator.onLine) window.S4Offline?.syncNow?.().catch(err => console.warn("[S4 Sync] sales receipt cheque sync failed", err));
      toast(lang==="bn" ? "চেক ক্লিয়ার" : "Cheque cleared");
      return updated;
    } catch (e) { toast(e.message, "err"); return null; }
  };

  const receiptWindow = receiptWin && kind==="sales" ? (() => {
    const openAll = invoices.filter(inv => ["confirmed","partial"].includes(inv.status) && siN2(inv.balanceDue)>0.01);
    const salesmen = (team||[]).filter(m=>m && m.status!=="disabled" && m.active!==false)
      .map(m=>({ id:m.uid||m.id, name:m.personName||m.name||m.email||"" })).filter(m=>m.id&&m.name);
    return (
      <AgainstInvoiceVoucherWindow
        lang={lang} mode="receipt"cur={t.cur||"AED"}
        voucherNo={rcptFormatNo(rcptMaxLocalSerial() + 1)}
        parties={voucherParties(customers, openAll, "customerId", "customerName", c=>c.customerName, c=>c.mobileNumber)}
        salesmen={salesmen}
        banks={bankChoicesForShop(UAE_BANKS.map((b) => b.name), shop)}
        paymentModes={shopOptionsOf(shop).paymentModes} allowManualNo={shopOptionsOf(shop).manualVoucherNo}
        defaultBankAccount={shopBankAccountName(shop)}
        getOpenInvoices={(p)=>getCustomerOpenInvoices(p.id, p.name)}
        vouchers={receipts.map(r=>toVoucherView(r,"receipt"))}
        prefill={receiptWin.partyId||receiptWin.partyName ? receiptWin : null}
        initialViewId={receiptWin.viewId||null}
        saving={rcptSaving}
        onSave={async (d)=>{ const c = await siSaveReceipt(d); return c ? toVoucherView(c,"receipt") : null; }}
        onCancelVoucher={canCancelInv ? async (v)=>{ const u = await siCancelReceipt(v.raw); return u ? toVoucherView(u,"receipt") : null; } : undefined}
        onDeleteVoucher={canCancelInv ? (v)=>siDeleteReceipt(v.raw) : undefined}
        onSetChequeStatus={async (v,st)=>{
          if (st==="bounced" && !canCancelInv) { toast(lang==="bn"?"চেক বাউন্স করার অনুমতি নেই":"You don't have permission to bounce cheques","err"); return null; }
          const u = await siSetReceiptCheque(v.raw, st); return u ? toVoucherView(u,"receipt") : null;
        }}
        onPrint={canPrintInv ? (v,opts)=>printPaymentVoucher(v.raw, shop, lang, opts) : undefined}
        onWhatsApp={canPrintInv ? (v)=>voucherShareDoc({ kind:"receipt", raw:v.raw, html:generatePaymentVoucherHTML(v.raw, shop, lang), partyRecord:customers.find(c=>c.id===v.raw.customerId), bn:lang==="bn", shop:shop?.companyName||"", cur:t.cur||"AED" }) : null}
        countryCode={countryCodeOf(shop)}
        partyAutoWhatsAppOnSave={(p) => !!(p?.id && customers.find((c) => c.id === p.id)?.autoWhatsAppReceipt)}
        toast={toast}
        onClose={()=>{
          setReceiptWin(null);
          if (siNavReturn === "ledger") {
            setLedgerWin(true);
            setSiNavReturn(null);
          }
        }}
      />
    );
  })() : null;

  // bill amount and balance next to each bill on the cash receipt print
  const cashAllocDetail = (v) => (v.raw.allocations||[]).map(a=>{
    const inv = invoices.find(i=>i.id===a.invoiceId);
    return { invoiceId:a.invoiceId, invoiceAmount:inv?.grandTotal||0, balanceAfter:inv?.balanceDue||0 };
  });
  const cashReceiptWindow = cashReceiptWin && kind==="sales" ? (() => {
    const openAllCash = invoices.filter(inv => ["confirmed","partial"].includes(inv.status) && siN2(inv.balanceDue)>0.01 && inv.paymentMethod==="cash" && inv.cashPartial);
    return (
      <AgainstInvoiceVoucherWindow
        lang={lang} mode="receipt"cur={t.cur||"AED"} title={lang==="bn"?"ক্যাশ রিসিট ভাউচার":"CASH RECEIPT VOUCHER"}
        voucherNo={rcptFormatNo(rcptMaxLocalSerial() + 1)}
        parties={voucherParties(customers, openAllCash, "customerId", "customerName", c=>c.customerName, c=>c.mobileNumber)}
        banks={bankChoicesForShop(UAE_BANKS.map((b) => b.name), shop)}
        paymentModes={shopOptionsOf(shop).paymentModes} allowManualNo={shopOptionsOf(shop).manualVoucherNo}
        defaultBankAccount={shopBankAccountName(shop)}
        getOpenInvoices={(p)=>getCustomerCashOpenInvoices(p.id, p.name)}
        vouchers={receipts.map(r=>toVoucherView(r,"receipt"))}
        prefill={cashReceiptWin.partyId||cashReceiptWin.partyName ? cashReceiptWin : null}
        initialViewId={cashReceiptWin.viewId||null}
        saving={cashRcptSaving}
        onSave={async (d)=>{ setCashRcptSaving(true); try { const c = await siSaveReceipt({ ...d, method:"cash" }); return c ? toVoucherView(c,"receipt") : null; } finally { setCashRcptSaving(false); } }}
        onCancelVoucher={canCancelInv ? async (v)=>{ const u = await siCancelReceipt(v.raw); return u ? toVoucherView(u,"receipt") : null; } : undefined}
        onDeleteVoucher={canCancelInv ? (v)=>siDeleteReceipt(v.raw) : undefined}
        onPrint={canPrintInv ? (v,opts)=>{
          printPaymentVoucher(v.raw, shop, lang, { ...opts, allocDetail:cashAllocDetail(v), title:lang==="bn"?"ক্যাশ রিসিট ভাউচার":"CASH RECEIPT VOUCHER" });
        } : undefined}
        onWhatsApp={canPrintInv ? (v)=>voucherShareDoc({ kind:"receipt", raw:v.raw, html:generatePaymentVoucherHTML(v.raw, shop, lang, { allocDetail:cashAllocDetail(v), title:lang==="bn"?"ক্যাশ রিসিট ভাউচার":"CASH RECEIPT VOUCHER" }), partyRecord:customers.find(c=>c.id===v.raw.customerId), bn:lang==="bn", shop:shop?.companyName||"", cur:t.cur||"AED" }) : null}
        countryCode={countryCodeOf(shop)}
        partyAutoWhatsAppOnSave={(p) => !!(p?.id && customers.find((c) => c.id === p.id)?.autoWhatsAppReceipt)}
        toast={toast}
        onClose={()=>setCashReceiptWin(null)}
      />
    );
  })() : null;

  const ledgerWindow = ledgerWin && kind==="sales" ? (
    <PartyLedgerWindow lang={lang} mode="customer" cur={t.cur||"AED"} shopName={shop?.companyName||""} toast={toast}
      partyCodes={Object.fromEntries((customers||[]).filter(c=>c.customerCode).map(c=>[c.id, c.customerCode]))}
      partyTrns={Object.fromEntries((customers||[]).filter(c=>c.trnNumber).map(c=>[c.id, c.trnNumber]))}
      invoices={invoices.map(inv=>({ id:inv.id, no:inv.invoiceNo, date:String(inv.invoiceDate||"").slice(0,10), partyId:inv.customerId||null, partyName:inv.customerName||"", partyMobile:inv.customerMobile||"", total:inv.grandTotal, paid:inv.amountPaid, status:inv.status, ref:inv.deliveryNoteNo||"", method:inv.paymentMethod, raw:inv }))}
      vouchers={(isOwner ? receipts : (()=>{
        const visible = new Set(invoices.map(inv=>inv.id));
        const retById = new Map((billReturns||[]).map((x)=>[x.id, x]));
        return receipts.map(r=>{
          // Refund vouchers have empty allocs — keep if linked return's bill is staff-visible.
          if (r.isRefund) {
            const linked = retById.get(r.returnId);
            return linked && visible.has(linked.invoiceId) ? r : null;
          }
          const allocations = (r.allocations||[]).filter(a=>visible.has(a.invoiceId));
          return allocations.length ? { ...r, allocations, totalAmount:allocations.reduce((s,a)=>s+siN2(a.amount),0) } : null;
        }).filter(Boolean);
      })()).map(r=>({ id:r.id, no:r.receiptNo, date:String(r.receiptDate||"").slice(0,10), partyId:r.customerId||null, partyName:r.customerName||"", partyMobile:r.customerMobile||"", method:r.method, paymentModeName:r.paymentModeName||"", amount:r.totalAmount, ...(r.isRefund ? refundVoucherStatementFields(r) : {}), status:r.status, allocations:r.isRefund ? [] : (r.allocations||[]), raw:r }))
        .concat(returnsAsLedgerVouchers(isOwner ? billReturns : billReturns.filter(r=>invoices.some(inv=>inv.id===r.invoiceId)), "sales"))}
      resumePartyKey={siLedgerPartyKey}
      onPartyKeyChange={(key)=>setSiLedgerPartyKey?.(key)}
      onOpenInvoice={(inv)=>{
        setSiNavReturn("ledger");
        setSiLedgerPartyKey?.(partyLedgerKeyFromInvoice(inv, "customer"));
        setLedgerWin(false);
        setSelInv(inv);
        setSiView("detail");
      }}
      onOpenVoucher={(r)=>{
        if (r?.raw?.__return) return;
        setSiNavReturn("ledger");
        setSiLedgerPartyKey?.(partyLedgerKey({ partyId: r.customerId || r.partyId || null, partyName: r.customerName || r.partyName || "" }));
        setLedgerWin(false);
        setReceiptWin({ viewId:r.id });
      }}
      onNewVoucher={(p)=>{
        setSiNavReturn("ledger");
        setSiLedgerPartyKey?.(partyLedgerKey({ partyId: p.id || null, partyName: p.name || "" }));
        setLedgerWin(false);
        setReceiptWin({ partyId:p.id||null, partyName:p.name });
      }}
      onClose={()=>{ setLedgerWin(false); setSiNavReturn(null); setSiLedgerPartyKey?.(null); }} />
  ) : null;

  const siCancel = async (inv) => {
    if (isOpeningBill(inv)) { toast(lang==="bn" ? "এটা Opening Balance বিল — কাস্টমার মাস্টার থেকে শুরুর ব্যালেন্স বদলান।" : "This is an Opening Balance bill — change the opening balance in Customer Master.", "err"); return; }
    const activeReceipts = receipts.filter(r => r.status !== "cancelled" && (r.allocations||[]).some(a => a.invoiceId === inv.id));
    if (activeReceipts.length) {
      const nos = activeReceipts.map(r => r.receiptNo).join(", ");
      toast(lang==="bn" ? `আগে রিসিট বাতিল করুন: ${nos}` : `Cancel the receipt(s) first: ${nos}`, "err");
      return false;
    }
    const activeReturns = billReturns.filter(r => r.status !== "cancelled" && r.invoiceId === inv.id);
    if (activeReturns.length) {
      const nos = activeReturns.map(r => r.returnNo).join(", ");
      toast(lang==="bn" ? `আগে সেলস রিটার্ন বাতিল করুন: ${nos}` : `Cancel the sales return(s) first: ${nos}`, "err");
      return false;
    }
    // A bill whose e-invoice went to the ASP: the e-invoice cannot be cancelled, only corrected by a credit note.
    const eSent = SENT_STATUSES.includes(inv.eInvoice?.status);
    if (eSent && !window.confirm(lang==="bn"
      ? `${inv.invoiceNo || ""}-এর ই-ইনভয়েস ASP-তে চলে গেছে${inv.eInvoice.aspRef ? ` (ref ${inv.eInvoice.aspRef})` : ""}।\n\nই-ইনভয়েস বাতিল করা যায় না - ঠিক করতে সেলস রিটার্ন / ভ্যালু নোট (ক্রেডিট নোট) বানিয়ে পাঠাতে হয়। এখানে বাতিল করলে শুধু S4-এর বই থেকে বিলটা বাদ যাবে, পাঠানো ই-ইনভয়েস থেকে যাবে।\n\nতবু বাতিল করবেন?`
      : `The e-invoice of ${inv.invoiceNo || ""} already went to the ASP${inv.eInvoice.aspRef ? ` (ref ${inv.eInvoice.aspRef})` : ""}.\n\nAn e-invoice cannot be cancelled - it is corrected with a sales return / value note (credit note) sent to the ASP. Cancelling here only takes the bill out of S4's books; the e-invoice that went out stays.\n\nCancel it anyway?`)) return false;
    if (!window.confirm(lang==="bn"
      ? `${inv.invoiceNo || ""} বাতিল করবেন?\n\nYes = বাতিল হবে\nNo = হবে না`
      : `Cancel invoice ${inv.invoiceNo || ""}?\n\nYes = cancel it\nNo = keep it`)) return false;
    try {
      const nowIso = new Date().toISOString();
      const result = await offlineUpdate(COL, inv.id, {
        ...inv,
        status:"cancelled",
        cancelledAt:nowIso,
        cancelledBy:user?.uid || "",
        cancelledByName:profile?.personName || profile?.name || user?.displayName || "",
        updatedAt:nowIso,
        updatedBy:user?.uid || "",
      });

      const updated = { ...result.data, id: inv.id };
      setInvoices(prev => prev.map(x => x.id === inv.id ? updated : x));
      setSelInv(updated);

      if (inv.deliveryNoteId) {
        // The goods are still out with the delivery note; it just becomes open for invoicing again.
        try {
          const res = await offlineList("deliveryNotes");
          const records = Array.isArray(res) ? res : (res.records || []);
          const rec = records.find(r => (r.data?.id || r.document_id || r.id) === inv.deliveryNoteId);
          const dn = rec ? { ...(rec.data || rec), id: inv.deliveryNoteId } : null;
          if (dn && dn.status==="invoiced") {
            await offlineUpdate("deliveryNotes", dn.id, { ...dn, status:"confirmed", convertedInvoiceId:"", convertedInvoiceNo:"", updatedAt:nowIso, updatedBy:user?.uid || "" });
          }
        } catch (err) {
          console.warn("[S4 SI] reopen delivery note failed", err);
        }
      }

      if (inv.quotationId) {
        try {
          const res = await offlineList("quotations");
          const records = Array.isArray(res) ? res : (res.records || []);
          const rec = records.find(r => (r.data?.id || r.document_id || r.id) === inv.quotationId);
          const qt = rec ? { ...(rec.data || rec), id: inv.quotationId } : null;
          if (qt && qt.status==="converted") {
            await offlineUpdate("quotations", qt.id, { ...qt, status:"open", convertedInvoiceId:"", convertedInvoiceNo:"", updatedAt:nowIso, updatedBy:user?.uid || "" });
          }
        } catch (err) {
          console.warn("[S4 SI] reopen quotation failed", err);
        }
      }

      if (inv.salesOrderId) {
        try {
          const latest = await offlineGetById("salesOrders", inv.salesOrderId).catch(() => null);
          const so = latest?.data ? { ...latest.data, id: inv.salesOrderId } : null;
          if (so && ["delivered","invoiced"].includes(so.status) && so.convertedInvoiceId===inv.id) {
            await offlineUpdate("salesOrders", so.id, { ...so, status:"open", convertedInvoiceId:"", convertedInvoiceNo:"", updatedAt:nowIso, updatedBy:user?.uid || "" });
          }
        } catch (err) {
          console.warn("[S4 SI] reopen sales order failed", err);
        }
      }

      if (inv.jobOrderId) {
        try {
          const latest = await offlineGetById("jobOrders", inv.jobOrderId).catch(() => null);
          const job = latest?.data ? { ...latest.data, id: inv.jobOrderId } : null;
          if (job && job.status==="invoiced" && job.convertedInvoiceId===inv.id) {
            await offlineUpdate("jobOrders", job.id, { ...job, status:job.prevStatus||"completed", convertedInvoiceId:"", convertedInvoiceNo:"", updatedAt:nowIso, updatedBy:user?.uid || "" });
          }
        } catch (err) {
          console.warn("[S4 SI] reopen job order failed", err);
        }
      }

      if (!isQuote && !inv.deliveryNoteId) await applyInvoiceStockEffect({
        oldInvoice: inv,
        newInvoice: updated,
        invoiceId: inv.id,
        applyType: "sale",
        reverseType: "return",
        referenceType: isDN ? "delivery_note" : "sales_invoice",
        unitCostKey: "unitPrice",
        shopId,
        actor: { uid: user?.uid, personName: profile?.personName },
      });

      toast(t.si_cancelledMsg,"err");
      logAudit({ shopId, user, profile, action:"cancel", collection:COL, docId:inv.id, docNo:inv.invoiceNo, amount:inv.grandTotal, note:inv.customerName });

      if (navigator.onLine) {
        window.S4Offline?.syncNow?.().catch(err => console.warn("[S4 Sync] sales invoice cancel sync failed", err));
      }
      return true;
    } catch(e){ toast(e.message,"err"); return false; }
  };

  const siDelete = async (inv) => {
    if (isOpeningBill(inv)) { toast(lang==="bn" ? "এটা Opening Balance বিল — কাস্টমার মাস্টার থেকে শুরুর ব্যালেন্স বদলান।" : "This is an Opening Balance bill — change the opening balance in Customer Master.", "err"); return; }
    // the record of an e-invoice that went to the ASP has to be kept (retention): the bill cannot be deleted
    if (SENT_STATUSES.includes(inv.eInvoice?.status)) {
      toast(lang==="bn" ? `${inv.invoiceNo || ""}-এর ই-ইনভয়েস ASP-তে গেছে - এই বিল মোছা যাবে না (রেকর্ড রাখতে হয়)` : `The e-invoice of ${inv.invoiceNo || ""} went to the ASP - this bill cannot be deleted (the record must be kept)`, "err");
      return;
    }
    if (!window.confirm(lang==="bn"
      ? `${inv.invoiceNo || ""} একেবারে মুছে ফেলবেন?\n\nYes = মুছে যাবে\nNo = হবে না`
      : `Delete invoice ${inv.invoiceNo || ""} permanently?\n\nYes = delete it\nNo = keep it`)) return;
    try {
      await offlineRemove(COL, inv.id);

      setInvoices(prev => prev.filter(x => x.id !== inv.id));
      setSiView("list");
      setSelInv(null);
      toast(t.si_deleted,"err");
      logAudit({ shopId, user, profile, action:"delete", collection:COL, docId:inv.id, docNo:inv.invoiceNo, amount:inv.grandTotal, note:inv.customerName });

      if (navigator.onLine) {
        window.S4Offline?.syncNow?.().catch(err => console.warn("[S4 Sync] sales invoice delete sync failed", err));
      }
    } catch(e){ toast(e.message,"err"); }
  };
  return { cashReceiptWindow, ledgerWindow, receiptWindow, siCancel, siDelete };
}
