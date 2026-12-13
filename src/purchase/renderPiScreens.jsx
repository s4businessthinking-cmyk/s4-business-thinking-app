import { shopOptionsOf } from "../settings/shopOptions.js";
import AgainstInvoiceVoucherWindow from "../vouchers/AgainstInvoiceVoucherWindow.jsx";
import { DocDateRange, DocListSummary, DocStatusPills } from "../components/DocListFilters.jsx";
import PendingBillsPanel from "../components/PendingBillsPanel.jsx";
import { CURRENCIES } from "../reports/taxDomain.js";
import ChequeHandoverModal from "../vouchers/ChequeHandoverModal.jsx";
import { MinimizedChip, WindowButtons } from "../components/WindowChrome.jsx";
import { PI_CHEQUE_STATUSES, PI_PAY_METHODS, PI_STATUSES, PI_UNITS, piCalcLine, piCalcTotals, piEmptyCurrent, piToday } from "./purchaseShared.js";
import InvoiceBankSelect from "../ledger/InvoiceBankSelect.jsx";
import { isInvoiceBankPayMethod } from "../ledger/invoiceBankPay.js";
import { PI_VOUCHER_METHODS, piFmt2, piN2, toVoucherView, voucherParties } from "../shared/appShared.jsx";
import { PM_CSS } from "../product-master/pmStyles";
import { PM_TH, SI_CSS } from "../sales-invoice/siSkin.js";
import { docWinFrameStyle, docWinTitleChrome } from "../sales-invoice/docDesktopLayout.js";
import PartyLedgerWindow from "../vouchers/PartyLedgerWindow.jsx";
import { partyLedgerKey, partyLedgerKeyFromInvoice } from "../vouchers/partyLedgerMeta.js";
import { PiItemsTable } from "./PiItemsTable.jsx";
import { PiPaymentsListTab } from "./PiPayments.jsx";
import ProductInvoiceEntryInfo from "../sales-invoice/ProductInvoiceEntryInfo.jsx";
import { ProductTypeaheadInput } from "../components/ProductTypeaheadInput.jsx";
import PurchaseInvoiceDesktopForm from "./PurchaseInvoiceDesktopForm.jsx";
import { fmtDate } from "../sales-invoice/SalesInvoiceDesktopForm.jsx";
import PartyAdvanceApply, { advanceUseAmount } from "../components/PartyAdvanceApply.jsx";
import { partyReturnCredit, planSettleLeftoverReturnCredits, refundVoucherStatementFields } from "../returns/returnsDomain.js";
import StockBadge from "../inventory/StockBadge.jsx";
import { UAE_BANKS, amountToWordsAED } from "../cheque/chequeConfig.js";
import { bankChoicesForShop, shopBankAccountName } from "../ledger/ledgerShopOpts.js";
import VendorChequeWizard from "../vouchers/VendorChequeWizard.jsx";
import { groupInvoicesByParty } from "../invoices/PartyFolderList.jsx";
import { isBranchTransferBill } from "../branch-transfer/branchTransferDomain.js";
import { billLocationId, billLocationsOf, hasGodowns } from "../inventory/billLocation.js";
import { locationPath } from "../inventory/stockLocations.js";
import { isForeign } from "./purchaseOptions.js";
import { isOpeningBill } from "../utils/openingBill.js";
import { printPaymentVoucher, siUnitOptionsFor } from "../sales-invoice/salesInvoiceShared.js";
import { generatePurchaseInvoiceHTML, printPurchaseInvoice } from "./purchasePrint.js";
import WhatsAppButton from "../share/WhatsAppButton.jsx";
import { countryCodeOf, docMessage, partyPhone, pdfFileName } from "../share/whatsappDocShare.js";
import { settleLeftoverVendorReturnCredits } from "../returns/returnsCreditSettle.js";
import { returnsAsLedgerVouchers } from "../returns/ReturnsTab.jsx";
import DateField from "../components/DateField.jsx";
import { invoiceStatusLabel } from "../invoices/invoiceSettleKind.js";
import { loadPiSuspended } from "./piSuspendedDraft.js";
import { withFree } from "../shared/freeLine.js";

function PiSuspendedNotice({ t, bnL, onDiscard, onContinue, show, list }) {
  if (!show) return null;
  return (
    <div className="pm-hint" style={{ margin: list ? "8px 0" : "8px 10px 0", padding: "10px 12px", border: "1px solid #f59e0b", background: "#fffbeb", borderRadius: 8, display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center", justifyContent: "space-between" }}>
      <span style={{ flex: "1 1 200px", color: "#92400e" }}>{t.pi_suspendedBanner}</span>
      <div style={{ display: "flex", gap: 8 }}>
        {onContinue && (
          <button type="button" className="pm-btn pm-btn--primary" style={{ minHeight: 32 }} onClick={onContinue}>
            {t.bill_continueHeld || (bnL ? "চালিয়ে যান" : "Continue")}
          </button>
        )}
        <button type="button" className="pm-btn pm-btn--danger" style={{ minHeight: 32 }} onClick={onDiscard}>
          {t.pi_discardSuspended}
        </button>
      </div>
    </div>
  );
}

export function renderPiScreens({ listFilter = null, onStartReturn, onProductPatched, onScanBill, balance, billReturns, bnL, can, canManagePurchase, canVendorPayments, canViewSupplierLedger, chqHandover, chqHandoverSaving, chqWizard, editInvoiceId, filteredVendorOpts, getRelatedPayments, getVendorOpenInvoices, invoices, isDesktop, isOwner, lang, onOpenChequePrinter, onOpenProductMaster, openChequeHandover, openVoucherInChequePrinter, paid, payments, piAccent, piAddCurrentItem, piBadge, piBaseCur, piBtTag, piCanEditInv, piCancelInv, piCancelPaymentVoucher, piChangeCurrentUnit, piClearVendor, piConfirm, piCurrent, piDelLine, piDelete, piDeletePaymentVoucher, piDiscardSuspended, piEarlyDuplicateCheck, piEditLine, piEditLineId, piFiltered, piForm, piFormatPaymentNo, piGoToMakePayment, piGroupMode, piInvoiceNo, piKPIs, piLeaveDetail, piLeaveFormToList, piLeaveMinOk, piLeaveUnsavedOk, piLedgerHidden, piLedgerPartyKey, setPiLedgerPartyKey, piLines, piLoading, piMatchBlock, piMaxLocalPaymentSerial, piMobile, piMoneyInvoices, piNameRef, piOpenEdit, piOpenFromDesktop, piOpenInvoice, piOpenNew, piOpenParty, piPickVendor, piQtyRef, piRootRef, piRootStyle, piRowDue, piSaveChequeHandover, piSaveDraft, piSavePaymentVoucher, piSaving, piSearch, piSelectProduct, piSetVoucherChequeStatus, piSource, piStatusF, piSubTab, piSuspendedResume, piUpd, piView, piWin, pickVendors, pmtEditSnapshot, pmtLoading, pmtPrefillInvoiceId, pmtPrefillVendorId, pmtSaving, pmtView, printChequeHandover, printChequePaymentVoucher, products, purchaseOpts, savePurchaseOptions, selInvoice, selVoucher, setChqHandover, setChqWizard, setPiCurrent, setPiEditLineId, setPiForm, setPiGroupMode, setPiLedgerHidden, setPiLines, setPiNavReturn, setPiOpenParty, setPiSearch, setPiStatusF, setPiSubTab, setPiView, setPmtEditSnapshot, setPmtPrefillInvoiceId, setPmtPrefillVendorId, setPmtView, setSelInvoice, setSelVoucher, setVendorDropOpen, setVendorSearchQ, setBillReturns, setInvoices, shop, shopId, t, th, toast, totals, user, vendorDropOpen, vendorSearchQ, vendorSearchRef, vendors, wideDesktop, withSupRefs }) {
  const piHeldInStorage = !!loadPiSuspended(shopId);
  // Form banner only while actively resumed — not on blank/PO bill while Hold sits in storage.
  const piSuspendedNotice = (piView === "form" && !editInvoiceId && !!piSuspendedResume && piHeldInStorage);
  const piListHeldNotice = piView === "list" && piSubTab === "invoices" && piHeldInStorage;
  // Preview only (writes nothing): what applying this supplier's open return credit would do.
  const vendorReturnCreditPlan = (p) => planSettleLeftoverReturnCredits({
    returns: billReturns,
    invoices: piMoneyInvoices,
    vendorId: p.id || null,
    vendorName: p.name || "",
    partyIdKey: "vendorId",
    partyNameKey: "vendorName",
  });
  const applyVendorReturnCreditSettle = async (p) => {
    const plan = await settleLeftoverVendorReturnCredits({
      returns: billReturns,
      invoices: piMoneyInvoices,
      vendorId: p.id || null,
      vendorName: p.name || "",
      user,
    });
    if (plan.invoicePatches?.length && setInvoices) {
      const byId = new Map(plan.invoicePatches.map((x) => [x.id, x]));
      setInvoices((prev) => prev.map((inv) => {
        const hit = byId.get(inv.id);
        return hit ? { ...inv, amountPaid: hit.amountPaid, balanceDue: hit.balanceDue, status: hit.status, settleKind: hit.settleKind ?? inv.settleKind } : inv;
      }));
    }
    if (plan.returnPatches?.length && setBillReturns) {
      const byId = new Map(plan.returnPatches.map((x) => [x.id, x]));
      setBillReturns((prev) => prev.map((r) => {
        const hit = byId.get(r.id);
        if (!hit) return r;
        return {
          ...r,
          appliedToInvoice: hit.appliedToInvoice,
          appliedAllocations: hit.appliedAllocations,
          refundAmount: hit.refundAmount,
          ...(hit.clearRefundVoucher ? { refundMethod: "", refundVoucherId: null, refundVoucherNo: "", refundVoucherCol: "" } : {}),
        };
      }));
    }
    return plan;
  };

  if (piView==="list" || (piView==="form" && piWin.min && wideDesktop)) {
    const groups = groupInvoicesByParty(piFiltered, { idField:"vendorId", nameField:"vendorName" });
    const openGroup = piGroupMode==="folders" && piOpenParty ? (groups.find(g=>g.key===piOpenParty) || null) : null;
    const allRows = openGroup ? openGroup.invoices : piFiltered;
    // Thousands of rows in one flat table makes the page heavy to open and scroll — cap it
    // (newest first, invoices are already sorted that way) and point to search/filter instead.
    const LIST_ROW_LIMIT = 300;
    const rows = !openGroup && allRows.length > LIST_ROW_LIMIT ? allRows.slice(0, LIST_ROW_LIMIT) : allRows;
    const rowsTruncated = rows.length < allRows.length;
    const groupName = (g) => g.isCash ? (bnL?"নাম ছাড়া":"No name") : g.name;
    const rowsSum = allRows.reduce((a,inv)=>{
      if (!["cancelled","draft"].includes(inv.status) && !isBranchTransferBill(inv)) { a.total += piN2(inv.grandTotal); a.due += piRowDue(inv); }
      if (inv.status==="draft") a.drafts += 1;
      return a;
    }, { total:0, due:0, drafts:0 });
    const showParties = piGroupMode==="folders" && (!piMobile || !openGroup);
    const showInvoices = piGroupMode==="all" || !piMobile || !!openGroup;
    const subTabs = [
      ...(canManagePurchase ? [{ key:"invoices", icon:"", bn:"ইনভয়েস", en:"Invoices" }] : []),
      ...(canViewSupplierLedger ? [{ key:"ledger", icon:"", bn:"সাপ্লায়ার লেজার", en:"Supplier Ledger" }] : []),
      ...(canVendorPayments ? [{ key:"payments", icon:"", bn:"পেমেন্ট", en:"Payments" }] : []),
    ];
    // On a phone, once you've drilled into a Payment Voucher (new/detail), the top title + tab
    // pills are redundant screen space — the voucher's own "← Back"already gets you out.
    const pmtSubView = !isDesktop && piSubTab==="payments" && (pmtView==="new"||pmtView==="detail");
    return (
      <div ref={piRootRef} className="si-root"style={piRootStyle}>
        <style>{PM_CSS}</style>
        <style>{SI_CSS}</style>
        {piView==="form"&&piWin.min&&(
          <MinimizedChip lang={lang} onRestore={piWin.restore}
            title={`PURCHASE INVOICE ${piInvoiceNo||""}`}
            onClose={()=>{ void piLeaveFormToList(); }} />
        )}

        {!pmtSubView&&(
          <div className="pm-reference-title">
            <strong style={{ color:piAccent }}>{bnL?"ক্রয় ইনভয়েস":"PURCHASE INVOICE"}</strong>
            <span>{invoices.length} {bnL?"টি":"total"}</span>
          </div>
        )}

        {!pmtSubView && (
          <PiSuspendedNotice
            t={t}
            bnL={bnL}
            list
            show={piListHeldNotice}
            onContinue={() => piOpenNew()}
            onDiscard={piDiscardSuspended}
          />
        )}

        {!pmtSubView&&(
          <div className="si-toolbar">
            {canManagePurchase&&piSubTab==="invoices"&&(
              <button type="button"className="pm-btn pm-btn--primary"onClick={()=>{ void Promise.resolve(piLeaveMinOk()).then((ok)=>{ if (ok) piOpenNew(); }); }} disabled={piSaving}>
                {piSaving?"...":(bnL?"+ নতুন ইনভয়েস":"+ New Invoice")}{!piMobile&&!piSaving?" (F3)":""}
              </button>
            )}
            {canVendorPayments&&piSubTab==="payments"&&pmtView==="list"&&(
              <button type="button"className="pm-btn pm-btn--primary"onClick={()=>{ setPmtPrefillVendorId(null); setSelVoucher(null); setPmtView("new"); }}>{t.pi_newPayment}</button>
            )}
            {canVendorPayments&&piSubTab==="payments"&&pmtView==="list"&&(
              <button type="button"className="pm-btn-secondary"onClick={()=>setChqWizard({ vendorId:null })}> {bnL?"ভেন্ডর চেক":"Vendor Cheque"}</button>
            )}
            <span className="si-toolbar-gap" />
            {(subTabs.length>1||listFilter?.kindSwitch)&&(
              <div className="si-pills">
                {subTabs.map(tab=>(
                  <button key={tab.key} type="button"className={`pm-btn-secondary${piSubTab===tab.key?" is-active":""}`}
                    onClick={()=>{ setPiSubTab(tab.key); if(tab.key==="ledger") setPiLedgerHidden(false); if(tab.key==="payments"){ setPmtView("list"); setSelVoucher(null); } }}>
                    {tab.icon} {bnL?tab.bn:tab.en}
                  </button>
                ))}
                {listFilter?.kindSwitch&&(
                  <button type="button"className="pm-btn-secondary"
                    onClick={()=>listFilter.kindSwitch.onChange("goodsReceipt")}>
                    {bnL?"মাল গ্রহণ (Delivery Note)":"Delivery Note Received"}
                  </button>
                )}
              </div>
            )}
          </div>
        )}

        <div className={piSubTab==="invoices"?undefined:"si-body"} style={piSubTab==="invoices"?{ display:"contents" }:undefined}>
          {/* ── SUB-TAB: SUPPLIER LEDGER ── */}
          {piSubTab==="ledger"&&canViewSupplierLedger&&piLedgerHidden&&(
            <div style={{ textAlign:"center", padding:"40px 16px" }}>
              <button onClick={()=>setPiLedgerHidden(false)} style={{ padding:"12px 22px", borderRadius:10, border:"none", background:"linear-gradient(135deg,#f97316,#ea580c)", color:"#fff", fontSize:14, fontWeight:700, cursor:"pointer" }}>
                 {lang==="bn"?"সাপ্লায়ার লেজার খুলুন":"Open Supplier Ledger"}
              </button>
            </div>
          )}
          {piSubTab==="ledger"&&canViewSupplierLedger&&!piLedgerHidden&&(
            <PartyLedgerWindow lang={lang} mode="supplier" cur={t.cur||"AED"} shopName={shop?.companyName||""} toast={toast}
              partyCodes={Object.fromEntries((vendors||[]).filter(v=>v.vendorCode).map(v=>[v.id, v.vendorCode]))}
              partyTrns={Object.fromEntries((vendors||[]).filter(v=>v.trnNumber).map(v=>[v.id, v.trnNumber]))}
              invoices={piMoneyInvoices.map(inv=>({ id:inv.id, no:inv.invoiceNo, date:String(inv.invoiceDate||"").slice(0,10), partyId:inv.vendorId||null, partyName:inv.vendorName||"", partyMobile:inv.vendorMobile||"", total:inv.grandTotal, paid:inv.amountPaid, status:inv.status, ref:inv.supplierInvoiceNo||"", method:inv.paymentMethod, raw:inv }))}
              vouchers={(canVendorPayments ? payments.map(p=>({ id:p.id, no:p.paymentNo, date:String(p.paymentDate||"").slice(0,10), partyId:p.vendorId||null, partyName:p.vendorName||"", partyMobile:p.vendorMobile||"", method:p.method, paymentModeName:p.paymentModeName||"", amount:p.totalAmount, ...(p.isRefund ? refundVoucherStatementFields(p) : {}), status:p.status, allocations:p.isRefund ? [] : withSupRefs(p).allocations, raw:p })) : [])
                .concat(returnsAsLedgerVouchers(billReturns, "purchase"))}
              resumePartyKey={piLedgerPartyKey}
              onPartyKeyChange={(key)=>setPiLedgerPartyKey?.(key)}
              onOpenInvoice={(inv)=>{ setPiNavReturn("ledger"); setPiLedgerPartyKey?.(partyLedgerKeyFromInvoice(inv, "supplier")); setSelInvoice(inv); setPiView("detail"); }}
              onOpenVoucher={canVendorPayments ? (v)=>{ if (v?.raw?.__return) return; setPiNavReturn("ledger"); setPiLedgerPartyKey?.(partyLedgerKey({ partyId: v.vendorId || v.partyId || null, partyName: v.vendorName || v.partyName || "" })); setSelVoucher(v); setPmtView("detail"); setPiSubTab("payments"); } : undefined}
              onNewVoucher={canVendorPayments ? (p)=>{ setPmtPrefillVendorId(p.id||p.name); setPmtPrefillInvoiceId(null); setSelVoucher(null); setPmtView("new"); setPiSubTab("payments"); } : undefined}
              onClose={()=>{ setPiNavReturn(null); setPiLedgerPartyKey?.(null); if (canManagePurchase||canVendorPayments) setPiSubTab(canManagePurchase?"invoices":"payments"); else setPiLedgerHidden(true); }} />
          )}
          {/* ── SUB-TAB: PAYMENTS (Vendor Payment Voucher — Cash/Cheque, partial across open invoices) ── */}
          {piSubTab==="payments"&&canVendorPayments&&pmtView==="list"&&(
            <PiPaymentsListTab payments={payments} invoices={invoices} loading={pmtLoading} t={t} lang={lang} mobile={piMobile}
              onOpen={(v)=>{ setSelVoucher(v); setPmtView("detail"); }} />
          )}
          {piSubTab==="payments"&&canVendorPayments&&(pmtView==="new"||pmtView==="detail")&&(()=>{
            const openAll = piMoneyInvoices.filter(inv => ["confirmed","partial"].includes(inv.status) && piN2(inv.balanceDue)>0.01);
            const prefParty = pmtPrefillVendorId ? (vendors.find(v=>v.id===pmtPrefillVendorId) ? { partyId:pmtPrefillVendorId } : { partyName:pmtPrefillVendorId }) : null;
            return (
              <AgainstInvoiceVoucherWindow
                lang={lang} mode="payment"cur={t.cur||"AED"}
                voucherNo={piFormatPaymentNo(piMaxLocalPaymentSerial() + 1)}
                parties={voucherParties(vendors, openAll, "vendorId", "vendorName", v=>v.vendorName, v=>v.mobileNumber||v.whatsappNumber)}
                banks={bankChoicesForShop(UAE_BANKS.map((b) => b.name), shop)}
                paymentModes={shopOptionsOf(shop).paymentModes} allowManualNo={shopOptionsOf(shop).manualVoucherNo}
                defaultBankAccount={shopBankAccountName(shop)}
                getOpenInvoices={(p)=>getVendorOpenInvoices(p.id, p.name)}
                vouchers={payments.map(p=>toVoucherView(withSupRefs(p),"payment"))}
                prefill={pmtEditSnapshot || (prefParty ? { ...prefParty, invoiceId:pmtPrefillInvoiceId } : null)}
                initialViewId={pmtView==="detail" ? (selVoucher?.id||null) : null}
                saving={pmtSaving}
                getReturnCreditPlan={vendorReturnCreditPlan}
                onApplyReturnCredit={(p)=>applyVendorReturnCreditSettle(p)}
                onSave={async (d)=>{
                  const created = await piSavePaymentVoucher({ editId:d.editId||null, vendorId:d.partyId, vendorName:d.partyName, vendorMobile:d.partyMobile, method:d.method, manualNo:d.manualNo||"", paymentModeName:d.paymentModeName||"", paymentDate:d.date, note:d.note, chequeNo:d.chequeNo, chequeBank:d.chequeBank, chequeDate:d.chequeDate, chequeReceivedBy:d.chequeReceivedBy, vendorReceiptNo:d.vendorReceiptNo, chequeMonth:d.chequeMonth, refNo:d.refNo, refBank:d.refBank, refDate:d.refDate, discountAmount:d.discountAmount, allocations:d.allocations }, { stayOpen:true });
                  return created ? toVoucherView(withSupRefs(created),"payment") : null;
                }}
                onCancelVoucher={(isOwner||canVendorPayments) ? async (v)=>{ const u = await piCancelPaymentVoucher(v.raw); return u ? toVoucherView(u,"payment") : null; } : undefined}
                onDeleteVoucher={(isOwner||can("deletePayments")) ? (v)=>piDeletePaymentVoucher(v.raw) : undefined}
                onSetChequeStatus={isOwner ? async (v,st)=>{ const u = await piSetVoucherChequeStatus(v.raw, st); return u ? toVoucherView(u,"payment") : null; } : undefined}
                onPrint={(isOwner||can("printPayments")) ? (v,opts)=>printPaymentVoucher(v.raw, shop, lang, opts) : undefined}
                // No WhatsApp on supplier payment vouchers (print only); the purchase bill keeps its own share.
                countryCode={countryCodeOf(shop)}
                toast={toast}
                onPrintCheque={onOpenChequePrinter ? (v)=>openVoucherInChequePrinter(v.raw) : undefined}
                onPrintChequeVoucher={(v)=>printChequePaymentVoucher(v.raw)}
                onHandover={(v)=>openChequeHandover(v.raw)}
                onClose={()=>{ setPmtView("list"); setSelVoucher(null); setPmtPrefillVendorId(null); setPmtPrefillInvoiceId(null); setPmtEditSnapshot(null); }}
              />
            );
          })()}
          {chqWizard&&canVendorPayments&&(
            <VendorChequeWizard
              lang={lang} cur={t.cur||"AED"}
              vendors={voucherParties(vendors, piMoneyInvoices.filter(inv => ["confirmed","partial"].includes(inv.status) && piN2(inv.balanceDue)>0.01), "vendorId", "vendorName", v=>v.vendorName, v=>v.mobileNumber||v.whatsappNumber)}
              banks={UAE_BANKS.map(b=>b.name)}
              getOpenInvoices={(p)=>getVendorOpenInvoices(p.id, p.name)}
              amountWords={(n)=>`${amountToWordsAED(n)} Only`}
              initialVendorId={chqWizard.vendorId}
              saving={pmtSaving}
              getReturnCreditPlan={vendorReturnCreditPlan}
              onApplyReturnCredit={(p)=>applyVendorReturnCreditSettle(p)}
              onSave={(payload)=>piSavePaymentVoucher(payload, { stayOpen:true })}
              onPrintCheque={onOpenChequePrinter ? (v)=>{ setChqWizard(null); openVoucherInChequePrinter(v); } : undefined}
              onPrintVoucher={(v)=>printChequePaymentVoucher(v)}
              onHandover={(v)=>openChequeHandover(v)}
              onClose={()=>setChqWizard(null)}
            />
          )}
          {chqHandover&&(
            <ChequeHandoverModal
              lang={lang} cur={t.cur||"AED"}
              voucher={chqHandover}
              saving={chqHandoverSaving}
              onSave={(h)=>piSaveChequeHandover(chqHandover, h)}
              onPrint={(h)=>printChequeHandover(chqHandover, h)}
              onClose={()=>setChqHandover(null)}
            />
          )}
        </div>

        {piSubTab==="invoices"&&canManagePurchase&&(<>
          {invoices.length>0&&(
            <div className="si-kpis">
              {[
                { l:t.pi_totalInvoices, v:piKPIs.total, c:"#07101c", pre:"" },
                { l:t.pi_totalAmount,   v:piFmt2(piKPIs.amount), c:piAccent, pre:`${t.cur} ` },
                { l:t.pi_totalPaid,     v:piFmt2(piKPIs.paid),   c:"#15803d", pre:`${t.cur} ` },
                { l:t.pi_totalDue,      v:piFmt2(piKPIs.due),    c:piKPIs.due>0?"#b91c1c":"#15803d", pre:`${t.cur} ` },
              ].map((k,i)=>(
                <div key={i} className="si-kpi"><span>{k.l}</span><b style={{ color:k.c }}>{k.pre}{k.v}</b></div>
              ))}
            </div>
          )}

          <div className="si-filters">
            <div className="si-search">
              <input className="pm-input"placeholder={t.pi_searchPh} value={piSearch} onChange={e=>setPiSearch(e.target.value)} />
              {piSearch&&<button type="button"aria-label="Clear"onClick={()=>setPiSearch("")}>✕</button>}
            </div>
            {listFilter&&(
              <button type="button" className={`pm-btn-secondary${listFilter.pending?" is-active":""}`} onClick={()=>listFilter.setPending(!listFilter.pending)} title={bnL?"বাকি বিল: দেওয়ার তারিখ ও কত দিন পেরিয়েছে":"Bills with money due, by due date"}>
                {bnL?"বাকি বিল":"Pending bills"} ({listFilter.pendingCount})
              </button>
            )}
            {!listFilter?.pending&&<DocStatusPills statuses={PI_STATUSES} value={piStatusF} onChange={setPiStatusF} counts={listFilter?.counts} lang={lang} allLabel={t.pi_allStatus} />}
            {listFilter && !listFilter.pending && <DocDateRange from={listFilter.from} to={listFilter.to} onFrom={listFilter.setFrom} onTo={listFilter.setTo} lang={lang} mobile={piMobile} />}
            <div className="si-pills">
              {[["folders", bnL?"নাম অনুযায়ী":"By name"], ["all", bnL?"সব":"All"]].map(([m,label])=>(
                <button key={m} type="button"className={`pm-btn-secondary${piGroupMode===m?" is-active":""}`} onClick={()=>{ setPiGroupMode(m); setPiOpenParty(null); }}>{label}</button>
              ))}
            </div>
          </div>
          {!listFilter?.pending&&<DocListSummary summary={listFilter?.summary} active={piStatusF!=="ALL"||!!listFilter?.from||!!listFilter?.to} lang={lang} cur={t.cur} fmt={piFmt2} />}
          {listFilter?.pending&&(
            <PendingBillsPanel kind="purchase" invoices={listFilter.visible||invoices} lang={lang} cur={t.cur} fmt={piFmt2} canPrint={isOwner||can("printPurchase")} shopName={shop?.companyName||""} mobile={piMobile}
              onOpen={piOpenInvoice}
              onPay={canVendorPayments ? piGoToMakePayment : undefined}
              canPayRow={(inv)=>canVendorPayments&&["confirmed","partial"].includes(inv.status)} />
          )}

          <div className={`si-main${piGroupMode==="all" || piMobile ? " is-all" : ""}`} style={listFilter?.pending?{ display:"none" }:undefined}>
            {showParties&&(
              <div className="si-box">
                <table className="pm-table">
                  <colgroup><col /><col style={{ width:piMobile?96:76 }} /><col style={{ width:piMobile?84:68 }} /></colgroup>
                  <thead><tr><th>{t.pi_vendor}</th><th className="si-num">{bnL?"মোট":"Total"}</th><th className="si-num">{bnL?"বাকি":"Due"}</th></tr></thead>
                  <tbody>
                    {!piMobile&&groups.length>0&&(
                      <tr className={`pm-clickable${!openGroup?" pm-selected":""}`} onClick={()=>setPiOpenParty(null)}>
                        <td className="si-strong">{bnL?"সব ভেন্ডর":"All vendors"} ({piFiltered.length})</td><td /><td />
                      </tr>
                    )}
                    {groups.map(g=>{
                      const stCounts = {};
                      g.invoices.forEach(inv=>{ stCounts[inv.status] = (stCounts[inv.status]||0)+1; });
                      return (
                      <tr key={g.key} className={`pm-clickable si-party-row${openGroup?.key===g.key?" pm-selected":""}`} onClick={()=>setPiOpenParty(g.key)}>
                        <td className="si-wrap">
                          {groupName(g)}
                          <div className="si-muted"style={{ fontWeight:400, fontSize:"0.9em" }}>
                            {g.invoices.length} {bnL?"টি":(g.invoices.length===1?"bill":"bills")}{g.lastDate?` · ${g.lastDate}`:""}
                          </div>
                          <div style={{ display:"flex", flexWrap:"wrap", gap:4, marginTop:3 }}>
                            {Object.keys(PI_STATUSES).filter(st=>stCounts[st]).map(st=>(
                              <span key={st} style={{ fontSize:"0.78em", fontWeight:700, padding:"1px 6px", borderRadius:8, color:PI_STATUSES[st]?.color, background:PI_STATUSES[st]?.bg }}>
                                {PI_STATUSES[st]?.[lang]||st}: {stCounts[st]}
                              </span>
                            ))}
                          </div>
                        </td>
                        <td className="si-num">{piFmt2(g.total)}</td>
                        <td className={`si-num${g.due>0.01?" si-due":""}`}>{g.due>0.01?piFmt2(g.due):"-"}</td>
                      </tr>
                      );
                    })}
                    {groups.length===0&&<tr><td colSpan={3} className="si-empty">{piLoading?"":invoices.length===0?t.pi_noInvoices:t.pi_noResults}</td></tr>}
                  </tbody>
                </table>
              </div>
            )}

            {showInvoices&&(
              <div className="si-box">
                {piMobile&&openGroup&&(
                  <button type="button"className="pm-btn-secondary"style={{ width:"100%", minHeight:36, marginBottom:3 }} onClick={()=>setPiOpenParty(null)}>
                    ← {bnL?"সব ভেন্ডর":"All vendors"} · {groupName(openGroup)}
                  </button>
                )}
                {rowsTruncated&&(
                  <div className="si-hint"style={{ padding:"4px 8px" }}>
                    {bnL?`প্রথম ${rows.length}টি দেখানো হচ্ছে (মোট ${allRows.length}) — খুঁজে বা ফিল্টার করে কমান`:`Showing the latest ${rows.length} of ${allRows.length} — search or filter to narrow it down`}
                  </div>
                )}
                {piLoading ? <div className="si-empty"> {t.pi_loading}</div>
                  : invoices.length===0 ? <div className="si-empty">{t.pi_noInvoices}</div>
                  : rows.length===0 ? <div className="si-empty"> {t.pi_noResults}</div>
                  : piMobile ? rows.map(inv=>{
                    const due = piRowDue(inv);
                    return (
                      <button key={inv.id} type="button"className="si-mrow"onClick={()=>piOpenInvoice(inv)}>
                        <div className="si-mrow-top">
                          <span style={{ color:piAccent }}>{inv.invoiceNo}{piBtTag(inv)}</span>
                          <span>{piBadge(inv)}</span>
                        </div>
                        <div className="si-mrow-sub"><span>{inv.vendorName||"—"}</span><b>{t.cur} {piFmt2(inv.grandTotal)}</b></div>
                        <div className="si-mrow-sub">
                          <span>{fmtDate(inv.invoiceDate)}{inv.supplierInvoiceNo?` · ${inv.supplierInvoiceNo}`:""}</span>
                          {due>0.01&&<span className="si-due">{bnL?"বাকি":"Due"} {piFmt2(due)}</span>}
                        </div>
                        {piMatchBlock(inv)}
                      </button>
                    );
                  })
                  : (
                    <table className="pm-table">
                      <colgroup>
                        <col style={{ width:96 }} /><col style={{ width:78 }} /><col style={{ width:140 }} /><col style={{ width:96 }} />
                        {Object.keys(PI_STATUSES).map(st=><col key={st} style={{ width:74 }} />)}
                        <col style={{ width:42 }} /><col style={{ width:84 }} /><col style={{ width:84 }} /><col style={{ width:84 }} />
                      </colgroup>
                      <thead>
                        <tr>
                          <th>{t.pi_invoiceNo}</th><th>{t.pi_date}</th><th>{t.pi_vendor}</th><th>{bnL?"সাপ্লায়ার বিল":"Supplier Inv"}</th>
                          {Object.keys(PI_STATUSES).map(st=><th key={st} className="si-center"style={{ textOverflow:"ellipsis" }} title={PI_STATUSES[st]?.[lang]||st}>{PI_STATUSES[st]?.[lang]||st}</th>)}
                          <th className="si-num">{bnL?"আইটেম":"Items"}</th><th className="si-num">{bnL?"মোট":"Total"}</th><th className="si-num">{bnL?"পরিশোধ":"Paid"}</th>
                          <th className="si-num">{bnL?"বাকি":"Due"}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {rows.map(inv=>{
                          const due = piRowDue(inv);
                          const matches = piMatchBlock(inv);
                          return (
                            <tr key={inv.id} className="pm-clickable"onClick={()=>piOpenInvoice(inv)} title={inv.note||""}>
                              <td className="si-strong"style={{ color:piAccent }} title={inv.invoiceNo}>{inv.invoiceNo}{piBtTag(inv)}</td>
                              <td>{fmtDate(inv.invoiceDate)}</td>
                              <td title={inv.vendorName||""}>{inv.vendorName||"—"}{matches}</td>
                              <td title={inv.supplierInvoiceNo||""}>{inv.supplierInvoiceNo||"-"}</td>
                              {Object.keys(PI_STATUSES).map(st=>(
                                <td key={st} className="si-center">
                                  {inv.status===st && <span style={{ color:PI_STATUSES[st]?.color, fontWeight:900, fontSize:12 }}>{invoiceStatusLabel(inv, lang, PI_STATUSES) || PI_STATUSES[st]?.[lang]||st}</span>}
                                </td>
                              ))}
                              <td className="si-num">{inv.items?.length||0}</td>
                              <td className="si-num si-strong">{piFmt2(inv.grandTotal)}</td>
                              <td className="si-num">{piN2(inv.amountPaid)>0?piFmt2(inv.amountPaid):"-"}</td>
                              <td className={`si-num${due>0.01?" si-due":""}`}>{due>0.01?piFmt2(due):"-"}</td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  )}
              </div>
            )}
          </div>

          <div className="si-statusbar">
            <span>{bnL?"দেখানো":"Showing"}: <b>{rows.length}</b>{openGroup?` · ${groupName(openGroup)}`:""}</span>
            <span>{bnL?"মোট":"Total"}: <b>{t.cur} {piFmt2(rowsSum.total)}</b></span>
            <span>{bnL?"বাকি":"Due"}: <b style={{ color:rowsSum.due>0.01?"#b91c1c":undefined }}>{t.cur} {piFmt2(rowsSum.due)}</b></span>
            {rowsSum.drafts>0&&<span style={{ color:"#b45309" }}>{bnL?`${rowsSum.drafts}টি ড্রাফট মোটে ধরা হয়নি`:`${rowsSum.drafts} draft(s) not counted in totals`}</span>}
          </div>
        </>)}
      </div>
    );
  }

  // ══════ DETAIL VIEW ══════
  if (piView==="detail"&&selInvoice) {
    const inv = invoices.find(x=>x.id===selInvoice.id) || selInvoice;
    const items = inv.items||[];
    const calc = piCalcTotals(items, { adjustment:inv.adjustment });
    const grand = items.length ? calc.grand : piN2(inv.grandTotal);
    const bal = grand - piN2(inv.amountPaid);
    const isOB = isOpeningBill(inv);
    const isBT = isBranchTransferBill(inv);
    const canEdit = !isOB && !isBT && piCanEditInv(inv);
    const canPay = !isBT && canVendorPayments && ["confirmed","partial"].includes(inv.status) && bal>0.01;
    const canCancel = !isOB && !isBT && (isOwner || can("deletePurchase")) && ["draft","confirmed","partial","paid"].includes(inv.status);
    const canDel = !isOB && !isBT && (isOwner || can("deletePurchase")) && ["draft","cancelled"].includes(inv.status);
    const related = getRelatedPayments(inv.id);
    const vendorCode = inv.vendorId ? (vendors||[]).find(v=>v.id===inv.vendorId)?.vendorCode : "";
    const vRow = (label, value, opts={}) => (
      <div className="pm-form-row">
        <label className="pm-label">{label}</label>
        <div className={`si-val${opts.strong?" is-strong":""}`} style={opts.color?{ color:opts.color }:undefined}>{value}</div>
      </div>
    );
    const totalRows = [
      [t.pi_subtotal, piFmt2(items.length ? calc.sub : grand)],
      ...(calc.disc>0?[[t.pi_totalDiscount, `- ${piFmt2(calc.disc)}`, "#b91c1c"]]:[]),
      ...(calc.tax>0?[[t.pi_totalTax, `+ ${piFmt2(calc.tax)}`, "#0e7490"]]:[]),
      ...(calc.adjustment?[[`${bnL?"সমন্বয়":"Adjustment"}${inv.adjustmentReason?` (${inv.adjustmentReason})`:""}`, `${calc.adjustment>0?"+":"-"} ${piFmt2(Math.abs(calc.adjustment))}`]]:[]),
    ];
    const back = () => piLeaveDetail();
    return (
      <div ref={piRootRef} className="si-root"style={piRootStyle}>
        <style>{PM_CSS}</style>
        <style>{SI_CSS}</style>

        <div className="pm-reference-title">
          <strong style={{ color:piAccent }}>{bnL?"ক্রয় ইনভয়েস":"PURCHASE INVOICE"} — {inv.invoiceNo}</strong>
          <span>{piBadge(inv)}</span>
        </div>

        <div className="si-body">
          <div className="si-cols">
            <fieldset className="pm-panel">
              <legend className="pm-panel-legend">{bnL?"ডকুমেন্ট":"Document"}</legend>
              <div className="si-panel-body">
                {vRow(t.pi_invoiceNo, inv.invoiceNo, { strong:true, color:piAccent })}
                {inv.supplierInvoiceNo&&vRow(t.pi_supplierInvoiceNo, inv.supplierInvoiceNo, { color:"#7e22ce" })}
                {inv.refNo&&vRow("Ref. No", inv.refNo)}
                {inv.purchaseOrderNo&&vRow(bnL?"পারচেজ অর্ডার":"Purchase Order", inv.purchaseOrderNo, { color:"#1d4ed8" })}
                {inv.goodsReceiptNo&&vRow(bnL?"মাল গ্রহণ (DN)":"Goods Received (DN)", (inv.goodsReceiptNos||[]).length>1?inv.goodsReceiptNos.join(", "):inv.goodsReceiptNo, { color:"#0f766e" })}
                {inv.currency&&vRow(bnL?"মুদ্রা":"Currency", `${inv.currency} ${piFmt2(inv.fcGrandTotal)} @ ${inv.exchangeRate}`, { color:"#0e7490" })}
                {vRow(t.pi_date, inv.invoiceDate ? fmtDate(inv.invoiceDate) : "-")}
                {vRow(bnL?"এন্ট্রি তারিখ":"Entry Date", inv.entryDate||String(inv.createdAt||"").slice(0,10)||"-")}
                {vRow(t.pi_createdBy, inv.createdByName||"-")}
                {isOB&&<div className="si-note">{bnL?"এটা ভেন্ডরের শুরুর ব্যালেন্স (Opening Balance) — বদলাতে ভেন্ডর মাস্টারে যান।":"This is the vendor's opening balance — change it in Vendor Master."}</div>}
                {isBT&&<div className="si-note"> {bnL?`Branch Transfer ${inv.branchTransferNo||""} → ${inv.branchName||""} রিসিভের বিল। এটা দোকানের ভেতরে মাল সরানোর হিসাব — স্টক, ক্রয়ের মোট আর সাপ্লায়ারের বাকিতে ধরা হয় না। আসল সাপ্লায়ার বিল আলাদা Purchase Invoice-এ থাকবে।`:`Receipt bill of Branch Transfer ${inv.branchTransferNo||""} → ${inv.branchName||""}. It only records goods moving inside the shop — not counted in stock, purchase totals or supplier dues. The real supplier bill stays a separate Purchase Invoice.`}</div>}
              </div>
            </fieldset>
            <fieldset className="pm-panel">
              <legend className="pm-panel-legend"> {t.pi_vendor}</legend>
              <div className="si-panel-body">
                {vRow(bnL?"নাম":"Name", inv.vendorName||"—", { strong:true })}
                {vendorCode&&vRow(bnL?"কোড":"Code", vendorCode)}
                {vRow(bnL?"মোবাইল":"Mobile", inv.vendorMobile||"-")}
                {inv.note&&<div className="si-note"> {inv.note}</div>}
              </div>
            </fieldset>
          </div>

          {items.length>0&&(
            <fieldset className="pm-panel">
              <legend className="pm-panel-legend"> {t.pi_items} ({items.length})</legend>
              <div className="si-panel-body"><PiItemsTable items={items} lang={lang} /></div>
            </fieldset>
          )}

          <div className="si-cols">
            <fieldset className="pm-panel">
              <legend className="pm-panel-legend">{t.pi_summary}</legend>
              <div className="si-panel-body">
                {totalRows.map(([l,v,c],i)=>(
                  <div key={i} className="si-total-row"><span>{l}</span><b style={c?{ color:c }:undefined}>{t.cur} {v}</b></div>
                ))}
                <div className="si-total-row is-grand"><span>{t.pi_grandTotal}</span><span style={{ color:piAccent }}>{t.cur} {piFmt2(grand)}</span></div>
              </div>
            </fieldset>
            <fieldset className="pm-panel">
              <legend className="pm-panel-legend"> {t.pi_payment}</legend>
              <div className="si-panel-body">
                <div className="si-total-row"><span>{t.pi_paymentMethod}</span><b>{PI_PAY_METHODS[inv.paymentMethod]?.icon} {PI_PAY_METHODS[inv.paymentMethod]?.[lang]||"-"}</b></div>
                <div className="si-total-row"><span>{t.pi_amountPaid}</span><b style={{ color:"#15803d" }}>{t.cur} {piFmt2(inv.amountPaid)}</b></div>
                <div className={`si-paid-box${bal>0.01?" is-due":""}`}><span>{bal>0.01?t.pi_balanceDue:((inv.settleKind==="return"||inv.settleKind==="warranty")?invoiceStatusLabel(inv,lang):t.pi_alreadyFullyPaid)}</span><span>{t.cur} {piFmt2(Math.max(0,bal))}</span></div>
                {related.length>0&&(
                  <div className="pm-table-wrap"style={{ marginTop:3 }}>
                    <table className="pm-table">
                      <colgroup><col /><col style={{ width:72 }} /><col style={{ width:80 }} /><col style={{ width:80 }} /><col style={{ width:84 }} /></colgroup>
                      <thead><tr><th> {t.pi_relatedPayments}</th><th>{t.pi_date}</th><th>{bnL?"চেক":"Cheque"}</th><th>{bnL?"রিসিট":"Rcpt"}</th><th className="si-num">{bnL?"টাকা":"Amount"}</th></tr></thead>
                      <tbody>
                        {related.map(({ payment, allocAmount })=>{
                          const off = payment.status==="cancelled";
                          const chq = payment.method==="cheque" && !off ? (PI_CHEQUE_STATUSES[payment.chequeStatus]||PI_CHEQUE_STATUSES.pending) : null;
                          return (
                            <tr key={payment.id} className="pm-clickable"style={off?{ opacity:0.55 }:undefined}
                              onClick={()=>{ setSelVoucher(payment); setPmtView("detail"); setPiSubTab("payments"); setPiView("list"); }}>
                              <td>{PI_VOUCHER_METHODS[payment.method]?.icon||""} {payment.paymentNo}{off?(bnL?" (বাতিল)":" (cancelled)"):""}{chq?<span style={{ color:chq.color }}> · {chq[lang]}</span>:null}</td>
                              <td>{payment.paymentDate}</td>
                              <td style={{ fontFamily:"Consolas, monospace" }}>{payment.chequeNo||"—"}</td>
                              <td style={{ fontFamily:"Consolas, monospace" }}>{payment.vendorReceiptNo||"—"}</td>
                              <td className="si-num si-strong"style={off?{ textDecoration:"line-through" }:{ color:"#15803d" }}>{piFmt2(allocAmount)}</td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </fieldset>
          </div>
        </div>

        <div className="si-actions">
          <button type="button"className="pm-btn-secondary"onClick={back}>← {bnL?"তালিকা":"List"}</button>
          {purchaseOpts.enablePrint&&(isOwner||can("printPurchase"))&&<button type="button"className="pm-btn pm-btn--primary"onClick={()=>{
            const vm = vendors.find(v=>v.id===inv.vendorId);
            printPurchaseInvoice({ ...inv, vendorAddress:inv.vendorAddress||vm?.address||"", vendorTrn:inv.vendorTrn||vm?.trnNumber||"" }, shop, lang);
          }}> {bnL?"প্রিন্ট":"Print"}</button>}
          {purchaseOpts.enablePrint&&(isOwner||can("printPurchase"))&&inv.status!=="draft"&&<WhatsAppButton lang={lang} toast={toast} build={()=>{
            const vm = vendors.find(v=>v.id===inv.vendorId);
            return { html:generatePurchaseInvoiceHTML({ ...inv, vendorAddress:inv.vendorAddress||vm?.address||"", vendorTrn:inv.vendorTrn||vm?.trnNumber||"" }, shop, lang),
              fileName:pdfFileName(inv.invoiceNo, inv.vendorName), phone:partyPhone(vm) || String(inv.vendorMobile||""),
              text:docMessage({ bn:bnL, shop:shop?.companyName||"", docType:bnL?"পারচেজ ইনভয়েস":"Purchase invoice", no:[inv.invoiceNo, inv.supplierInvoiceNo && `(${inv.supplierInvoiceNo})`].filter(Boolean).join(" "), date:inv.invoiceDate, total:inv.grandTotal, cur:t.cur||"AED", party:inv.vendorName||"" }) };
          }} />}
          {canEdit&&<button type="button"className="pm-btn pm-btn--primary"onClick={()=>piOpenEdit(inv)}> {t.pi_editBtn}</button>}
          {onStartReturn&&["confirmed","partial","paid"].includes(inv.status)&&<button type="button"className="pm-btn"onClick={()=>onStartReturn(inv)}> {bnL?"রিটার্ন":"Return"}</button>}
          {canPay&&<button type="button"className="pm-btn"onClick={()=>piGoToMakePayment(inv)}>{t.pi_makePayment}</button>}
          {canCancel&&<button type="button"className="pm-btn pm-btn--danger"onClick={()=>piCancelInv(inv)}>{bnL?"বাতিল":"Cancel"}</button>}
          {canDel&&<button type="button"className="pm-btn pm-btn--danger"onClick={()=>piDelete(inv)}> {bnL?"মুছুন":"Delete"}</button>}
          {canCancel&&inv.status!=="draft"&&<span className="si-hint">{bnL?"মুছতে চাইলে আগে বাতিল করুন (স্টক ঠিক থাকবে)":"To delete, cancel first (keeps stock correct)"}</span>}
        </div>
      </div>
    );
  }

  // ══════ FORM VIEW ══════
  if (wideDesktop) return (
    <div style={docWinFrameStyle(piWin.max)}>
      <style>{SI_CSS}</style>
      <div onDoubleClick={piWin.toggleMax} style={docWinTitleChrome(piWin.max)}>
        <strong style={{ color: "#c2410c" }}>PURCHASE INVOICE{piInvoiceNo?` — ${piInvoiceNo}`:""}</strong>
        <WindowButtons win={piWin} lang={lang} light onClose={()=>{ void piLeaveFormToList(); }} />
      </div>
      <div className="s4-doc-desktop-shell">
      <PiSuspendedNotice t={t} bnL={bnL} show={piSuspendedNotice} onDiscard={piDiscardSuspended} />
      <PurchaseInvoiceDesktopForm
        lang={lang} t={t} shopId={shopId} shop={shop} products={products} vendors={pickVendors} invoices={invoices}
        form={piForm} setField={piUpd} lines={piLines} setLines={setPiLines} current={piCurrent} setCurrent={setPiCurrent}
        totals={totals} paid={paid} balance={balance}
        invoiceNo={piInvoiceNo} editInvoiceId={editInvoiceId} saving={piSaving} nameRef={piNameRef} qtyRef={piQtyRef}
        helpers={{ piCalcLine, piFmt2, piN2, PI_PAY_METHODS, PI_STATUSES, PI_UNITS, emptyCurrent:piEmptyCurrent }}
        purchaseOptions={purchaseOpts} baseCurrency={piBaseCur} onSaveOptions={isOwner ? savePurchaseOptions : undefined}
        sourceNote={piSource ? `${piSource.kind==="grn" ? (bnL?"মাল গ্রহণ থেকে":"From Goods Received") : (bnL?"পারচেজ অর্ডার থেকে":"From Purchase Order")}: ${piSource.no}${piSource.kind==="po" ? (bnL?" — যে পণ্য আসেনি, লাইন মুছুন; সেভ করলে আলাদা অর্ডারে যাবে":" — delete lines that did not arrive; saving moves them to a new order") : ""}` : ""}
        onSelectProduct={piSelectProduct} onChangeCurrentUnit={piChangeCurrentUnit} onAddCurrent={piAddCurrentItem} onDelLine={piDelLine}
        onPickVendor={(v)=>{ piPickVendor(v); piEarlyDuplicateCheck({ vendorId:v.id, vendorName:v.vendorName }); }} onCheckDuplicate={piEarlyDuplicateCheck}
        onConfirm={piConfirm} onSaveDraft={piSaveDraft}
        onClose={()=>{ void piLeaveFormToList(); }}
        onNew={()=>{ void Promise.resolve(piLeaveUnsavedOk()).then((ok)=>{ if (ok) piOpenNew({ forceBlank: true, keepHeld: true }); }); }}
        onOpenInvoice={piOpenFromDesktop}
        canEditInvoice={piCanEditInv}
        onCancelInvoice={(isOwner||can("deletePurchase")) ? async (inv)=>{ if (await piCancelInv(inv)) setPiView("detail"); } : undefined}
        onDeleteInvoice={(isOwner||can("deletePurchase")) ? (inv)=>piDelete(inv) : undefined}
        canPrint={isOwner||can("printPurchase")}
        onOpenProductMaster={onOpenProductMaster}
        onProductPatched={onProductPatched}
        toast={toast}
        billReturns={billReturns}
      />
      </div>
    </div>
  );

  const pmInputStyle = piMobile
    ? { width:"100%", height:42, padding:"6px 10px", border:"1px solid #cbd5e1", borderRadius:8, background:"#fff", color:"#07101c", font:"15px Tahoma, Arial, sans-serif", outline:"none", boxSizing:"border-box" }
    : { width:"100%", height:20, padding:"1px 4px", border:"1px solid #8797a9", borderRadius:0, background:"#fff", color:"#07101c", font:"11px Tahoma, Arial, sans-serif", outline:"none", boxSizing:"border-box" };
  const fPanel = (title, children, extra) => (
    <fieldset className="pm-panel">
      <legend className="pm-panel-legend">{title}{extra}</legend>
      <div className="si-panel-body">{children}</div>
    </fieldset>
  );
  const fRow = (label, control) => (
    <div className="pm-form-row"><label className="pm-label">{label}</label>{control}</div>
  );
  const fField = (label, control) => (
    <div className="si-field"><label className="pm-label">{label}</label>{control}</div>
  );
  const closeForm = ()=>{ void piLeaveFormToList(); };
  const priorDoc = editInvoiceId ? invoices.find(inv=>inv.id===editInvoiceId) : null;
  const enterAdd = (e)=>{ if (e.key==="Enter") piAddCurrentItem(); };

  return (
    <div ref={piRootRef} className="si-root"style={piRootStyle}>
      <style>{PM_CSS}</style>
      <style>{SI_CSS}</style>

      <div className="pm-reference-title">
        <strong style={{ color:piAccent }}>{editInvoiceId?(bnL?"ক্রয় ইনভয়েস এডিট":"EDIT PURCHASE INVOICE"):(bnL?"নতুন ক্রয় ইনভয়েস":"NEW PURCHASE INVOICE")}</strong>
        <span>{piInvoiceNo}</span>
      </div>
      <PiSuspendedNotice t={t} bnL={bnL} show={piSuspendedNotice} onDiscard={piDiscardSuspended} />
      {onScanBill && (
        <button type="button"className="pm-btn"onClick={onScanBill} style={{ margin:"8px 10px 0", minHeight:piMobile?40:28 }}>
           {bnL?"বিল স্ক্যান":"Scan Bill"}
        </button>
      )}

      <div className="si-body">
        {fPanel(`${t.pi_invoiceNo} & ${t.pi_date}`, <>
          <div className="si-grid2">
            {fField(t.pi_invoiceNo, <div className="si-val is-strong"style={{ color:piAccent, fontFamily:"Consolas, monospace" }}>{piInvoiceNo}</div>)}
            {fField(bnL?"এন্ট্রি তারিখ":"Entry Date", <DateField className="pm-input"value={piForm.entryDate||piToday()} onChange={e=>piUpd("entryDate",e.target.value)} />)}
          </div>
          <div className="si-grid2">
            {fField(<>{t.pi_supplierInvoiceNo} <span style={{ color:"#b91c1c" }}>*</span></>,
              <input className="pm-input"style={piForm.supplierInvoiceNo.trim()?undefined:{ borderColor:"#b91c1c" }} placeholder={t.pi_supplierInvoiceNoPh} value={piForm.supplierInvoiceNo} onChange={e=>piUpd("supplierInvoiceNo",e.target.value)} onBlur={()=>piEarlyDuplicateCheck()} />)}
            {(purchaseOpts.refNo||piForm.refNo)
              ? fField("Ref. No", <input className="pm-input"value={piForm.refNo||""} onChange={e=>piUpd("refNo",e.target.value)} placeholder={bnL?"PO / চালান নং":"PO / challan no"} />)
              : <div />}
          </div>
          {(purchaseOpts.multiCurrency||piForm.currency)&&fRow(bnL?"মুদ্রা":"Currency", (
            <div style={{ display:"flex", gap:4 }}>
              <select className="pm-input"style={{ flex:1 }} value={piForm.currency||""} onChange={e=>{ piUpd("currency",e.target.value); if (!e.target.value) piUpd("exchangeRate",""); }}>
                <option value="">{piBaseCur}</option>
                {CURRENCIES.filter(([c])=>c!==piBaseCur).map(([c,label])=><option key={c} value={c}>{label}</option>)}
              </select>
              {isForeign(piForm, piBaseCur)&&<input className="pm-input"style={{ flex:1 }} inputMode="decimal"value={piForm.exchangeRate||""} onChange={e=>piUpd("exchangeRate",e.target.value)} placeholder={`1 ${piForm.currency} = ? ${piBaseCur}`} />}
            </div>
          ))}
          {isForeign(piForm, piBaseCur)&&<div className="si-hint"style={{ marginLeft:0 }}>{bnL?`দাম ${piForm.currency}-এ লিখুন; সেভের সময় ${piBaseCur}-এ বদলে stock আর হিসাবে যাবে।`:`Enter prices in ${piForm.currency}; they are converted to ${piBaseCur} for stock and accounts when saved.`}</div>}
        </>)}

        {fPanel(` ${t.pi_vendor}`, <>
          {vendors.length>0&&(
            <div ref={vendorSearchRef} style={{ position:"relative" }}>
              <div style={{ display:"flex", gap:3 }}>
                <input className="pm-input"style={{ flex:1 }} autoComplete="off"
                  placeholder={bnL?"ভেন্ডর খুঁজুন (নাম / কোড / মোবাইল)...":"Search vendor (name / code / mobile)..."}
                  value={vendorSearchQ}
                  onChange={e=>{ setVendorSearchQ(e.target.value); setVendorDropOpen(true); if(!e.target.value.trim()){ piUpd("vendorId",""); piUpd("vendorName",""); piUpd("vendorMobile",""); piUpd("vendorAddress",""); piUpd("vendorTrn",""); } }}
                  onFocus={()=>setVendorDropOpen(true)} />
                {piForm.vendorId&&<button type="button"className="pm-btn-secondary"title="Clear vendor"onClick={piClearVendor}>✕</button>}
                <button type="button"className="pm-btn-secondary"onClick={()=>setVendorDropOpen(o=>!o)}>▾</button>
              </div>
              {piForm.vendorId&&!vendorDropOpen&&(
                <div className="si-paid-box"style={{ marginTop:3 }}><span> {piForm.vendorName}</span></div>
              )}
              {vendorDropOpen&&(
                <div className="si-box"style={{ position:"absolute", top:"100%", left:0, right:0, zIndex:999, maxHeight:240, boxShadow:"0 6px 18px rgba(0,0,0,0.25)" }}>
                  {filteredVendorOpts.length===0
                    ? <div className="si-empty">{bnL?"কোনো ভেন্ডর পাওয়া যায়নি":"No vendors found"}</div>
                    : filteredVendorOpts.map(v=>(
                      <button key={v.id} type="button"className="si-mrow"style={{ display:"block", width:"100%", textAlign:"left", padding:"5px 7px", border:0, borderBottom:"1px solid #cbd5e1", background:piForm.vendorId===v.id?"#dbeafe":"#fff", font:"inherit", cursor:"pointer" }}
                        onClick={()=>{ piPickVendor(v); piEarlyDuplicateCheck({ vendorId:v.id, vendorName:v.vendorName }); }}>
                        <div className="si-strong">{v.vendorName}{piForm.vendorId===v.id?" ✓":""}</div>
                        <div className="si-muted"style={{ display:"flex", gap:8, flexWrap:"wrap" }}>
                          {v.vendorCode&&<span style={{ fontFamily:"Consolas, monospace" }}>{v.vendorCode}</span>}
                          {v.city&&<span> {v.city}</span>}
                        </div>
                      </button>
                    ))}
                </div>
              )}
            </div>
          )}
          <div className="si-grid2">
            {fField(t.pi_date, <DateField className="pm-input"value={piForm.invoiceDate} onChange={e=>piUpd("invoiceDate",e.target.value)} onBlur={()=>piEarlyDuplicateCheck()} />)}
            {/* the TRN printed on the supplier's bill (input VAT falls back to it when the supplier master has none) */}
            {fField(bnL?"সাপ্লায়ারের TRN":"Supplier TRN", <input className="pm-input"inputMode="numeric"value={piForm.vendorTrn||""} placeholder={bnL?"বিলে যেমন আছে":"As on the bill"}
              style={(()=>{ const d=String(piForm.vendorTrn||"").replace(/\s/g,""); return d&&!/^\d{15}$/.test(d)?{ borderColor:"#b45309" }:undefined; })()}
              title={bnL?"UAE TRN সাধারণত ১৫ সংখ্যার":"A UAE TRN is usually 15 digits"} onChange={e=>piUpd("vendorTrn",e.target.value)} />)}
          </div>
          {/* which godown the goods go into (W01) - only when the shop has one besides the main location */}
          {(()=>{ const locs=billLocationsOf(shop); return hasGodowns(locs)&&fRow(bnL?"কোন গুদামে ঢুকবে":"Into warehouse / godown",
            <select className="pm-input"value={billLocationId(piForm, locs)} onChange={e=>piUpd("locationId",e.target.value)}>
              {locs.map(l=><option key={l.id} value={l.id}>{locationPath(locs, l.id, bnL)}</option>)}
            </select>); })()}
          {!piForm.vendorId&&fRow(<>{bnL?"নাম":"Name"} <span style={{ color:"#b91c1c" }}>*</span></>,
            <input className="pm-input"style={piForm.vendorName.trim()?undefined:{ borderColor:"#b91c1c" }} placeholder={t.pi_vendorManual} value={piForm.vendorName} onChange={e=>{ piUpd("vendorName",e.target.value); if (piForm.vendorId) piUpd("vendorId",""); }} />)}
        </>)}

        {fPanel(` ${t.pi_items}`, <>
          <div className="si-entry">
            {fField(t.pi_itemName, (
              <ProductTypeaheadInput
                products={products}
                value={piCurrent.name}
                onChange={(value)=>setPiCurrent((p)=>({ ...p, name:value, productId:null }))}
                onSelectProduct={piSelectProduct}
                field="name"
                inputRef={piNameRef}
                placeholder={t.pi_itemName}
                th={PM_TH}
                lang={lang}
                onKeyDown={enterAdd}
                style={{ ...pmInputStyle, fontWeight:700 }}
              />
            ))}
            <div className="si-grid2">
              {fField("Code / Model", (
                <ProductTypeaheadInput
                  products={products}
                  value={piCurrent.code}
                  onChange={(value)=>setPiCurrent((p)=>({ ...p, code:value }))}
                  onSelectProduct={piSelectProduct}
                  field="code"
                  placeholder="Code / Model"
                  th={PM_TH}
                  lang={lang}
                  onKeyDown={enterAdd}
                  style={pmInputStyle}
                />
              ))}
              {fField(t.pi_brand, <input className="pm-input"value={piCurrent.brand} onChange={e=>setPiCurrent(p=>({...p,brand:e.target.value}))} />)}
            </div>
            {piCurrent.productId && <StockBadge product={products.find(pr=>pr.id===piCurrent.productId)} products={products} shopId={shopId} shop={shop} refreshKey={invoices.length} lang={lang} />}
            {piCurrent.productId && (
              <ProductInvoiceEntryInfo
                product={products.find((pr) => pr.id === piCurrent.productId)}
                lang={lang}
                fmt={piFmt2}
                canSeeCost={canManagePurchase || can("manageProducts")}
              />
            )}
            <div className="si-grid3"style={{ gridTemplateColumns:"minmax(0,1fr) minmax(0,1fr) minmax(0,1fr)" }}>
              {fField(t.pi_qty, <input className="pm-input"style={{ textAlign:"center" }} inputMode="decimal"placeholder="0"value={piCurrent.qty}
                ref={piQtyRef} onChange={e=>setPiCurrent(p=>({...p,qty:e.target.value}))} onKeyDown={enterAdd} />)}
              {fField(t.pi_unit, (
                <select className="pm-input"value={piCurrent.unit} onChange={e=>piChangeCurrentUnit(e.target.value)}>
                  {siUnitOptionsFor(products.find(pr=>pr.id===piCurrent.productId), piCurrent.unit).map(u=><option key={u} value={u}>{u}</option>)}
                </select>
              ))}
              {fField(t.pi_unitCost, <input className="pm-input"style={{ fontWeight:700 }} inputMode="decimal"placeholder="0.00"disabled={piCurrent.free===true} value={piCurrent.free===true?"0":piCurrent.unitCost}
                onChange={e=>setPiCurrent(p=>({...p,unitCost:e.target.value}))} onKeyDown={enterAdd} />)}
            </div>
            <div className="si-grid3"style={{ gridTemplateColumns:"62px 74px 56px minmax(0,1fr)" }}>
              {fField(t.pi_discPerc, <input className="pm-input"inputMode="decimal"placeholder="0"value={piCurrent.discountPerc} onChange={e=>setPiCurrent(p=>({...p,discountPerc:e.target.value}))} />)}
              {fField(bnL?"ছাড় (টাকা)":"Dis Amt", <input className="pm-input"inputMode="decimal"placeholder="0.00"value={piCurrent.discountFlat||""} disabled={piN2(piCurrent.discountPerc)>0} onChange={e=>setPiCurrent(p=>({...p,discountFlat:e.target.value}))} />)}
              {fField("VAT%", <input className="pm-input"inputMode="decimal"placeholder="5"value={piCurrent.taxPerc} onChange={e=>setPiCurrent(p=>({...p,taxPerc:e.target.value}))} />)}
              {fField(` ${t.pi_salePrice}`, <input className="pm-input"style={{ color:"#15803d", fontWeight:700 }} inputMode="decimal"placeholder={t.pi_salePricePh} value={piCurrent.salePrice}
                onChange={e=>setPiCurrent(p=>({...p,salePrice:e.target.value}))} onKeyDown={enterAdd} />)}
            </div>
            <div style={{ display:"flex", gap:4, alignItems:"center" }}>
              <label className="pm-label"style={{ display:"flex", alignItems:"center", gap:3, whiteSpace:"nowrap" }} title={bnL?"ফ্রি আইটেম: দাম ০, স্টক বাড়ে, প্রোডাক্টের শেষ কেনা দাম বদলায় না":"Free item: cost 0, stock comes in, the product's last purchase cost is not changed"}>
                <input type="checkbox"checked={piCurrent.free===true} onChange={(e)=>{ const on=e.target.checked; setPiCurrent(p=>withFree(p, on, "purchase")); }} />
                {bnL?"ফ্রি":"Free"}
              </label>
              <button type="button"className="pm-btn pm-btn--primary"style={{ flex:1, minHeight:piMobile?38:24 }} onClick={piAddCurrentItem}>
                {piEditLineId ? (bnL?"আপডেট করুন":"Update Item") : (bnL?"পণ্য যোগ করুন":"Add Item")}
              </button>
              {piEditLineId&&<button type="button"className="pm-btn-secondary"style={{ minHeight:piMobile?38:24 }} onClick={()=>{ setPiEditLineId(null); setPiCurrent(piEmptyCurrent()); }}>{bnL?"বাদ":"Cancel"}</button>}
              {(piN2(piCurrent.qty)>0&&piN2(piCurrent.unitCost)>0)&&(
                <b style={{ color:piAccent, whiteSpace:"nowrap" }}>= {t.cur} {piFmt2(piCalcLine(piCurrent).total)}</b>
              )}
            </div>
          </div>
          {piLines.length===0
            ? <div className="pm-hint"style={{ textAlign:"center" }}>{bnL?"↑ উপরে পণ্য যোগ করুন":"↑ Add items above"}</div>
            : <PiItemsTable items={piLines} lang={lang} onEdit={piEditLine} onDelete={piDelLine} editId={piEditLineId} />}
        </>, piLines.length>0 ? ` (${piLines.length})` : "")}

        {fPanel(` ${t.pi_summary}`, <>
          <div className="si-total-row"><span>{t.pi_subtotal}</span><b>{t.cur} {piFmt2(totals.sub)}</b></div>
          {totals.disc>0&&<div className="si-total-row"><span>{t.pi_totalDiscount}</span><b style={{ color:"#b91c1c" }}>- {t.cur} {piFmt2(totals.disc)}</b></div>}
          {totals.tax>0&&<div className="si-total-row"><span>{t.pi_totalTax}</span><b style={{ color:"#0e7490" }}>+ {t.cur} {piFmt2(totals.tax)}</b></div>}
          <div className="si-total-row"><span>{bnL?"সমন্বয় (+/-)":"Adjustment (+/-)"}</span>
            <input className="pm-input" inputMode="decimal" placeholder="+ / -" style={{ width:110, textAlign:"right" }} value={piForm.adjustment||""} onChange={e=>piUpd("adjustment", e.target.value)} /></div>
          <div className="si-total-row is-grand"><span>{t.pi_grandTotal}</span><span style={{ color:piAccent }}>{t.cur} {piFmt2(totals.grand)}</span></div>
        </>)}

        {fPanel(` ${t.pi_payment}`, <>
          {fRow(bnL?"পেমেন্টের ধরন":"Payment method", (
            <select className="pm-input"value={piForm.paymentMethod} onChange={e=>{
              const key = e.target.value;
              setPiForm(p=>({ ...p, paymentMethod:key, ...(p.paymentMethod==="cash"&&key!=="cash" ? { amountPaid:"" } : {}), ...(isInvoiceBankPayMethod(key) ? {} : { paymentBank:"" }) }));
            }}>
              {Object.entries(PI_PAY_METHODS).map(([key,pm])=><option key={key} value={key}>{pm.icon} {pm[lang]}</option>)}
            </select>
          ))}
          {isInvoiceBankPayMethod(piForm.paymentMethod) && fRow(bnL ? "ব্যাংক অ্যাকাউন্ট" : "Bank account", (
            <InvoiceBankSelect
              lang={lang}
              method={piForm.paymentMethod}
              value={piForm.paymentBank}
              shop={shop}
              showLabel={false}
              className="pm-input"
              onChange={(v) => piUpd("paymentBank", v)}
            />
          ))}
          {piForm.paymentMethod==="cash" ? (
            <div className="si-paid-box"><span> {bnL?"নগদে সম্পূর্ণ পরিশোধিত":"Fully paid (cash)"}</span><span>{t.cur} {piFmt2(totals.grand)}</span></div>
          ) : (
            <>
              {fRow(t.pi_amountPaid, (
                <div style={{ display:"flex", gap:4 }}>
                  <input className="pm-input"inputMode="decimal"placeholder="0.00"value={piForm.amountPaid} onChange={e=>piUpd("amountPaid",e.target.value)} />
                  {totals.grand>0&&<button type="button"className="pm-btn-secondary"onClick={()=>piUpd("amountPaid",piFmt2(totals.grand))}>{bnL?"পুরো":"Full"}</button>}
                </div>
              ))}
              {totals.grand>0&&<div className={`si-paid-box${balance>0.01?" is-due":""}`}><span>{t.pi_balanceDue}</span><span>{t.cur} {piFmt2(balance)}</span></div>}
            </>
          )}
          {piForm.paymentMethod !== "cash" && !isForeign(piForm, piBaseCur) && (() => {
            const avail = partyReturnCredit(billReturns, piForm.vendorId, piForm.vendorName);
            const priorAdv = editInvoiceId ? piN2(invoices.find((inv) => inv.id === editInvoiceId)?.advanceApplied) : 0;
            const addCap = Math.max(0, totals.grand - priorAdv);
            if (!(Math.min(avail, addCap) > 0.009)) return null;
            return (
              <PartyAdvanceApply
                available={avail}
                apply={!!piForm.applyPartyAdvance}
                applyAmount={piForm.partyAdvanceAmt}
                billTotal={addCap}
                lang={lang}
                cur={t.cur || "AED"}
                onToggle={(on, maxUse) => {
                  if (on) {
                    setPiForm((p) => ({
                      ...p,
                      amountPaidBeforeAdvance: p.amountPaid,
                      applyPartyAdvance: true,
                      partyAdvanceAmt: String(maxUse),
                      amountPaid: (() => {
                        const next = Math.max(piN2(p.amountPaid), priorAdv + maxUse);
                        return next ? piFmt2(next) : "";
                      })(),
                    }));
                  } else {
                    setPiForm((p) => ({
                      ...p,
                      applyPartyAdvance: false,
                      partyAdvanceAmt: "",
                      amountPaid: p.amountPaidBeforeAdvance ?? "",
                      amountPaidBeforeAdvance: "",
                    }));
                  }
                }}
                onAmountChange={(v) => {
                  const use = advanceUseAmount(true, v, avail, addCap);
                  setPiForm((p) => {
                    const base = p.amountPaidBeforeAdvance != null && p.amountPaidBeforeAdvance !== ""
                      ? piN2(p.amountPaidBeforeAdvance) : piN2(p.amountPaid);
                    const next = Math.max(base, priorAdv + use);
                    return { ...p, partyAdvanceAmt: v, amountPaid: next ? piFmt2(next) : "" };
                  });
                }}
              />
            );
          })()}
        </>)}

        {fPanel(` ${t.pi_note}`, (
          <textarea className="pm-input"placeholder={t.pi_notePh} value={piForm.note} onChange={e=>piUpd("note",e.target.value)} />
        ))}
      </div>

      <div className="si-actions si-sticky-actions">
        <button type="button"className="pm-btn pm-btn--primary"onClick={piConfirm} disabled={piSaving}>{piSaving?"...":t.pi_confirm}</button>
        {(!priorDoc || priorDoc.status==="draft")&&<button type="button"className="pm-btn"onClick={piSaveDraft} disabled={piSaving}>{t.pi_saveDraft}</button>}
        <button type="button"className="pm-btn-secondary"onClick={closeForm}>{t.pi_cancelForm}</button>
      </div>
    </div>
  );
}
