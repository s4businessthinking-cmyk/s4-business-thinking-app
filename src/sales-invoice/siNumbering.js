import { QT_VALID_DAYS, siAddDays, siEmptyForm, siToday } from "./siHelpers.js";
import { saleAsTyped } from "./siForex.js";
import { SI_PAY, siIsSettledPay, siN2 } from "./salesInvoiceShared.js";
import { db } from "../firebase-config";
import { deviceSerialTag, reserveShopSerial } from "../shared/appShared.jsx";
import { doc, runTransaction } from "../backend/firestore";
import { isOpeningBill } from "../utils/openingBill.js";
import { branchForNewBill } from "../branch-transfer/userBranchDefaults.js";
import { activeBranchForBilling } from "../branch-transfer/branchSession.js";
import { clearSiSuspended } from "./siSuspendedDraft.js";

export function createSiNumbering({ DOC_PREFIX, customers, editInvId, invoices, isDN, isOwner, isQuote, isSO, kind, lang, profile, serialField, serialRe, setEditInvId, setSiCurrent, setSiForm, setSiInvoiceNo, setSiLines, setSiView, setSourceQuote, shop, shopId, siEmptyCurrent, siInvoiceNo, siLoadedPaidRef, siSnapRef, team, toast, user }) {
  const siMaxLocalSerial = () => invoices.reduce((mx, inv) => {
    const m = String(inv.invoiceNo || "").match(serialRe);
    return m ? Math.max(mx, Number(m[1])) : mx;
  }, Number(shop?.[serialField] || 0));

  const siFormatInvoiceNo = (serial) =>
    `${DOC_PREFIX}${String(serial).padStart(4, "0")}`;

  const siPreviewNextInvoiceNo = () =>
    siFormatInvoiceNo(siMaxLocalSerial() + 1);

  const reserveSiInvoiceNo = async () => {
    if (editInvId) return siInvoiceNo;
    const local = siMaxLocalSerial();
    const serial = await reserveShopSerial(shopId, serialField, local);
    const no = serial ? siFormatInvoiceNo(serial)
      : isOwner ? siFormatInvoiceNo(local + 1)
      : `${siFormatInvoiceNo(local + 1)}-${deviceSerialTag()}`;
    setSiInvoiceNo(no);
    return no;
  };

  const bumpShopSiSerial = (invoiceNo) => {
    const m = String(invoiceNo || "").match(serialRe);
    if (!m || !navigator.onLine) return;
    const serial = Number(m[1]);
    if (!Number.isFinite(serial) || serial <= 0) return;
    runTransaction(db, async tx => {
      const shopRef = doc(db, "shops", shopId);
      const shopSnap = await tx.get(shopRef);
      const current = Number(shopSnap.data()?.[serialField] || 0);
      if (serial > current) tx.update(shopRef, { [serialField]: serial });
    }).catch(err => console.warn(`[S4 SI] ${serialField} background bump failed`, err));
  };

  // justSavedNo: right after a save `invoices` does not hold the new document yet, so the preview counts it too
  // (otherwise the fresh form showed the number just used).
  const siOpenNew = (customer = null, justSavedNo = "", branchOverride = null) => {
    const next = siPreviewNextInvoiceNo();
    const saved = Number(String(justSavedNo||"").match(/(\d+)(?:-[A-Z]{2})?$/i)?.[1] || 0);
    const nextNum = Number(next.match(/(\d+)$/)?.[1] || 0);
    setSiInvoiceNo(saved >= nextNum ? next.replace(/\d+$/, String(saved + 1).padStart(4, "0")) : next);
    const termDays = customer ? parseInt(String(customer.paymentTerms||"").replace(/[^\d]/g,""),10) : 0;
    const customerFields = customer ? {
      customerId:customer.id, customerName:customer.customerName||"", customerMobile:customer.mobileNumber||"",
      customerAddress:[customer.address,customer.area,customer.city].filter(Boolean).join(", "),
      customerTrn:customer.trnNumber||"", customerType:customer.customerType||"",
      creditDays:Number.isFinite(termDays)&&termDays>0 ? String(termDays) : "",
      ...(kind==="sales" && customer.paymentType==="credit" ? { paymentMethod:"credit", amountPaid:"" } : {}),
    } : {};
    const myDefaults = team.find(m=>(m.uid||m.id)===user?.uid)?.defaults || profile?.defaults || {};
    const salesmanDefault = myDefaults.salesmanId
      ? { salesmanId:myDefaults.salesmanId, salesmanName:myDefaults.salesmanName||"" }
      : { salesmanId:user?.uid||"", salesmanName:profile?.personName||"" };
    const payDefault = kind==="sales" ? {} : (SI_PAY[myDefaults.paymentMethod] ? { paymentMethod:myDefaults.paymentMethod } : {});
    const billTypeDefault = ["tax","regular"].includes(myDefaults.billType) ? { invoiceType:myDefaults.billType } : {};
    const sessionBr = activeBranchForBilling(shopId);
    const branchLoc = kind === "sales" && !isDN ? branchForNewBill(myDefaults, branchOverride || sessionBr) : { stockLocation: "main", stockLocationName: "Main" };
    setSiForm({ ...siEmptyForm(), ...billTypeDefault, ...(isDN?{ invoiceType:"delivery" }:{}), ...salesmanDefault, ...payDefault, ...branchLoc, validUntil:isQuote&&!isSO?siAddDays(siToday(), QT_VALID_DAYS):"", ...customerFields });
    setSiLines([]);
    setSiCurrent(siEmptyCurrent());
    setEditInvId(null);
    setSourceQuote(null);
    setSiView("form");
  };

  const siLoadDoc=(savedInv)=>{
    // a bill typed in another currency is saved in the shop currency: show it as typed (siForex.js)
    const inv = saleAsTyped(savedInv);
    // A plain cash bill is always auto-paid — don't pre-fill amountPaid so switching to credit gives 0.
    // A "partial cash" bill (cashPartial) tracks a real balance just like credit, so its paid amount loads back.
    const isPlainCash = siIsSettledPay(inv.paymentMethod, inv.cashPartial);
    siLoadedPaidRef.current = isPlainCash ? 0 : siN2(inv.amountPaid);
    setSiForm({
      invoiceType:inv.invoiceType||"regular", invoiceDate:inv.invoiceDate,
      customerId:inv.customerId||"", customerName:inv.customerName||"",
      customerMobile:inv.customerMobile||"", customerAddress:inv.customerAddress||"",
      customerTrn:inv.customerTrn||"", paymentMethod:inv.paymentMethod||"cash", paymentModeName:inv.paymentModeName||"",
      paymentBank:inv.paymentBank||"",
      cashPartial:!!inv.cashPartial,
      customerType:(customers||[]).find(c=>c.id===inv.customerId)?.customerType||"",
      amountPaid: isPlainCash ? "" : (inv.amountPaid>0?String(inv.amountPaid):""),
      deliveryNoteNo:inv.deliveryNoteNo||"", vehicleNo:inv.vehicleNo||"", note:inv.note||"",
      refNo:inv.refNo||"", locationId:inv.locationId||"", salesmanId:inv.salesmanId||"", salesmanName:inv.salesmanName||"",
      currency:inv.currency||"AED", exchangeRate:inv.fx && inv.exchangeRate ? String(inv.exchangeRate) : "", stockLocation:inv.stockLocation||"main", stockLocationName:inv.stockLocationName||"Main",
      billDiscPerc:siN2(inv.billDiscPerc)>0?String(inv.billDiscPerc):"",
      billDiscAmt:siN2(inv.billDiscPerc)>0?"":(siN2(inv.billDiscAmt)>0?String(inv.billDiscAmt):""),
      adjustment:siN2(inv.adjustment)?String(inv.adjustment):"", adjustmentReasonId:inv.adjustmentReasonId||"", adjustmentReason:inv.adjustmentReason||"", roundOff:siN2(inv.roundOff)?String(inv.roundOff):"",
      loyaltyRedeemPts: Math.max(0, Math.floor(siN2(inv.loyaltyRedeemPoints))) > 0 ? String(Math.floor(siN2(inv.loyaltyRedeemPoints))) : "",
      creditDays:siN2(inv.creditDays)>0?String(inv.creditDays):"",
      hideCodeInPrint:!!inv.hideCodeInPrint,
      validUntil:inv.validUntil||"",
      // Do not pre-check advance: leftover avail is only unspent refund; prior advanceApplied is kept on save.
      applyPartyAdvance: false,
      partyAdvanceAmt: "",
      amountPaidBeforeAdvance: "",
    });
    setSiLines((inv.items||[]).map(it=>({ id:`${Date.now()}-${Math.random().toString(36).slice(2,8)}`, productId:it.productId||null, name:it.name||"", code:it.code||"", brand:it.brand||"", qty:String(it.qty||""), unit:it.unit||"Pcs", unitPrice:String(it.unitPrice||""), serialNo:it.serialNo||"", discountPerc:String(it.discountPerc||"0"), discountFlat:siN2(it.discountFlat)>0?String(it.discountFlat):"", vatPerc:it.vatPerc!=null&&it.vatPerc!==""?String(it.vatPerc):"5", batchNo:it.batchNo||"", ...(it.isService?{ isService:true }:{}), ...(it.free===true?{ free:true }:{}), ...(Number(it.mrp)>0?{ mrp:String(it.mrp) }:{}), ...(it.comboOf?{ comboOf:it.comboOf, comboName:it.comboName||"" }:{}) })));
    setSiCurrent(siEmptyCurrent());
  };
  // viewOnly: load any saved document into the desktop form read-only (it shows Edit only where siCanEditDoc allows).
  const siOpenEdit=(inv, { viewOnly=false }={})=>{
    if (!viewOnly && isOpeningBill(inv)) { toast(lang==="bn" ? "এটা Opening Balance বিল — কাস্টমার মাস্টার থেকে শুরুর ব্যালেন্স বদলান।" : "This is an Opening Balance bill — change the opening balance in Customer Master.", "err"); return; }
    clearSiSuspended(shopId, kind);
    siSnapRef.current = "pending";
    siLoadDoc(inv);
    setSiInvoiceNo(inv.invoiceNo);
    setSourceQuote(null);
    setEditInvId(inv.id); setSiView("form");
  };
  return { bumpShopSiSerial, reserveSiInvoiceNo, siLoadDoc, siOpenEdit, siOpenNew, siPreviewNextInvoiceNo };
}
