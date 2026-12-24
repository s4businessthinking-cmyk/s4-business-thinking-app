import OwnPayModeSelect from "../settings/OwnPayModeSelect.jsx";
import { isComboProduct } from "../products/comboProduct.js";
import React, { useEffect, useMemo, useRef, useState } from "react";
import { shopOptionsOf } from "../settings/shopOptions.js";
import { ProductNameLookup, ProductCodeLookup, codeLine } from "../sales-invoice/ProductLookupInputs.jsx";
import { C, inp, lbl, btn, th, td, splitRack, productBarcodeUnit, Modal, GridTable, todayIso, fmtDate, fmtDateLong, textMatch, sameProductLine } from "../sales-invoice/SalesInvoiceDesktopForm.jsx";
import { nsq } from "../utils/productSearch";
import { computeStockMap, loadInvoiceRows } from "../inventory/stockFromInvoices";
import { StockBadgeLabel } from "../inventory/StockBadge.jsx";
import { lineNetCost } from "../inventory/lastPurchaseCost.js";
import BillLocationPicker from "../inventory/BillLocationPicker.jsx";
import { billLocationId, billLocationsOf } from "../inventory/billLocation.js";
import { invoiceRowsCacheGen, subscribeInvoiceRowsCache } from "../inventory/stockRowsCache.js";
import GlobalSearchModal from "../product-master/modals/GlobalSearchModal";
import { PM_CSS } from "../product-master/pmStyles";
import PartyPickerWindow, { VENDOR_PICKER_COLS } from "../components/PartyPickerWindow.jsx";
import { PURCHASE_OPTION_DEFAULTS, PURCHASE_OPTION_LABELS, isForeign, rateOf } from "./purchaseOptions.js";
import { CURRENCIES } from "../reports/taxDomain.js";
import { normalizeAdjustments, reasonsFor, rowName } from "../masters/simpleMasters.js";
import { dropdownMouseDown, shouldPreserveTextSelection } from "../utils/dropdownSelectionGuard.js";
import InvoiceScanWindow from "./scan/InvoiceScanWindow.jsx";
import { applyPurchaseScan } from "./scan/applyPurchaseScan.js";
import { printPurchaseInvoice } from "./purchasePrint.js";
import { piToday } from "./purchaseShared.js";
import { withFree } from "../shared/freeLine.js";
import { runDesktopBillShortcuts } from "../utils/desktopFormShortcuts.js";
import DateField from "../components/DateField.jsx";
import PartyAdvanceApply, { advanceUseAmount } from "../components/PartyAdvanceApply.jsx";
import { partyReturnCredit } from "../returns/returnsDomain.js";
import InvoiceBankSelect from "../ledger/InvoiceBankSelect.jsx";
import { isInvoiceBankPayMethod } from "../ledger/invoiceBankPay.js";
import { invoiceStatusLabel } from "../invoices/invoiceSettleKind.js";
import {
  docActionBar,
  docEntryGrid,
  docEntryRow,
  docFieldLbl,
  docFooterCol,
  docFooterGrid,
  docFooterTotals,
  docHdrGrid,
  docItemsPane,
  docNoBox,
  docNoHead,
  docNoValue,
  docPartyRow,
  docProductStrip,
  docSummaryLine,
  docTitleBar,
  docTitleText,
  docTotalAmt,
  docTotalBar,
} from "../sales-invoice/docDesktopLayout.js";

const ACCENT = "#c2410c";

function vendorHaystack(v) {
  return [v.vendorName, v.vendorCode, v.mobileNumber, v.whatsappNumber, v.city, v.trnNumber].filter(Boolean).join(" ");
}

function VendorPickerWindow({ vendors, onPick, onClose, lang }) {
  return <PartyPickerWindow title="Select Vendor"columns={VENDOR_PICKER_COLS} items={vendors} onPick={onPick} onClose={onClose} lang={lang} partyWord="vendor"modalId="vendor-picker" />;
}

function VendorTypeahead({ vendors, value, onChange, onSelect, placeholder, lang, inputRef, onEnterEmpty }) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const navigatedRef = useRef(false);
  const wrapRef = useRef(null);
  const q = String(value || "").trim();

  const matches = useMemo(() => {
    if (!open) return [];
    const key = nsq(q);
    const lower = q.toLowerCase();
    return vendors
      .filter((v) => v && !v.isDeleted && !v.deleted)
      .map((v) => {
        const name = String(v.vendorName || "").toLowerCase();
        const hay = vendorHaystack(v);
        let score = 0;
        if (!q) score = 1;
        else if (name.startsWith(lower)) score = 3;
        else if (name.includes(lower)) score = 2;
        else if (hay.toLowerCase().includes(lower) || (key && nsq(hay).includes(key))) score = 1;
        return { v, score };
      })
      .filter((r) => r.score > 0)
      .sort((a, b) => b.score - a.score || String(a.v.vendorName || "").localeCompare(String(b.v.vendorName || "")))
      .slice(0, 50)
      .map((r) => r.v);
  }, [vendors, q, open]);

  useEffect(() => { setActive(-1); navigatedRef.current = false; }, [q]);
  useEffect(() => {
    const onDown = (e) => { if (!wrapRef.current?.contains(e.target)) setOpen(false); };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, []);

  const pick = (v) => { setOpen(false); onSelect(v); };

  return (
    <div ref={wrapRef} style={{ position: "relative", flex: 1, minWidth: 0 }}>
      <input ref={inputRef} style={inp({ fontWeight: 700 })} value={value} placeholder={placeholder} autoComplete="off"
        onChange={(e) => { onChange(e.target.value); setOpen(true); }}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") { e.preventDefault(); navigatedRef.current = true; if (!open) setOpen(true); else if (matches.length) setActive((i) => (i + 1) % matches.length); }
          else if (e.key === "ArrowUp" && matches.length) { e.preventDefault(); navigatedRef.current = true; setActive((i) => (i < 0 ? matches.length - 1 : (i - 1 + matches.length) % matches.length)); }
          else if (e.key === "Enter") {
            e.preventDefault();
            // Only commit a vendor the user actually arrowed to, or an unambiguous single match —
            // never silently grab the top fuzzy match just because Enter was pressed.
            if (open && navigatedRef.current && active >= 0 && matches[active]) pick(matches[active]);
            else if (open && matches.length === 1) pick(matches[0]);
            else { setOpen(false); onEnterEmpty?.(); }
          }
          else if (e.key === "Escape" && open) { e.preventDefault(); e.stopPropagation(); setOpen(false); }
        }} />
      {open && (
        <div style={{ position: "absolute", top: "calc(100% + 2px)", left: 0, right: -30, zIndex: 1300, background: "#fff", border: `1px solid ${C.border}`, borderRadius: 3, boxShadow: "0 10px 24px rgba(0,0,0,0.25)", maxHeight: 260, overflowY: "auto" }}>
          {matches.length === 0 ? (
            <div style={{ padding: "8px 10px", fontSize: 12, color: "#4b5f86" }}>
              {lang === "bn" ? "এই নামে কোনো supplier নেই — নামটাই বিলে থাকবে" : "No matching supplier — the typed name will be used"}
            </div>
          ) : matches.map((v, i) => (
            <div key={v.id}
              onMouseDown={(e) => dropdownMouseDown(e, inputRef, () => setActive(i))}
              onClick={() => { if (!shouldPreserveTextSelection(inputRef)) pick(v); }}
              onMouseEnter={() => { if (!shouldPreserveTextSelection(inputRef)) setActive(i); }}
              style={{ padding: "5px 10px", cursor: "pointer", background: i === active ? "#eff6ff" : "#fff", borderBottom: "1px solid #fffdf6" }}>
              <div style={{ fontSize: 12.5, fontWeight: 700, color: C.label }}>{v.vendorName}</div>
              <div style={{ fontSize: 11, color: "#4b5f86" }}>{[v.vendorCode && `#${v.vendorCode}`, v.mobileNumber || v.whatsappNumber, v.city].filter(Boolean).join(" · ")}</div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// a typed TRN that is not 15 digits (UAE) gets a soft warning only - it is never blocked or "verified"
const trnLooksOff = (v) => { const d = String(v || "").replace(/\s/g, ""); return !!d && !/^\d{15}$/.test(d); };

export default function PurchaseInvoiceDesktopForm({
  lang = "en", t = {}, shopId, shop, products = [], vendors = [], invoices = [],
  form, setField, lines, setLines, current, setCurrent, totals, paid, balance,
  invoiceNo, editInvoiceId, saving, nameRef, qtyRef,
  helpers,
  onSelectProduct, onChangeCurrentUnit, onAddCurrent, onDelLine, onPickVendor, onCheckDuplicate,
  onConfirm, onSaveDraft, onClose, onNew, onOpenInvoice, onOpenProductMaster, onCancelInvoice, onDeleteInvoice, toast, canEditInvoice = () => true, onProductPatched, canPrint = false,
  purchaseOptions = PURCHASE_OPTION_DEFAULTS, baseCurrency = "AED", onSaveOptions, sourceNote = "",
  billReturns = [],
  // docMode "order": the purchase order window (PurchaseDocsTab) - the same window without payment, stock-only and
  // bill-only fields; historyInvoices: the purchase bills for F8 and the last cost; onPrintDoc: the order's own print.
  docMode = "bill", historyInvoices = null, onPrintDoc = null,
}) {
  const { piCalcLine, piFmt2, piN2, PI_PAY_METHODS, PI_STATUSES, PI_UNITS } = helpers;
  const isOrder = docMode === "order";
  const pastBills = historyInvoices || invoices;
  const bn = lang === "bn";
  // purchase adjustment reasons (Merge / Masters)
  const adjustmentReasons = useMemo(() => reasonsFor(normalizeAdjustments(shop?.adjustmentReasons), "purchase").map((a) => ({ id: a.id, name: rowName(a, bn) })), [shop?.adjustmentReasons, bn]);
  // A saved bill opens read-only (also when stepping with < >); Edit unlocks it where editing is allowed.
  // an order opens from its own page with Edit, so it is never read-only here
  const [locked, setLocked] = useState(!isOrder && !!editInvoiceId);
  useEffect(() => { setLocked(!isOrder && !!editInvoiceId); }, [editInvoiceId, isOrder]);
  const [optionsOpen, setOptionsOpen] = useState(false);
  const [scanOpen, setScanOpen] = useState(false);
  // a scanned bill fills the form; the user checks it and saves as usual
  const applyScan = (res) => {
    setScanOpen(false);
    applyPurchaseScan(res, { pickVendor: onPickVendor, setField, setLines, toast, lang });
  };
  const foreign = isForeign(form, baseCurrency);
  const partyAdvanceAvail = useMemo(
    () => (!foreign ? partyReturnCredit(billReturns, form.vendorId, form.vendorName) : 0),
    [foreign, billReturns, form.vendorId, form.vendorName]
  );
  const billCur = foreign ? String(form.currency).toUpperCase() : baseCurrency;
  const fxRate = rateOf(form, baseCurrency);
  const showRef = isOrder || purchaseOptions.refNo || !!String(form.refNo || "").trim();
  const billLocations = useMemo(() => billLocationsOf(shop), [shop]); // W01 godown picker (hidden for a main-only shop)
  const showCurrency = !isOrder && (purchaseOptions.multiCurrency || foreign);

  const codeRef = useRef(null);
  const vendorRef = useRef(null);
  const supInvRef = useRef(null);
  const unitRef = useRef(null);
  const costRef = useRef(null);
  const discRef = useRef(null);
  const discAmtRef = useRef(null);
  const vatRef = useRef(null);
  const saleRef = useRef(null);
  const [editingLineId, setEditingLineId] = useState(null);
  const [vendorPickerOpen, setVendorPickerOpen] = useState(false);
  const [codeChoices, setCodeChoices] = useState(null);
  const [codeOpenSignal, setCodeOpenSignal] = useState(0);
  const [stockMap, setStockMap] = useState(null);
  const [stockRev, setStockRev] = useState(invoiceRowsCacheGen);
  const [showHistory, setShowHistory] = useState(false);
  const [showSearch, setShowSearch] = useState(false);
  // null = closed; {} = open blank; else seed F10 fields (name and/or code so multi-brand codes all list).
  const [productSearchSeed, setProductSearchSeed] = useState(null);
  const productById = useMemo(() => new Map(products.map((p) => [p.id, p])), [products]);
  const currentProduct = current.productId ? productById.get(current.productId) : null;

  useEffect(() => subscribeInvoiceRowsCache(setStockRev), []);
  // Only the products on this bill (lines + current entry). Full-catalog stock maps freeze large shops.
  const stockProductIdsKey = useMemo(() => {
    const ids = new Set();
    (lines || []).forEach((l) => { if (l?.productId) ids.add(l.productId); });
    if (current?.productId) ids.add(current.productId);
    return [...ids].sort().join(",");
  }, [lines, current?.productId]);
  useEffect(() => {
    let cancelled = false;
    const onlyProductIds = new Set(stockProductIdsKey ? stockProductIdsKey.split(",") : []);
    if (!onlyProductIds.size) {
      setStockMap(null);
      return undefined;
    }
    setStockMap(null);
    loadInvoiceRows()
      .then(({ purchaseInvoices, salesInvoices, deliveryNotes, extras }) => {
        if (!cancelled) {
          setStockMap(computeStockMap(products, purchaseInvoices, salesInvoices, shopId, deliveryNotes, {
            ...extras,
            onlyProductIds,
          }));
        }
      })
      .catch((err) => console.warn("[S4 PI] stock load failed", err));
    return () => { cancelled = true; };
  }, [products, shopId, stockRev, stockProductIdsKey]);

  const navIndex = editInvoiceId ? invoices.findIndex((inv) => inv.id === editInvoiceId) : -1;
  const olderInvoice = editInvoiceId ? invoices[navIndex + 1] : invoices[0];
  const newerInvoice = navIndex > 0 ? invoices[navIndex - 1] : null;
  const savedInvoice = editInvoiceId ? invoices.find((inv) => inv.id === editInvoiceId) : null;

  const lastPurchase = useMemo(() => {
    if (!currentProduct) return null;
    let best = null;
    pastBills.forEach((inv) => {
      if (inv.status === "cancelled" || inv.status === "draft" || inv.id === editInvoiceId) return;
      (inv.items || []).forEach((it) => {
        if (!sameProductLine(it, currentProduct, currentProduct.name)) return;
        if (!best || String(inv.invoiceDate || "") > String(best.inv.invoiceDate || "")) best = { inv, it };
      });
    });
    return best;
  }, [pastBills, currentProduct, editInvoiceId]);

  const resetEntry = () => {
    setEditingLineId(null);
    setCodeChoices(null);
    setCurrent(helpers.emptyCurrent());
    setTimeout(() => nameRef.current?.focus(), 60);
  };

  const addOrUpdate = () => {
    if (!editingLineId) { onAddCurrent(); setCodeChoices(null); return; }
    if (!String(current.name || "").trim()) { toast(bn ? "আইটেমের নাম লিখুন!" : "Enter item name!", "err"); return; }
    if (piN2(current.qty) <= 0) { toast(bn ? "সঠিক পরিমাণ লিখুন!" : "Enter valid quantity!", "err"); return; }
    setLines((prev) => prev.map((it) => (it.id === editingLineId ? { ...current, id: editingLineId } : it)));
    resetEntry();
  };

  // Enter walks Qty → Unit → Cost → Dis% → VAT% → Sale Price; on the last box it adds the line.
  const enterTo = (e, nextRef) => {
    if (e.key !== "Enter") return;
    e.preventDefault();
    if (nextRef?.current && !nextRef.current.disabled) nextRef.current.focus();
    else addOrUpdate();
  };

  const editLine = (it) => {
    setEditingLineId(it.id);
    setCurrent({ ...it });
    setTimeout(() => qtyRef.current?.focus(), 60);
  };

  const pickProduct = (prod) => {
    setCodeChoices(null);
    // a combo product is sold as its components and never bought
    if (isComboProduct(prod)) { toast?.(bn ? `"${prod.name}" কম্বো প্রোডাক্ট - কেনা যায় না, এর উপাদানগুলো কিনুন` : `"${prod.name}" is a combo product - it cannot be purchased; buy its components`, "err"); return; }
    onSelectProduct(prod);
  };

  const exactCodeLookup = () => {
    const key = nsq(current.code);
    if (!key) return false;
    const hits = products.map((p) => productBarcodeUnit(p, key)).filter(Boolean);
    if (!hits.length) return false;
    if (hits.length > 1) {
      setCurrent((p) => ({ ...p, code: "", productId: null }));
      setCodeChoices(hits.map((h) => h.product));
      setCodeOpenSignal((n) => n + 1);
      return true;
    }
    const hit = hits[0];
    pickProduct(hit.product);
    if (hit.unit) setTimeout(() => onChangeCurrentUnit(hit.unit), 0);
    return true;
  };

  const pickName = (name, items) => {
    if (items.length === 1) { pickProduct(items[0]); return; }
    setCurrent((p) => ({ ...p, name, productId: null, code: "" }));
    setCodeChoices(items);
    setCodeOpenSignal((n) => n + 1);
    setTimeout(() => codeRef.current?.focus(), 30);
  };

  const focusMissingHeader = () => {
    if (!String(form.vendorName || "").trim()) setTimeout(() => vendorRef.current?.focus(), 30);
    else if (!isOrder && !String(form.supplierInvoiceNo || "").trim()) setTimeout(() => supInvRef.current?.focus(), 30);
  };

  const shortcutsRef = useRef({});
  shortcutsRef.current = {
    saving,
    locked,
    savedInvoice,
    canDraft: () => !isOrder && (!savedInvoice || savedInvoice.status === "draft") && !locked && !saving,
    onSaveDraft: () => { focusMissingHeader(); onSaveDraft(); },
    onConfirm: () => { focusMissingHeader(); onConfirm(); },
    onNew: () => onNew(),
    canNew: () => !saving,
    onSearch: () => setShowSearch(true),
    onOptions: () => setOptionsOpen(true),
    canOptions: () => !!onSaveOptions && !saving,
    canEdit: () => !!(locked && savedInvoice && canEditInvoice(savedInvoice) && !saving),
    onEdit: () => { setLocked(false); setTimeout(() => nameRef.current?.focus(), 0); },
    canPrint: () => (isOrder
      ? !!(onPrintDoc && canPrint && lines.some((l) => String(l.name || "").trim()) && !saving)
      : !!(purchaseOptions.enablePrint && savedInvoice && canPrint && !saving)),
    onPrint: () => {
      if (isOrder) { onPrintDoc(); return; }
      const vm = vendors.find((v) => v.id === savedInvoice.vendorId);
      printPurchaseInvoice({
        ...savedInvoice,
        vendorAddress: savedInvoice.vendorAddress || vm?.address || "",
        vendorTrn: savedInvoice.vendorTrn || vm?.trnNumber || "",
      }, shop, lang);
    },
  };

  const handlersRef = useRef({});
  handlersRef.current = {
    locked,
    history: () => {
      if (!currentProduct && !String(current.name || "").trim()) { toast(bn ? "আগে Product বাছাই করুন, তারপর F8 চাপুন" : "Select a product first, then press F8", "err"); return; }
      setShowHistory(true);
    },
    newProduct: () => {
      if (!onOpenProductMaster) { toast(bn ? "Product Master খোলার permission নেই" : "No permission to open Product Master", "err"); return; }
      onOpenProductMaster(current.productId ? "" : String(current.name || "").trim());
    },
    productSearch: () => {
      if (current.productId) { setProductSearchSeed({}); return; }
      const seed = {};
      const name = String(current.name || "").trim();
      const code = String(current.code || "").trim();
      if (name) seed.productName = name;
      if (code) seed.productCode = code;
      setProductSearchSeed(seed);
    },
  };

  useEffect(() => {
    const onKey = (e) => {
      const s = shortcutsRef.current;
      if (runDesktopBillShortcuts(e, {
        canSaveDraft: () => s.canDraft(),
        onSaveDraft: s.onSaveDraft,
        canConfirm: () => !s.locked && !s.saving,
        onConfirm: s.onConfirm,
        canNew: () => s.canNew(),
        onNew: s.onNew,
        onSearch: s.onSearch,
        canOptions: () => s.canOptions(),
        onOptions: s.onOptions,
        canEdit: () => s.canEdit(),
        onEdit: s.onEdit,
        canPrint: () => s.canPrint(),
        onPrint: s.onPrint,
      })) return;
      const h = handlersRef.current;
      if (h.locked && ["F9", "F10", "Home"].includes(e.key)) return;
      const tag = String(e.target?.tagName || "").toLowerCase();
      const typing = tag === "select" || ((tag === "input" || tag === "textarea") && String(e.target.value || "").length > 0);
      if (e.key === "F8") { e.preventDefault(); h.history(); }
      else if (e.key === "F9") { e.preventDefault(); h.newProduct(); }
      else if (e.key === "F10") { e.preventDefault(); h.productSearch(); }
      else if (e.key === "Home" && !typing && !e.ctrlKey) { e.preventDefault(); setVendorPickerOpen(true); }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, []);

  const lineRows = lines.filter((it) => String(it.name || "").trim());
  const lineSum = lineRows.reduce((a, it) => {
    const c = piCalcLine(it);
    a.qty += piN2(it.qty); a.gross += c.gross; a.disc += c.disc; a.tax += c.tax; a.total += c.total;
    return a;
  }, { qty: 0, gross: 0, disc: 0, tax: 0, total: 0 });

  const stockOf = currentProduct && stockMap?.has(currentProduct.id) ? stockMap.get(currentProduct.id) : null;
  const rack = splitRack(currentProduct?.rackLocation);
  const unitOptions = currentProduct
    ? [...new Set([
      currentProduct.unit || "Pcs",
      ...(Array.isArray(currentProduct.unitPrices) ? currentProduct.unitPrices.filter((r) => r?.unit && Number(r.factor) > 0).map((r) => r.unit) : []),
      current.unit,
    ].filter(Boolean))]
    : [...new Set([current.unit, ...PI_UNITS].filter(Boolean))];
  const status = savedInvoice ? PI_STATUSES[savedInvoice.status] : null;
  const field = (label, node, labelWidth = 76) => (
    <div style={{ display: "flex", alignItems: "center", gap: 3, minWidth: 0 }}>
      <span style={{ ...lbl, width: labelWidth, flexShrink: 0 }}>{label}</span>
      <div style={{ flex: 1, minWidth: 0 }}>{node}</div>
    </div>
  );

  return (
    <div style={{ background: C.bg, border: `1px solid ${C.border}`, borderRadius: 4, minWidth: 1060, flex: 1, minHeight: 0, display: "flex", flexDirection: "column", overflow: "hidden", fontFamily: 'Tahoma, "MS Sans Serif", Arial, sans-serif', color: C.label }}>
      <fieldset disabled={locked} style={{ display: "contents" }}>
      {/* Header */}
      <div style={docHdrGrid}>
        <div style={docNoBox}>
          <div style={docNoHead}>{isOrder ? "PO No" : "PI No"}</div>
          <div style={docNoValue}>{invoiceNo || "—"}</div>
        </div>
        <div style={{ ...docTitleBar, position: "relative" }}>
          {status && (
            <span style={{ position: "absolute", left: 10, fontSize: 11, fontWeight: 800, padding: "1px 8px", borderRadius: 10, background: status.color, color: "#fff" }}>
              {invoiceStatusLabel(savedInvoice, lang, { [savedInvoice.status]: status }) || (status[lang] || savedInvoice.status)}
              {locked ? ` ·  ${bn ? "শুধু দেখা" : "View only"}` : ""}
            </span>
          )}
          <div style={{ textAlign: "center", lineHeight: 1.1 }}>
            <span style={{ ...docTitleText, color: ACCENT }}>{isOrder ? "PURCHASE ORDER" : "PURCHASE INVOICE"}</span>
            {sourceNote && <div style={{ fontSize: 11, fontWeight: 800, color: "#0f766e" }}>{sourceNote}</div>}
          </div>
        </div>
        <div style={docNoBox}>
          {isOrder ? (
            <>
              <div style={docNoHead}>{bn ? "অর্ডারের তারিখ" : "Order Date"}</div>
              <DateField style={inp({ borderStyle: "none", height: 26, fontWeight: 700 })} value={form.invoiceDate || piToday()} onChange={(e) => setField("invoiceDate", e.target.value)} />
            </>
          ) : (
            <>
              <div style={docNoHead}>{bn ? "এন্ট্রি তারিখ" : "Entry Date"}</div>
              <DateField style={inp({ borderStyle: "none", height: 26, fontWeight: 700 })} value={form.entryDate || piToday()} onChange={(e) => setField("entryDate", e.target.value)} />
            </>
          )}
        </div>
      </div>

      <div style={docPartyRow(isOrder ? "148px minmax(220px,1fr) minmax(150px,200px) minmax(100px,1fr)" : "148px minmax(220px,1fr) 118px minmax(150px,200px) minmax(100px,1fr)")}>
        {isOrder ? (
        <div>
          <div style={lbl}>{bn ? "কবে আসবে" : "Expected On"}</div>
          <DateField style={inp()} value={form.expectedDate || ""} onChange={(e) => setField("expectedDate", e.target.value)} />
        </div>
        ) : (
        <div>
          <div style={lbl}>Supplier Inv. No <span style={{ color: C.red }}>*</span></div>
          <input ref={supInvRef} style={inp(form.supplierInvoiceNo.trim() ? {} : { borderColor: C.red })} value={form.supplierInvoiceNo} placeholder={bn ? "সাপ্লায়ারের বিল নং" : "Supplier's bill no"}
            onChange={(e) => setField("supplierInvoiceNo", e.target.value)}
            onBlur={() => onCheckDuplicate?.()}
            onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); vendorRef.current?.focus(); } }} />
        </div>
        )}
        <div>
          <div style={{ ...lbl, display: "flex", justifyContent: "space-between" }}>
            <span><u>S</u>upplier (Home Key) <span style={{ color: C.red }}>*</span></span>
            <button type="button"onClick={() => handlersRef.current.history()}
              style={{ background: "none", border: "none", padding: 0, color: C.label, fontWeight: 800, fontSize: 12, cursor: "pointer", fontFamily: "inherit" }}>
              F8 - Purchase History
            </button>
          </div>
          <div style={{ display: "flex", gap: 4 }}>
            <VendorTypeahead vendors={vendors} value={form.vendorName} lang={lang} inputRef={vendorRef}
              placeholder={bn ? "সাপ্লায়ারের নাম লিখুন" : "Type supplier name"}
              onEnterEmpty={() => nameRef.current?.focus()}
              onChange={(v) => { setField("vendorName", v); if (form.vendorId) setField("vendorId", ""); }}
              onSelect={(v) => { onPickVendor(v); setTimeout(() => nameRef.current?.focus(), 60); }} />
            <button type="button"onClick={() => setVendorPickerOpen(true)} title="Home: vendor list · Ctrl+O: new vendor"style={btn("#e7eef9", C.label, { height: 26, padding: "0 6px", fontSize: 11, whiteSpace: "nowrap" })}>▼ Home</button>
          </div>
          {vendorPickerOpen && (
            <VendorPickerWindow vendors={vendors} lang={lang}
              onClose={() => { setVendorPickerOpen(false); setTimeout(() => vendorRef.current?.focus(), 30); }}
              onPick={(v) => { setVendorPickerOpen(false); onPickVendor(v); setTimeout(() => nameRef.current?.focus(), 60); }} />
          )}
        </div>
        {!isOrder && (
        <div>
          <div style={lbl}>Invoice Date</div>
          <DateField style={inp()} value={form.invoiceDate} onChange={(e) => setField("invoiceDate", e.target.value)} onBlur={() => onCheckDuplicate?.()} />
        </div>
        )}
        <div style={{ display: "flex", gap: 6 }}>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={lbl}>Mobile</div>
            <input style={inp()} inputMode="tel"value={form.vendorMobile} onChange={(e) => setField("vendorMobile", e.target.value)} />
          </div>
          {!isOrder && <div style={{ flex: 1, minWidth: 0 }}>
            <div style={lbl}>{bn ? "সাপ্লায়ারের TRN" : "Supplier TRN"}</div>
            <input style={inp(trnLooksOff(form.vendorTrn) ? { borderColor: "#b45309" } : undefined)} inputMode="numeric" value={form.vendorTrn || ""} onChange={(e) => setField("vendorTrn", e.target.value)}
              placeholder={bn ? "বিলে যেমন আছে" : "As on the bill"} title={trnLooksOff(form.vendorTrn) ? (bn ? "UAE TRN সাধারণত ১৫ সংখ্যার" : "A UAE TRN is usually 15 digits") : (bn ? "সাপ্লায়ারের বিলে লেখা TRN" : "The TRN printed on the supplier's bill")} />
          </div>}
        </div>
        <div style={{ display: "flex", gap: 8, alignItems: "end" }}>
          {!isOrder && <BillLocationPicker side="purchase" bn={bn} locations={billLocations} value={billLocationId(form, billLocations)} onChange={(v) => setField("locationId", v)}
            labelStyle={lbl} inputStyle={inp({ width: 170 })} />}
          {showRef && (
            <div style={{ width: 130 }}>
              <div style={lbl}>Ref. No</div>
              <input style={inp()} value={form.refNo || ""} placeholder={bn ? "PO / চালান নং" : "PO / challan no"} onChange={(e) => setField("refNo", e.target.value)} />
            </div>
          )}
          {showCurrency && (
            <>
              <div style={{ width: 96 }}>
                <div style={lbl}>Currency</div>
                <select style={inp()} value={foreign ? form.currency : ""} onChange={(e) => { setField("currency", e.target.value); if (!e.target.value) setField("exchangeRate", ""); }}>
                  <option value="">{baseCurrency}</option>
                  {CURRENCIES.filter(([c]) => c !== baseCurrency).map(([c]) => <option key={c} value={c}>{c}</option>)}
                </select>
              </div>
              {foreign && (
                <div style={{ width: 120 }}>
                  <div style={lbl}>1 {billCur} = ? {baseCurrency}</div>
                  <input style={inp(fxRate > 0 ? { textAlign: "right", fontWeight: 700 } : { textAlign: "right", borderColor: C.red })} inputMode="decimal"value={form.exchangeRate || ""} placeholder="3.6725"
                    onChange={(e) => setField("exchangeRate", e.target.value)} />
                </div>
              )}
            </>
          )}
          <span style={{ flex: 1 }} />
          {!isOrder && <button type="button"onClick={() => setScanOpen(true)} title={bn ? "সাপ্লায়ারের বিলের PDF / ছবি থেকে বসান" : "Fill from the supplier bill PDF / picture"}
            style={btn("#ecfdf5", "#15803d", { height: 26, whiteSpace: "nowrap", marginRight: 6 })}> {bn ? "বিল স্ক্যান" : "Scan Bill"}</button>}
          {onSaveOptions && !isOrder && (
            <button type="button"title={bn ? "Ctrl+Shift+O" : "Ctrl+Shift+O"} onClick={() => setOptionsOpen(true)} style={btn("#e7eef9", C.label, { height: 26, whiteSpace: "nowrap" })}> Options</button>
          )}
        </div>
      </div>

      {/* Entry row */}
      <div style={docEntryRow}>
        <div style={docEntryGrid(isOrder ? "minmax(220px,2fr) minmax(200px,2fr) 70px 92px 100px 64px auto" : "minmax(220px,2fr) minmax(200px,2fr) 70px 92px 100px 64px 80px 64px 100px auto")}>
          <div>
            <div style={{ ...lbl, display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
              <span>Product Nam<u>e</u>{" "}
                <button type="button"onClick={() => handlersRef.current.productSearch()} title={bn ? "প্রোডাক্ট সার্চ" : "Search Product"}
                  style={{ background: "none", border: "none", padding: 0, color: "#1d4ed8", fontWeight: 700, fontSize: 12, cursor: "pointer", textDecoration: "underline", fontFamily: "inherit" }}>(F10)</button>
              </span>
              <button type="button"onClick={() => handlersRef.current.newProduct()} style={{ background: "none", border: "none", padding: 0, color: "#1d4ed8", fontWeight: 700, fontSize: 11.5, cursor: "pointer", textDecoration: "underline", marginRight: 40 }}>
                New Product [F9]
              </button>
            </div>
            <ProductNameLookup products={products} value={current.name} inputRef={nameRef}
              onChange={(value) => { setCodeChoices(null); setCurrent((p) => ({ ...p, name: value, productId: null })); }}
              onPickName={pickName}
              onEnterClosed={() => (current.productId ? qtyRef : codeRef).current?.focus()}
              style={inp({ fontWeight: 700 })} />
          </div>
          <div>
            <div style={lbl}>Code / Barcode</div>
            <ProductCodeLookup products={products} value={current.code} inputRef={codeRef} openSignal={codeOpenSignal}
              choices={codeChoices} placeholder={bn ? "স্ক্যান করুন + Enter" : "Scan + Enter"}
              onChange={(value) => setCurrent((p) => ({ ...p, code: value }))}
              onPick={pickProduct} onExactLookup={exactCodeLookup} selectedProduct={currentProduct}
              onEnterEmpty={() => qtyRef.current?.focus()}
              onNotFound={() => toast(bn ? "এই Code/Barcode-এর কোনো পণ্য পাওয়া যায়নি" : "No product found for this code/barcode", "err")}
              style={inp()} />
          </div>
          <div>
            <div style={lbl}>Qty</div>
            <input ref={qtyRef} style={inp({ textAlign: "right" })} inputMode="decimal"value={current.qty}
              onChange={(e) => setCurrent((p) => ({ ...p, qty: e.target.value }))}
              onFocus={(e) => e.target.select()}
              onKeyDown={(e) => enterTo(e, unitRef)} />
          </div>
          <div>
            <div style={lbl}>Unit</div>
            <select ref={unitRef} style={inp()} value={current.unit} onChange={(e) => onChangeCurrentUnit(e.target.value)}
              onKeyDown={(e) => enterTo(e, costRef)}>
              {unitOptions.map((u) => <option key={u} value={u}>{u}</option>)}
            </select>
          </div>
          <div>
            <div style={lbl}>Unit Cost{foreign ? ` (${billCur})` : ""}</div>
            <input ref={costRef} style={inp({ textAlign: "right" })} inputMode="decimal"disabled={current.free === true} value={current.free === true ? "0" : current.unitCost}
              onChange={(e) => setCurrent((p) => ({ ...p, unitCost: e.target.value }))}
              onFocus={(e) => e.target.select()}
              onKeyDown={(e) => enterTo(e, isOrder ? vatRef : discRef)} />
          </div>
          {!isOrder && <div>
            <div style={lbl}>Dis %</div>
            <input ref={discRef} style={inp({ textAlign: "right" })} inputMode="decimal"disabled={current.free === true} value={current.discountPerc}
              onChange={(e) => setCurrent((p) => ({ ...p, discountPerc: e.target.value }))}
              onFocus={(e) => e.target.select()}
              onKeyDown={(e) => enterTo(e, discAmtRef)} />
          </div>}
          {!isOrder && <div>
            <div style={lbl}>Dis Amt</div>
            <input ref={discAmtRef} style={inp({ textAlign: "right" })} inputMode="decimal"value={current.discountFlat || ""}
              disabled={piN2(current.discountPerc) > 0 || current.free === true} title={piN2(current.discountPerc) > 0 ? (bn ? "Dis % দেওয়া আছে — টাকায় ছাড় দিতে Dis % ০ করুন" : "Dis % is set; make it 0 to give a flat discount") : ""}
              onChange={(e) => setCurrent((p) => ({ ...p, discountFlat: e.target.value }))}
              onFocus={(e) => e.target.select()}
              onKeyDown={(e) => enterTo(e, vatRef)} />
          </div>}
          <div>
            <div style={lbl}>VAT %</div>
            <input ref={vatRef} style={inp({ textAlign: "right" })} inputMode="decimal"disabled={current.free === true} value={current.taxPerc}
              onChange={(e) => setCurrent((p) => ({ ...p, taxPerc: e.target.value }))}
              onFocus={(e) => e.target.select()}
              onKeyDown={(e) => enterTo(e, isOrder ? null : saleRef)} />
          </div>
          {!isOrder && <div>
            <div style={lbl}>Sale Price{foreign ? ` (${baseCurrency})` : ""}</div>
            <input ref={saleRef} style={inp({ textAlign: "right", color: C.green, fontWeight: 700 })} inputMode="decimal"value={current.salePrice}
              disabled={!shopOptionsOf(shop).purchaseUpdatesSalePrice} title={shopOptionsOf(shop).purchaseUpdatesSalePrice ? undefined : (bn ? "Options-এ বন্ধ: ক্রয় থেকে বিক্রয় মূল্য বদলায় না" : "Switched off in Options: a purchase does not change the selling price")}
              onChange={(e) => setCurrent((p) => ({ ...p, salePrice: e.target.value }))}
              onFocus={(e) => e.target.select()}
              onKeyDown={(e) => enterTo(e, null)} />
          </div>}
          <div style={{ display: "flex", gap: 4, alignItems: "center" }}>
            {/* Free item: received at no charge - stock comes in at cost 0 (shared/freeLine.js) */}
            {!isOrder && <label title={bn ? "ফ্রি আইটেম: দাম ০, স্টক বাড়ে, প্রোডাক্টের শেষ কেনা দাম বদলায় না" : "Free item: cost 0, stock comes in, the product's last purchase cost is not changed"}
              style={{ display: "flex", alignItems: "center", gap: 2, fontSize: 11.5, fontWeight: 700, color: C.label, whiteSpace: "nowrap", cursor: "pointer" }}>
              <input type="checkbox"checked={current.free === true} onChange={(e) => { const on = e.target.checked; setCurrent((p) => withFree(p, on, "purchase")); }} />
              {bn ? "ফ্রি" : "Free"}
            </label>}
            <button type="button"onClick={addOrUpdate} style={btn("#2c5aa0", "#fff", { height: 26 })}>{editingLineId ? (bn ? "আপডেট" : "Update") : (bn ? "যোগ" : "Add")}</button>
            {editingLineId && <button type="button"onClick={resetEntry} style={btn("#e7eef9", C.label, { height: 26, padding: "0 8px" })}>✕</button>}
          </div>
        </div>
        {/* Product info strip */}
        <div style={docProductStrip}>
          {currentProduct ? (
            <>
              {stockOf == null
                ? <span> {bn ? "স্টক" : "Stock"}: …</span>
                : <StockBadgeLabel stock={stockOf} unit={currentProduct.unit} product={currentProduct} shopId={shopId} shop={shop} lang={lang} as="span"style={{ fontSize: 12.5 }} />}
              <span title={bn ? "শেষ ক্রয় বিলের দাম (ছাড়ের পর, VAT ছাড়া) ও তারিখ; কেনা না থাকলে Product Master-এর দাম" : "Latest purchase bill cost (after discount, excl. VAT) and date; Product Master cost if never bought"}>
                Lnd. Cost: <span style={{ color: "#1e3a8a" }}>{lastPurchase
                  ? `${piFmt2(lineNetCost(lastPurchase.it))} (${fmtDate(lastPurchase.inv.invoiceDate)})`
                  : piFmt2(currentProduct.landingCost)}</span>
              </span>
              <span>Avg. Cost: <span style={{ color: "#1e3a8a" }}>{piFmt2(currentProduct.averageCost || currentProduct.landingCost)}</span></span>
              <span>MRP: <span style={{ color: "#1e3a8a" }}>{piFmt2(currentProduct.mrp)}</span></span>
              <span>Rack: {rack.rack || "—"}</span>
              {currentProduct.brand && <span>Brand: {currentProduct.brand}</span>}
            </>
          ) : (
            <span style={{ color: "#4b5f86", fontWeight: 600 }}>
              {bn ? "পণ্য বাছাই করলে Stock, Cost আর শেষ কেনা দাম এখানে দেখাবে" : "Select a product to see Stock, Cost and the last purchase cost"}
            </span>
          )}
        </div>
      </div>

      {/* Items table */}
      <div style={docItemsPane}>
        <table style={{ width: "100%", borderCollapse: "collapse" }}>
          <thead>
            <tr>
              <th style={{ ...th, textAlign: "center", width: 34 }}>#</th>
              <th style={{ ...th, textAlign: "left" }}>Product Name</th>
              <th style={{ ...th, textAlign: "left" }}>Code/Model</th>
              <th style={{ ...th, textAlign: "left" }}>Brand</th>
              <th style={th}>Qty</th>
              <th style={{ ...th, textAlign: "left" }}>Unit</th>
              <th style={th}>Cost</th>
              <th style={th}>Amount</th>
              {!isOrder && <th style={th}>Dis Amt</th>}
              <th style={th}>VAT%</th>
              <th style={th}>VAT AMT</th>
              <th style={th}>Net Amount</th>
              {!isOrder && <th style={th}>Sale Price</th>}
              <th style={{ ...th, width: 30 }} />
            </tr>
          </thead>
          <tbody>
            {lineRows.length === 0 && (
              <tr><td colSpan={isOrder ? 12 : 14} style={{ ...td, textAlign: "center", color: "#64748b", padding: 14 }}>
                {bn ? "এখনো কোনো item নেই — উপরে পণ্য বাছাই করে Add দিন" : "No items yet — pick a product above and press Add"}
              </td></tr>
            )}
            {lineRows.map((it, i) => {
              const c = piCalcLine(it);
              const selected = it.id === editingLineId;
              return (
                <tr key={it.id} onClick={() => { if (!locked) editLine(it); }} title={locked ? undefined : (bn ? "এডিট করতে ক্লিক করুন" : "Click to edit")}
                  style={{ cursor: locked ? "default" : "pointer", background: selected ? C.sel : i % 2 ? C.rowAlt : "#fff" }}>
                  <td style={{ ...td, textAlign: "center" }}>{i + 1}</td>
                  <td style={{ ...td, textAlign: "left", whiteSpace: "normal", fontWeight: 600 }}>
                    {it.name}
                    {it.free === true && <span style={{ marginLeft: 6, fontSize: 10.5, fontWeight: 800, color: "#15803d" }}>{bn ? "[ফ্রি]" : "[FREE]"}</span>}
                    {it.batchNo && <span title={bn ? "আলাদা stock (ব্যাচ)" : "Separate stock (batch)"} style={{ marginLeft: 6, fontSize: 10.5, fontWeight: 800, color: "#fff", background: "#7c3aed", borderRadius: 8, padding: "0 6px" }}> {it.batchNo}</span>}
                    {purchaseOptions.batchExpiry && it.batchNo && (
                      <label onClick={(e) => e.stopPropagation()} style={{ marginLeft: 6, fontSize: 10.5, color: "#5b21b6", whiteSpace: "nowrap" }} title={bn ? "এই ব্যাচ শেষ যেদিন বিক্রি করা যাবে (ঐচ্ছিক)" : "Last day this batch may be sold (optional)"}>
                        {bn ? "মেয়াদ" : "Expiry"}{" "}
                        <DateField disabled={locked} value={it.expiryDate || ""} onChange={(e) => { const v = e.target.value; setLines((prev) => prev.map((x) => (x.id === it.id ? { ...x, expiryDate: v } : x))); }}
                          style={{ fontSize: 10.5, height: 18, padding: "0 2px", border: "1px solid #c4b5fd", borderRadius: 3 }} />
                      </label>
                    )}
                    {(productById.get(it.productId)?.trackSerial || it.serialNo) && (
                      <div onClick={(e) => e.stopPropagation()} style={{ marginTop: 2 }}>
                        <input disabled={locked} value={it.serialNo || ""} onChange={(e) => { const v = e.target.value; setLines((prev) => prev.map((x) => (x.id === it.id ? { ...x, serialNo: v } : x))); }}
                          placeholder={bn ? `সিরিয়াল / IMEI (${it.qty || 1}টি, কমা দিয়ে)` : `Serial / IMEI (${it.qty || 1}, comma separated)`}
                          style={{ width: "100%", fontSize: 11, height: 20, padding: "0 4px", border: "1px solid #93c5fd", borderRadius: 3 }} />
                      </div>
                    )}
                  </td>
                  <td style={{ ...td, textAlign: "left" }}>{it.code}</td>
                  <td style={{ ...td, textAlign: "left" }}>{it.brand}</td>
                  <td style={td}>{it.qty}</td>
                  <td style={{ ...td, textAlign: "left" }}>{it.unit}</td>
                  <td style={td}>{piFmt2(it.unitCost)}</td>
                  <td style={td}>{piFmt2(c.gross)}</td>
                  {!isOrder && <td style={{ ...td, color: c.disc > 0 ? C.red : td.color }}>{piFmt2(c.disc)}</td>}
                  <td style={td}>{piN2(it.taxPerc)}</td>
                  <td style={td}>{piFmt2(c.tax)}</td>
                  <td style={{ ...td, fontWeight: 800 }}>{piFmt2(c.total)}</td>
                  {!isOrder && <td style={{ ...td, color: C.green }}>{piN2(it.salePrice) > 0 ? piFmt2(it.salePrice) : ""}</td>}
                  <td style={{ ...td, textAlign: "center" }}>
                    <button type="button"title={bn ? "মুছুন" : "Delete"}
                      onClick={(e) => { e.stopPropagation(); if (selected) resetEntry(); onDelLine(it.id); }}
                      style={{ background: "none", border: "none", color: C.red, fontWeight: 900, cursor: "pointer", fontSize: 14 }}>×</button>
                  </td>
                </tr>
              );
            })}
          </tbody>
          {lineRows.length > 0 && (
            <tfoot>
              <tr style={{ background: "#fffdf6", fontWeight: 800 }}>
                <td style={{ ...td, textAlign: "left", fontWeight: 900, position: "sticky", bottom: 0, background: "#fffdf6" }} colSpan={4}>TOTAL ({lineRows.length})</td>
                <td style={{ ...td, fontWeight: 900, position: "sticky", bottom: 0, background: "#fffdf6" }}>{parseFloat(lineSum.qty.toFixed(3))}</td>
                <td style={{ ...td, position: "sticky", bottom: 0, background: "#fffdf6" }} colSpan={2} />
                <td style={{ ...td, fontWeight: 900, position: "sticky", bottom: 0, background: "#fffdf6" }}>{piFmt2(lineSum.gross)}</td>
                {!isOrder && <td style={{ ...td, fontWeight: 900, position: "sticky", bottom: 0, background: "#fffdf6" }}>{piFmt2(lineSum.disc)}</td>}
                <td style={{ ...td, position: "sticky", bottom: 0, background: "#fffdf6" }} />
                <td style={{ ...td, fontWeight: 900, position: "sticky", bottom: 0, background: "#fffdf6" }}>{piFmt2(lineSum.tax)}</td>
                <td style={{ ...td, fontWeight: 900, position: "sticky", bottom: 0, background: "#fffdf6" }}>{piFmt2(lineSum.total)}</td>
                <td style={{ ...td, position: "sticky", bottom: 0, background: "#fffdf6" }} colSpan={isOrder ? 1 : 2} />
              </tr>
            </tfoot>
          )}
        </table>
      </div>

      {/* Bottom: payment + totals */}
      <div style={docFooterGrid}>
        {isOrder ? <div style={docFooterCol} /> : (
        <div style={docFooterCol}>
          {field("Pay Mode", (
            <select style={inp()} value={form.paymentMethod} onChange={(e) => {
              const key = e.target.value;
              setField("paymentMethod", key);
              setField("amountPaid", "");
              if (!isInvoiceBankPayMethod(key)) setField("paymentBank", "");
            }}>
              {Object.entries(PI_PAY_METHODS).map(([k, v]) => <option key={k} value={k}>{v[lang] || v.en}</option>)}
            </select>
          ))}
          {(shopOptionsOf(shop).paymentModes.length > 0 || form.paymentModeName) && field(bn ? "নিজের মোড" : "Own mode", (
            <OwnPayModeSelect className="" style={inp()} lang={lang} surface="purchase" modes={shopOptionsOf(shop).paymentModes} name={form.paymentModeName} method={form.paymentMethod}
              onPick={(p) => { if (p.method !== form.paymentMethod) { setField("paymentMethod", p.method); setField("amountPaid", ""); } setField("paymentModeName", p.paymentModeName); }} />
          ))}
          {isInvoiceBankPayMethod(form.paymentMethod) && field(bn ? "ব্যাংক অ্যাকাউন্ট" : "Bank account", (
            <InvoiceBankSelect
              lang={lang}
              method={form.paymentMethod}
              value={form.paymentBank}
              shop={shop}
              disabled={locked}
              showLabel={false}
              inpStyle={inp()}
              onChange={(v) => setField("paymentBank", v)}
            />
          ))}
          {field("Amount Paid", (
            form.paymentMethod === "cash" ? (
              <input style={inp({ textAlign: "right", fontWeight: 700, background: "#fffdf6" })} readOnly value={piFmt2(paid)}
                title={bn ? "ক্যাশে পুরো টাকা পরিশোধ ধরা হয়" : "Cash bills are fully paid"} />
            ) : (
              <div style={{ display: "flex", gap: 4 }}>
                <input style={inp({ textAlign: "right", fontWeight: 700 })} inputMode="decimal"placeholder="0.00"value={form.amountPaid}
                  onChange={(e) => setField("amountPaid", e.target.value)} />
                <button type="button"disabled={totals.grand <= 0} onClick={() => setField("amountPaid", piFmt2(totals.grand))}
                  title={bn ? "পুরো টাকা পরিশোধ" : "Pay full amount"}
                  style={btn("#e7eef9", C.green, { height: 26, padding: "0 8px", fontSize: 11 })}>{bn ? "পুরো" : "Full"}</button>
              </div>
            )
          ))}
        </div>
        )}
        <div>
          <div style={docFieldLbl}>Narration</div>
          <textarea style={inp({ height: 30, resize: "none", padding: 2, lineHeight: 1.2 })} value={form.note} onChange={(e) => setField("note", e.target.value)} />
        </div>
        <div style={docFooterTotals}>
          {[
            ["Gross Amount", piFmt2(totals.sub)],
            ...(isOrder ? [] : [["Discount", piFmt2(totals.disc)]]),
            ["VAT", piFmt2(totals.tax)],
          ].map(([l, v]) => (
            <div key={l} style={docSummaryLine}><span>{l}</span><span>{v}</span></div>
          ))}
          {!isOrder && <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 4, fontSize: 11, fontWeight: 700 }}>
            <span>{bn ? "সমন্বয়" : "Adj."}</span>
            <input style={inp({ textAlign: "right", height: 20, width: 88 })} inputMode="decimal" placeholder="+ / -" value={form.adjustment || ""}
              onChange={(e) => setField("adjustment", e.target.value)} title={bn ? "VAT-এর পরে + / - (ভাড়া, রাউন্ডিং, রেট পার্থক্য)" : "+ / - after VAT (freight, rounding, rate difference)"} />
          </div>}
          {!isOrder && Number(String(form.adjustment || "").replace(/,/g, "")) !== 0 && adjustmentReasons.length > 0 && (
            <select style={inp({ height: 22 })} value={form.adjustmentReasonId || ""}
              onChange={(e) => { const r = adjustmentReasons.find((x) => x.id === e.target.value); setField("adjustmentReasonId", r?.id || ""); setField("adjustmentReason", r?.name || ""); }}>
              <option value="">{bn ? "সমন্বয়ের কারণ" : "Adjustment reason"}</option>
              {form.adjustmentReasonId && !adjustmentReasons.some((x) => x.id === form.adjustmentReasonId) && <option value={form.adjustmentReasonId}>{form.adjustmentReason}</option>}
              {adjustmentReasons.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
            </select>
          )}
          <div style={docTotalBar}>
            <span style={{ fontWeight: 800 }}>TOTAL</span>
            <span style={docTotalAmt}>{foreign ? billCur : (t.cur || "AED")} {piFmt2(totals.grand)}</span>
          </div>
          {foreign && (
            <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12.5, fontWeight: 800, color: fxRate > 0 ? "#0e7490" : C.red }}>
              <span>= {baseCurrency}</span>
              <span>{fxRate > 0 ? piFmt2(totals.grand * fxRate) : (bn ? "রেট দিন" : "enter rate")}</span>
            </div>
          )}
          {!isOrder && <div style={{ display: "flex", justifyContent: "space-between", fontSize: 13, fontWeight: 900 }}>
            <span style={{ color: C.green }}>Paid {piFmt2(paid)}</span>
            <span style={{ color: balance > 0.01 ? C.red : C.green }}>Bal. {piFmt2(balance)}</span>
          </div>}
          {!isOrder && !locked && form.paymentMethod !== "cash" && partyAdvanceAvail > 0.009 && (() => {
            const priorAdv = piN2(savedInvoice?.advanceApplied);
            const addCap = Math.max(0, totals.grand - priorAdv);
            if (!(Math.min(partyAdvanceAvail, addCap) > 0.009)) return null;
            return (
            <PartyAdvanceApply
              available={partyAdvanceAvail}
              apply={!!form.applyPartyAdvance}
              applyAmount={form.partyAdvanceAmt}
              billTotal={addCap}
              lang={lang}
              cur={billCur}
              style={{ marginTop: 4 }}
              onToggle={(on, maxUse) => {
                // One patch so check/uncheck never loses amountPaidBeforeAdvance mid-batch.
                if (on) {
                  const nextPaid = Math.max(piN2(form.amountPaid), priorAdv + maxUse);
                  setField({
                    amountPaidBeforeAdvance: form.amountPaid,
                    applyPartyAdvance: true,
                    partyAdvanceAmt: String(maxUse),
                    amountPaid: nextPaid ? piFmt2(nextPaid) : "",
                  });
                } else {
                  setField({
                    applyPartyAdvance: false,
                    partyAdvanceAmt: "",
                    amountPaid: form.amountPaidBeforeAdvance ?? "",
                    amountPaidBeforeAdvance: "",
                  });
                }
              }}
              onAmountChange={(v) => {
                const use = advanceUseAmount(true, v, partyAdvanceAvail, addCap);
                const base = form.amountPaidBeforeAdvance != null && form.amountPaidBeforeAdvance !== ""
                  ? piN2(form.amountPaidBeforeAdvance) : piN2(form.amountPaid);
                const nextPaid = Math.max(base, priorAdv + use);
                setField({ partyAdvanceAmt: v, amountPaid: nextPaid ? piFmt2(nextPaid) : "" });
              }}
            />
            );
          })()}
        </div>
      </div>
      </fieldset>

      {/* Action bar */}
      <div style={docActionBar}>
        <div style={{ display: "flex", gap: 6 }}>
          <button type="button"title="Ctrl+N" onClick={onNew} disabled={saving} style={btn()}>{bn ? "নতুন (Ctrl+N)" : "New (Ctrl+N)"}</button>
          <button type="button"title="F7" onClick={() => setShowSearch(true)} style={btn()}> {bn ? "খুঁজুন (F7)" : "Search (F7)"}</button>
          {isOrder && onPrintDoc && canPrint && (
            <button type="button" onClick={() => onPrintDoc()} title="Ctrl+P" style={btn()}> {bn ? "প্রিন্ট (Ctrl+P)" : "Print (Ctrl+P)"}</button>
          )}
          {!isOrder && purchaseOptions.enablePrint && savedInvoice && canPrint && (
            <button type="button"onClick={() => {
              const vm = vendors.find((v) => v.id === savedInvoice.vendorId);
              printPurchaseInvoice({ ...savedInvoice, vendorAddress: savedInvoice.vendorAddress || vm?.address || "", vendorTrn: savedInvoice.vendorTrn || vm?.trnNumber || "" }, shop, lang);
            }} title="Ctrl+P" style={btn()}> {bn ? "প্রিন্ট (Ctrl+P)" : "Print (Ctrl+P)"}</button>
          )}
          {!isOrder && onCancelInvoice && savedInvoice && ["draft", "confirmed", "partial", "paid"].includes(savedInvoice.status) && (
            <button type="button"onClick={() => onCancelInvoice(savedInvoice)} disabled={saving}
              style={btn("#fee2e2", C.red)}> {bn ? "বিল বাতিল" : "Cancel Bill"}</button>
          )}
          {!isOrder && onDeleteInvoice && savedInvoice && ["draft", "cancelled"].includes(savedInvoice.status) && (
            <button type="button"onClick={() => onDeleteInvoice(savedInvoice)} disabled={saving}
              style={btn("#7f1d1d", "#fff")}> {bn ? "মুছুন" : "Delete"}</button>
          )}
        </div>
        <div style={{ display: "flex", gap: 6 }}>
          <button type="button"onClick={onClose} disabled={saving} style={btn()}>{bn ? "বাতিল" : "Cancel"}</button>
          {locked ? (
            canEditInvoice(savedInvoice) ? (
              <button type="button"onClick={() => { setLocked(false); setTimeout(() => nameRef.current?.focus(), 0); }}
                title="Ctrl+E" style={btn("#1d4ed8", "#fff", { padding: "0 22px" })}> {bn ? "এডিট (Ctrl+E)" : "Edit (Ctrl+E)"}</button>
            ) : (
              <button type="button"disabled title={bn ? "এই বিল এডিট করা যাবে না (বাতিল / ওপেনিং / ট্রান্সফার / অনুমতি নেই)" : "This bill cannot be edited (cancelled / opening / transfer / no permission)"}
                style={btn("#e5e7eb", "#6b7280", { padding: "0 22px", cursor: "not-allowed" })}> {bn ? "এডিট বন্ধ" : "Edit locked"}</button>
            )
          ) : (
            <>
              {!isOrder && (!savedInvoice || savedInvoice.status === "draft") && (
                <button type="button"title="Ctrl+Shift+S" onClick={() => { focusMissingHeader(); onSaveDraft(); }} disabled={saving} style={btn("#fef3c7", "#92400e")}>{bn ? "ড্রাফট (Ctrl+Shift+S)" : "Draft (Ctrl+Shift+S)"}</button>
              )}
              <button type="button"title="Ctrl+S" onClick={() => { focusMissingHeader(); onConfirm(); }} disabled={saving} style={btn("#15803d", "#fff", { padding: "0 22px" })}>
                {saving ? "…" : (bn ? "সেভ (Ctrl+S)" : "Save (Ctrl+S)")}
              </button>
            </>
          )}
          <button type="button"title={bn ? "আগের বিল" : "Previous bill"} disabled={!olderInvoice} onClick={() => olderInvoice && onOpenInvoice(olderInvoice)}
            style={btn("#e7eef9", C.label, { padding: "0 12px", marginLeft: 10, opacity: olderInvoice ? 1 : 0.4 })}>&lt;</button>
          <button type="button"title={bn ? "পরের বিল" : "Next bill"} disabled={!newerInvoice} onClick={() => newerInvoice && onOpenInvoice(newerInvoice)}
            style={btn("#e7eef9", C.label, { padding: "0 12px", opacity: newerInvoice ? 1 : 0.4 })}>&gt;</button>
        </div>
      </div>

      {/* Status line */}
      <div style={{ padding: "1px 6px", background: "#fff", borderTop: `1px solid ${C.border}`, minHeight: 18, textAlign: "center", color: C.red, fontWeight: 800, fontSize: 11, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", flexShrink: 0 }}>
        {currentProduct ? `${codeLine(currentProduct)} (Cost:${piFmt2(current.unitCost)}${isOrder ? "" : ` ,Sale:${piFmt2(current.salePrice)}`})` : ""}
      </div>

      {showHistory && (
        <div data-si-modal-open="">
          <PurchaseHistoryModal lang={lang} invoices={pastBills} excludeId={isOrder ? "" : editInvoiceId} product={currentProduct} productName={current.name}
            vendorId={form.vendorId} vendorName={form.vendorName} piCalcLine={piCalcLine} piFmt2={piFmt2} piN2={piN2}
            onClose={() => setShowHistory(false)}
            onOpen={(inv) => { setShowHistory(false); onOpenInvoice(inv); }} />
        </div>
      )}

      {productSearchSeed !== null && (
        <div data-si-modal-open="">
          <style>{PM_CSS}</style>
          <GlobalSearchModal
            products={products}
            showCost
            initialFields={Object.keys(productSearchSeed).length ? productSearchSeed : null}
            rowTitle={bn ? "Double-click বা Enter চাপলে বিলে যোগ হবে" : "Double-click or press Enter to select"}
            onSelect={(p) => pickProduct(p)}
            onClose={() => {
              setProductSearchSeed(null);
              setTimeout(() => { if (document.activeElement === document.body) nameRef.current?.focus(); }, 120);
            }} />
        </div>
      )}

      {scanOpen && (
        <InvoiceScanWindow lang={lang} products={products} vendors={vendors} onApply={applyScan} onClose={() => setScanOpen(false)}
          onOpenProductMaster={onOpenProductMaster} onProductPatched={onProductPatched} />
      )}

      {optionsOpen && onSaveOptions && (
        <div data-si-modal-open="">
          <PurchaseOptionsModal lang={lang} options={purchaseOptions} onSave={onSaveOptions} toast={toast} onClose={() => setOptionsOpen(false)} />
        </div>
      )}

      {showSearch && (
        <div data-si-modal-open="">
          <PurchaseSearchModal invoices={invoices} piFmt2={piFmt2} PI_PAY_METHODS={PI_PAY_METHODS} lang={lang} {...(isOrder ? { noLabel: "PO No", refLabel: "Ref No", showPay: false } : {})}
            onClose={() => setShowSearch(false)}
            onPick={(inv) => { setShowSearch(false); onOpenInvoice(inv); }} />
        </div>
      )}
    </div>
  );
}

function PurchaseOptionsModal({ lang, options, onSave, onClose, toast }) {
  const bn = lang === "bn";
  const [draft, setDraft] = useState({ ...options });
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try {
      await onSave(draft);
      toast?.(bn ? "Purchase Options সেভ হয়েছে — সব ডিভাইসে চালু হবে" : "Purchase Options saved for all devices");
      onClose();
    } catch (e) {
      toast?.(e?.message || String(e), "err");
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal title="Purchase Options"width={560} onClose={() => { if (!busy) onClose(); }}>
      <div style={{ display: "grid", gap: 9 }}>
        {PURCHASE_OPTION_LABELS.map(([key, en, bnText]) => (
          <label key={key} style={{ display: "flex", gap: 8, alignItems: "flex-start", fontSize: 13, fontWeight: 700, color: C.label, cursor: "pointer" }}>
            <input type="checkbox"checked={!!draft[key]} onChange={(e) => setDraft((d) => ({ ...d, [key]: e.target.checked }))} style={{ marginTop: 2 }} />
            <span>{en}<div style={{ fontWeight: 500, fontSize: 11.5, color: "#4b5f86" }}>{bnText}</div></span>
          </label>
        ))}
        <div style={{ fontSize: 11.5, color: "#4b5f86", background: "#fffdf6", border: `1px solid ${C.border}`, padding: "6px 8px", borderRadius: 3 }}>
          {bn
            ? "আলাদা stock-এর অপশনগুলো চালু থাকলে, পণ্যের আগের মাল দোকানে থাকা অবস্থায় সাপ্লায়ার / M.R.P / Landing Cost আলাদা হলে বিলে যোগ করার সময় জিজ্ঞেস করবে। হ্যাঁ বললে লাইনটা নতুন ব্যাচ নম্বর পাবে।"
            : "With the separate-stock options on, adding a line asks when earlier stock is on hand and the vendor / M.R.P / Landing Cost differs. Yes gives the line a new batch number."}
        </div>
        <div style={{ display: "flex", justifyContent: "flex-end", gap: 6 }}>
          <button type="button"onClick={onClose} disabled={busy} style={btn()}>{bn ? "বন্ধ" : "Close"}</button>
          <button type="button"onClick={save} disabled={busy} style={btn("#15803d", "#fff", { padding: "0 22px" })}>{busy ? "…" : "OK"}</button>
        </div>
      </div>
    </Modal>
  );
}

export function PurchaseHistoryModal({ lang, invoices, excludeId, product, productName, vendorId, vendorName, piCalcLine, piFmt2, piN2, onClose, onOpen }) {
  const bn = lang === "bn";
  const wantName = String(product?.name || productName || "").trim().toLowerCase();
  const byProduct = !!(product || wantName);
  const wantVendor = String(vendorName || "").trim().toLowerCase();
  const noVendor = !vendorId && !wantVendor;
  const [allSuppliersTick, setAllSuppliers] = useState(false);
  const allSuppliers = noVendor || allSuppliersTick;

  const rows = useMemo(() => {
    const out = [];
    const fromVendor = (inv) => (vendorId && inv.vendorId === vendorId) || (!!wantVendor && String(inv.vendorName || "").trim().toLowerCase() === wantVendor);
    invoices.forEach((inv) => {
      if (inv.status === "cancelled" || inv.id === excludeId) return;
      if (byProduct) {
        if (!allSuppliers && !fromVendor(inv)) return;
        (inv.items || []).forEach((it, idx) => {
          if (!sameProductLine(it, product, wantName)) return;
          const c = piCalcLine(it);
          out.push({ key: `${inv.id}-${idx}`, inv, qty: piN2(it.qty), unit: it.unit || "", cost: piN2(it.unitCost), disc: c.disc, total: c.total });
        });
      } else {
        if (fromVendor(inv)) out.push({ key: inv.id, inv, qty: (inv.items || []).length, unit: "", cost: 0, disc: piN2(inv.totalDiscount), total: piN2(inv.grandTotal) });
      }
    });
    return out.sort((a, b) => String(b.inv.invoiceDate || "").localeCompare(String(a.inv.invoiceDate || "")) || String(b.inv.invoiceNo).localeCompare(String(a.inv.invoiceNo)));
  }, [invoices, excludeId, byProduct, allSuppliers, product, wantName, vendorId, wantVendor, piCalcLine, piN2]);

  const title = byProduct
    ? `PURCHASE HISTORY OF ${(product?.name || productName || "").toUpperCase()}${allSuppliers ? " (ALL SUPPLIERS)" : `FROM ${String(vendorName || "").toUpperCase()}`}`
    : `PURCHASES FROM ${String(vendorName || "").toUpperCase()}`;

  const columns = byProduct ? [
    { key: "no", label: "PI No", width: 80, bold: true, render: (r) => r.inv.invoiceNo },
    { key: "date", label: "Date", width: 90, render: (r) => fmtDate(r.inv.invoiceDate) },
    { key: "sup", label: "Supplier", width: 200, render: (r) => r.inv.vendorName || "—" },
    { key: "sinv", label: "Sup. Inv No", width: 100, render: (r) => r.inv.supplierInvoiceNo || "" },
    { key: "qty", label: "Qty", width: 80, align: "right", render: (r) => `${r.qty} ${r.unit}` },
    { key: "cost", label: "Cost", width: 80, align: "right", bold: true, render: (r) => piFmt2(r.cost) },
    { key: "disc", label: "Discount", width: 75, align: "right", render: (r) => piFmt2(r.disc) },
    { key: "net", label: "Net Amt", width: 90, align: "right", render: (r) => piFmt2(r.total) },
  ] : [
    { key: "no", label: "PI No", width: 80, bold: true, render: (r) => r.inv.invoiceNo },
    { key: "date", label: "Date", width: 90, render: (r) => fmtDate(r.inv.invoiceDate) },
    { key: "sinv", label: "Sup. Inv No", width: 110, render: (r) => r.inv.supplierInvoiceNo || "" },
    { key: "items", label: "Items", width: 60, align: "right", render: (r) => r.qty },
    { key: "net", label: "Net Amount", width: 100, align: "right", bold: true, render: (r) => piFmt2(r.total) },
    { key: "paid", label: "Paid", width: 90, align: "right", render: (r) => piFmt2(r.inv.amountPaid) },
    { key: "bal", label: "Balance", width: 90, align: "right", render: (r) => piFmt2(r.inv.balanceDue), color: (r) => (piN2(r.inv.balanceDue) > 0.01 ? C.red : undefined) },
  ];

  return (
    <Modal title={title} onClose={onClose} width={900}>
      <div style={{ border: `1px solid ${C.border}`, maxHeight: "50vh", overflow: "auto" }}>
        <GridTable columns={columns} rows={rows} rowKey={(r) => r.key} onRowDoubleClick={(r) => onOpen(r.inv)}
          emptyText={byProduct
            ? (allSuppliers ? (bn ? "এই পণ্য আগে কেনা হয়নি" : "This product was never purchased") : (bn ? "এই সাপ্লায়ারের থেকে এই পণ্য আগে কেনা হয়নি" : "This product was never bought from this supplier"))
            : (bn ? "এই সাপ্লায়ারের আগের কোনো বিল নেই" : "No previous bills from this supplier")} />
      </div>
      <div style={{ display: "flex", alignItems: "center", gap: 14, marginTop: 8 }}>
        {byProduct && !noVendor && (
          <label style={{ ...lbl, fontWeight: 600, display: "flex", alignItems: "center", gap: 4, cursor: "pointer" }}>
            <input type="checkbox"checked={allSuppliersTick} onChange={(e) => setAllSuppliers(e.target.checked)} /> All Suppliers
          </label>
        )}
        <span style={{ fontSize: 11.5, color: "#4b5f86" }}>{bn ? "বিল খুলতে row-তে double click করুন" : "Double click a row to open the bill"}</span>
        <button type="button"onClick={onClose} style={btn("#e7eef9", C.label, { marginLeft: "auto" })}>CLOSE</button>
      </div>
    </Modal>
  );
}

// noLabel / refLabel / showPay: the purchase order and goods received note use this window for their own documents.
export function PurchaseSearchModal({ invoices, piFmt2, PI_PAY_METHODS = {}, lang, onClose, onPick, noLabel = "PI No", refLabel = "Supplier Inv No", showPay = true }) {
  const bn = lang === "bn";
  const [from, setFrom] = useState(todayIso);
  const [to, setTo] = useState(todayIso);
  const [crit, setCrit] = useState({ billNo: "", supplier: "", supInv: "", net: "" });
  const [extended, setExtended] = useState(false);
  const setC = (k, v) => setCrit((p) => ({ ...p, [k]: v }));
  const payLabel = (inv) => PI_PAY_METHODS[inv.paymentMethod]?.en || inv.paymentMethod || "";

  const rows = useMemo(() => invoices.filter((inv) => {
    const d = String(inv.invoiceDate || "").slice(0, 10);
    if (from && d < from) return false;
    if (to && d > to) return false;
    return textMatch(inv.invoiceNo, crit.billNo, extended)
      && textMatch(inv.vendorName, crit.supplier, extended)
      && textMatch(inv.supplierInvoiceNo, crit.supInv, extended)
      && textMatch(piFmt2(inv.grandTotal), crit.net, extended);
  }).slice(0, 500), [invoices, from, to, crit, extended, piFmt2]);

  const box = (label, key) => (
    <label style={{ display: "grid", gap: 2 }}>
      <span style={lbl}>{label}</span>
      <input style={inp({ height: 26 })} value={crit[key]} onChange={(e) => setC(key, e.target.value)}
        onKeyDown={(e) => { if (e.key === "Enter" && rows[0]) { e.preventDefault(); onPick(rows[0]); } }} />
    </label>
  );

  const columns = [
    { key: "no", label: noLabel, width: 80, render: (r) => r.invoiceNo },
    { key: "date", label: "Date", width: 100, render: (r) => fmtDateLong(r.invoiceDate) },
    { key: "sup", label: "Supplier", width: 260, render: (r) => r.vendorName || "—" },
    { key: "sinv", label: refLabel, width: 100, render: (r) => r.supplierInvoiceNo || "" },
    ...(showPay ? [{ key: "pay", label: "Paymode", width: 90, render: payLabel }] : []),
    { key: "net", label: "Net Amount", width: 110, align: "right", render: (r) => piFmt2(r.grandTotal),
      color: (r) => (r.status === "cancelled" ? "#9ca3af" : undefined) },
  ];

  return (
    <Modal title="Search"onClose={onClose} width={800}>
      <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 10 }}>
        <span style={lbl}><u>F</u>rom</span>
        <DateField style={inp({ width: 140 })} value={from} onChange={(e) => setFrom(e.target.value)} />
        <span style={{ ...lbl, marginLeft: 8 }}><u>T</u>o</span>
        <DateField style={inp({ width: 140 })} value={to} onChange={(e) => setTo(e.target.value)} />
        <button type="button"onClick={onClose} style={btn("#e7eef9", C.label, { width: 80, marginLeft: "auto" })}>Close</button>
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: "6px 4px" }}>
        {box(noLabel, "billNo")}
        {box("Supplier", "supplier")}
        {box(refLabel, "supInv")}
        {box("Net Amount", "net")}
      </div>
      <label style={{ ...lbl, display: "flex", alignItems: "center", gap: 6, marginTop: 8, marginBottom: 6, cursor: "pointer" }}>
        <input type="checkbox"checked={extended} onChange={(e) => setExtended(e.target.checked)} /> Extended Search
        <span style={{ color: "#8b1a1a", marginLeft: 20, fontWeight: 700 }}>(Will display all details containing the search text in any part of the field)</span>
      </label>
      <div style={{ border: `1px solid ${C.border}`, height: "44vh", overflow: "auto" }}>
        <GridTable columns={columns} rows={rows} rowKey={(r) => r.id} onRowDoubleClick={onPick} minRows={16} />
      </div>
      <div style={{ fontSize: 11.5, color: "#4b5f86", marginTop: 6 }}>
        {rows.length} {bn ? "টি বিল · খুলতে double click করুন" : "bill(s) · double click to open"}
      </div>
    </Modal>
  );
}
