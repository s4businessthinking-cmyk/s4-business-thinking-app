import { PM_TH } from "./siSkin.js";
import { STALE_DRAFT_MS, cancelStaleClear, scheduleStaleClear } from "../utils/staleDraftClear.js";
import { billLeaveGuard } from "../shared/appShared.jsx";
import { printSalesInvoice, salesInvoiceHtml, siEmptyForm } from "./siHelpers.js";
import { siN2 } from "./salesInvoiceShared.js";
import { loadPrintSettings } from "../print/printSettings.js";
import { loadDocPrintOptions } from "../print/docPrintOptions.js";
import { isOpeningBill } from "../utils/openingBill.js";
import { askBillHoldLeave } from "../utils/billHoldLeave.js";
import { clearSiSuspended, loadSiSuspended, saveSiSuspended, siSuspendHasContent } from "./siSuspendedDraft.js";
import { useEffect, useState } from "react";

export function useSiLeaveGuard({ canCancelInv, canManageCustomers, customers, editInvId, invoices, isDN, isOwner, isQuote, kind, lang, productFromMaster, receipts, setEditInvId, setLedgerWin, setSelInv, setShowCustPicker, setSiCurrent, setSiForm, setSiInvoiceNo, setSiLines, setSiNavReturn, setSiOpenParty, setSiSearch, setSiView, setSourceQuote, shop, shopId, siColorPrint, siCurrent, siEmptyCurrent, siForm, siInvoiceNo, siLines, siMobile, siNavReturn, siOpenEdit, siOpenParty, siPerm, siQuickAddCustomer, siSelectCustomer, siSelectProduct, siShowCode, siSnapRef, siView, siWin, t, toast, user }) {
  const [siSuspendedResume, setSiSuspendedResume] = useState(false);

  useEffect(()=>{
    if (productFromMaster?.product && siView==="form") siSelectProduct(productFromMaster.product);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  },[productFromMaster]);

  const siSnapKey = () => JSON.stringify({ f:siForm, l:siLines.map(({ id, ...rest })=>rest) });
  useEffect(()=>{ if (siSnapRef.current==="pending") siSnapRef.current = siSnapKey(); });
  const siIsDirty = () => {
    if (siView!=="form") return false;
    if (String(siCurrent.name||"").trim()) return true;
    if (!editInvId) return siSuspendHasContent(siForm, siLines, siCurrent);
    return siSnapRef.current!==siSnapKey();
  };

  const siClearFormMemory = () => {
    setSiForm(siEmptyForm());
    setSiLines([]);
    setSiCurrent(siEmptyCurrent());
    setEditInvId(null);
    setSourceQuote(null);
    setSiInvoiceNo("");
    siSnapRef.current = null;
  };

  const siApplySuspended = (data) => {
    if (!data) return;
    setSiInvoiceNo(data.siInvoiceNo || "");
    setSiForm({ ...siEmptyForm(), ...(data.siForm || {}) });
    setSiLines((data.siLines || []).map((it) => ({
      ...it,
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    })));
    setSiCurrent({ ...siEmptyCurrent(), ...(data.siCurrent || {}) });
    setEditInvId(data.editInvId || null);
    setSourceQuote(null);
    siSnapRef.current = "pending";
    setSiSuspendedResume(true);
  };

  const siLeaveUnsavedOk = async () => {
    if (!siIsDirty()) return true;
    const choice = await askBillHoldLeave({ lang, kind: kind === "purchase" ? "purchase" : (kind || "sales") });
    if (choice === "stay") return false;
    if (choice === "hold") {
      const saved = saveSiSuspended(shopId, kind, {
        siForm, siLines, siCurrent, siInvoiceNo, editInvId,
      });
      if (!saved) {
        toast?.(
          lang === "bn"
            ? "Hold সেভ হয়নি — বিল এখানেই রাখা হয়েছে।"
            : "Could not save Hold — bill kept on this screen.",
          "err",
        );
        return false;
      }
      // Parked for list Continue — not an active in-form resume.
      setSiSuspendedResume(false);
      siClearFormMemory();
      return true;
    }
    clearSiSuspended(shopId, kind);
    setSiSuspendedResume(false);
    siClearFormMemory();
    return true;
  };

  const siDiscardSuspended = () => {
    clearSiSuspended(shopId, kind);
    setSiSuspendedResume(false);
    siClearFormMemory();
    setSiView("list");
  };

  const siRestoreLedgerIfNeeded = () => {
    if (siNavReturn !== "ledger") return;
    setSiNavReturn(null);
    setLedgerWin(true);
  };
  const siLeaveDetail = () => {
    setSelInv(null);
    setSiView("list");
    siRestoreLedgerIfNeeded();
  };
  const siLeaveFormToList = async () => {
    if (!(await siLeaveUnsavedOk())) return false;
    setSiView("list");
    siRestoreLedgerIfNeeded();
    return true;
  };
  // Phone back / header back steps out one level at a time instead of leaving Sales.
  useEffect(()=>{
    const inFolder = siMobile && siView==="list" && !!siOpenParty;
    if (siView==="list" && !inFolder) return undefined;
    const guard = {
      leave: () => (siView !== "form" ? true : siLeaveUnsavedOk()),
      back: () => {
        if (siView==="form") { void siLeaveFormToList(); }
        else if (siView==="detail") { siLeaveDetail(); }
        else setSiOpenParty(null);
        return true;
      },
    };
    billLeaveGuard.current = guard;
    return () => { if (billLeaveGuard.current===guard) billLeaveGuard.current = null; };
  });

  useEffect(() => {
    if (siView === "form") {
      cancelStaleClear(`si-draft-${kind}`);
      cancelStaleClear(`si-search-${kind}`);
      return undefined;
    }
    scheduleStaleClear(`si-draft-${kind}`, () => {
      if (loadSiSuspended(shopId, kind)) return;
      siClearFormMemory();
    }, STALE_DRAFT_MS);
    scheduleStaleClear(`si-search-${kind}`, () => setSiSearch(""), STALE_DRAFT_MS);
    return () => {
      cancelStaleClear(`si-draft-${kind}`);
      cancelStaleClear(`si-search-${kind}`);
    };
  }, [siView, kind]);

  useEffect(() => {
    if (!loadSiSuspended(shopId, kind)) setSiSuspendedResume(false);
  }, [shopId, kind, siView, siForm, siLines, siInvoiceNo]);

  // A minimized bill must be confirmed away before the list opens another one.
  const siLeaveMinOk = async () => {
    if (!(siWin.min && siView==="form")) return true;
    if (!(await siLeaveUnsavedOk())) return false;
    siWin.restore();
    return true;
  };
  // What a print of this document needs: the customer code, and the customer balance when the print settings ask for it.
  const siPrintArgs = (doc) => {
    const code = doc.customerId ? (customers||[]).find(c=>c.id===doc.customerId)?.customerCode : "";
    const inv = code && !doc.customerCode ? { ...doc, customerCode:code } : doc;
    // Sales Order and Quotation print by their own Print Options (what to hide, covering letter, terms).
    const docOpts = doc.docKind==="salesOrder" ? loadDocPrintOptions("so") : doc.docKind==="quotation" ? loadDocPrintOptions("quote") : null;
    const baseOpts = docOpts ? { docOpts } : {};
    const wantBal = siPerm("viewCustomerBalance") && loadPrintSettings().printCustomerBalance;
    if (!wantBal) return [inv, baseOpts];
    const nameKey = String(inv.customerName||"").trim().toLowerCase();
    const customerBalance = invoices
      .filter(x => x.status!=="cancelled" && x.status!=="draft" && x.docKind!=="quotation" && x.invoiceType!=="delivery"
        && (inv.customerId ? x.customerId===inv.customerId : String(x.customerName||"").trim().toLowerCase()===nameKey))
      .reduce((sum,x)=>sum+Math.max(0, siN2(x.balanceDue)), 0);
    return [inv, { ...baseOpts, customerBalance }];
  };
  const siPrint = (doc) => { const [inv, opts] = siPrintArgs(doc); printSalesInvoice(inv, shop, lang, siShowCode, siColorPrint, opts); };
  const siDocHtml = (doc) => { const [inv, opts] = siPrintArgs(doc); return salesInvoiceHtml(inv, shop, lang, siShowCode, siColorPrint, opts); };

  // Draft vs confirmed are separate group ticks. A bill with receipts stays owner-only until receipts are cancelled.
  const siStatusEditable = (inv) => {
    const st = inv?.status;
    if (isQuote) return ["draft", "open"].includes(st) && (isOwner || siPerm("editDraftSales"));
    if (isDN) {
      if (st === "draft") return isOwner || siPerm("editDraftSales");
      if (st === "confirmed") return isOwner || siPerm("editConfirmedSales");
      return false;
    }
    if (st === "draft") return isOwner || siPerm("editDraftSales");
    if (["confirmed", "paid", "partial"].includes(st)) return isOwner || siPerm("editConfirmedSales");
    return false;
  };
  const siCanEditDoc = (inv) => !isOpeningBill(inv) && siStatusEditable(inv)
    && (isOwner || inv?.createdBy === user?.uid || siPerm("viewAllSalesInvoices"))
    && (isOwner || !receipts.some(r => r.status!=="cancelled" && (r.allocations||[]).some(a => a.invoiceId===inv.id)));
  const siCanDeleteDoc = (inv) => !!inv && (isOwner
    ? ["draft","cancelled"].includes(inv.status)
    : canCancelInv && inv.status==="draft" && inv.createdBy===user?.uid);
  const siOpenFromDesktop = async (inv) => {
    if (!(await siLeaveUnsavedOk())) return;
    // Every saved document opens on the desktop form read-only; Edit only where siCanEditDoc allows.
    siOpenEdit(inv, { viewOnly:true });
  };

  const siPickCustomers = (customers||[]).filter(c=>!["inactive","blocked"].includes(c.status));
  const customerPickerProps = {
    customers: siPickCustomers,
    t,
    th: PM_TH,
    lang,
    onSelect: siSelectCustomer,
    onClose: () => setShowCustPicker(false),
    canQuickAdd: canManageCustomers,
    onQuickAdd: siQuickAddCustomer,
  };
  return {
    customerPickerProps,
    siCanDeleteDoc,
    siCanEditDoc,
    siApplySuspended,
    siDiscardSuspended,
    siLeaveDetail,
    siLeaveFormToList,
    siLeaveMinOk,
    siLeaveUnsavedOk,
    siOpenFromDesktop,
    siPickCustomers,
    siPrint,
    siDocHtml,
    siSuspendedResume,
    setSiSuspendedResume,
    hasSiSuspended: () => !!loadSiSuspended(shopId, kind),
  };
}
