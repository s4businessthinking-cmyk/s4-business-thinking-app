import { ownPayMode, payModeFromValue, payModeOptionValue, payModeValue, rateBoxBlur, rateBoxChange, rateBoxValue } from "../settings/optionRules.js";
import { shopOptionsOf } from "../settings/shopOptions.js";
import { rateApiOf } from "../reports/fxRates.js";
import { billMoney } from "../returns/returnApplied.js";
import { batchExpirySettingsOf } from "../inventory/batchExpiry.js";
import { AutoTA, PI_VOUCHER_METHODS } from "../shared/appShared.jsx";
import { DocDateRange, DocListSummary, DocStatusPills } from "../components/DocListFilters.jsx";
import PendingBillsPanel from "../components/PendingBillsPanel.jsx";
import BatchPickModal from "./BatchPickModal";
import PartyPickerWindow, { CUSTOMER_PICKER_COLS } from "../components/PartyPickerWindow.jsx";
import { MinimizedChip, WindowButtons } from "../components/WindowChrome.jsx";
import { PM_CSS } from "../product-master/pmStyles";
import { PM_TH, SI_CSS } from "./siSkin.js";
import { docWinFrameStyle, docWinTitleChrome } from "./docDesktopLayout.js";
import ProductInvoiceEntryInfo from "./ProductInvoiceEntryInfo.jsx";
import { ProductTypeaheadInput } from "../components/ProductTypeaheadInput.jsx";
import { SI_PAY, siCalcLine, siCalcTotals, siFmt2, siInvoiceExtras, siIsSettledPay, siN2, siR2, siSettledPayLabel, siUnitOptionsFor } from "./salesInvoiceShared.js";
import InvoiceBankSelect from "../ledger/InvoiceBankSelect.jsx";
import { isInvoiceBankPayMethod } from "../ledger/invoiceBankPay.js";
import SalesInvoiceDesktopForm, { fmtDate } from "./SalesInvoiceDesktopForm.jsx";
import { SiCustomerPicker } from "./SiCustomerPicker.jsx";
import { SiItemsTable } from "./SiItemsTable.jsx";
import StockBadge from "../inventory/StockBadge.jsx";
import { groupInvoicesByParty } from "../invoices/PartyFolderList.jsx";
import { itemBaseQty } from "../inventory/unitConversion";
import { printMoneyReceipt, qtIsExpired } from "./siHelpers.js";
import WhatsAppButton from "../share/WhatsAppButton.jsx";
import { normalizeAdjustments, reasonsFor, rowName } from "../masters/simpleMasters.js";
import { salesSpecs } from "../product-master/productSpecs";
import { billLocationId, hasGodowns } from "../inventory/billLocation.js";
import { locationPath } from "../inventory/stockLocations.js";
import DateField from "../components/DateField.jsx";
import PartyAdvanceApply, { advanceUseAmount } from "../components/PartyAdvanceApply.jsx";
import { partyReturnCredit } from "../returns/returnsDomain.js";
import { isForeignSale } from "./siForex.js";
import { invoiceStatusLabel } from "../invoices/invoiceSettleKind.js";
import { loadSiSuspended } from "./siSuspendedDraft.js";
import { withFree } from "../shared/freeLine.js";

function SiHeldNotice({ t, bnL, onDiscard, onContinue, show, list }) {
  if (!show) return null;
  return (
    <div className="pm-hint" style={{ margin: list ? "8px 0" : "8px 10px 0", padding: "10px 12px", border: "1px solid #f59e0b", background: "#fffbeb", borderRadius: 8, display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center", justifyContent: "space-between" }}>
      <span style={{ flex: "1 1 200px", color: "#92400e" }}>{t.si_heldBanner}</span>
      <div style={{ display: "flex", gap: 8 }}>
        {onContinue && (
          <button type="button" className="pm-btn pm-btn--primary" style={{ minHeight: 32 }} onClick={onContinue}>
            {t.bill_continueHeld || (bnL ? "চালিয়ে যান" : "Continue")}
          </button>
        )}
        <button type="button" className="pm-btn pm-btn--danger" style={{ minHeight: 32 }} onClick={onDiscard}>
          {t.pi_discardSuspended || "Discard"}
        </button>
      </div>
    </div>
  );
}

export function renderSiScreens({ listFilter = null, listReport = null, onPrintOptions = null, siLocations = [], siLocStock = null, STATUSES, balance, billReturns, bnL, branchLocked = false, canCancelInv, canCustBalance, canDiscount, canManageCustomers, canPrintInv = false, canSeeCost, canViewAllInvoices = false, cashReceiptWindow, customerPickerProps, customers, editInvId, formIsCash, formIsDelivery, formIsSettled, formIsTax, formPaid, invoices, isDN, isOwner, isQuote, isSO, kind, kpiCards, lang, ledgerWindow, mobileTypeOptions, onConvertQuote, onConvertToDN, onOpenProductMaster, onStartReturn, products, profile, receiptWindow, receipts, selInv, setCashReceiptWin, setLedgerWin, setReceiptWin, setShowCustPicker, setSiCurrent, setSiEditLineId, setSiForm, setSiGroupMode, setSiLines, setSiOpenParty, setSiPrintModal, setSiPrintPayAsk, setSiSearch, setSiVehicleQ, setSiRefQ, setSiStatusF, setSiView, shop, shopId, showCustPicker, siAccent, siAddCurrentItem, siBadge, siBatchAsk, siCanDeleteDoc, siCanEditDoc, siCancel, siChangeCurrentUnit, siConfirm, siCurrent, siDelLine, siDelete, siDocTitle, siDiscardSuspended, siEditLineId, siEmptyCurrent, siExpiredBadge, siFiltered, siFindProduct, siForm, siGroupMode, siInvoiceNo, siLeaveDetail, siLeaveFormToList, siLeaveMinOk, siLeaveUnsavedOk, siLightC, siLines, siLoading, siMatchedLines, siMobile, siNameRef, siCodeRef, siOpenEdit, siOpenFromDesktop, siOpenInvoice, siOpenNew, siOpenParty, siSuspendedResume, siPickCustomers, siPrint, siPrintAs, siPrintModal, siPrintPayAsk, siQtyRef, siQuickAddCustomer, siReminderForm, siOpenReminderForm, siRequestPrint, siSaveReminder, setSiReminderForm, siLoyalty = null, siWhatsAppDoc, siMoneyReceiptDoc, siRootRef, siRootStyle, siRowDue, siSaveDraft, siSaving, siSearch, siVehicleQ, siRefQ, siSelectCustomer, siSelectProduct, siStatusF, siUpd, siView, siWin, sourceQuote, t, team, toast, totals, user, wideDesktop }) {
  // money received vs return credit on a bill (returns/returnApplied.js billMoney)
  const liveReturns = (billReturns||[]).filter(r=>r && r.status!=="cancelled" && !r.isDeleted && !r.deleted);
  const siHeldInStorage = kind === "sales" && !isQuote && !isDN && !!loadSiSuspended(shopId, kind);
  // Form banner only while actively resumed — not on blank/convert while Hold sits in storage.
  const siFormHeldNotice = siView === "form" && !editInvId && !!siSuspendedResume && siHeldInStorage;
  // Confirming a document opens a fresh form (or the detail view after an edit), so the print prompt
  // is rendered on every screen, not only on the list.
  const siPrintPrompt = canPrintInv&&siPrintModal&&(
      <div className="pm-backdrop"style={{ zIndex:10000, alignItems:"center" }}>
        <style>{PM_CSS}</style>
        <div className="pm-window"style={{ maxWidth:380 }} role="dialog"aria-modal="true">
          <div className="pm-window-title">
            <span> {isSO ? (bnL?"সেলস অর্ডার সেভ হয়েছে":"Sales order saved") : isQuote ? (bnL?"কোটেশন সেভ হয়েছে":"Quotation saved") : isDN ? (bnL?"ডেলিভারি নোট সেভ হয়েছে":"Delivery note saved") : (bnL?"ইনভয়েস সেভ হয়েছে":"Invoice saved")}</span>
            <button type="button"className="pm-window-close"onClick={()=>setSiPrintModal(null)}>✕</button>
          </div>
          <div className="pm-window-body">
            <div style={{ fontWeight:700, marginBottom:8 }}> {bnL?"প্রিন্ট করবেন?":"Print now?"}</div>
            <div className="si-total-row"><span>{t.si_invoiceNo}</span><b>{siPrintModal.invoiceNo}</b></div>
            <div className="si-total-row"><span>{t.si_customer}</span><b>{siPrintModal.customerName||"—"}</b></div>
            <div className="si-total-row is-grand"><span>{t.si_grandTotal}</span><b>{t.cur} {siFmt2(siPrintModal.grandTotal)}</b></div>
            <div className="pm-window-foot">
              <button type="button"className="pm-btn-secondary"onClick={()=>setSiPrintModal(null)}>{bnL?"না":"No"}</button>
              <button type="button"className="pm-btn pm-btn--primary"autoFocus onClick={()=>{ siPrint(siPrintModal); setSiPrintModal(null); }}> {bnL?"হ্যাঁ, প্রিন্ট":"Yes, print"}</button>
            </div>
          </div>
        </div>
      </div>
  );
  // Prefer the method already on the form. Cash used to always autoFocus — Enter then
  // saved credit bills as Paid, so owner saw Paid/Confirmed depending on whether Enter was hit.
  const preferPrintCredit = siForm?.paymentMethod === "credit";
  const siPrintPayPrompt = canPrintInv&&siPrintPayAsk&&(
      <div className="pm-backdrop"style={{ zIndex:10000, alignItems:"center" }}>
        <style>{PM_CSS}</style>
        <div className="pm-window"style={{ maxWidth:400 }} role="dialog"aria-modal="true">
          <div className="pm-window-title">
            <span> {bnL?"কীভাবে প্রিন্ট করবেন?":"Print as Cash or Credit?"}</span>
            <button type="button"className="pm-window-close"onClick={()=>setSiPrintPayAsk(false)}>✕</button>
          </div>
          <div className="pm-window-body">
            <div style={{ fontWeight:700, marginBottom:10 }}>{bnL?"এই বিল ক্যাশ না ক্রেডিট?":"Is this bill Cash or Credit?"}</div>
            <div className="pm-window-foot"style={{ display:"flex", gap:8, flexWrap:"wrap" }}>
              <button type="button"className="pm-btn-secondary"onClick={()=>setSiPrintPayAsk(false)}>{bnL?"বাতিল":"Cancel"}</button>
              <button type="button"className={preferPrintCredit ? "pm-btn pm-btn--primary" : "pm-btn"} style={preferPrintCredit ? undefined : { background:"#b45309", color:"#fff" }} autoFocus={preferPrintCredit} onClick={()=>siPrintAs("credit")}> {bnL?"ক্রেডিট":"Credit"}</button>
              <button type="button"className={preferPrintCredit ? "pm-btn" : "pm-btn pm-btn--primary"} style={preferPrintCredit ? { background:"#b45309", color:"#fff" } : undefined} autoFocus={!preferPrintCredit} onClick={()=>siPrintAs("cash")}> {bnL?"ক্যাশ":"Cash"}</button>
            </div>
          </div>
        </div>
      </div>
  );
  if (siView==="list" || (siView==="form" && siWin.min && wideDesktop)) {
    const groups = groupInvoicesByParty(siFiltered, { idField:"customerId", nameField:"customerName" });
    const openGroup = siGroupMode==="folders" && siOpenParty ? (groups.find(g=>g.key===siOpenParty) || null) : null;
    const allRows = openGroup ? openGroup.invoices : siFiltered;
    // Thousands of rows in one flat table makes the page heavy to open and scroll — cap it
    // (newest first, invoices are already sorted that way) and point to search/filter instead.
    const LIST_ROW_LIMIT = 300;
    const rows = !openGroup && allRows.length > LIST_ROW_LIMIT ? allRows.slice(0, LIST_ROW_LIMIT) : allRows;
    const rowsTruncated = rows.length < allRows.length;
    const cashName = bnL ? "ক্যাশ (নাম ছাড়া)" : "Cash (no name)";
    const groupName = (g) => g.isCash ? cashName : g.name;
    const rowsSum = allRows.reduce((a,inv)=>{
      if (!["cancelled","draft"].includes(inv.status)) { a.total += siN2(inv.grandTotal); a.due += siRowDue(inv); }
      if (inv.status==="draft") a.drafts += 1;
      return a;
    }, { total:0, due:0, drafts:0 });
    // sales orders / delivery notes: still to deliver / not invoiced of the shown documents (soList.js, dnList.js)
    const soSum = listReport ? listReport.totalsOf(allRows) : null;
    const soOf = (inv) => listReport?.byId?.get(inv.id) || null;
    const repDN = listReport?.kind==="delivery", repQT = listReport?.kind==="quotation";
    const RT = repQT
      ? { qty:["মেয়াদ","Validity"], val:["বিল হয়েছে","Billed"], qtyTip:["মেয়াদের আর কত দিন বাকি / কত দিন আগে শেষ","Days left / days since the quotation expired"], valTip:["রূপান্তরের পর যে ইনভয়েস হয়েছে তার মোট","Total of the invoice it became"],
          docs:["কোটেশন","quotation(s)"] }
      : repDN
      ? { qty:["ইনভয়েস বাকি","Not inv. qty"], val:["ইনভয়েস বাকি মূল্য","Not inv. value"], qtyTip:["এখনো ইনভয়েস হয়নি (পরিমাণ)","Not invoiced yet (quantity)"], valTip:["এখনো ইনভয়েস হয়নি (মূল্য, VAT ছাড়া)","Not invoiced yet (value, without VAT)"],
          pend:["ইনভয়েস বাকি","Not invoiced"], short:["বিল হয়নি","Not billed"], docs:["নোট","note(s)"] }
      : { qty:["বাকি পরিমাণ","Undeliv. qty"], val:["বাকি মূল্য","Undeliv. value"], qtyTip:["এখনো ডেলিভারি হয়নি (পরিমাণ)","Not delivered yet (quantity)"], valTip:["এখনো ডেলিভারি হয়নি (মূল্য)","Not delivered yet (value)"],
          pend:["ডেলিভারি বাকি","To deliver"], short:["কম গেছে","Short"], docs:["অর্ডার","order(s)"] };
    const rt = (k) => (bnL ? RT[k][0] : RT[k][1]);
    const shortText = (r) => `${rt("short")} ${r.shortQty}${r.shortValue>0?` (${siFmt2(r.shortValue)})`:""}`;
    const ageText = (r) => (r.ageDays!=null ? (bnL?`${r.ageDays} দিন ধরে বাকি`:`${r.ageDays} day(s) out`) : "");
    const validityText = (r) => (r.daysLeft==null ? "" : r.daysLeft<0 ? (bnL?`${-r.daysLeft} দিন আগে শেষ`:`expired ${-r.daysLeft}d ago`) : (bnL?`${r.daysLeft} দিন বাকি`:`${r.daysLeft}d left`));
    const pct = (v) => (v==null ? "-" : `${v}%`);
    const showParties = siGroupMode==="folders" && (!siMobile || !openGroup);
    const showInvoices = siGroupMode==="all" || !siMobile || !!openGroup;
    const newLabel = isSO ? (bnL?"+ নতুন সেলস অর্ডার":"+ New Sales Order") : isQuote ? (bnL?"+ নতুন কোটেশন":"+ New Quotation") : isDN ? (bnL?"+ নতুন ডেলিভারি নোট":"+ New Delivery Note") : (bnL?"+ নতুন ইনভয়েস":"+ New Invoice");
    const emptyText = isSO ? (bnL?"এখনো কোনো সেলস অর্ডার নেই":"No sales orders yet") : isQuote ? (bnL?"এখনো কোনো কোটেশন নেই":"No quotations yet") : isDN ? (bnL?"এখনো কোনো ডেলিভারি নোট নেই":"No delivery notes yet") : t.si_noInvoices;
    const matchBlock = (inv) => siMatchedLines(inv).map(({ it, net }, i)=>(
      <div key={i} className="si-match"> {it.name}{it.code?` · ${it.code}`:""} — {it.qty} {it.unit} × {siFmt2(net)}</div>
    ));
    return (
      <div ref={siRootRef} className="si-root"style={siRootStyle}>
        <style>{PM_CSS}</style>
        <style>{SI_CSS}</style>
        {siView==="form"&&siWin.min&&(
          <MinimizedChip lang={lang} onRestore={siWin.restore}
            title={`${isSO?"SALES ORDER":isQuote?"QUOTATION":isDN?"DELIVERY NOTE":"SALES INVOICE"} ${siInvoiceNo||""}`}
            onClose={()=>{ void siLeaveFormToList(); }} />
        )}
        {showCustPicker&&<SiCustomerPicker {...customerPickerProps} />}
        {siPrintPrompt}{siPrintPayPrompt}
        {receiptWindow}
        {cashReceiptWindow}
        {ledgerWindow}

        <div className="pm-reference-title">
          <strong style={{ color:siAccent }}>{siDocTitle}</strong>
          <span>
            {invoices.length} {bnL?"টি":"total"}
            {!canViewAllInvoices ? ` · ${bnL?"শুধু আমার":"Mine only"}` : ""}
          </span>
        </div>

        {kind === "sales" && !isQuote && !isDN && (
          <SiHeldNotice
            t={t}
            bnL={bnL}
            list
            show={siView === "list" && siHeldInStorage}
            onContinue={() => siOpenNew()}
            onDiscard={siDiscardSuspended}
          />
        )}

        <div className="si-toolbar">
          <button type="button"className="pm-btn pm-btn--primary"onClick={()=>{ void Promise.resolve(siLeaveMinOk()).then((ok)=>{ if (ok) siOpenNew(); }); }} disabled={siSaving}>
            {newLabel}{kind==="sales"&&!siMobile?" (F4)":""}
          </button>
          {kind==="sales"&&canCustBalance&&<button type="button"className="pm-btn-secondary"onClick={()=>setLedgerWin(true)}> {bnL?"কাস্টমার লেজার":"Customer Ledger"}</button>}
          {kind==="sales"&&<button type="button"className="pm-btn-secondary"onClick={()=>setReceiptWin({})}> {bnL?"রিসিট (টাকা গ্রহণ)":"Receipts"}</button>}
          {listReport&&canPrintInv&&<button type="button"className="pm-btn-secondary"onClick={()=>listReport.print(allRows)} disabled={!allRows.length}>{bnL?"প্রিন্ট":"Print"}</button>}
          {listReport&&canPrintInv&&<button type="button"className="pm-btn-secondary"onClick={()=>listReport.exportCsv(allRows)} disabled={!allRows.length}>Excel</button>}
          {listFilter?.kindSwitch&&(()=>{
            const toDelivery = listFilter.kindSwitch.value !== "delivery";
            return (
              <button type="button"className="pm-btn-secondary"
                onClick={()=>listFilter.kindSwitch.onChange(toDelivery?"delivery":"sales")}>
                {toDelivery ? (bnL?"ডেলিভারি নোট":"Delivery notes") : (bnL?"সেলস বিল":"Sales bills")}
              </button>
            );
          })()}
          {kind==="sales"&&(
            <div className="si-toolbar-quick">
              <input
                className="pm-input si-toolbar-input"
                value={siVehicleQ||""}
                onChange={(e)=>setSiVehicleQ(e.target.value)}
                placeholder={bnL?"গাড়ির নম্বর":"Vehicle number"}
                aria-label={bnL?"গাড়ি নং দিয়ে সার্চ":"Search by vehicle number"}
              />
              <input
                className="pm-input si-toolbar-input"
                value={siRefQ||""}
                onChange={(e)=>setSiRefQ(e.target.value)}
                placeholder={bnL?"রেফারেন্স নম্বর":"Reference number"}
                aria-label={bnL?"রেফারেন্স নং দিয়ে সার্চ":"Search by reference number"}
              />
            </div>
          )}
        </div>

        {invoices.length>0&&(
          <div className="si-kpis"style={kpiCards.length>4&&!siMobile?{ gridTemplateColumns:`repeat(${kpiCards.length}, minmax(0, 1fr))` }:undefined}>
            {kpiCards.map((k,i)=>(
              <div key={i} className="si-kpi"><span>{k.l}</span><b style={{ color:siLightC[k.c]||k.c }}>{k.pre}{k.v}</b></div>
            ))}
          </div>
        )}

        <div className="si-filters">
          <div className="si-search">
            <input className="pm-input"placeholder={t.si_searchPh} value={siSearch} onChange={e=>setSiSearch(e.target.value)} />
            {siSearch&&<button type="button"aria-label="Clear"onClick={()=>setSiSearch("")}>✕</button>}
          </div>
          {kind==="sales"&&listFilter&&(
            <button type="button" className={`pm-btn-secondary${listFilter.pending?" is-active":""}`} onClick={()=>listFilter.setPending(!listFilter.pending)} title={bnL?"বাকি বিল: দেওয়ার তারিখ ও কত দিন পেরিয়েছে":"Bills with money due, by due date"}>
              {bnL?"বাকি বিল":"Pending bills"} ({listFilter.pendingCount})
            </button>
          )}
          {!listFilter?.pending&&<DocStatusPills statuses={STATUSES} value={siStatusF} onChange={setSiStatusF} counts={listFilter?.counts} lang={lang} allLabel={t.si_allStatus} />}
          {listFilter && !listFilter.pending && <DocDateRange from={listFilter.from} to={listFilter.to} onFrom={listFilter.setFrom} onTo={listFilter.setTo} lang={lang} mobile={siMobile} />}
          <div className="si-pills">
            {[["folders", bnL?"নাম অনুযায়ী":"By name"], ["all", bnL?"সব":"All"]].map(([m,label])=>(
              <button key={m} type="button"className={`pm-btn-secondary${siGroupMode===m?" is-active":""}`} onClick={()=>{ setSiGroupMode(m); setSiOpenParty(null); }}>{label}</button>
            ))}
          </div>
        </div>
        {!listFilter?.pending&&<DocListSummary summary={listFilter?.summary} active={siStatusF!=="ALL"||!!listFilter?.from||!!listFilter?.to} lang={lang} cur={t.cur} fmt={siFmt2} />}
        {listFilter?.pending&&(
          <PendingBillsPanel kind="sales" invoices={invoices} lang={lang} cur={t.cur} fmt={siFmt2} canPrint={canPrintInv} shopName={shop?.companyName||""} mobile={siMobile}
            onOpen={siOpenInvoice}
            onPay={(inv)=>setReceiptWin({ partyId:inv.customerId||null, partyName:inv.customerName||"", invoiceId:inv.id })}
            canPayRow={(inv)=>!siIsSettledPay(inv.paymentMethod, inv.cashPartial)&&inv.paymentMethod!=="cash"&&["confirmed","partial"].includes(inv.status)} />
        )}

        <div className={`si-main${siGroupMode==="all" || siMobile ? " is-all" : ""}`} style={listFilter?.pending?{ display:"none" }:undefined}>
          {showParties&&(
            <div className="si-box">
              <table className="pm-table">
                <colgroup><col /><col style={{ width:siMobile?96:76 }} /><col style={{ width:siMobile?84:68 }} /></colgroup>
                <thead><tr><th>{t.si_customer}</th><th className="si-num">{bnL?"মোট":"Total"}</th><th className="si-num">{bnL?"বাকি":"Due"}</th></tr></thead>
                <tbody>
                  {!siMobile&&groups.length>0&&(
                    <tr className={`pm-clickable${!openGroup?" pm-selected":""}`} onClick={()=>setSiOpenParty(null)}>
                      <td className="si-strong">{bnL?"সব কাস্টমার":"All customers"} ({siFiltered.length})</td><td /><td />
                    </tr>
                  )}
                  {groups.map(g=>{
                    const stCounts = {};
                    g.invoices.forEach(inv=>{ stCounts[inv.status] = (stCounts[inv.status]||0)+1; });
                    return (
                    <tr key={g.key} className={`pm-clickable si-party-row${openGroup?.key===g.key?" pm-selected":""}`} onClick={()=>setSiOpenParty(g.key)}>
                      <td className="si-wrap">
                        {g.isCash?" ":""}{groupName(g)}
                        <div className="si-muted"style={{ fontWeight:400, fontSize:"0.9em" }}>
                          {g.invoices.length} {bnL?"টি":(g.invoices.length===1?"doc":"docs")}{g.lastDate?` · ${g.lastDate}`:""}
                        </div>
                        <div style={{ display:"flex", flexWrap:"wrap", gap:4, marginTop:3 }}>
                          {Object.keys(STATUSES).filter(st=>stCounts[st]).map(st=>(
                            <span key={st} style={{ fontSize:"0.78em", fontWeight:700, padding:"1px 6px", borderRadius:8, color:STATUSES[st]?.color, background:STATUSES[st]?.bg }}>
                              {STATUSES[st]?.[lang]||st}: {stCounts[st]}
                            </span>
                          ))}
                        </div>
                      </td>
                      <td className="si-num">{siFmt2(g.total)}</td>
                      <td className={`si-num${g.due>0.01?" si-due":""}`}>{g.due>0.01?siFmt2(g.due):"-"}</td>
                    </tr>
                    );
                  })}
                  {groups.length===0&&<tr><td colSpan={3} className="si-empty">{siLoading?"":invoices.length===0?emptyText:t.si_noResults}</td></tr>}
                </tbody>
              </table>
            </div>
          )}

          {showInvoices&&(
            <div className="si-box">
              {siMobile&&openGroup&&(
                <button type="button"className="pm-btn-secondary"style={{ width:"100%", minHeight:36, marginBottom:3 }} onClick={()=>setSiOpenParty(null)}>
                  ← {bnL?"সব কাস্টমার":"All customers"} · {groupName(openGroup)}
                </button>
              )}
              {rowsTruncated&&(
                <div className="si-hint"style={{ padding:"4px 8px" }}>
                  {bnL?`প্রথম ${rows.length}টি দেখানো হচ্ছে (মোট ${allRows.length}) — খুঁজে বা ফিল্টার করে কমান`:`Showing the latest ${rows.length} of ${allRows.length} — search or filter to narrow it down`}
                </div>
              )}
              {siLoading ? <div className="si-empty"></div>
                : invoices.length===0 ? <div className="si-empty">{emptyText}</div>
                : rows.length===0 ? <div className="si-empty"> {t.si_noResults}</div>
                : siMobile ? rows.map(inv=>{
                  const due = siRowDue(inv);
                  return (
                    <button key={inv.id} type="button"className="si-mrow"onClick={()=>siOpenInvoice(inv)}>
                      <div className="si-mrow-top">
                        <span style={{ color:siAccent }}>{inv.invoiceNo}</span>
                        <span>{siExpiredBadge(inv)}{siBadge(inv)}</span>
                      </div>
                      <div className="si-mrow-sub"><span>{inv.customerName||"—"}</span><b>{t.cur} {siFmt2(inv.grandTotal)}</b></div>
                      <div className="si-mrow-sub">
                        <span>{fmtDate(inv.invoiceDate)}{inv.createdByName?` · ${inv.createdByName}`:""}</span>
                        {due>0.01 ? <span className="si-due">{bnL?"বাকি":"Due"} {siFmt2(due)}</span>
                          : (isQuote||isDN)&&inv.convertedInvoiceNo ? <span style={{ color:"#15803d" }}>→ {inv.convertedInvoiceNo}</span> : null}
                      </div>
                      {repQT&&soOf(inv)&&(soOf(inv).daysLeft!=null||soOf(inv).billedValue>0)&&<div className="si-mrow-sub"><span style={soOf(inv).daysLeft<0?{ color:"#b91c1c" }:undefined}>{validityText(soOf(inv))}</span>{soOf(inv).billedValue>0&&<b>{rt("val")} {siFmt2(soOf(inv).billedValue)}</b>}</div>}
                      {soOf(inv)?.pendingQty>0&&<div className="si-mrow-sub"><span>{rt("pend")}: {soOf(inv).pendingQty}{soOf(inv).ageDays!=null?` · ${ageText(soOf(inv))}`:""}</span><b style={{ color:"#b45309" }}>{t.cur} {siFmt2(soOf(inv).pendingValue)}</b></div>}
                      {soOf(inv)?.shortQty>0&&<div className="si-mrow-sub"><span style={{ color:"#b45309" }}>{shortText(soOf(inv))}</span></div>}
                      {matchBlock(inv)}
                    </button>
                  );
                })
                : (
                  <table className="pm-table">
                    <colgroup>
                      <col style={{ width:96 }} /><col style={{ width:78 }} /><col style={{ width:140 }} />
                      {listReport&&<><col style={{ width:repQT?104:70 }} /><col style={{ width:92 }} /></>}
                      {Object.keys(STATUSES).map(st=><col key={st} style={{ width:74 }} />)}
                      {(isQuote||isDN) ? <col style={{ width:110 }} /> : <><col style={{ width:42 }} /><col style={{ width:84 }} /><col style={{ width:84 }} /></>}
                      <col style={{ width:88 }} />
                    </colgroup>
                    <thead>
                      <tr>
                        <th>{t.si_invoiceNo}</th><th>{t.si_date}</th><th>{t.si_customer}</th>
                        {listReport&&<><th className="si-num" title={rt("qtyTip")}>{rt("qty")}</th><th className="si-num" title={rt("valTip")}>{rt("val")}</th></>}
                        {Object.keys(STATUSES).map(st=><th key={st} className="si-center"style={{ textOverflow:"ellipsis" }} title={STATUSES[st]?.[lang]||st}>{STATUSES[st]?.[lang]||st}</th>)}
                        {(isQuote||isDN) ? <th>{isSO?(bnL?"ডেলিভারি / বিল":"Delivery / Bill"):isQuote?(bnL?"মেয়াদ / ইনভয়েস":"Valid / Invoice"):(bnL?"ইনভয়েস":"Invoice")}</th>
                          : <><th className="si-num">{bnL?"আইটেম":"Items"}</th><th className="si-num">{bnL?"মোট":"Total"}</th><th className="si-num">{bnL?"পরিশোধ":"Paid"}</th></>}
                        <th className="si-num">{(isQuote||isDN)?(bnL?"মোট":"Total"):(bnL?"বাকি":"Due")}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {rows.map(inv=>{
                        const due = siRowDue(inv);
                        const matches = matchBlock(inv);
                        return (
                          <tr key={inv.id} className="pm-clickable"onClick={()=>siOpenInvoice(inv)} title={inv.note||""}>
                            <td className="si-strong"style={{ color:siAccent }}>{inv.invoiceNo}</td>
                            <td>{fmtDate(inv.invoiceDate)}</td>
                            <td title={inv.customerName||""}>{inv.customerName||"—"}{matches}</td>
                            {repQT&&<><td className="si-num"style={soOf(inv)?.daysLeft<0?{ color:"#b91c1c" }:undefined}>{validityText(soOf(inv)||{})||"-"}</td><td className="si-num">{soOf(inv)?.billedValue>0?siFmt2(soOf(inv).billedValue):"-"}</td></>}
                            {listReport&&!repQT&&<><td className="si-num">{soOf(inv)?.pendingQty>0?soOf(inv).pendingQty:"-"}</td><td className="si-num"style={soOf(inv)?.pendingValue>0?{ color:"#b45309", fontWeight:700 }:undefined}>{soOf(inv)?.pendingValue>0?siFmt2(soOf(inv).pendingValue):"-"}</td></>}
                            {Object.keys(STATUSES).map(st=>(
                              <td key={st} className="si-center">
                                {inv.status===st && <span style={{ color:STATUSES[st]?.color, fontWeight:900, fontSize:12 }}>{invoiceStatusLabel(inv, lang, STATUSES) || STATUSES[st]?.[lang]||st}</span>}
                                {st==="open" && siExpiredBadge(inv)}
                              </td>
                            ))}
                            {(isQuote||isDN) ? (
                              <td>{inv.convertedInvoiceNo ? <span style={{ color:"#15803d" }}>→ {inv.convertedInvoiceNo}</span> : (isQuote ? (inv.validUntil||"-") : "-")}
                                {soOf(inv)?.shortQty>0&&<div style={{ color:"#b45309", fontSize:"0.85em" }}>{shortText(soOf(inv))}</div>}{soOf(inv)?.ageDays!=null&&soOf(inv).pendingQty>0&&<div className="si-muted"style={{ fontSize:"0.85em" }}>{ageText(soOf(inv))}</div>}</td>
                            ) : (
                              <>
                                <td className="si-num">{inv.items?.length||0}</td>
                                <td className="si-num si-strong">{siFmt2(inv.grandTotal)}</td>
                                <td className="si-num" title={kind==="sales"&&billMoney(inv, liveReturns).credit>0.009?(bnL?`রিটার্ন ক্রেডিট ${siFmt2(billMoney(inv, liveReturns).credit)} আলাদা`:`Return credit ${siFmt2(billMoney(inv, liveReturns).credit)} apart`):undefined}>{(()=>{ const paid = kind==="sales" ? billMoney(inv, liveReturns).paid : siN2(inv.amountPaid); return paid>0?siFmt2(paid):"-"; })()}</td>
                              </>
                            )}
                            <td className={`si-num${(isQuote||isDN)?" si-strong":due>0.01?" si-due":""}`}>
                              {(isQuote||isDN) ? siFmt2(inv.grandTotal) : due>0.01 ? siFmt2(due) : "-"}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                    {soSum&&rows.length>0&&(
                      <tfoot>
                        <tr className="si-strong">
                          {repQT ? <>
                          <td colSpan={3}>{bnL?`মোট · ${soSum.count}টি কোটেশন · খোলা ${soSum.open.count} · মেয়াদ শেষ ${soSum.expired.count}`:`Total · ${soSum.count} quotation(s) · ${soSum.open.count} open · ${soSum.expired.count} expired`}</td>
                          <td />
                          <td className="si-num">{siFmt2(soSum.converted.billedValue)}</td>
                          <td colSpan={Object.keys(STATUSES).length + 1}>{bnL?`রূপান্তর ${soSum.converted.count}টি · হার ${pct(soSum.rate)}`:`Converted ${soSum.converted.count} · rate ${pct(soSum.rate)}`}</td>
                          <td className="si-num">{siFmt2(soSum.open.value + soSum.expired.value + soSum.converted.value)}</td>
                          </> : <>
                          <td colSpan={3}>{bnL?`মোট · ${soSum.liveCount}টি ${RT.docs[0]}`:`Total · ${soSum.liveCount} ${RT.docs[1]}`}</td>
                          <td className="si-num">{soSum.pendingQty||"-"}</td>
                          <td className="si-num">{soSum.pendingValue>0?siFmt2(soSum.pendingValue):"-"}</td>
                          <td colSpan={Object.keys(STATUSES).length + 1}>{soSum.shortQty>0?shortText(soSum):""}</td>
                          <td className="si-num">{siFmt2(soSum.value)}</td>
                          </>}
                        </tr>
                      </tfoot>
                    )}
                  </table>
                )}
            </div>
          )}
        </div>

        <div className="si-statusbar">
          <span>{bnL?"দেখানো":"Showing"}: <b>{rows.length}</b>{openGroup?` · ${groupName(openGroup)}`:""}</span>
          <span>{bnL?"মোট":"Total"}: <b>{t.cur} {siFmt2(rowsSum.total)}</b></span>
          {soSum&&repQT&&<span>{bnL?"রূপান্তর":"Converted"}: <b>{soSum.converted.count} · {pct(soSum.rate)}</b> · {bnL?"মেয়াদ শেষ":"Expired"}: <b style={{ color:soSum.expired.count?"#b91c1c":undefined }}>{soSum.expired.count} · {t.cur} {siFmt2(soSum.expired.value)}</b></span>}
          {soSum&&!repQT&&<span>{rt("pend")}: <b style={{ color:soSum.pendingValue>0.009?"#b45309":undefined }}>{soSum.pendingQty} · {t.cur} {siFmt2(soSum.pendingValue)}</b></span>}
          {!isQuote&&!isDN&&<span>{bnL?"বাকি":"Due"}: <b style={{ color:rowsSum.due>0.01?"#b91c1c":undefined }}>{t.cur} {siFmt2(rowsSum.due)}</b></span>}
          {rowsSum.drafts>0&&<span style={{ color:"#b45309" }}>{bnL?`${rowsSum.drafts}টি ড্রাফট মোটে ধরা হয়নি`:`${rowsSum.drafts} draft(s) not counted in totals`}</span>}
        </div>
      </div>
    );
  }

  // ══ DETAIL ══
  if (siView==="detail"&&selInv) {
    const inv=invoices.find(x=>x.id===selInv.id)||selInv;
    const isTax       = inv.invoiceType==="tax";
    const isInvSettled = siIsSettledPay(inv.paymentMethod, inv.cashPartial);
    const isInvCash   = inv.paymentMethod==="cash";
    const isInvDelivery = inv.invoiceType==="delivery";
    const { sub, disc, vat, grand, adjustment, roundOff, loyaltyRedeem } = siCalcTotals(inv.items||[], isTax&&!isInvDelivery, siInvoiceExtras(inv));
    const bal=grand-siN2(inv.amountPaid);
    const canEdit=siCanEditDoc(inv);
    // settled cash/bank/card is always fully paid → no mark paid button; "partial cash"tracks a real balance instead
    const canPay=!isQuote&&!isInvSettled&&!isInvCash&&["confirmed","partial"].includes(inv.status);
    const canPayCash=!isQuote&&isInvCash&&inv.cashPartial&&["confirmed","partial"].includes(inv.status);
    const canConvert=!!onConvertQuote&&((isQuote&&["draft","open"].includes(inv.status)&&!qtIsExpired(inv))||(isDN&&inv.status==="confirmed"));
    const related = kind==="sales" ? receipts.filter(r=>(r.allocations||[]).some(a=>a.invoiceId===inv.id)) : [];
    const paidOnBill = kind!=="sales" || ["draft","cancelled"].includes(inv.status) ? 0 : siR2(siN2(inv.amountPaid)
      - related.filter(r=>r.status!=="cancelled").reduce((s,r)=>s+siN2((r.allocations||[]).find(a=>a.invoiceId===inv.id)?.amount),0)
      - billReturns.filter(r=>r.status!=="cancelled"&&r.invoiceId===inv.id).reduce((s,r)=>s+siN2(r.appliedToInvoice),0));
    const typeLabel = { regular:t.si_regular, tax:t.si_tax, delivery:t.si_delivery }[inv.invoiceType] || inv.invoiceType || "-";
    const vRow = (label, value, opts={}) => (
      <div className="pm-form-row">
        <label className="pm-label">{label}</label>
        <div className={`si-val${opts.strong?" is-strong":""}`} style={opts.color?{ color:opts.color }:undefined}>{value}</div>
      </div>
    );
    const redeemPts = Math.max(0, Math.floor(siN2(inv.loyaltyRedeemPoints)));
    const totalRows = [
      [t.si_subtotal, siFmt2(sub)],
      ...(disc>0?[[t.si_totalDiscount, `- ${siFmt2(disc)}`, "#b91c1c"]]:[]),
      ...(vat>0?[["VAT", `+ ${siFmt2(vat)}`, "#0e7490"]]:[]),
      ...(adjustment?[[`${bnL?"সমন্বয়":"Adjustment"}${inv.adjustmentReason?` (${inv.adjustmentReason})`:""}`, `${adjustment>0?"+":"-"} ${siFmt2(Math.abs(adjustment))}`]]:[]),
      ...(roundOff?[["Round Off", `${roundOff>0?"+":"-"} ${siFmt2(Math.abs(roundOff))}`]]:[]),
      ...(loyaltyRedeem>0.009?[[`${bnL?"লয়্যালটি রিডিম":"Loyalty redeem"}${redeemPts?` (${redeemPts} pts)`:""}`, `- ${siFmt2(loyaltyRedeem)}`, "#166534"]]:[]),
    ];
    const back = () => siLeaveDetail();
    return (
      <div ref={siRootRef} className="si-root"style={siRootStyle}>
        {siPrintPrompt}{siPrintPayPrompt}
        <style>{PM_CSS}</style>
        <style>{SI_CSS}</style>
        {receiptWindow}
        {cashReceiptWindow}

        <div className="pm-reference-title">
          <strong style={{ color:siAccent }}>{siDocTitle} — {inv.invoiceNo}</strong>
          <span>{siExpiredBadge(inv)}{siBadge(inv)}</span>
        </div>

        <div className="si-body">
          <div className="si-cols">
            <fieldset className="pm-panel">
              <legend className="pm-panel-legend">{bnL?"ডকুমেন্ট":"Document"}</legend>
              <div className="si-panel-body">
                {vRow(t.si_invoiceNo, inv.invoiceNo, { strong:true, color:siAccent })}
                {vRow(t.si_date, inv.invoiceDate ? fmtDate(inv.invoiceDate) : "-")}
                {!isQuote&&!isDN&&vRow(t.si_invoiceType, typeLabel)}
                {isQuote&&!isSO&&vRow(bnL?"মেয়াদ":"Valid until", `${inv.validUntil||"—"}${qtIsExpired(inv)?(bnL?" (মেয়াদ শেষ)":" (Expired)"):""}`, { color:qtIsExpired(inv)?"#b91c1c":undefined })}
                {isSO&&vRow(bnL?"ডেলিভারির তারিখ":"Delivery by", inv.validUntil||"—")}
                {!isSO&&inv.salesOrderNo&&vRow(bnL?"সেলস অর্ডার":"Sales Order", inv.salesOrderNo, { color:"#0e7490" })}
                {inv.jobOrderNo&&vRow(bnL?"জব কার্ড":"Job Card", inv.jobOrderNo, { color:"#c2410c" })}
                {!isSO&&inv.deliveryNoteId&&vRow(bnL?"ডেলিভারি নোট":"Delivery Note", inv.deliveryNoteNo, { color:"#7e22ce" })}
                {!isSO&&!inv.deliveryNoteId&&(inv.deliveryNoteNo||inv.vehicleNo)&&vRow(t.si_deliverySection, [inv.deliveryNoteNo, inv.vehicleNo].filter(Boolean).join(" · "))}
                {inv.refNo&&vRow(bnL?"রেফারেন্স নং":"Reference Number", inv.refNo)}
                {(isQuote||isDN)&&inv.convertedInvoiceNo&&vRow(isSO&&inv.status==="delivered"?(bnL?"ডেলিভারি নোট":"Delivery Note"):(bnL?"ইনভয়েস":"Invoice"), inv.convertedInvoiceNo, { strong:true, color:"#15803d" })}
                {!isQuote&&inv.quotationNo&&vRow(bnL?"কোটেশন":"Quotation", inv.quotationNo, { color:"#b45309" })}
                {inv.salesmanName&&vRow(bnL?"সেলসম্যান":"Salesman", inv.salesmanName)}
                {vRow(t.si_createdBy, inv.createdByName||"-")}
              </div>
            </fieldset>
            <fieldset className="pm-panel">
              <legend className="pm-panel-legend">{t.si_customer}</legend>
              <div className="si-panel-body">
                {vRow(bnL?"নাম":"Name", inv.customerName||"—", { strong:true })}
                {(()=>{ const code = inv.customerCode || (customers||[]).find(c=>c.id===inv.customerId)?.customerCode; return code ? vRow(bnL?"কোড":"Code", code) : null; })()}
                {vRow(bnL?"মোবাইল":"Mobile", inv.customerMobile||"-")}
                {vRow(bnL?"ঠিকানা":"Address", inv.customerAddress||"-")}
                {(isTax||inv.customerTrn)&&vRow("TRN", inv.customerTrn||"-")}
                {!isQuote&&!isDN&&siN2(inv.creditDays)>0&&vRow(bnL?"বাকির দিন":"Credit Days", inv.creditDays)}
                {inv.note&&<div className="si-note"> {inv.note}</div>}
              </div>
            </fieldset>
          </div>

          <fieldset className="pm-panel">
            <legend className="pm-panel-legend"> {t.si_items} ({inv.items?.length||0})</legend>
            <div className="si-panel-body">
              <SiItemsTable items={inv.items||[]} lang={lang} isTax={isTax&&!isInvDelivery} showDisc={!isInvDelivery} />
            </div>
          </fieldset>

          <div className="si-cols">
            <fieldset className="pm-panel">
              <legend className="pm-panel-legend">{t.si_summary}</legend>
              <div className="si-panel-body">
                {totalRows.map(([l,v,c],i)=>(
                  <div key={i} className="si-total-row"><span>{l}</span><b style={c?{ color:c }:undefined}>{t.cur} {v}</b></div>
                ))}
                <div className="si-total-row is-grand"><span>{t.si_grandTotal}</span><span style={{ color:siAccent }}>{t.cur} {siFmt2(grand)}</span></div>
              </div>
            </fieldset>
            {!isQuote&&!isDN&&(
              <fieldset className="pm-panel">
                <legend className="pm-panel-legend"> {t.si_payment}</legend>
                <div className="si-panel-body">
                  <div className="si-total-row"><span>{t.si_paymentMethod}</span><b>{String(inv.paymentModeName||"").trim() || `${SI_PAY[inv.paymentMethod]?.icon||""} ${SI_PAY[inv.paymentMethod]?.[lang]||"-"}`}</b></div>
                  {isInvSettled ? (
                    <div className="si-paid-box"><span> {siSettledPayLabel(inv.paymentMethod, lang)}</span><span>{t.cur} {siFmt2(inv.amountPaid||grand)}</span></div>
                  ) : !isInvDelivery && (
                    <>
                      {(()=>{ const m = billMoney(inv, liveReturns); return (<>
                        <div className="si-total-row"><span>{t.si_amountPaid}</span><b style={{ color:"#15803d" }}>{t.cur} {siFmt2(m.paid)}</b></div>
                        {m.credit>0.009&&<div className="si-total-row"><span>{bnL?"রিটার্ন ক্রেডিট (বাকি থেকে কাটা)":"Return credit (taken off the bill)"}</span><b>{t.cur} {siFmt2(m.credit)}</b></div>}
                      </>); })()}
                      <div className={`si-paid-box${bal>0.01?" is-due":""}`}><span>{t.si_balanceDue}</span><span>{t.cur} {siFmt2(Math.max(0,bal))}</span></div>
                    </>
                  )}
                  {related.length>0&&(
                    <div className="pm-table-wrap"style={{ marginTop:3 }}>
                      <table className="pm-table">
                        <colgroup><col /><col style={{ width:80 }} /><col style={{ width:84 }} /></colgroup>
                        <thead><tr><th> {bnL?"রিসিট":"Receipt"}</th><th>{t.si_date}</th><th className="si-num">{bnL?"টাকা":"Amount"}</th></tr></thead>
                        <tbody>
                          {related.map(r=>{
                            const amt=(r.allocations||[]).find(a=>a.invoiceId===inv.id)?.amount||0;
                            const off=r.status==="cancelled";
                            return (
                              <tr key={r.id} className="pm-clickable"style={off?{ opacity:0.55 }:undefined} onClick={()=>setReceiptWin({ viewId:r.id })}>
                                <td>{r.receiptNo} {PI_VOUCHER_METHODS[r.method]?.icon||""}{off?(bnL?" (বাতিল)":" (cancelled)"):""}</td>
                                <td>{r.receiptDate}</td>
                                <td className="si-num si-strong"style={off?{ textDecoration:"line-through" }:{ color:"#15803d" }}>{siFmt2(amt)}</td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              </fieldset>
            )}
          </div>
        </div>

        <div className="si-actions">
          <button type="button"className="pm-btn-secondary"onClick={back}>← {bnL?"তালিকা":"List"}</button>
          {canPrintInv&&<button type="button"className="pm-btn pm-btn--primary"onClick={()=>siRequestPrint(inv)}> {bnL?"প্রিন্ট":"Print"}</button>}
          {canPrintInv&&(isQuote||isSO)&&onPrintOptions&&<button type="button"className="pm-btn-secondary"onClick={onPrintOptions}> {bnL?"প্রিন্ট অপশন":"Print Options"}</button>}
          {canPrintInv&&inv.status!=="draft"&&siWhatsAppDoc&&<WhatsAppButton lang={lang} toast={toast} build={()=>siWhatsAppDoc(inv)} />}
          {paidOnBill>0.01&&<button type="button"className="pm-btn"onClick={()=>printMoneyReceipt(inv, paidOnBill, shop, lang)} title={bnL?"বিলের সাথে নেওয়া টাকার রশিদ":"Receipt for the money taken with this bill"}> {bnL?"মানি রিসিট":"Money Receipt"}</button>}
          {paidOnBill>0.01&&siMoneyReceiptDoc&&<WhatsAppButton lang={lang} toast={toast} label={bnL?"রিসিট WhatsApp":"Receipt WhatsApp"} build={()=>siMoneyReceiptDoc(inv, paidOnBill)} />}
          {canConvert&&isSO&&onConvertToDN&&<button type="button"className="pm-btn"onClick={()=>onConvertToDN(inv)}> {bnL?"ডেলিভারি নোট বানান":"Make Delivery Note"}</button>}
          {canConvert&&<button type="button"className="pm-btn"onClick={()=>onConvertQuote(inv)}> {bnL?"ইনভয়েসে রূপান্তর":"Convert to Invoice"}</button>}
          {canEdit&&<button type="button"className="pm-btn"onClick={()=>siOpenEdit(inv)}> {bnL?"এডিট":"Edit"}</button>}
          <button type="button"className="pm-btn-secondary"onClick={()=>siOpenReminderForm(inv)}> {bnL?"রিমাইন্ডার":"Remind me"}</button>
          {kind==="sales"&&onStartReturn&&["confirmed","partial","paid"].includes(inv.status)&&<button type="button"className="pm-btn"onClick={()=>onStartReturn(inv)}> {bnL?"রিটার্ন":"Return"}</button>}
          {canPay&&kind==="sales"&&<button type="button"className="pm-btn"onClick={()=>setReceiptWin({ partyId:inv.customerId||null, partyName:inv.customerName||"", invoiceId:inv.id })}> {bnL?"টাকা গ্রহণ":"Receive Payment"}</button>}
          {canPayCash&&kind==="sales"&&<button type="button"className="pm-btn"onClick={()=>setCashReceiptWin({ partyId:inv.customerId||null, partyName:inv.customerName||"", invoiceId:inv.id })}> {bnL?"ক্যাশ রিসিট ভাউচার":"Cash Receipt Voucher"}</button>}
          {canCancelInv&&["confirmed","partial","paid","draft","open"].includes(inv.status)&&<button type="button"className="pm-btn pm-btn--danger"onClick={()=>siCancel(inv)}>{bnL?"বাতিল":"Cancel"}</button>}
          {siCanDeleteDoc(inv)&&<button type="button"className="pm-btn pm-btn--danger"onClick={()=>siDelete(inv)}> {bnL?"মুছুন":"Delete"}</button>}
          {isOwner&&!["draft","cancelled"].includes(inv.status)&&<span className="si-hint">{bnL?"মুছতে চাইলে আগে বাতিল করুন (স্টক ঠিক থাকবে)":"To delete, cancel first (keeps stock correct)"}</span>}
          {!canEdit&&!isOwner&&["confirmed","paid","partial"].includes(inv.status)&&related.some(r=>r.status!=="cancelled")&&(
            <span className="si-hint">{bnL?"টাকা নেওয়া হয়েছে — এডিট করতে আগে রিসিট বাতিল করুন":"Payment received — cancel the receipt first to edit"}</span>
          )}
        </div>
        {siReminderForm&&siReminderForm.invoiceId===inv.id&&(
          <fieldset className="pm-panel"style={{ margin:"0 0 6px" }}>
            <legend className="pm-panel-legend"> {bnL?"রিমাইন্ডার সেট করুন":"Set a reminder"}</legend>
            <div className="si-panel-body"style={{ gap:6 }}>
              <div className="si-grid2">
                <DateField className="pm-input"value={siReminderForm.date} onChange={e=>setSiReminderForm(p=>({ ...p, date:e.target.value }))} />
                <input type="time"className="pm-input"value={siReminderForm.time} onChange={e=>setSiReminderForm(p=>({ ...p, time:e.target.value }))} />
              </div>
              <input className="pm-input"placeholder={bnL?"নোট (ঐচ্ছিক)":"Note (optional)"} value={siReminderForm.note} onChange={e=>setSiReminderForm(p=>({ ...p, note:e.target.value }))} />
              <div style={{ display:"flex", gap:6 }}>
                <button type="button"className="pm-btn pm-btn--primary"disabled={!siReminderForm.date} onClick={siSaveReminder}> {bnL?"সেভ করুন":"Save"}</button>
                <button type="button"className="pm-btn-secondary"onClick={()=>setSiReminderForm(null)}>{bnL?"বাতিল":"Cancel"}</button>
              </div>
            </div>
          </fieldset>
        )}
      </div>
    );
  }

  // ══ FORM ══
  if (wideDesktop) return (
    <div style={docWinFrameStyle(siWin.max)}>
      {siPrintPrompt}{siPrintPayPrompt}
      <div onDoubleClick={siWin.toggleMax} style={docWinTitleChrome(siWin.max)}>
        <strong style={{ color: isSO ? "#0e7490" : isQuote ? "#b45309" : isDN ? "#6d28d9" : "#064e22" }}>{isSO?"SALES ORDER":isQuote?"QUOTATION":isDN?"DELIVERY NOTE":"SALES INVOICE"}{siInvoiceNo?` — ${siInvoiceNo}`:""}</strong>
        <WindowButtons win={siWin} lang={lang} light onClose={()=>{ void siLeaveFormToList(); }} />
      </div>
      {siBatchAsk&&<BatchPickModal lang={lang} product={siBatchAsk.product} choices={siBatchAsk.choices} day={siForm?.invoiceDate||""} soonDays={batchExpirySettingsOf(shop).soonDays} onPick={c=>siBatchAsk.resolve(c)} onClose={()=>siBatchAsk.resolve(null)} />}
      {showCustPicker&&(
        <PartyPickerWindow title="Select Customer"columns={CUSTOMER_PICKER_COLS} items={siPickCustomers} lang={lang}
          partyWord="customer"modalId="customer-picker"
          onPick={(c)=>{ siSelectCustomer(c); setTimeout(()=>siNameRef.current?.focus(), 60); }}
          onClose={()=>{ setShowCustPicker(false); setTimeout(()=>siNameRef.current?.focus(), 30); }}
          onQuickAdd={canManageCustomers ? siQuickAddCustomer : null} />
      )}
      <style>{SI_CSS}</style>
      <div className="s4-doc-desktop-shell">
      <SiHeldNotice t={t} bnL={bnL} show={siFormHeldNotice} onDiscard={siDiscardSuspended} />
      <SalesInvoiceDesktopForm
        baseCurrency={String(shop?.currency || "AED").trim().toUpperCase() || "AED"} rateApi={rateApiOf(shop)}
        lang={lang} t={t} shopId={shopId} shop={shop} products={products} customers={siPickCustomers} onSelectCustomer={siSelectCustomer} team={team} invoices={invoices} loyalty={siLoyalty}
        form={siForm} setField={siUpd} lines={siLines} setLines={setSiLines} current={siCurrent} setCurrent={setSiCurrent} billLocations={siLocations} locStock={siLocStock}
        totals={totals} formPaid={formPaid} balance={balance}
        invoiceNo={siInvoiceNo} editInvId={editInvId} saving={siSaving} nameRef={siNameRef} codeRef={siCodeRef} qtyRef={siQtyRef}
        helpers={{ siCalcLine, siFmt2, siN2, siUnitOptionsFor, SI_PAY, SI_STATUSES:STATUSES, emptyCurrent:siEmptyCurrent }}
        kind={kind}
        sourceQuoteNo={sourceQuote?.invoiceNo||""}
        sourceIsDN={sourceQuote?.docKind==="delivery"}
        sourceKind={sourceQuote?.docKind||""}
        onConvertQuote={(isQuote||isDN)&&onConvertQuote ? (inv)=>{ void Promise.resolve(siLeaveUnsavedOk()).then((ok)=>{ if (ok) onConvertQuote(inv); }); } : undefined}
        onConvertToDN={isSO&&onConvertToDN ? (inv)=>{ void Promise.resolve(siLeaveUnsavedOk()).then((ok)=>{ if (ok) onConvertToDN(inv); }); } : undefined}
        onSelectProduct={siSelectProduct} onChangeCurrentUnit={siChangeCurrentUnit} onAddCurrent={siAddCurrentItem} onDelLine={siDelLine}
        onOpenCustomerPicker={()=>setShowCustPicker(true)}
        onConfirm={siConfirm} onSaveDraft={siSaveDraft}
        onClose={()=>{ void siLeaveFormToList(); }}
        onNew={()=>{ void Promise.resolve(siLeaveUnsavedOk()).then((ok)=>{ if (ok) siOpenNew(null, "", null, { forceBlank: true, keepHeld: true }); }); }}
        onOpenInvoice={siOpenFromDesktop}
        canEditInvoice={siCanEditDoc}
        onCancelInvoice={canCancelInv ? async (inv)=>{ if (await siCancel(inv)) setSiView("detail"); } : undefined}
        onDeleteInvoice={(inv)=>{ if (siCanDeleteDoc(inv)) siDelete(inv); }}
        canDeleteInvoice={siCanDeleteDoc}
        canDiscount={canDiscount}
        canSeeCost={canSeeCost}
        onPrintInvoice={canPrintInv ? (inv)=>siRequestPrint(inv) : undefined}
        onPrintOptions={canPrintInv&&(isQuote||isSO) ? onPrintOptions : undefined}
        whatsAppDoc={canPrintInv ? siWhatsAppDoc : undefined}
        adjustmentReasons={reasonsFor(normalizeAdjustments(shop?.adjustmentReasons), "sales").map((a)=>({ id:a.id, name:rowName(a, bnL) }))}
        onOpenProductMaster={onOpenProductMaster}
        toast={toast}
        billReturns={billReturns}
        onOpenReminder={siOpenReminderForm}
        reminderForm={siReminderForm}
        onChangeReminder={setSiReminderForm}
        onSaveReminder={siSaveReminder}
        onCloseReminder={()=>setSiReminderForm(null)}
        branchLocked={branchLocked}
        user={user}
        profile={profile}
      />
      </div>
    </div>
  );


  const pmInputStyle = siMobile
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
  const formTitle = isSO
    ? (editInvId?(bnL?"সেলস অর্ডার এডিট":"EDIT SALES ORDER"):(bnL?"নতুন সেলস অর্ডার":"NEW SALES ORDER"))
    : isQuote
    ? (editInvId?(bnL?"কোটেশন এডিট":"EDIT QUOTATION"):(bnL?"নতুন কোটেশন":"NEW QUOTATION"))
    : isDN
    ? (editInvId?(bnL?"ডেলিভারি নোট এডিট":"EDIT DELIVERY NOTE"):(bnL?"নতুন ডেলিভারি নোট":"NEW DELIVERY NOTE"))
    : (editInvId?(bnL?"ইনভয়েস এডিট":"EDIT SALES INVOICE"):(bnL?"নতুন সেলস ইনভয়েস":"NEW SALES INVOICE"));
  const selectedType = mobileTypeOptions.find(([type])=>type===siForm.invoiceType);
  // Options (settings/shopOptions.js) on the mobile bill form, the same switches the desktop form follows
  const mobileOpts = shopOptionsOf(shop);
  const mobileRateIncl = mobileOpts.salePriceVatInclusive && formIsTax && !formIsDelivery;
  const priceCols = formIsTax&&!formIsDelivery ? (canDiscount?"minmax(0,1fr) 70px 62px":"minmax(0,1fr) 62px") : (!formIsDelivery&&canDiscount ? "minmax(0,1fr) 70px" : "1fr");
  const summaryRows = [
    [t.si_subtotal, siFmt2(totals.sub)],
    ...(totals.disc>0?[[t.si_totalDiscount, `- ${siFmt2(totals.disc)}`, "#b91c1c"]]:[]),
    ...(totals.vat>0?[["VAT", `+ ${siFmt2(totals.vat)}`, "#0e7490"]]:[]),
    ...(totals.adjustment?[[bnL?"সমন্বয়":"Adjustment", `${totals.adjustment>0?"+":"-"} ${siFmt2(Math.abs(totals.adjustment))}`]]:[]),
    ...(totals.roundOff?[["Round Off", `${totals.roundOff>0?"+":"-"} ${siFmt2(Math.abs(totals.roundOff))}`]]:[]),
    ...(totals.loyaltyRedeem>0.009?[[`${bnL?"লয়্যালটি রিডিম":"Loyalty redeem"}${siN2(siForm.loyaltyRedeemPts)?` (${Math.floor(siN2(siForm.loyaltyRedeemPts))} pts)`:""}`, `- ${siFmt2(totals.loyaltyRedeem)}`, "#166534"]]:[]),
  ];
  const closeForm = ()=>{ void siLeaveFormToList(); };

  return (
    <div ref={siRootRef} className="si-root"style={siRootStyle}>
      {siPrintPrompt}{siPrintPayPrompt}
      <style>{PM_CSS}</style>
      {siBatchAsk&&<BatchPickModal lang={lang} product={siBatchAsk.product} choices={siBatchAsk.choices} day={siForm?.invoiceDate||""} soonDays={batchExpirySettingsOf(shop).soonDays} onPick={c=>siBatchAsk.resolve(c)} onClose={()=>siBatchAsk.resolve(null)} />}
      <style>{SI_CSS}</style>
      {showCustPicker&&<SiCustomerPicker {...customerPickerProps} />}

      <div className="pm-reference-title">
        <strong style={{ color:siAccent }}>{formTitle}{sourceQuote?` (${sourceQuote.invoiceNo})`:""}</strong>
        <span>{siInvoiceNo}</span>
      </div>
      <SiHeldNotice t={t} bnL={bnL} show={siFormHeldNotice} onDiscard={siDiscardSuspended} />

      <div className="si-body">
        {mobileTypeOptions.length>1&&fPanel(t.si_invoiceType, <>
          <select className="pm-input"value={siForm.invoiceType} onChange={e=>siUpd("invoiceType",e.target.value)}>
            {mobileTypeOptions.map(([type,icon,label])=><option key={type} value={type}>{icon} {label}</option>)}
          </select>
          {selectedType&&<div className="pm-hint">{selectedType[3]}</div>}
        </>)}

        {fPanel(`${t.si_invoiceNo} & ${t.si_date}`, <>
          <div className="si-grid2">
            {fField(t.si_invoiceNo, <div className="si-val is-strong"style={{ color:siAccent, fontFamily:"Consolas, monospace" }}>{siInvoiceNo}</div>)}
            {fField(t.si_date, <DateField className="pm-input"value={siForm.invoiceDate} onChange={e=>siUpd("invoiceDate",e.target.value)} />)}
          </div>
          {/* which godown the goods leave from (W01) - only when the shop has one besides the main location */}
          {!isQuote&&hasGodowns(siLocations)&&(()=>{ const locId=billLocationId(siForm, siLocations); const here=siCurrent.productId?siLocStock?.qtyAt(locId, siCurrent.productId):null; return fRow(bnL?"কোন গুদাম থেকে যাবে":"From warehouse / godown", <>
            <select className="pm-input"value={locId} onChange={e=>siUpd("locationId",e.target.value)}>
              {siLocations.map(l=><option key={l.id} value={l.id}>{locationPath(siLocations, l.id, bnL)}</option>)}
            </select>
            {here!=null&&<div style={{ fontSize:12, fontWeight:700, color:here>0?"#15803d":"#b45309" }}>{bnL?"এখানে আছে":"Qty here"}: {parseFloat(Number(here).toFixed(2))}</div>}
          </>); })()}
          {isQuote&&(
            <div className="si-grid2">
              {fField(isSO?(bnL?"ডেলিভারির তারিখ":"Delivery by"):(bnL?"মেয়াদ":"Valid Until"), <DateField className="pm-input"value={siForm.validUntil||""} onChange={e=>siUpd("validUntil",e.target.value)} />)}
              <div />
            </div>
          )}
        </>)}

        {fPanel(t.si_customer, <>
          <button type="button"className="pm-btn"style={{ width:"100%", minHeight:siMobile?36:24, textAlign:"left" }} onClick={()=>setShowCustPicker(true)}>
            {siForm.customerId ? ` ${siForm.customerName} — ${bnL?"বদলান":"change"}` : ` ${t.si_selectCustomer}`}
          </button>
          {!siForm.customerId&&fRow(bnL?"নাম":"Name", <input className="pm-input"placeholder={t.si_customerManual} value={siForm.customerName} onChange={e=>{
            siUpd("customerName",e.target.value);
            if (siForm.customerId) ["customerId","customerMobile","customerAddress","customerTrn","customerType","creditDays"].forEach(f=>siUpd(f,""));
          }} />)}
        </>)}

        {fPanel(` ${t.si_items}`, <>
          <div className="si-entry">
            {fField(t.si_itemName, (
              <ProductTypeaheadInput
                products={products}
                value={siCurrent.name}
                onChange={(value)=>setSiCurrent((p)=>({ ...p, name:value, productId:null }))}
                onSelectProduct={siSelectProduct}
                field="name"
                inputRef={siNameRef}
                placeholder={t.si_itemName}
                th={PM_TH}
                lang={lang}
                onKeyDown={(e)=>e.key==="Enter"&&siAddCurrentItem()}
                style={{ ...pmInputStyle, fontWeight:700 }}
              />
            ))}
            <div className="si-grid2">
              {fField("Code / Model", (
                <ProductTypeaheadInput
                  products={products}
                  value={siCurrent.code}
                  onChange={(value)=>setSiCurrent((p)=>({ ...p, code:value }))}
                  onSelectProduct={siSelectProduct}
                  field="code"
                  placeholder="Code / Model"
                  th={PM_TH}
                  lang={lang}
                  inputRef={siCodeRef}
                  onKeyDown={(e)=>e.key==="Enter"&&siAddCurrentItem()}
                  style={pmInputStyle}
                />
              ))}
              {fField(t.si_brand, <input className="pm-input"value={siCurrent.brand} onChange={e=>setSiCurrent(p=>({...p,brand:e.target.value}))} />)}
            </div>
            {siCurrent.productId && !isQuote && (()=>{
              const prod = siFindProduct(siCurrent.productId);
              const inBill = [...siLines.filter(it=>it.productId===siCurrent.productId && it.id!==siEditLineId), siCurrent].reduce((sum,it)=>sum+itemBaseQty(it, prod),0);
              return <StockBadge product={prod} products={products} shopId={shopId} shop={shop} refreshKey={invoices.length} lang={lang} extraQty={editInvId ? 0 : inBill} />;
            })()}
            {siCurrent.productId && (
              <ProductInvoiceEntryInfo
                product={siFindProduct(siCurrent.productId)}
                lang={lang}
                fmt={siFmt2}
                canSeeCost={canSeeCost && !mobileOpts.hideCostInSales}
                showMrp={mobileOpts.showMrpInSales}
              />
            )}
            {siCurrent.productId && (()=>{
              const spec = salesSpecs(siFindProduct(siCurrent.productId));
              return spec ? (
                <div style={{ margin:"6px 0", padding:"6px 10px", background:"#fff8db", border:"1px solid #e6c65c", borderRadius:6, fontSize:13, fontWeight:700, color:"#5b4300", lineHeight:1.5 }}>
                   {spec}
                </div>
              ) : null;
            })()}
            {siCurrent.productId && (siForm.customerId || String(siForm.customerName||"").trim()) && (()=>{
              const custName = String(siForm.customerName||"").trim().toLowerCase();
              const history = invoices
                .filter(inv => inv.id!==editInvId && !["cancelled","draft"].includes(inv.status)
                  && (siForm.customerId ? inv.customerId===siForm.customerId : !inv.customerId && String(inv.customerName||"").trim().toLowerCase()===custName))
                .flatMap(inv => (inv.items||[]).filter(it=>it.productId===siCurrent.productId).map(it=>({ inv, it })))
                .sort((a,b)=>String(b.inv.invoiceDate||"").localeCompare(String(a.inv.invoiceDate||"")))
                .slice(0,3);
              if (!history.length) return <div className="pm-hint"> {bnL?"এই কাস্টমারকে আগে এই পণ্য বিক্রি হয়নি":"Not sold to this customer before"}</div>;
              return (
                <div className="si-history">
                  <div className="pm-label"style={{ color:"#15803d" }}> {bnL?"এই কাস্টমারকে আগের দাম (চাপ দিলে বসবে)":"Previous price to this customer (tap to use)"}</div>
                  {history.map(({ inv, it }, i)=>{
                    const { disc, gross } = siCalcLine(it, false);
                    const qty = siN2(it.qty);
                    const net = qty>0 ? (gross - disc)/qty : siN2(it.unitPrice);
                    return (
                      <button key={i} type="button"
                        onClick={()=>setSiCurrent(p=>({ ...p, unit:it.unit||p.unit, unitPrice:String(it.unitPrice??p.unitPrice), discountPerc:String(it.discountPerc??p.discountPerc??"0") }))}>
                        <span className="si-muted">{fmtDate(inv.invoiceDate)} · {inv.invoiceNo}</span>
                        <b style={{ color:"#15803d", whiteSpace:"nowrap" }}>{siFmt2(qty)} {it.unit||""} × {t.cur} {siFmt2(net)}</b>
                      </button>
                    );
                  })}
                </div>
              );
            })()}
            <div className="si-grid2">
              {fField(t.si_qty, <input className="pm-input"style={{ textAlign:"center" }} inputMode="decimal"placeholder="1"value={siCurrent.qty}
                ref={siQtyRef}
                onChange={e=>setSiCurrent(p=>({...p,qty:e.target.value}))}
                onKeyDown={e=>e.key==="Enter"&&siAddCurrentItem()} />)}
              {fField(t.si_unit, (
                <select className="pm-input"value={siCurrent.unit} onChange={e=>siChangeCurrentUnit(e.target.value)}>
                  {siUnitOptionsFor(siFindProduct(siCurrent.productId), siCurrent.unit).map(u=><option key={u} value={u}>{u}</option>)}
                </select>
              ))}
            </div>
            <div className="si-grid3"style={{ gridTemplateColumns:priceCols }}>
              {fField(`${t.si_unitPrice}${mobileRateIncl?" [Incl]":""} (${t.cur})`, <input className="pm-input"style={{ fontWeight:700 }} inputMode="decimal"placeholder="0.00"disabled={siCurrent.free===true} value={rateBoxValue(siCurrent, mobileRateIncl)}
                aria-label={mobileRateIncl?"Rate [Incl]":"Rate"} title={mobileRateIncl?(bnL?"VAT সহ দাম লিখুন - লাইনে VAT ছাড়া রেট সেভ হয়":"Type the price with VAT - the line keeps the rate without VAT"):undefined}
                onChange={e=>{ const v=e.target.value; setSiCurrent(p=>rateBoxChange(p, v, mobileRateIncl)); }}
                onBlur={()=>{ if (mobileRateIncl) setSiCurrent(p=>rateBoxBlur(p)); }}
                onKeyDown={e=>e.key==="Enter"&&siAddCurrentItem()} />)}
              {!formIsDelivery&&canDiscount&&fField(t.si_discPerc, <input className="pm-input"inputMode="decimal"placeholder="0"value={siCurrent.discountPerc} onChange={e=>setSiCurrent(p=>({...p,discountPerc:e.target.value}))} />)}
              {formIsTax&&!formIsDelivery&&fField("VAT%", <input className="pm-input"inputMode="decimal"placeholder="5"value={siCurrent.vatPerc} onChange={e=>setSiCurrent(p=>({...p,vatPerc:e.target.value}))} />)}
            </div>
            {mobileOpts.allowMrpEdit && siCurrent.productId && !formIsDelivery && (
              <div className="si-grid3"style={{ gridTemplateColumns:"minmax(0,1fr)" }}>
                {fField(`MRP (${t.cur})`, <input className="pm-input"inputMode="decimal"aria-label="MRP"placeholder={String(siFindProduct(siCurrent.productId)?.mrp||"0.00")} value={siCurrent.mrp ?? ""}
                  title={bnL?"এই বিলের জন্য MRP (প্রোডাক্ট মাস্টার বদলায় না)":"MRP for this bill (Product Master is not changed)"}
                  onChange={e=>setSiCurrent(p=>({...p,mrp:e.target.value}))} />)}
              </div>
            )}
            <div style={{ display:"flex", gap:4, alignItems:"center" }}>
              {!formIsDelivery&&(
                <label className="pm-label"style={{ display:"flex", alignItems:"center", gap:3, whiteSpace:"nowrap" }} title={bnL?"ফ্রি আইটেম: দাম ০, স্টক কমে, খরচ মার্জিনে ধরা হয়":"Free item: price 0, stock goes out, its cost counts in the margin"}>
                  <input type="checkbox"checked={siCurrent.free===true} onChange={(e)=>{ const on=e.target.checked; setSiCurrent(p=>withFree(p, on)); if (!on) siChangeCurrentUnit(siCurrent.unit); }} />
                  {bnL?"ফ্রি":"Free"}
                </label>
              )}
              <button type="button"className="pm-btn pm-btn--primary"style={{ flex:1, minHeight:siMobile?38:24 }} onClick={siAddCurrentItem}>
                {siEditLineId ? (bnL?"আপডেট করুন":"Update Item") : (bnL?"পণ্য যোগ করুন":"Add Item")}
              </button>
              {siEditLineId&&<button type="button"className="pm-btn-secondary"style={{ minHeight:siMobile?38:24 }} onClick={()=>{ setSiEditLineId(null); setSiCurrent(siEmptyCurrent()); }}>{bnL?"বাদ":"Cancel"}</button>}
              {(siN2(siCurrent.qty)>0&&siN2(siCurrent.unitPrice)>0)&&(
                <b style={{ color:siAccent, whiteSpace:"nowrap" }}>= {t.cur} {siFmt2(siCalcLine(siCurrent, formIsTax&&!formIsDelivery).total)}</b>
              )}
            </div>
          </div>
          {siLines.length===0
            ? <div className="pm-hint"style={{ textAlign:"center" }}>{bnL?"↑ উপরে পণ্য যোগ করুন":"↑ Add items above"}</div>
            : <SiItemsTable items={siLines} lang={lang} isTax={formIsTax&&!formIsDelivery} showDisc={!formIsDelivery}
                editId={siEditLineId}
                onEdit={(item)=>{
                  setSiCurrent({ productId:item.productId||null, name:item.name, code:item.code||"", brand:item.brand||"", qty:String(item.qty), unit:item.unit||"Pcs", unitPrice:String(item.unitPrice||""), discountPerc:String(item.discountPerc||"0"), discountFlat:siN2(item.discountFlat)>0?String(item.discountFlat):"", vatPerc:item.vatPerc!=null&&item.vatPerc!==""?String(item.vatPerc):"5", batchNo:item.batchNo||"", ...(item.isService?{ isService:true }:{}), ...(item.free===true?{ free:true }:{}), ...(siN2(item.mrp)>0?{ mrp:String(item.mrp) }:{}), ...(item.comboOf?{ comboOf:item.comboOf, comboName:item.comboName||"" }:{}) });
                  setSiEditLineId(item.id);
                  setTimeout(()=>siNameRef.current?.focus(), 80);
                }}
                onDelete={(item)=>{ setSiLines(p=>p.filter(x=>x.id!==item.id)); if (siEditLineId===item.id) { setSiEditLineId(null); setSiCurrent(siEmptyCurrent()); } }} />}
        </>, siLines.length>0 ? ` (${siLines.length})` : "")}

        {!formIsDelivery&&siLines.length>0&&fPanel(bnL?"বিলের ছাড় ও সমন্বয়":"Bill Discount & Adjustment", (
          <div className="si-grid2">
            {[
              ["billDiscPerc", bnL?"বিলের ছাড় %":"Bill Disc %", !canDiscount, "decimal"],
              ["billDiscAmt", bnL?"বিলের ছাড় টাকা":"Bill Disc Amt", !canDiscount || siN2(siForm.billDiscPerc)>0, "decimal"],
              ["adjustment", bnL?"সমন্বয় (+/-)":"Adjustment (+/-)", false, "text"],
              ["roundOff", "Round Off", false, "text"],
              ...(!isQuote?[["creditDays", bnL?"বাকির দিন":"Credit Days", false, "numeric"]]:[]),
            ].map(([key,label,disabled,mode])=>(
              <div key={key}>{fField(label, <input className="pm-input"inputMode={mode} disabled={disabled} placeholder="0"value={siForm[key]||""}
                title={disabled&&!canDiscount&&key.startsWith("billDisc")?(bnL?"ডিসকাউন্টের অনুমতি নেই":"No discount permission"):undefined}
                onChange={e=>setSiForm(p=>({ ...p, [key]:e.target.value, ...(key==="billDiscPerc"&&e.target.value?{ billDiscAmt:"" }:{}) }))} />)}</div>
            ))}
            {siLoyalty?.canRedeem && kind==="sales" && !isQuote && (
              <div>{fField(
                bnL ? `লয়্যালটি রিডিম (সর্বোচ্চ ${siLoyalty.maxRedeem})` : `Loyalty redeem (max ${siLoyalty.maxRedeem})`,
                <input className="pm-input" inputMode="numeric" placeholder="0" value={siForm.loyaltyRedeemPts || ""}
                  onChange={(e) => {
                    const raw = e.target.value.replace(/[^\d]/g, "");
                    const n = Math.min(Math.max(0, parseInt(raw || "0", 10) || 0), siLoyalty.maxRedeem || 0);
                    setSiForm((p) => ({ ...p, loyaltyRedeemPts: n ? String(n) : "" }));
                  }} />
              )}</div>
            )}
          </div>
        ))}

        {fPanel(` ${t.si_summary}`, <>
          {summaryRows.map(([l,v,c],i)=>(
            <div key={i} className="si-total-row"><span>{l}</span><b style={c?{ color:c }:undefined}>{t.cur} {v}</b></div>
          ))}
          <div className="si-total-row is-grand"><span>{t.si_grandTotal}</span><span style={{ color:siAccent }}>{t.cur} {siFmt2(totals.grand)}</span></div>
        </>)}

        {!formIsDelivery&&!isQuote&&fPanel(` ${t.si_payment}`, <>
          {fRow(bnL?"পেমেন্টের ধরন":"Payment method", (
            <select className="pm-input"aria-label="Payment method"value={payModeValue(siForm, mobileOpts.paymentModes)} onChange={e=>{
              // Options: the shop's own payment modes sit under the built-in way their money arrives
              const picked = payModeFromValue(e.target.value, mobileOpts.paymentModes);
              const key = picked.paymentMethod;
              setSiForm(p=>({...p, paymentMethod:key, paymentModeName:picked.paymentModeName, amountPaid:"", ...(key!=="cash" ? { cashPartial:false } : {}), ...(isInvoiceBankPayMethod(key) ? {} : { paymentBank:"" }) }));
            }}>
              {Object.entries(SI_PAY).map(([key,pm])=><option key={key} value={key}>{pm.icon} {pm[lang]}</option>)}
              {mobileOpts.paymentModes.map(m=><option key={m.name} value={payModeOptionValue(m)}>{m.name}</option>)}
              {String(siForm.paymentModeName||"").trim() && !ownPayMode(siForm.paymentModeName, mobileOpts.paymentModes) && <option value={payModeValue(siForm)}>{siForm.paymentModeName}</option>}
            </select>
          ))}
          {isInvoiceBankPayMethod(siForm.paymentMethod) && fRow(bnL ? "ব্যাংক অ্যাকাউন্ট" : "Bank account", (
            <InvoiceBankSelect
              lang={lang}
              method={siForm.paymentMethod}
              value={siForm.paymentBank}
              shop={shop}
              showLabel={false}
              className="pm-input"
              onChange={(v) => siUpd("paymentBank", v)}
            />
          ))}
          {formIsCash&&(
            <label style={{ display:"flex", gap:6, alignItems:"center", fontSize:12.5 }}>
              <input type="checkbox"checked={!!siForm.cashPartial} onChange={e=>setSiForm(p=>({ ...p, cashPartial:e.target.checked, amountPaid:"" }))} />
              {bnL?"আংশিক নগদ — বাকিটা পরে নেব (একাধিক বিল একসাথে মেটানো যাবে)":"Partial cash — I'll collect the rest later (several bills can be settled together)"}
            </label>
          )}
          {formIsSettled ? (
            <div className="si-paid-box"><span> {siSettledPayLabel(siForm.paymentMethod, lang)}</span><span>{t.cur} {siFmt2(totals.grand)}</span></div>
          ) : (
            <>
              {fRow(t.si_amountPaid, (
                <div style={{ display:"flex", gap:4 }}>
                  <input className="pm-input"inputMode="decimal"placeholder="0.00"value={siForm.amountPaid} onChange={e=>siUpd("amountPaid",e.target.value)} />
                  {totals.grand>0&&<button type="button"className="pm-btn-secondary"onClick={()=>siUpd("amountPaid",siFmt2(totals.grand))}>{bnL?"পুরো":"Full"}</button>}
                </div>
              ))}
              {totals.grand>0&&<div className={`si-paid-box${balance>0.01?" is-due":""}`}><span>{t.si_balanceDue}</span><span>{t.cur} {siFmt2(balance)}</span></div>}
            </>
          )}
          {kind === "sales" && !isQuote && !isDN && !formIsSettled && !isForeignSale(siForm.currency, shop?.currency || "AED") && (() => {
            const avail = partyReturnCredit(billReturns, siForm.customerId, siForm.customerName);
            const priorAdv = editInvId ? siN2(invoices.find((inv) => inv.id === editInvId)?.advanceApplied) : 0;
            const addCap = Math.max(0, totals.grand - priorAdv);
            if (!(Math.min(avail, addCap) > 0.009)) return null;
            return (
              <PartyAdvanceApply
                available={avail}
                apply={!!siForm.applyPartyAdvance}
                applyAmount={siForm.partyAdvanceAmt}
                billTotal={addCap}
                lang={lang}
                cur={t.cur || "AED"}
                onToggle={(on, maxUse) => {
                  if (on) {
                    setSiForm((p) => ({
                      ...p,
                      amountPaidBeforeAdvance: p.amountPaid,
                      applyPartyAdvance: true,
                      partyAdvanceAmt: String(maxUse),
                      amountPaid: (() => {
                        const next = Math.max(siN2(p.amountPaid), priorAdv + maxUse);
                        return next ? siFmt2(next) : "";
                      })(),
                    }));
                  } else {
                    setSiForm((p) => ({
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
                  setSiForm((p) => {
                    const base = p.amountPaidBeforeAdvance != null && p.amountPaidBeforeAdvance !== ""
                      ? siN2(p.amountPaidBeforeAdvance) : siN2(p.amountPaid);
                    const next = Math.max(base, priorAdv + use);
                    return { ...p, partyAdvanceAmt: v, amountPaid: next ? siFmt2(next) : "" };
                  });
                }}
              />
            );
          })()}
        </>)}

        {!isSO&&fPanel(` ${t.si_deliverySection}`, <>
          <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:siMobile?8:4, alignItems:"start" }}>
            <div className="si-field"style={{ minWidth:0 }}>
              <label className="pm-label">{t.si_deliveryNote}</label>
              <input className="pm-input"placeholder="DN-0001"value={siForm.deliveryNoteNo} onChange={e=>siUpd("deliveryNoteNo",e.target.value)} />
            </div>
            <div className="si-field"style={{ minWidth:0 }}>
              <label className="pm-label">{bnL?"রেফারেন্স নং":"Reference Number"}</label>
              <input className="pm-input"placeholder="LPO / Ref"value={siForm.refNo||""} onChange={e=>siUpd("refNo",e.target.value)} />
            </div>
          </div>
          {fRow(t.si_vehicleNo, <input className="pm-input"placeholder="ABC-1234"value={siForm.vehicleNo} onChange={e=>siUpd("vehicleNo",e.target.value)} />)}
        </>)}

        {fPanel(` ${t.si_note}`, (
          <AutoTA className="pm-input"style={{ height:"auto", minHeight:siMobile?64:42 }} placeholder={t.si_notePh} value={siForm.note} onChange={e=>siUpd("note",e.target.value)} />
        ))}
      </div>

      {siReminderForm&&editInvId&&siReminderForm.invoiceId===editInvId&&(
        <fieldset className="pm-panel"style={{ margin:"8px 10px 0" }}>
          <legend className="pm-panel-legend"> {bnL?"রিমাইন্ডার সেট করুন":"Set a reminder"}</legend>
          <div className="si-panel-body"style={{ gap:6 }}>
            <div className="si-grid2">
              <DateField className="pm-input"value={siReminderForm.date} onChange={e=>setSiReminderForm(p=>({ ...p, date:e.target.value }))} />
              <input type="time"className="pm-input"value={siReminderForm.time} onChange={e=>setSiReminderForm(p=>({ ...p, time:e.target.value }))} />
            </div>
            <input className="pm-input"placeholder={bnL?"নোট (ঐচ্ছিক)":"Note (optional)"} value={siReminderForm.note} onChange={e=>setSiReminderForm(p=>({ ...p, note:e.target.value }))} />
            <div style={{ display:"flex", gap:6 }}>
              <button type="button"className="pm-btn pm-btn--primary"disabled={!siReminderForm.date} onClick={siSaveReminder}> {bnL?"সেভ করুন":"Save"}</button>
              <button type="button"className="pm-btn-secondary"onClick={()=>setSiReminderForm(null)}>{bnL?"বাতিল":"Cancel"}</button>
            </div>
          </div>
        </fieldset>
      )}
      <div className="si-actions si-sticky-actions">
        {canPrintInv && <button type="button"className="pm-btn-secondary"onClick={()=>siRequestPrint(editInvId ? invoices.find(i=>i.id===editInvId) : null)} disabled={siSaving}> {bnL?"প্রিন্ট":"Print"}</button>}
        {editInvId && <button type="button"className="pm-btn-secondary"onClick={()=>siOpenReminderForm(invoices.find(i=>i.id===editInvId)||{ id:editInvId, invoiceNo:siInvoiceNo, customerName:siForm.customerName })}> {bnL?"রিমাইন্ডার":"Remind me"}</button>}
        <button type="button"className="pm-btn pm-btn--primary"onClick={siConfirm} disabled={siSaving}>
          {siSaving?"...":(isSO?(bnL?"✓ অর্ডার সেভ":"✓ Save Order"):isQuote?(bnL?"কোটেশন সেভ":"Save Quotation"):isDN?(bnL?"ডেলিভারি নোট সেভ":"Save Delivery Note"):(bnL?"ইনভয়েস নিশ্চিত":"Confirm Invoice"))}
        </button>
        <button type="button"className="pm-btn-secondary"onClick={siSaveDraft} disabled={siSaving}>{bnL?"ড্রাফট সেভ":"Save Draft"}</button>
        <button type="button"className="pm-btn pm-btn--danger"onClick={closeForm}>{bnL?"বাতিল":"Cancel"}</button>
      </div>
    </div>
  );
}
