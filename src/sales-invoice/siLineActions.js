import { batchStockByProduct, saleBatchChoices } from "../inventory/batchStock";
import { computeStockMap, loadInvoiceRows } from "../inventory/stockFromInvoices";
import { nextPartyCode } from "../shared/appShared.jsx";
import { normCustomerType, siEmptyLine, siResolveRate } from "./siHelpers.js";
import { offlineCreate } from "../offline/offlineRepository";
import { siN2, siProductRateRows } from "./salesInvoiceShared.js";
import { isFreeLine } from "../shared/freeLine.js";
import { expandCombo, isComboProduct } from "../products/comboProduct.js";

export function createSiLineActions({ canManageCustomers, customers, isDN, isQuote, kind, lang, onCustomerCreated, products, setShowCustPicker, setSiBatchAsk, setSiCurrent, setSiEditLineId, setSiForm, setSiLines, shopId, siCurrent, siEditLineId, siEmptyCurrent, siForm, siLines, siNameRef, siCodeRef, siQtyRef, t, toast, user }) {
  const siUpd=(k,v)=>setSiForm(p=>(k && typeof k==="object" && v===undefined ? { ...p, ...k } : { ...p, [k]:v }));
  const siAddLine=()=>setSiLines(p=>[...p,siEmptyLine()]);
  const siFindProduct = (productId) => productId ? products.find(p=>p.id===productId) : null;
  // Re-price a line for a new unit / customer type. Hand-typed rates stay unless forceAuto.
  // keepIfManual + prevType: only switch to the new list rate when the line still matches the old auto rate.
  // the customer picked on the bill: their own prices (Price List > Customer rates) come first
  const billCustomer = () => (customers || []).find((c) => c.id === siForm.customerId) || null;
  const siRepriceForUnit = (item, unit, customerType = siForm.customerType, opts = {}) => {
    const prod = siFindProduct(item.productId);
    if (!prod) return { ...item, unit };
    const rate = siResolveRate(prod, unit, customerType, opts.customer !== undefined ? opts.customer : billCustomer());
    // a free line stays at 0 whatever the unit or customer type
    if (isFreeLine(item)) return { ...item, unit, name: item.name };
    const autoNames = new Set([prod.name, ...siProductRateRows(prod).map(r=>String(r.altName||"").trim())].filter(Boolean));
    let nextPrice = String(rate.unitPrice || item.unitPrice || "");
    let nextName = autoNames.has(item.name) ? rate.name : item.name;
    if (opts.keepIfManual && !opts.forceAuto) {
      const prevRate = siResolveRate(prod, item.unit, opts.prevType);
      const wasAuto = Math.abs(siN2(item.unitPrice) - siN2(prevRate.unitPrice)) < 0.005;
      if (!wasAuto) {
        nextPrice = String(item.unitPrice ?? "");
        nextName = item.name;
      }
    }
    return {
      ...item,
      unit,
      unitPrice: nextPrice,
      name: nextName,
    };
  };
  const siUpdLine=(id,f,v)=>setSiLines(p=>p.map(it=>{
    if (it.id!==id) return it;
    return f==="unit" ? siRepriceForUnit(it, v) : {...it,[f]:v};
  }));
  const siChangeCurrentUnit=(unit)=>setSiCurrent(p=>siRepriceForUnit(p, unit));
  const siDelLine=(id)=>setSiLines(p=>p.filter(it=>it.id!==id));

  // A line starts with the larger of the product's default discount and the customer's discount.
  const siAutoDisc = (prod, customer) => {
    if (isDN || siForm.invoiceType==="delivery" || !prod) return 0;
    const c = customer !== undefined ? customer : (customers||[]).find(x=>x.id===siForm.customerId);
    return Math.max(0, Math.min(100, Math.max(siN2(prod.defaultDiscount), siN2(c?.discountPerc))));
  };

  // Quick add: adds product as new line directly from picker
  const siAddProductLine = async (prod) => {
    const unit = prod.unit||"Pcs";
    const rate = siResolveRate(prod, unit, siForm.customerType, billCustomer());
    const draftLine = {
      ...siEmptyLine(),
      productId:  prod.id,
      name:       rate.name,
      code:       prod.code||prod.barcode||"",
      brand:      prod.brand||"",
      unit,
      unitPrice:  rate.unitPrice,
      discountPerc: String(siAutoDisc(prod)),
      vatPerc:    prod.salesVat||"5",
      qty:        "1",
    };
    const newLine = await siPickBatch(draftLine);
    if (newLine) setSiLines(p=>[...p, newLine]);
  };

  const siSelectProduct=(prod)=>{
    const unit = prod.unit||"Pcs";
    const rate = siResolveRate(prod, unit, siForm.customerType, billCustomer());
    setSiCurrent(p=>({
      ...p,
      productId: prod.id,
      name:      rate.name,
      code:      prod.code||prod.barcode||"",
      brand:     prod.brand||"",
      unit,
      unitPrice: rate.unitPrice||p.unitPrice,
      discountPerc: String(siAutoDisc(prod)),
      vatPerc:   prod.salesVat||"5",
      batchNo:   undefined,
    }));
    setTimeout(()=>siQtyRef.current?.focus(), 100);
  };

  // A product kept in separate batches asks which batch the goods leave from; null means the user closed the window.
  const siPickBatch = async (line) => {
    if (isQuote || !line.productId || line.batchNo !== undefined) return line;
    const prod = siFindProduct(line.productId);
    if (!prod) return line;
    let choices = [];
    try {
      const rows = await loadInvoiceRows();
      const stockMap = computeStockMap([prod], rows.purchaseInvoices, rows.salesInvoices, shopId, rows.deliveryNotes, rows.extras);
      choices = saleBatchChoices(batchStockByProduct([prod], rows, shopId, stockMap).get(prod.id));
    } catch (err) { console.warn("[S4 SI] batch lookup failed", err); }
    if (choices.length < 2) return choices[0] && !choices[0].isMain ? { ...line, batchNo:choices[0].batchNo } : line;
    const picked = await new Promise(resolve => setSiBatchAsk({ product:prod, choices, resolve }));
    setSiBatchAsk(null);
    if (!picked) return null;
    return picked.isMain ? line : { ...line, batchNo:picked.batchNo };
  };

  const siAddCurrentItem = async () => {
    if (!siCurrent.name.trim()) { toast(t.si_errName,"err"); return; }
    if (!siCurrent.qty||siN2(siCurrent.qty)<=0) { toast(t.si_errQty,"err"); return; }
    const editId = siEditLineId;
    // Combo product: the line is replaced by its components, the combo price shared over them (products/comboProduct.js)
    const comboProd = !editId ? siFindProduct(siCurrent.productId) : null;
    if (comboProd && isComboProduct(comboProd) && !isFreeLine(siCurrent)) {
      const res = expandCombo(comboProd, siCurrent, siFindProduct);
      if (res.error) {
        const bn = lang === "bn";
        toast({ missing: bn ? `কম্বোর উপাদান পাওয়া যায়নি: ${res.name}` : `Combo component not found: ${res.name}`,
          inactive: bn ? `কম্বোর উপাদান বন্ধ করা: ${res.name}` : `Combo component is deactivated: ${res.name}`,
          nested: bn ? `কম্বোর ভেতরে আরেকটা কম্বো রাখা যায় না: ${res.name}` : `A combo cannot contain another combo: ${res.name}`,
          qty: t.si_errQty }[res.error], "err");
        return;
      }
      setSiLines(prev=>[...prev, ...res.lines.map((l, i)=>({ ...siEmptyLine(), ...l, id:`${Date.now()}-${i}-${Math.random().toString(36).slice(2,8)}` }))]);
      setSiEditLineId(null);
      setSiCurrent(siEmptyCurrent());
      setTimeout(() => (siCodeRef?.current || siNameRef.current)?.focus(), 80);
      return;
    }
    const entry = editId && siCurrent.batchNo !== undefined ? siCurrent : await siPickBatch(siCurrent);
    if (!entry) { setTimeout(()=>siQtyRef.current?.focus(), 80); return; }
    setSiLines(prev=>editId && prev.some(x=>x.id===editId)
      ? prev.map(x=>x.id===editId ? { ...entry, id:editId } : x)
      : [...prev, { ...entry, id:`${Date.now()}-${Math.random().toString(36).slice(2,8)}` }]);
    setSiEditLineId(null);
    setSiCurrent(siEmptyCurrent());
    // Prefer Code/Barcode for the next wedge scan; fall back to name on screens without a code box.
    setTimeout(() => (siCodeRef?.current || siNameRef.current)?.focus(), 80);
  };

  const siSelectCustomer=(c)=>{
    siUpd("customerId",c.id); siUpd("customerName",c.customerName);
    siUpd("customerMobile",c.mobileNumber||"");
    siUpd("customerAddress",[c.address,c.area,c.city].filter(Boolean).join(", ")||"");
    siUpd("customerTrn",c.trnNumber||"");
    siUpd("customerType",c.customerType||"");
    const termDays = parseInt(String(c.paymentTerms||"").replace(/[^\d]/g,""),10);
    siUpd("creditDays", Number.isFinite(termDays)&&termDays>0 ? String(termDays) : "");
    if (kind==="sales") {
      const pm = c.paymentType === "credit" ? "credit" : "cash";
      setSiForm((p) => ({ ...p, paymentMethod: pm, amountPaid: pm === "credit" ? "" : p.amountPaid }));
    }
    setShowCustPicker(false);
    // The new customer's own prices: a line still at an automatic rate (the list rate or the old customer's own
    // price) takes it; a hand-typed rate stays. Queued so it runs after the discount / type re-pricing below.
    const ownPass = (it) => {
      const prod = siFindProduct(it?.productId);
      if (!prod || isFreeLine(it) || it.comboOf) return it;
      const own = siN2(siResolveRate(prod, it.unit, c.customerType||"", c).unitPrice);
      const prior = (customers||[]).find(x=>x.id===siForm.customerId) || null;
      const autoRates = [siResolveRate(prod, it.unit, siForm.customerType, prior), siResolveRate(prod, it.unit, siForm.customerType), siResolveRate(prod, it.unit, c.customerType||"")].map(r=>siN2(r.unitPrice));
      const wasAuto = autoRates.some(r=>Math.abs(siN2(it.unitPrice) - r) < 0.005);
      return wasAuto && own > 0 && Math.abs(own - siN2(it.unitPrice)) >= 0.005 ? { ...it, unitPrice:String(own) } : it;
    };
    queueMicrotask(() => { setSiLines(p=>p.map(ownPass)); setSiCurrent(p=>(p?.productId ? ownPass(p) : p)); });
    // Lines still on the old automatic discount move to the new customer's; hand-typed discounts stay.
    const oldCustomer = (customers||[]).find(x=>x.id===siForm.customerId) || null;
    const applyDisc = (it) => {
      const prod = siFindProduct(it.productId);
      if (!prod) return it;
      const before = siAutoDisc(prod, oldCustomer);
      const after = siAutoDisc(prod, c);
      return before !== after && Math.abs(siN2(it.discountPerc) - before) < 0.001 ? { ...it, discountPerc:String(after) } : it;
    };
    const newType = c.customerType||"";
    const prevType = siForm.customerType || "";
    if (normCustomerType(newType) === normCustomerType(prevType)) {
      setSiLines(p=>p.map(applyDisc));
      setSiCurrent(p=>applyDisc(p));
      return;
    }
    let changed = 0;
    let keptManual = 0;
    const reprice = (raw) => {
      const it = applyDisc(raw);
      if (!it.productId) return it;
      const next = siRepriceForUnit(it, it.unit, newType, { keepIfManual: true, prevType });
      if (String(next.unitPrice) !== String(it.unitPrice) || next.name !== it.name) changed += 1;
      else if (Math.abs(siN2(it.unitPrice) - siN2(siResolveRate(siFindProduct(it.productId), it.unit, newType).unitPrice)) >= 0.005) keptManual += 1;
      return next;
    };
    const repricedLines = siLines.map(reprice);
    const repricedCurrent = reprice(siCurrent);
    setSiLines(repricedLines);
    setSiCurrent(repricedCurrent);
    if (changed) toast(lang==="bn"
      ? `${changed}টি item-এর দাম নতুন customer type অনুযায়ী বদলানো হয়েছে`
      : `Prices of ${changed} item(s) updated for the new customer type`);
    else if (keptManual) toast(lang==="bn"
      ? "হাতে দেওয়া দাম আগের মতো রাখা হয়েছে"
      : "Hand-entered rates were kept as typed");
  };

  const siQuickAddCustomer = async (customerName) => {
    if (!canManageCustomers) {
      toast(lang==="bn"?"কাস্টমার যোগ করার permission নেই":"No permission to add customers","err");
      return;
    }
    const name = String(customerName || "").trim();
    if (!name) return;
    const existing = (customers || []).find((c) => String(c.customerName || "").trim().toLowerCase() === name.toLowerCase());
    if (existing) {
      siSelectCustomer(existing);
      toast(lang === "bn" ? "এই নামে কাস্টমার আগে থেকেই আছে" : "A customer with this name already exists");
      return;
    }

    try {
      const now = new Date().toISOString();
      const result = await offlineCreate("customers", {
        shopId,
        customerName: name,
        customerCode: await nextPartyCode(shopId, "customers", customers),
        mobileNumber: "",
        createdBy: user.uid,
        createdAt: now,
      });
      const created = { ...result.data, id: result.documentId, customerName: name };
      onCustomerCreated?.(created);
      siSelectCustomer(created);
      toast(lang==="bn"?"কাস্টমার যোগ হয়েছে":"Customer added");

      if (navigator.onLine) {
        window.S4Offline?.syncNow?.().catch(err => console.warn("[S4 Sync] customer quick-add sync failed", err));
      }
    } catch (error) {
      toast(error?.message || String(error), "err");
    }
  };
  return { siAddCurrentItem, siAutoDisc, siChangeCurrentUnit, siDelLine, siFindProduct, siQuickAddCustomer, siSelectCustomer, siSelectProduct, siUpd };
}
