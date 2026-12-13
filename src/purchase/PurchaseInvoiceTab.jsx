import { PI_VOUCHER_METHODS, piFmt2, piN2, AutoTA, nsmatch, piR2, DEFAULT_PERMISSIONS, PI_PREFIX, reserveShopSerial, deviceSerialTag, STOCK_AFFECTING_INVOICE_STATUSES, billLeaveGuard, applyInvoiceStockEffect, unlinkedStockOk, voucherParties, toVoucherView } from "../shared/appShared.jsx";
import { useState, useRef, useEffect, useMemo } from "react";
import { UAE_BANKS, amountToWordsAED } from "../cheque/chequeConfig.js";
import { localIsoDate } from "../utils/localIsoDate.js";
import { useFirebaseAuthReady } from "../auth/useFirebaseAuthReady.js";
import { offlineList, offlineCacheCloudRecords, offlinePatch, offlineCreate, offlineRemove, offlineGetById } from "../offline/offlineRepository";
import { query, collection, where, orderBy, onSnapshot, runTransaction, doc } from "../backend/firestore";
import { db } from "../firebase-config";
import { purchaseOptionsOf, batchReasons, rateOf, nextBatchNo, isForeign, lineToBase } from "./purchaseOptions.js";
import { saveShopRecord } from "../offline/shopService";
import { useWindowState, useEscapeKey, MinimizedChip, WindowButtons } from "../components/WindowChrome.jsx";
import { usePmMobile, SI_STATUS_COLOR, SI_CSS, PM_TH } from "../sales-invoice/siSkin.js";
import { subscribeShopCollection } from "../offline/realtimeSync";
import { isBranchTransferBill } from "../branch-transfer/branchTransferDomain.js";
import { chequeAmountOfVoucher, chequeVoucherHtml, chequeHandoverHtml } from "../vouchers/chequeDocs.js";
import { printWithSettings } from "../print/printSettings.js";
import { loadHandoverDocs, saveHandoverDocs, handoverSummary } from "../vouchers/chequeHandoverStore.js";
import { logAudit } from "../utils/auditLog.js";
import { isOpeningBill } from "../utils/openingBill.js";
import { invoiceStatusLabel } from "../invoices/invoiceSettleKind.js";
import { advanceUseAmount } from "../components/PartyAdvanceApply.jsx";
import { partyReturnCredit } from "../returns/returnsDomain.js";
import { inDateRange, listSummary, matchesStatus, statusCounts } from "../utils/docStatusFilter.js";
import { pendingRows } from "../utils/pendingBills.js";
import { loadInvoiceRows, computeStockMap } from "../inventory/stockFromInvoices";
import { rescaleForUnit, unitFactorFor } from "../inventory/unitConversion";
import { cancelStaleClear, scheduleStaleClear, STALE_DRAFT_MS } from "../utils/staleDraftClear.js";
import { persistOfflineDb } from "../offline/sqliteDb.js";
import { pricingPatchFromLanding } from "../product-master/pricingFromLanding.js";
import { groupInvoicesByParty } from "../invoices/PartyFolderList.jsx";
import { PM_CSS } from "../product-master/pmStyles";
import PartyLedgerWindow from "../vouchers/PartyLedgerWindow.jsx";
import { returnsAsLedgerVouchers } from "../returns/ReturnsTab.jsx";
import AgainstInvoiceVoucherWindow from "../vouchers/AgainstInvoiceVoucherWindow.jsx";
import { printPaymentVoucher, siUnitOptionsFor } from "../sales-invoice/salesInvoiceShared.js";
import VendorChequeWizard from "../vouchers/VendorChequeWizard.jsx";
import ChequeHandoverModal from "../vouchers/ChequeHandoverModal.jsx";
import PurchaseInvoiceDesktopForm from "./PurchaseInvoiceDesktopForm.jsx";
import { CURRENCIES } from "../reports/taxDomain.js";
import { ProductTypeaheadInput } from "../components/ProductTypeaheadInput.jsx";
import StockBadge from "../inventory/StockBadge.jsx";
import ProductInvoiceEntryInfo from "../sales-invoice/ProductInvoiceEntryInfo.jsx";
import { piCalcLine, PI_CHEQUE_STATUSES, piToday, VOUCHER_CARD_TYPES, piEmptyForm, piEmptyCurrent, PMT_PREFIX, piEmptyLine, piCalcTotals, PI_STATUSES, PI_PAY_METHODS, PI_UNITS } from "./purchaseShared.js";
import { PiPaymentsListTab, PiNewPaymentForm, PiVoucherDetailView } from "./PiPayments.jsx";
import { PiItemsTable } from "./PiItemsTable.jsx";
import { renderPiScreens } from "./renderPiScreens.jsx";
import InvoiceScanWindow from "./scan/InvoiceScanWindow.jsx";
import { applyPurchaseScan } from "./scan/applyPurchaseScan.js";
import { createPiInvoiceActions } from "./piInvoiceActions.js";
import { usePiInvoiceForm } from "./usePiInvoiceForm.js";
import { usePiPaymentActions } from "./usePiPaymentActions.js";
import { usePiCheque } from "./usePiCheque.js";
import { createPiNumbering } from "./piNumbering.js";
import { usePiData } from "./usePiData.js";

export function PurchaseInvoiceTab({ t, lang, th, s, shopId, user, profile, vendors, products, shop, toast, isDesktop, syncRefreshKey=0, wideDesktop=false, onOpenProductMaster, productFromMaster=null, vendorFromMaster=null, onOpenChequePrinter, chequeHandoverRequest=null, onChequeHandoverHandled, openNewRequest=0, openNewVendor=null, onOpenNewHandled, voucherRequest=0, onVoucherHandled, onShopUpdated, purchaseSource=null, onPurchaseSourceHandled, openInvoiceId=null, onOpenInvoiceHandled, onProductPatched, onStartReturn, onOpenRelatedTab = null, onVendorCreated = null }) {
  const authSyncReady = useFirebaseAuthReady();
  const isOwner = profile?.role==="owner";
  const perms = { ...DEFAULT_PERMISSIONS, ...(profile?.permissions || {}) };
  const can = (key) => isOwner || perms[key] === true;
  const piBaseCur = String(shop?.currency || "AED").trim().toUpperCase();
  const purchaseOpts = useMemo(() => purchaseOptionsOf(shop), [shop]);
  const savePurchaseOptions = async (next) => {
    const updated = await saveShopRecord(shopId, { purchaseOptions: next }, { ownerUid: user?.uid || shop?.ownerUid, profile, user });
    onShopUpdated?.(updated);
  };

  const canManagePurchase = can("managePurchase");
  const canViewAllPurchase = can("viewAllPurchaseInvoices");
  const canViewSupplierLedger = can("viewSupplierLedger") || can("viewVendors") || can("vendorPayments") || canManagePurchase;
  const canVendorPayments = can("vendorPayments");

  // ── Firestore state ──
  const [invoices,setInvoices]     = useState([]);
  const [piLoading,setPiLoading]   = useState(true);

  // ── View state: "list" | "form" | "detail" ──
  const [piView,setPiView]         = useState("list");
  const [piGroupMode,setPiGroupMode] = useState("folders");
  const [piOpenParty,setPiOpenParty] = useState(null);
  const piWin = useWindowState({ maximized:true });
  const piMobile = usePmMobile();
  const piRootRef = useRef(null);
  const [piFitH,setPiFitH] = useState(null);
  const { billReturns, chqHandover, chqHandoverSaving, chqWizard, editInvoiceId, payments, piCurrent, piEditLineId, piForm, piInvoiceNo, piLedgerHidden, piLines, piNameRef, piNavReturn, piLedgerPartyKey, piQtyRef, piSaveLockRef, piSaving, piSearch, piSnapRef, piStatusF, piSubTab, pmtEditSnapshot, pmtLoading, pmtPrefillInvoiceId, pmtPrefillVendorId, pmtSaving, pmtView, selInvoice, selVoucher, setBillReturns, setChqHandover, setChqHandoverSaving, setChqWizard, setEditInvoiceId, setPayments, setPiCurrent, setPiEditLineId, setPiForm, setPiInvoiceNo, setPiLedgerHidden, setPiLines, setPiNavReturn, setPiLedgerPartyKey, setPiSaving, setPiSearch, setPiStatusF, setPiSubTab, setPmtEditSnapshot, setPmtLoading, setPmtPrefillInvoiceId, setPmtPrefillVendorId, setPmtSaving, setPmtView, setSelInvoice, setSelVoucher, setVendorDropOpen, setVendorSearchQ, vendorDropOpen, vendorSearchQ, vendorSearchRef } = usePiData({ authSyncReady, canManagePurchase, canVendorPayments, canViewSupplierLedger, piMobile, piRootRef, piView, piWin, setInvoices, setPiFitH, setPiLoading, shopId, syncRefreshKey });

  const { bumpShopPiSerial, genPaymentNo, piFormatPaymentNo, piMaxLocalPaymentSerial, piPreviewNextInvoiceNo, reservePiInvoiceNo } = createPiNumbering({ editInvoiceId, invoices, isOwner, payments, piInvoiceNo, setPiInvoiceNo, shop, shopId });

  // ── Payment Vouchers listener + offline SQLite cache fallback ──
  const pmtListKeyRef = useRef("");
  useEffect(()=>{
    if (!shopId) return;
    if (pmtListKeyRef.current !== shopId) {
      pmtListKeyRef.current = shopId;
      setPmtLoading(true);
    }
    let unsub1=()=>{};
    let unsub2=null;

    const normalizePiPayment = (d) => ({
      ...d.data(),
      id:d.id,
      createdAt:d.data().createdAt?.toDate?.() || d.data().createdAt || new Date().toISOString(),
    });

    const sortPiPayments = (rows=[]) => [...rows].sort((a,b)=>
      new Date(b.createdAt||b.paymentDate||0) - new Date(a.createdAt||a.paymentDate||0)
    );

    const loadOfflinePiPayments = async () => {
      const res = await offlineList("purchasePayments");
      const rawRows = Array.isArray(res) ? res : (res.records || []).map(r => r.data || r);
      const rows = rawRows.filter(p => p.shopId === shopId);
      setPayments(sortPiPayments(rows));
      return rows.length;
    };

    loadOfflinePiPayments()
      .then(() => { setPmtLoading(false); })
      .catch(err => { console.warn("[S4 Offline] purchasePayments offline load failed", err); setPmtLoading(false); });

    const applyCloudPayments = async (rows) => {
      let merged = rows;
      try {
        const res = await offlineList("purchasePayments");
        const records = Array.isArray(res) ? res : (res.records || []);
        const stampOf = (p) => {
          const t = Date.parse(p?._offline_updated_at || p?.updatedAt || p?.createdAt || "");
          return Number.isFinite(t) ? t : 0;
        };
        const map = new Map(rows.map(p => [String(p.id), p]));
        records
          .map(r => ({ row: r, p: { ...(r.data || r), id: (r.data?.id || r.document_id || r.id) } }))
          .filter(({ p }) => p.shopId === shopId)
          .forEach(({ row, p }) => {
            const id = String(p.id);
            const cloud = map.get(id);
            if (!cloud || Number(row?.dirty || 0) === 1 || stampOf(p) >= stampOf(cloud)) {
              map.set(id, p);
            }
          });
        merged = sortPiPayments([...map.values()]);
      } catch {}
      setPayments(merged);
      offlineCacheCloudRecords("purchasePayments", rows).catch(err => console.warn("[S4 Offline] purchasePayments cache failed", err));
      setPmtLoading(false);
    };

    if (authSyncReady) {
      const q=query(collection(db,"purchasePayments"),where("shopId","==",shopId),orderBy("createdAt","desc"));
      unsub1=onSnapshot(q,snap=>{
        applyCloudPayments(snap.docs.map(normalizePiPayment));
      },()=>{
        const q2=query(collection(db,"purchasePayments"),where("shopId","==",shopId));
        unsub2=onSnapshot(q2,snap=>{
          applyCloudPayments(sortPiPayments(snap.docs.map(normalizePiPayment)));
        },err2=>{
          console.error(err2);
          loadOfflinePiPayments().finally(()=>setPmtLoading(false));
        });
      });
    }
    return ()=>{ unsub1(); unsub2&&unsub2(); };
  },[shopId, authSyncReady]);

  const { getVendorOpenInvoices, openChequeHandover, openVoucherInChequePrinter, piMoneyInvoices, piSaveChequeHandover, printChequeHandover, printChequePaymentVoucher, withSupRefs } = usePiCheque({ chequeHandoverRequest, invoices, lang, onChequeHandoverHandled, onOpenChequePrinter, payments, setChqHandover, setChqHandoverSaving, setPayments, setPiSubTab, setPiView, setSelVoucher, shop, t, toast, user });

  const { getRelatedPayments, piCancelPaymentVoucher, piDeletePaymentVoucher, piSavePaymentVoucher, piSetVoucherChequeStatus } = usePiPaymentActions({ shop, canVendorPayments, genPaymentNo, invoices, isOwner, lang, onVoucherHandled, payments, piView, profile, setInvoices, setPayments, setPiSubTab, setPmtPrefillVendorId, setPmtSaving, setPmtView, setSelInvoice, setSelVoucher, shopId, t, toast, user, voucherRequest });

  const { filteredVendorOpts, piAddCurrentItem, piCanEditInv, piChangeCurrentUnit, piClearVendor, piDelLine, piDiscardSuspended, piEditLine, piLeaveDetail, piLeaveFormToList, piLeaveMinOk, piLeaveUnsavedOk, piOpenEdit, piOpenFromDesktop, piOpenNew, piPickVendor, piSelectProduct, piSource, piSuspendedResume, piUpd, piVendorRecord, pickVendors, setPiSource } = usePiInvoiceForm({ canManagePurchase, canViewAllPurchase, canEditDraftPurchase: can("editDraftPurchase"), canEditConfirmedPurchase: can("editConfirmedPurchase"), editInvoiceId, invoices, isOwner, lang, onPurchaseSourceHandled, piBaseCur, piCurrent, piEditLineId, piForm, piInvoiceNo, piLines, piMobile, piNameRef, piNavReturn, piOpenParty, piPreviewNextInvoiceNo, piQtyRef, piSnapRef, piSubTab, piView, piWin, pmtView, productFromMaster, products, purchaseOpts, purchaseSource, setEditInvoiceId, setPiCurrent, setPiEditLineId, setPiForm, setPiInvoiceNo, setPiLedgerHidden, setPiLines, setPiNavReturn, setPiOpenParty, setPiSearch, setPiSubTab, setPiView, setPmtPrefillVendorId, setPmtView, setSelInvoice, setSelVoucher, setVendorDropOpen, setVendorSearchQ, shopId, toast, user, vendorSearchQ, vendors });

  useEffect(()=>{
    if (!openNewRequest) return;
    onOpenNewHandled?.();
    if (!(isOwner||canManagePurchase) || piView==="form") return;
    setPiSubTab("invoices");
    // Vendor-targeted open (F3/master): keep any Hold parked, open blank for that vendor.
    if (openNewVendor) {
      piOpenNew({ forceBlank: true, keepHeld: true });
      piPickVendor(openNewVendor);
      return;
    }
    piOpenNew();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openNewRequest]);

  // The duplicate-bill popup shows once per bill header; a new or other bill in the form may warn again.
  const piDupWarnRef = useRef("");
  useEffect(() => { piDupWarnRef.current = ""; }, [piView, editInvoiceId]);
  const { piCancelInv, piConfirm, piDelete, piEarlyDuplicateCheck, piGoToMakePayment, piSaveDraft, refreshAverageCosts } = createPiInvoiceActions({ vendors, onVendorCreated, billReturns, bumpShopPiSerial, can, canManagePurchase, canVendorPayments, editInvoiceId, invoices, isOwner, lang, onOpenProductMaster, onProductPatched, payments, piBaseCur, piCurrent, piDiscardSuspended, piForm, piInvoiceNo, piLines, piDupWarnRef, piMoneyInvoices, piOpenNew, piSaveLockRef, piSource, piVendorRecord, products, profile, reservePiInvoiceNo, setInvoices, setPiSaving, setPiSource, setPiSubTab, setPiView, setPmtPrefillInvoiceId, setPmtPrefillVendorId, setPmtView, setSelInvoice, setSelVoucher, shop, shopId, t, toast, user });
  // A vendor created in Vendor Master (Ctrl+O) while this bill is open goes into the bill; an older pick is never replayed.
  const vendorPickHandled = useRef(vendorFromMaster?.at || 0);
  useEffect(() => {
    const pick = vendorFromMaster;
    if (!pick?.party || pick.at === vendorPickHandled.current || piView !== "form") return;
    vendorPickHandled.current = pick.at;
    piPickVendor(pick.party);
    piEarlyDuplicateCheck({ vendorId: pick.party.id, vendorName: pick.party.vendorName });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [vendorFromMaster]);
  // One-time catch-up per shop and device: Avg. Cost of products saved before it followed the purchases.
  useEffect(() => {
    if (!shopId || piLoading || !invoices.length || !products.length) return;
    const key = `s4-avg-cost-v1:${shopId}`;
    try { if (localStorage.getItem(key)) return; } catch { return; }
    const ids = [...new Set(invoices.flatMap((inv) => (inv.items || []).map((it) => it.productId)))];
    refreshAverageCosts(ids, invoices, { deferPersist: true })
      .then(async (done) => { if (!done) return; await persistOfflineDb(); try { localStorage.setItem(key, new Date().toISOString()); } catch {} })
      .catch((err) => console.warn("[S4 PI] average cost catch-up failed", err));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shopId, piLoading, invoices.length, products.length]);

  // ── Filter ── (memoized: invoices can be thousands of rows, and this component
  // re-renders on every keystroke anywhere in the form, not just the search box)
  const piVisibleInvoices = useMemo(
    () => invoices.filter((inv) => isOwner || canViewAllPurchase || inv.createdBy === user?.uid),
    [invoices, isOwner, canViewAllPurchase, user?.uid]
  );
  const [piFrom,setPiFrom] = useState("");
  const [piTo,setPiTo] = useState("");
  const piFiltered = useMemo(() => piVisibleInvoices.filter(inv=>{
    const q=piSearch.trim();
    const matchSt=matchesStatus(inv, piStatusF)&&inDateRange(inv, "invoiceDate", piFrom, piTo);
    if (!q) return matchSt;
    const hay=[inv.invoiceNo,inv.vendorName,inv.supplierInvoiceNo,inv.refNo,inv.createdByName,...(inv.items||[]).map(it=>it.name+" "+it.code+" "+it.brand)].filter(Boolean).join(" ");
    return matchSt&&nsmatch(hay,q);
  }), [piVisibleInvoices, piSearch, piStatusF, piFrom, piTo]);
  // Pills show how many bills each status has; the summary says what the filtered list adds up to (same rules as the KPIs).
  const piStatusCounts = useMemo(() => statusCounts(piVisibleInvoices), [piVisibleInvoices]);
  const piViewSum = useMemo(() => listSummary(piFiltered, { skip: (inv) => isOpeningBill(inv) || isBranchTransferBill(inv) }), [piFiltered]);
  // Pending bills view: bills with money still due to suppliers, by due date.
  const [piPending,setPiPending] = useState(false);
  const piPendingCount = useMemo(() => pendingRows(piVisibleInvoices, { kind:"purchase", asOf:(()=>{ const d=new Date(); return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}`; })() }).length, [piVisibleInvoices]);
  const piListFilter = { from:piFrom, setFrom:setPiFrom, to:piTo, setTo:setPiTo, counts:piStatusCounts, summary:piViewSum,
    pending:piPending, setPending:setPiPending, pendingCount:piPendingCount, visible:piVisibleInvoices,
    kindSwitch: onOpenRelatedTab ? {
      value: "purchase",
      options: [
        { key: "purchase", bn: "পারচেজ বিল", en: "Purchase bills" },
        { key: "goodsReceipt", bn: "মাল গ্রহণ (GRN)", en: "Goods receipt (GRN)" },
      ],
      onChange: onOpenRelatedTab,
    } : null };
  const piKPIs = useMemo(() => piVisibleInvoices.reduce((a,inv)=>{ a.total++; if (inv.status==="cancelled"||inv.status==="draft"||isBranchTransferBill(inv)) return a; if (!isOpeningBill(inv)) a.amount+=inv.grandTotal||0; a.paid+=inv.amountPaid||0; a.due+=inv.balanceDue||0; return a; },{ total:0,amount:0,paid:0,due:0 }), [piVisibleInvoices]);

  const totals=piCalcTotals(piLines, { adjustment:piForm.adjustment });
  // Live Bal. = max(typed paid, priorAdvance + new advance) — same floor as save.
  const priorAdvanceLive = editInvoiceId ? piN2(invoices.find((inv) => inv.id === editInvoiceId)?.advanceApplied) : 0;
  const liveAdvanceAdd = piForm.paymentMethod !== "cash" && !isForeign(piForm, piBaseCur)
    ? advanceUseAmount(piForm.applyPartyAdvance, piForm.partyAdvanceAmt,
      partyReturnCredit(billReturns, piForm.vendorId, piForm.vendorName),
      Math.max(0, totals.grand - priorAdvanceLive))
    : 0;
  const liveAdvanceTotal = priorAdvanceLive + liveAdvanceAdd;
  const paid = piForm.paymentMethod === "cash" ? totals.grand
    : Math.min(Math.max(piN2(piForm.amountPaid), liveAdvanceTotal), Math.max(totals.grand, 0));
  const balance = Math.max(0, totals.grand - paid);

  // ══════ LIST VIEW ══════
  const bnL = lang==="bn";
  const piAccent = "#c2410c";
  const piBadge = (invOrSt) => {
    const inv = invOrSt && typeof invOrSt === "object" ? invOrSt : { status: invOrSt };
    const st = inv.status;
    const label = invoiceStatusLabel(inv, lang, PI_STATUSES) || (PI_STATUSES[st]?.[lang] || st);
    return <span className="si-badge"style={{ color:SI_STATUS_COLOR[st]||"#475569" }}>{label}</span>;
  };
  const piRowDue = (inv) => ["cancelled","draft"].includes(inv.status) || isBranchTransferBill(inv) ? 0 : Math.max(0, piN2(inv.grandTotal) - piN2(inv.amountPaid));
  const piBtTag = (inv) => isBranchTransferBill(inv) ? <span className="si-badge"style={{ color:"#0e7490", marginLeft:4 }} title={bnL?"Branch Transfer — মোট/বাকিতে ধরা হয় না":"Branch Transfer — not in totals/dues"}> Branch</span> : null;
  const piOpenInvoice = (inv) => { void Promise.resolve(piLeaveMinOk()).then((ok) => { if (ok) { setSelInvoice(inv); setPiView("detail"); } }); };
  useEffect(() => {
    if (!openInvoiceId) return;
    const inv = invoices.find((i) => i.id === openInvoiceId);
    if (inv) {
      onOpenInvoiceHandled?.();
      setPiSubTab("invoices");
      if (wideDesktop) piOpenFromDesktop(inv);
      else piOpenInvoice(inv);
    } else if (invoices.length > 0) {
      onOpenInvoiceHandled?.();
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openInvoiceId, invoices]);
  const [scanOpen, setScanOpen] = useState(false);
  const applyScan = (res) => {
    setScanOpen(false);
    applyPurchaseScan(res, { pickVendor: piPickVendor, setField: piUpd, setLines: setPiLines, toast, lang });
  };
  const piRootStyle = piFitH && !piMobile ? { height:piFitH } : undefined;
  const piMatchBlock = (inv) => {
    const q = piSearch.trim();
    if (!q) return [];
    return (inv.items||[]).filter(it=>nsmatch([it.name,it.code,it.brand].filter(Boolean).join(" "), q)).slice(0,3).map((it,i)=>{
      const qty = piN2(it.qty);
      const { tax, total } = piCalcLine(it);
      const landing = qty>0 ? (total - tax)/qty : piN2(it.unitCost);
      return <div key={i} className="si-match"style={{ color:piAccent }}> {it.name}{it.code?` · ${it.code}`:""} — {it.qty} {it.unit} × {piFmt2(landing)} ({bnL?"ল্যান্ডিং":"landing"})</div>;
    });
  };

  return (
    <>
      {renderPiScreens({ listFilter: piListFilter, onStartReturn, onProductPatched, onScanBill: canManagePurchase ? () => setScanOpen(true) : undefined, balance, billReturns, bnL, can, canManagePurchase, canVendorPayments, canViewSupplierLedger, chqHandover, chqHandoverSaving, chqWizard, editInvoiceId, filteredVendorOpts, getRelatedPayments, getVendorOpenInvoices, invoices, isDesktop, isOwner, lang, onOpenChequePrinter, onOpenProductMaster, openChequeHandover, openVoucherInChequePrinter, paid, payments, piAccent, piAddCurrentItem, piBadge, piBaseCur, piBtTag, piCanEditInv, piCancelInv, piCancelPaymentVoucher, piChangeCurrentUnit, piClearVendor, piConfirm, piCurrent, piDelLine, piDelete, piDeletePaymentVoucher, piDiscardSuspended, piEarlyDuplicateCheck, piEditLine, piEditLineId, piFiltered, piForm, piFormatPaymentNo, piGoToMakePayment, piGroupMode, piInvoiceNo, piKPIs, piLeaveDetail, piLeaveFormToList, piLeaveMinOk, piLeaveUnsavedOk, piLedgerHidden, piLedgerPartyKey, setPiLedgerPartyKey, piLines, piLoading, piMatchBlock, piMaxLocalPaymentSerial, piMobile, piMoneyInvoices, piNameRef, piOpenEdit, piOpenFromDesktop, piOpenInvoice, piOpenNew, piOpenParty, piPickVendor, piQtyRef, piRootRef, piRootStyle, piRowDue, piSaveChequeHandover, piSaveDraft, piSavePaymentVoucher, piSaving, piSearch, piSelectProduct, piSetVoucherChequeStatus, piSource, piStatusF, piSubTab, piSuspendedResume, piUpd, piView, piWin, pickVendors, pmtEditSnapshot, pmtLoading, pmtPrefillInvoiceId, pmtPrefillVendorId, pmtSaving, pmtView, printChequeHandover, printChequePaymentVoucher, products, purchaseOpts, savePurchaseOptions, selInvoice, selVoucher, setChqHandover, setChqWizard, setPiCurrent, setPiEditLineId, setPiForm, setPiGroupMode, setPiLedgerHidden, setPiLines, setPiNavReturn, setPiOpenParty, setPiSearch, setPiStatusF, setPiSubTab, setPiView, setPmtEditSnapshot, setPmtPrefillInvoiceId, setPmtPrefillVendorId, setPmtView, setSelInvoice, setSelVoucher, setVendorDropOpen, setVendorSearchQ, setBillReturns, setInvoices, shop, shopId, t, th, toast, totals, user, vendorDropOpen, vendorSearchQ, vendorSearchRef, vendors, wideDesktop, withSupRefs })}
      {scanOpen && (
        <InvoiceScanWindow lang={lang} products={products} vendors={pickVendors} onApply={applyScan} onClose={() => setScanOpen(false)}
          onOpenProductMaster={onOpenProductMaster} onProductPatched={onProductPatched} />
      )}
    </>
  );
}
