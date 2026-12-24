import { entryDay } from "../utils/workingDate.js";
import { comboLineIn } from "../products/comboProduct.js";
import React, { useEffect, useMemo, useRef, useState } from "react";
import { PM_CSS } from "../product-master/pmStyles";
import { SI_CSS, usePmFitHeight, usePmMobile } from "../sales-invoice/siSkin";
import { DocDateRange, DocKindSwitch } from "../components/DocListFilters.jsx";
import { inDateRange } from "../utils/docStatusFilter.js";
import { siUnitOptionsFor } from "../sales-invoice/salesInvoiceShared.js";
import { ProductNameLookup, ProductCodeLookup } from "../sales-invoice/ProductLookupInputs.jsx";
import { offlineCreate, offlineGetById, offlinePatch, offlineRemove, offlineUpdate } from "../offline/offlineRepository";
import { subscribeShopCollection } from "../offline/realtimeSync";
import { printWithSettings } from "../print/printSettings.js";
import WhatsAppButton from "../share/WhatsAppButton.jsx";
import { docMessage, partyPhone, pdfFileName } from "../share/whatsappDocShare.js";
import { generateStatementHTML } from "../print/printDesign.js";
import { logAudit } from "../utils/auditLog.js";
import { MinimizedChip, useEscapeKey, useWindowState, WindowButtons } from "../components/WindowChrome.jsx";
import { C, btn, inp, lbl, td, th, productBarcodeUnit, splitRack } from "../sales-invoice/SalesInvoiceDesktopForm.jsx";
import { docProductStrip, docWinFrameStyle, docWinTitleChrome } from "../sales-invoice/docDesktopLayout.js";
import { computeStockMap, loadInvoiceRows } from "../inventory/stockFromInvoices";
import { StockBadgeLabel } from "../inventory/StockBadge.jsx";
import { invoiceRowsCacheGen, subscribeInvoiceRowsCache } from "../inventory/stockRowsCache.js";
import { lastPurchaseCostByProduct } from "../inventory/lastPurchaseCost.js";
import { loadDocPrintOptions } from "../print/docPrintOptions.js";
import { purchaseDocHtml } from "./purchaseDocPrint.js";
import DocPrintOptionsWindow from "../print/DocPrintOptionsWindow.jsx";
import { nsq } from "../utils/productSearch";
import { orderLines, orderProgress, billOfReceipt, docTotals, pendingProductCount, orderLineKey, applyBackorderToOrder, backorderItemsFromShortage, orderDifferences, differenceLines } from "./purchaseDocs.js";
import { approvalLimitOf, approvalOf, approvalOnCreate, approvalOnEdit, decisionPatch, orderIsReleased, releaseBlockReason } from "./poApproval.js";
import { poEmailParts } from "./poMessage.js";
import { orderPending, poListCsvRows, poListFileName, poListTotals } from "./poList.js";
import { grnBilling, grnListCsvRows, grnListFileName, grnListTotals } from "./grnList.js";
import { saveTextFile } from "../utils/saveTextFile.js";
import { csvText } from "../reports/vatExport.js";
import { customerEmail, mailtoUrl } from "../share/reminderChannels.js";
import { openLink } from "../utils/openLink.js";
import DateField from "../components/DateField.jsx";
import { useFormSaveShortcut, useFindShortcut } from "../utils/useDesktopFormShortcuts.js";
import { hintFind, hintSave, runDesktopBillShortcuts } from "../utils/desktopFormShortcuts.js";
import GlobalSearchModal from "../product-master/modals/GlobalSearchModal";
import PartyPickerWindow, { VENDOR_PICKER_COLS } from "../components/PartyPickerWindow.jsx";
import PurchaseInvoiceDesktopForm, { PurchaseHistoryModal, PurchaseSearchModal } from "./PurchaseInvoiceDesktopForm.jsx";
import { PI_PAY_METHODS, PI_UNITS, piCalcLine } from "./purchaseShared.js";
import { piFmt2, piN2 } from "../shared/appShared.jsx";

const n2 = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const fq = (v) => String(parseFloat(n2(v).toFixed(4)));
const fm = (v) => n2(v).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const localDay = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
const fmtDay = (d) => (d ? String(d).slice(0, 10).split("-").reverse().join("/") : "");
const costOf = (p) => n2(p?.landingCost) || n2(p?.averageCost);
const vatOf = (p) => String(p?.purchaseVat ?? p?.salesVat ?? "5");
const emptyCurrent = () => ({ productId: null, name: "", code: "", brand: "", unit: "Pcs", qty: "", unitCost: "", taxPerc: "5" });

const KIND = {
  po: {
    col: "purchaseOrders", noKey: "orderNo", dateKey: "orderDate", prefix: "PO", serial: "lastPOSerial", accent: "#1d4ed8",
    title: ["পারচেজ অর্ডার", "Purchase Order"], newBtn: ["নতুন অর্ডার", "New Order"], print: "PURCHASE ORDER",
    empty: ["এখনো কোনো পারচেজ অর্ডার নেই", "No purchase orders yet"],
    hint: ["সাপ্লায়ারকে মাল অর্ডার দিন — স্টক বদলায় না। মাল এলে 'মাল গ্রহণ'বা 'পারচেজ বিল'বানান।", "Order goods from a supplier — stock does not change. When goods arrive make a Goods Received note or a Purchase bill."],
  },
  grn: {
    col: "goodsReceipts", noKey: "grnNo", dateKey: "receiveDate", prefix: "GRN", serial: "lastGRSerial", accent: "#0f766e",
    title: ["মাল গ্রহণ (Delivery Note Received)", "Delivery Note (Received)"], newBtn: ["নতুন মাল গ্রহণ", "New Goods Received"], print: "GOODS RECEIVED NOTE",
    empty: ["এখনো কোনো মাল গ্রহণ নেই", "No goods received yet"],
    hint: ["সাপ্লায়ারের মাল এসেছে কিন্তু বিল আসেনি — এখানে লিখলে সাথে সাথে স্টকে যোগ হয়। বিল এলে 'পারচেজ বিল বানান'চাপুন।", "Goods arrived before the supplier's bill — stock goes up now. When the bill comes press 'Make Purchase Bill'."],
  },
};

const STATUS = {
  open: ["অপেক্ষায়", "Pending", "#0369a1"],
  partial: ["আংশিক এসেছে", "Partly received", "#a16207"],
  received: ["সব এসেছে", "Received", "#15803d"],
  invoiced: ["ইনভয়েস হয়েছে", "Invoiced", "#15803d"],
  closed: ["বন্ধ", "Closed", "#475569"],
  confirmed: ["স্টকে যোগ হয়েছে", "In stock", "#0f766e"],
  billed: ["বিল হয়েছে", "Billed", "#15803d"],
  cancelled: ["বাতিল", "Cancelled", "#6b7280"],
};

export default function PurchaseDocsTab({ kind = "po", lang = "en", shopId, user, profile, isOwner, canManage, canDelete = false, canPrint = false, products = [], vendors = [], toast, shopName = "", cur = "AED", makeNo, leaveGuard = null, incoming = null, onIncomingHandled, onMakePurchase, onMakeReceipt, wideDesktop = false, onOpenRelatedTab = null, shop = null, onOpenProductMaster = null, productFromMaster = null, vendorFromMaster = null }) {
  const bn = lang === "bn";
  const approvalLimit = approvalLimitOf(shop);
  const L = (b, e) => (bn ? b : e);
  const K = KIND[kind];
  const T = (key) => K[key][bn ? 0 : 1];
  const isPO = kind === "po";

  const [rows, setRows] = useState([]);
  const [bills, setBills] = useState([]);
  const [receipts, setReceipts] = useState([]);
  const [view, setView] = useState("list");
  const [sel, setSel] = useState(null);
  const [editId, setEditId] = useState(null);
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("active");
  const [dFrom, setDFrom] = useState("");
  const [dTo, setDTo] = useState("");
  // Delivery Note (Received) only: pick several, bill them together as one Purchase Invoice.
  const [combineSel, setCombineSel] = useState(() => new Set());
  const [notGot, setNotGot] = useState(() => new Set());
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({});
  const [lines, setLines] = useState([]);
  const [current, setCurrent] = useState(emptyCurrent());
  const [editLineKey, setEditLineKey] = useState(null);
  const [codeChoices, setCodeChoices] = useState(null);
  const [codeOpenSignal, setCodeOpenSignal] = useState(0);
  // The bill-form windows, as on the Sales Order / Purchase Invoice: Home vendor list, F8 history, F10 product search, F7 find.
  const [vendorPickerOpen, setVendorPickerOpen] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const [productSearchSeed, setProductSearchSeed] = useState(null);
  const [showFind, setShowFind] = useState(false);
  const mobile = usePmMobile();
  const rootRef = useRef(null);
  const listSearchRef = useRef(null);
  const nameRef = useRef(null);
  const codeRef = useRef(null);
  const qtyRef = useRef(null);
  const fitH = usePmFitHeight(rootRef, mobile, view);
  const win = useWindowState({ maximized: true });
  useEffect(() => { if (view !== "form") win.restore(); }, [view]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (view === "form" && !wideDesktop && !mobile && !lines.length) setTimeout(() => nameRef.current?.focus(), 50); }, [view]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!shopId) return undefined;
    const subs = [
      subscribeShopCollection({ collectionName: K.col, shopId, onRows: (list) => setRows(list || []) }),
      subscribeShopCollection({ collectionName: "purchaseInvoices", shopId, onRows: (list) => setBills(list || []) }),
      ...(isPO ? [subscribeShopCollection({ collectionName: "goodsReceipts", shopId, onRows: (list) => setReceipts(list || []) })] : []),
    ];
    return () => subs.forEach((u) => { try { u?.(); } catch { /* ignore */ } });
  }, [shopId, K.col, isPO]);

  // Product info line under the entry row (same as the Purchase Invoice / Delivery Note): stock, cost, MRP, rack, brand.
  const currentProduct = useMemo(() => (current.productId ? products.find((p) => p.id === current.productId) || null : null), [current.productId, products]);
  const [stockOfCurrent, setStockOfCurrent] = useState(null);
  const [stockRev, setStockRev] = useState(invoiceRowsCacheGen);
  useEffect(() => subscribeInvoiceRowsCache(setStockRev), []);
  useEffect(() => {
    if (!currentProduct) { setStockOfCurrent(null); return undefined; }
    let cancelled = false;
    setStockOfCurrent(null);
    loadInvoiceRows()
      .then(({ purchaseInvoices, salesInvoices, deliveryNotes, extras }) => {
        if (cancelled) return;
        const map = computeStockMap([currentProduct], purchaseInvoices, salesInvoices, shopId, deliveryNotes, { ...extras, onlyProductIds: new Set([currentProduct.id]) });
        setStockOfCurrent(map.get(currentProduct.id) ?? 0);
      })
      .catch((err) => console.warn("[S4 PurchaseDocs] stock load failed", err));
    return () => { cancelled = true; };
  }, [currentProduct, shopId, stockRev]);
  const lastBuyOfCurrent = useMemo(
    () => (currentProduct ? lastPurchaseCostByProduct(bills, [currentProduct.id], shopId)[currentProduct.id] || null : null),
    [bills, currentProduct, shopId],
  );

  const noOf = (r) => r?.[K.noKey] || "";
  const forBill = (srcLines) => srcLines.map((l) => {
    const p = products.find((x) => x.id === l.productId);
    return { productId: l.productId, name: l.name, code: l.code, brand: l.brand, unit: l.unit, qty: l.qty, unitCost: n2(l.unitCost) > 0 ? l.unitCost : (costOf(p) || ""), taxPerc: isPO ? l.taxPerc : vatOf(p), salePrice: p?.vatInclusive || p?.mrp || p?.vatExclusive || "" };
  });
  const stateOf = (r) => {
    if (r.status === "cancelled") return "cancelled";
    if (isPO) return orderProgress(r, bills, receipts);
    return billOfReceipt(r, bills) ? "billed" : "confirmed";
  };
  // withApproval: false when the list shows approval in its own column
  const badge = (r, { withApproval = true } = {}) => {
    const [b, e, c] = STATUS[stateOf(r)] || STATUS.open;
    const ap = withApproval && isPO && r.status !== "cancelled" ? approvalOf(r) : "none";
    return (
      <>
        <span className="si-badge"style={{ color: c }}>{bn ? b : e}</span>
        {ap === "pending" && <span className="si-badge"style={{ color: "#b45309", marginLeft: 4 }}>{L("অনুমোদন বাকি", "Needs approval")}</span>}
        {ap === "rejected" && <span className="si-badge"style={{ color: "#b91c1c", marginLeft: 4 }}>{L("অনুমোদন হয়নি", "Rejected")}</span>}
      </>
    );
  };

  const emptyForm = () => ({ date: entryDay(), extra: "", refNo: "", vendorId: "", vendorName: "", vendorMobile: "", note: "", purchaseOrderId: "", purchaseOrderNo: "" });
  const dirty = view === "form" && lines.length > 0;
  const leaveOk = () => !dirty || window.confirm(L("এটা সেভ হয়নি। তবুও চলে যাবেন?", "This is not saved. Leave anyway?"));
  const backToList = () => { if (leaveOk()) { setSel(null); setEditId(null); setView("list"); } };
  useEffect(() => {
    if (!leaveGuard || view === "list") return undefined;
    const guard = { leave: () => leaveOk(), back: () => { backToList(); return true; } };
    leaveGuard.current = guard;
    return () => { if (leaveGuard.current === guard) leaveGuard.current = null; };
  });
  useEscapeKey(backToList, { enabled: view !== "list", level: view === "form" ? 2 : 1 });

  const openNew = () => { setForm(emptyForm()); setLines([]); setCurrent(emptyCurrent()); setEditLineKey(null); setEditId(null); setView("form"); };
  const openEdit = (r) => {
    setForm({ date: r[K.dateKey] || localDay(), extra: isPO ? (r.expectedDate || "") : (r.supplierRef || ""), refNo: r.refNo || "", vendorId: r.vendorId || "", vendorName: r.vendorName || "", vendorMobile: r.vendorMobile || "", note: r.note || "", purchaseOrderId: r.purchaseOrderId || "", purchaseOrderNo: r.purchaseOrderNo || "" });
    setLines((r.items || []).map((it, i) => ({ key: `${it.productId || it.name}-${i}`, productId: it.productId || null, name: it.name || "", code: it.code || "", brand: it.brand || "", unit: it.unit || "Pcs", qty: String(it.qty ?? ""), unitCost: it.unitCost != null ? String(it.unitCost) : "", taxPerc: String(it.taxPerc ?? "5") })));
    setCurrent(emptyCurrent());
    setEditLineKey(null);
    setEditId(r.id); setView("form");
  };

  // A purchase order handed over to become a goods received note.
  useEffect(() => {
    if (!incoming?.doc || isPO) return;
    onIncomingHandled?.();
    const { doc, lines: src } = incoming;
    setForm({ ...emptyForm(), vendorId: doc.vendorId || "", vendorName: doc.vendorName || "", vendorMobile: doc.vendorMobile || "", purchaseOrderId: doc.id, purchaseOrderNo: doc.orderNo || "" });
    setLines((src || []).map((l, i) => ({ key: `${l.productId || l.name}-${i}`, productId: l.productId || null, name: l.name || "", code: l.code || "", brand: l.brand || "", unit: l.unit || "Pcs", qty: String(l.qty ?? ""), unitCost: l.unitCost != null ? String(l.unitCost) : "", taxPerc: String(l.taxPerc ?? "5") })));
    setCurrent(emptyCurrent());
    setEditLineKey(null);
    setEditId(null); setView("form");
     // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [incoming]);
  useEffect(() => { setNotGot(new Set()); }, [sel?.id]);

  const setF = (k, v) => setForm((f) => ({ ...f, [k]: v }));
  const pickVendorByName = (name) => {
    const v = vendors.find((x) => String(x.vendorName || "").trim().toLowerCase() === String(name).trim().toLowerCase());
    setForm((f) => ({ ...f, vendorName: name, vendorId: v?.id || "", vendorMobile: v?.mobile || v?.vendorMobile || f.vendorMobile }));
  };
  const selectCurrentProduct = (p) => {
    setCodeChoices(null);
    setCurrent((c) => ({ productId: p.id, name: p.name || "", code: p.code || p.barcode || "", brand: p.brand || "", unit: p.unit || "Pcs", qty: c.qty || "1", unitCost: costOf(p) ? String(costOf(p)) : "", taxPerc: vatOf(p) }));
    setTimeout(() => qtyRef.current?.focus(), 80);
  };
  const changeCurrentUnit = (unit) => setCurrent((c) => ({ ...c, unit }));
  // Name box matches by product name only; code box matches by code/barcode only — same split as Sales Order's lookup, so typing a code into the name box never pulls in a product.
  const exactCodeLookup = () => {
    const key = nsq(current.code);
    if (!key) return false;
    const hits = products.map((p) => productBarcodeUnit(p, key)).filter(Boolean);
    if (!hits.length) return false;
    if (hits.length > 1) {
      setCurrent((c) => ({ ...c, code: "", productId: null }));
      setCodeChoices(hits.map((h) => h.product));
      setCodeOpenSignal((n) => n + 1);
      return true;
    }
    const hit = hits[0];
    selectCurrentProduct(hit.product);
    if (hit.unit) setTimeout(() => changeCurrentUnit(hit.unit), 0);
    return true;
  };
  const pickName = (name, items) => {
    if (items.length === 1) { selectCurrentProduct(items[0]); return; }
    setCurrent((c) => ({ ...c, name, productId: null, code: "" }));
    setCodeChoices(items);
    setCodeOpenSignal((n) => n + 1);
    setTimeout(() => codeRef.current?.focus(), 30);
  };
  const addCurrentItem = () => {
    if (!current.name.trim()) { toast?.(L("পণ্যের নাম দিন", "Enter a product name"), "err"); return; }
    if (!current.qty || n2(current.qty) <= 0) { toast?.(L("পরিমাণ দিন", "Enter a quantity"), "err"); return; }
    const entry = { productId: current.productId, name: current.name.trim(), code: current.code, brand: current.brand, unit: current.unit || "Pcs", qty: current.qty, unitCost: current.unitCost, taxPerc: current.taxPerc };
    // Editing a line: it is replaced in the same place; otherwise a new line is added at the end.
    if (editLineKey && lines.some((l) => l.key === editLineKey)) {
      setLines((ls) => ls.map((l) => (l.key === editLineKey ? { ...entry, key: editLineKey } : l)));
    } else {
      setLines((ls) => [...ls, { ...entry, key: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}` }]);
    }
    setEditLineKey(null);
    setCurrent(emptyCurrent());
    setCodeChoices(null);
    setTimeout(() => nameRef.current?.focus(), 80);
  };
  const enterAdd = (e) => { if (e.key === "Enter") addCurrentItem(); };
  // Click a line: it goes up into the entry row to change, then Update puts it back (same as the Sales / Purchase invoice).
  const editLine = (l) => {
    setCodeChoices(null);
    setCurrent({ productId: l.productId || null, name: l.name || "", code: l.code || "", brand: l.brand || "", unit: l.unit || "Pcs", qty: String(l.qty ?? ""), unitCost: String(l.unitCost ?? ""), taxPerc: String(l.taxPerc ?? "5") });
    setEditLineKey(l.key);
    setTimeout(() => qtyRef.current?.focus(), 60);
  };
  const cancelLineEdit = () => { setEditLineKey(null); setCurrent(emptyCurrent()); setCodeChoices(null); setTimeout(() => nameRef.current?.focus(), 60); };
  const updLine = (key, patch) => setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  const removeLine = (key) => { setLines((ls) => ls.filter((l) => l.key !== key)); if (key === editLineKey) { setEditLineKey(null); setCurrent(emptyCurrent()); } };

  const save = async () => {
    if (saving) return;
    if (!form.vendorName.trim()) return toast?.(L("সাপ্লায়ারের নাম দিন", "Enter the supplier"), "err");
    if (!form.date) return toast?.(L("তারিখ দিন", "Pick a date"), "err");
    const used = lines.filter((l) => n2(l.qty) > 0);
    if (!used.length) return toast?.(L("অন্তত একটা পণ্য ও পরিমাণ দিন", "Add at least one product with a quantity"), "err");
    const bad = used.find((l) => n2(l.unitCost) < 0 || n2(l.taxPerc) < 0);
    const comboLine = comboLineIn(used, (id) => products.find((p) => p.id === id));
    if (comboLine) return toast?.(L(`"${comboLine.name}" কম্বো প্রোডাক্ট - কেনা যায় না, এর উপাদানগুলো কিনুন`, `"${comboLine.name}" is a combo product - it cannot be purchased; buy its components`), "err");
    if (bad) return toast?.(L(` "${bad.name}": দাম বা VAT মাইনাস হতে পারে না`, ` "${bad.name}": cost or VAT can't be negative`), "err");
    if (editLineKey) return toast?.(L("একটা লাইন এডিট চলছে — আপডেট চাপুন বা ✕ দিয়ে বাতিল করুন", "A line is being edited - press Update or cancel it with the cross"), "err");
    const noRate = used.filter((l) => !(n2(l.unitCost) > 0));
    if (noRate.length && !window.confirm(L(`${noRate.length}টি লাইনে দাম (Rate) নেই — শূন্য ধরে সেভ হবে। তবুও সেভ করবেন?`, `${noRate.length} line(s) have no Rate and will be saved at 0. Save anyway?`))) return;
    const items = used.map((l) => ({
      productId: l.productId || null, name: l.name, code: l.code || "", brand: l.brand || "", unit: l.unit || "Pcs", unitFactor: 1,
      qty: n2(l.qty), unitCost: n2(l.unitCost), taxPerc: n2(l.taxPerc),
      lineTotal: parseFloat((n2(l.qty) * n2(l.unitCost) * (1 + (isPO ? n2(l.taxPerc) : 0) / 100)).toFixed(2)),
    }));
    const totals = docTotals(items, isPO);
    // A goods received note made from an order is checked against it before it is saved.
    if (!isPO && form.purchaseOrderId) {
      let order = null;
      try { const rec = await offlineGetById("purchaseOrders", form.purchaseOrderId); order = rec ? { ...(rec.data || rec), id: form.purchaseOrderId } : null; } catch { order = null; }
      if (order && !orderIsReleased(order)) return toast?.(releaseBlockReason(order, bn), "err");
      if (order) {
        const diffs = orderDifferences(order, items, { purchaseInvoices: bills, goodsReceipts: rows, excludeGrnId: editId || "" });
        const warn = diffs.filter((d) => d.level === "warn");
        if (warn.length) {
          const info = diffs.filter((d) => d.level === "info");
          const text = [...differenceLines(warn, bn), ...(info.length ? ["", L("তথ্য:", "For information:"), ...differenceLines(info, bn)] : [])].join("\n");
          if (!window.confirm(L(`${order.orderNo || form.purchaseOrderNo} অর্ডারের সাথে মিলছে না:\n\n${text}\n\nতবুও সেভ করবেন?`, `This does not match order ${order.orderNo || form.purchaseOrderNo}:\n\n${text}\n\nSave anyway?`))) return;
        }
      }
    }
    setSaving(true);
    try {
      const nowIso = new Date().toISOString();
      const base = {
        shopId, [K.dateKey]: form.date, refNo: String(form.refNo || "").trim(), vendorId: form.vendorId || null, vendorName: form.vendorName.trim(), vendorMobile: String(form.vendorMobile || "").trim(),
        note: form.note.trim(), items, subtotal: totals.sub, totalTax: isPO ? totals.tax : 0, grandTotal: isPO ? totals.grand : totals.sub,
        ...(isPO ? { expectedDate: form.extra || "" } : { supplierRef: String(form.extra || "").trim(), ...(form.purchaseOrderId ? { purchaseOrderId: form.purchaseOrderId, purchaseOrderNo: form.purchaseOrderNo } : {}) }),
      };
      let saved;
      if (editId) {
        const prior = rows.find((r) => r.id === editId);
        const res = await offlineUpdate(K.col, editId, { ...prior, ...base, ...(isPO ? approvalOnEdit(prior, totals.grand, approvalLimit, { isOwner }) : {}), updatedAt: nowIso, updatedBy: user?.uid || "" });
        saved = { ...res.data, id: editId };
        setRows((list) => list.map((r) => (r.id === editId ? saved : r)));
        logAudit({ shopId, user, profile, action: "edit", collection: K.col, docId: editId, docNo: noOf(saved), amount: saved.grandTotal, note: saved.vendorName });
      } else {
        const no = await makeNo(K.serial, K.prefix, rows.map(noOf));
        const payload = { ...base, [K.noKey]: no, status: isPO ? "open" : "confirmed", ...(isPO ? approvalOnCreate(totals.grand, approvalLimit, { isOwner }) : {}), createdAt: nowIso, createdBy: user?.uid || "", createdByName: profile?.personName || "" };
        const res = await offlineCreate(K.col, payload);
        saved = { ...res.data, id: res.documentId };
        setRows((list) => [saved, ...list.filter((r) => r.id !== saved.id)]);
        logAudit({ shopId, user, profile, action: "create", collection: K.col, docId: saved.id, docNo: no, amount: saved.grandTotal, note: saved.vendorName });
      }
      toast?.(L(` ${noOf(saved)} সেভ হয়েছে`, ` ${noOf(saved)} saved`));
      if (navigator.onLine) window.S4Offline?.syncNow?.().catch(() => {});
      setLines([]); setEditLineKey(null); setEditId(null); setSel(saved); setView("detail");
    } catch (e) {
      toast?.(` ${e?.message || e}`, "err");
    } finally {
      setSaving(false);
    }
  };
  // A purchase order on the desktop is written in the purchase bill window (order mode), which has its own keys.
  const usesBillForm = isPO && wideDesktop && !mobile;
  useFormSaveShortcut({ active: view === "form" && !usesBillForm, saving, disabled: saving || !lines.length, onSave: save });

  // A product saved in Product Master (F9) or a vendor saved in Vendor Master (Ctrl+O) while this form is open goes
  // into it; an older pick is never replayed.
  const productPickHandled = useRef(productFromMaster?.at || 0);
  useEffect(() => {
    const pick = productFromMaster;
    if (!pick?.product || pick.at === productPickHandled.current || view !== "form") return;
    productPickHandled.current = pick.at;
    selectCurrentProduct(pick.product);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [productFromMaster]);
  const vendorPickHandled = useRef(vendorFromMaster?.at || 0);
  const pickVendor = (v) => setForm((f) => ({ ...f, vendorName: v.vendorName || "", vendorId: v.id || "", vendorMobile: v.mobileNumber || v.mobile || v.vendorMobile || "" }));
  useEffect(() => {
    const pick = vendorFromMaster;
    if (!pick?.party || pick.at === vendorPickHandled.current || view !== "form") return;
    vendorPickHandled.current = pick.at;
    pickVendor(pick.party);
    setTimeout(() => nameRef.current?.focus(), 80);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [vendorFromMaster]);

  // The document as typed, for Ctrl+P before it is saved.
  const formDoc = () => {
    const saved = editId ? rows.find((r) => r.id === editId) : null;
    return {
      ...(saved || {}), [K.noKey]: saved ? noOf(saved) : L("(নতুন)", "(new)"), [K.dateKey]: form.date,
      vendorId: form.vendorId || null, vendorName: form.vendorName || "", vendorMobile: form.vendorMobile || "", refNo: form.refNo || "", note: form.note || "",
      ...(isPO ? { expectedDate: form.extra || "" } : { supplierRef: form.extra || "" }),
      items: lines.filter((l) => n2(l.qty) > 0).map((l) => ({ productId: l.productId || null, name: l.name, code: l.code || "", brand: l.brand || "", unit: l.unit || "Pcs", qty: n2(l.qty), unitCost: n2(l.unitCost), taxPerc: n2(l.taxPerc) })),
    };
  };
  // Keys of the desktop form, the same as the Sales Order and Purchase Invoice windows:
  // Ctrl+S save, Ctrl+N new, Ctrl+P print, F7 find, F8 history, F9 new product, F10 product search, Home vendor list,
  // Ctrl+O new vendor (opened over this form by the menu shortcuts), Esc back.
  const keysRef = useRef({});
  keysRef.current = {
    onNew: () => { if (leaveOk()) openNew(); },
    canPrint: () => !!canPrint && lines.some((l) => n2(l.qty) > 0) && !saving,
    onPrint: () => print(formDoc()),
    onFind: () => setShowFind(true),
    history: () => {
      if (!current.productId && !String(current.name || "").trim()) { toast?.(L("আগে Product বাছাই করুন, তারপর F8 চাপুন", "Select a product first, then press F8"), "err"); return; }
      setShowHistory(true);
    },
    newProduct: () => {
      if (!onOpenProductMaster) { toast?.(L("Product Master খোলার permission নেই", "No permission to open Product Master"), "err"); return; }
      onOpenProductMaster(current.productId ? "" : String(current.name || "").trim());
    },
    productSearch: () => {
      if (current.productId) { setProductSearchSeed({}); return; }
      const seed = {};
      if (String(current.name || "").trim()) seed.productName = String(current.name).trim();
      if (String(current.code || "").trim()) seed.productCode = String(current.code).trim();
      setProductSearchSeed(seed);
    },
  };
  useEffect(() => {
    if (view !== "form" || !wideDesktop || mobile || usesBillForm) return undefined;
    const onKey = (e) => {
      const k = keysRef.current;
      if (runDesktopBillShortcuts(e, { canNew: () => true, onNew: k.onNew, canPrint: k.canPrint, onPrint: k.onPrint, onSearch: k.onFind })) return;
      if (document.querySelector("[data-si-modal-open]")) return;
      const tag = String(e.target?.tagName || "").toLowerCase();
      const typing = tag === "select" || ((tag === "input" || tag === "textarea") && String(e.target.value || "").length > 0);
      if (e.key === "F8") { e.preventDefault(); k.history(); }
      else if (e.key === "F9") { e.preventDefault(); k.newProduct(); }
      else if (e.key === "F10") { e.preventDefault(); k.productSearch(); }
      else if (e.key === "Home" && !typing && !e.ctrlKey) { e.preventDefault(); setVendorPickerOpen(true); }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [view, wideDesktop, mobile, usesBillForm]);
  useFindShortcut({ active: view === "list", onFind: () => listSearchRef.current?.focus() });

  const mine = (r) => isOwner || (canManage && r.createdBy === user?.uid);
  const setStatus = async (r, status, msg) => {
    try {
      const nowIso = new Date().toISOString();
      const patch = { status, updatedAt: nowIso, updatedBy: user?.uid || "", ...(status === "cancelled" ? { cancelledAt: nowIso, cancelledBy: user?.uid || "" } : {}) };
      await offlinePatch(K.col, r.id, patch, r);
      const updated = { ...r, ...patch };
      setRows((list) => list.map((x) => (x.id === r.id ? updated : x)));
      setSel(updated);
      if (status === "cancelled") logAudit({ shopId, user, profile, action: "cancel", collection: K.col, docId: r.id, docNo: noOf(r), amount: r.grandTotal, note: r.vendorName });
      toast?.(msg, status === "cancelled" ? "err" : undefined);
      if (navigator.onLine) window.S4Offline?.syncNow?.().catch(() => {});
    } catch (e) {
      toast?.(` ${e?.message || e}`, "err");
    }
  };
  // The owner decides an order that is above the approval limit.
  const decide = async (r, action) => {
    if (!isOwner || !isPO) return;
    let note = "";
    if (action === "reject") {
      const reason = window.prompt(L("অনুমোদন না করার কারণ (ঐচ্ছিক):", "Reason for rejecting (optional):"), "");
      if (reason === null) return;
      note = reason;
    } else if (!window.confirm(L(`${noOf(r)} (${cur} ${fm(r.grandTotal)}) অনুমোদন করবেন?`, `Approve ${noOf(r)} (${cur} ${fm(r.grandTotal)})?`))) return;
    try {
      const nowIso = new Date().toISOString();
      const patch = { ...decisionPatch(action, { uid: user?.uid || "", name: profile?.personName || "", nowIso, note }), updatedAt: nowIso, updatedBy: user?.uid || "" };
      await offlinePatch(K.col, r.id, patch, r);
      const updated = { ...r, ...patch };
      setRows((list) => list.map((x) => (x.id === r.id ? updated : x)));
      setSel(updated);
      logAudit({ shopId, user, profile, action: action === "approve" ? "approved" : "rejected", collection: K.col, docId: r.id, docNo: noOf(r), amount: r.grandTotal, note: [r.vendorName, note].filter(Boolean).join(" - ") });
      toast?.(action === "approve" ? L(`${noOf(r)} অনুমোদিত`, `${noOf(r)} approved`) : L(`${noOf(r)} অনুমোদন হয়নি`, `${noOf(r)} rejected`), action === "approve" ? undefined : "err");
      if (navigator.onLine) window.S4Offline?.syncNow?.().catch(() => {});
    } catch (e) {
      toast?.(` ${e?.message || e}`, "err");
    }
  };
  const emailOrder = (r) => {
    const v = vendors.find((x) => x.id === r.vendorId);
    const to = customerEmail(v);
    if (!to) return toast?.(L("এই সাপ্লায়ারের ইমেইল নেই - Vendor Master-এ ইমেইল দিন", "This supplier has no e-mail address - add it in Vendor Master"), "err");
    const { subject, body } = poEmailParts(r, { shopName, cur, bn });
    openLink(mailtoUrl(to, subject, body));
  };

  const remove = async (r) => {
    if (!canDelete) return;
    if (!window.confirm(L(`${noOf(r)} একেবারে মুছে ফেলবেন?`, `Delete ${noOf(r)} permanently?`))) return;
    try {
      await offlineRemove(K.col, r.id);
      setRows((list) => list.filter((x) => x.id !== r.id));
      logAudit({ shopId, user, profile, action: "delete", collection: K.col, docId: r.id, docNo: noOf(r) });
      toast?.(L("মুছে ফেলা হয়েছে", "Deleted"), "err");
      setSel(null); setView("list");
      if (navigator.onLine) window.S4Offline?.syncNow?.().catch(() => {});
    } catch (e) {
      toast?.(` ${e?.message || e}`, "err");
    }
  };

  const toggleNotGot = (key) => setNotGot((prev) => {
    const next = new Set(prev);
    if (next.has(key)) next.delete(key); else next.add(key);
    return next;
  });
  const createBackorderFrom = async (order, missed, { open = true } = {}) => {
    const items = backorderItemsFromShortage(missed.map((l) => ({ ...l, shortage: n2(l.qty ?? l.shortage) })));
    if (!items.length) return null;
    const totals = docTotals(items, true);
    const nowIso = new Date().toISOString();
    const orderNo = await makeNo(K.serial, K.prefix, rows.map(noOf));
    const note = L(`${noOf(order)}-এ পাওয়া যায়নি — অন্য সাপ্লায়ারকে অর্ডার দিন`, `Not received on ${noOf(order)} — order from another supplier`);
    const res = await offlineCreate(K.col, {
      shopId, orderNo, orderDate: localDay(), refNo: order.orderNo || noOf(order), vendorId: null, vendorName: "", vendorMobile: "",
      note, items, subtotal: totals.sub, totalTax: totals.tax, grandTotal: totals.grand, expectedDate: "",
      sourceOrderId: order.id, sourceOrderNo: order.orderNo || noOf(order),
      status: "open", createdAt: nowIso, createdBy: user?.uid || "", createdByName: profile?.personName || "",
    });
    const saved = { ...res.data, id: res.documentId };
    const patchedItems = applyBackorderToOrder(order, missed.map((l) => ({ ...l, shortage: n2(l.qty ?? l.shortage) })));
    await offlinePatch(K.col, order.id, { items: patchedItems, backorderOrderId: saved.id, backorderOrderNo: saved.orderNo, updatedAt: nowIso, updatedBy: user?.uid || "" }, order);
    setRows((list) => [saved, ...list.map((x) => (x.id === order.id ? { ...x, items: patchedItems, backorderOrderId: saved.id, backorderOrderNo: saved.orderNo } : x))]);
    logAudit({ shopId, user, profile, action: "create", collection: K.col, docId: saved.id, docNo: saved.orderNo, amount: saved.grandTotal, note: `${items.length} from ${noOf(order)}` });
    toast?.(L(`${items.length}টি পণ্য নতুন অর্ডার ${saved.orderNo}-এ গেছে — সাপ্লায়ার বাছুন`, `${items.length} product(s) moved to new order ${saved.orderNo} — pick a supplier`));
    setNotGot(new Set());
    if (open) { setSel(saved); setView("detail"); }
    return saved;
  };
  const billFromOrder = async (r, remainingLines) => {
    const missed = remainingLines.filter((l) => notGot.has(orderLineKey(l)));
    const got = remainingLines.filter((l) => !notGot.has(orderLineKey(l)));
    if (missed.length) {
      if (!got.length && !window.confirm(L("সব পণ্য পাওয়া যায়নি — এগুলো আলাদা পারচেজ অর্ডারে যাবে। সাপ্লায়ার পরে বাছবেন। চালাবেন?", "None of the products were received — they will move to a new purchase order. Pick the supplier after. Continue?"))) return;
      try { await createBackorderFrom(r, missed, { open: !got.length }); }
      catch (e) { toast?.(` ${e?.message || e}`, "err"); if (!got.length) return; }
    }
    if (got.length) onMakePurchase?.(kind, { ...r, docNo: noOf(r) }, forBill(got));
  };
  const linkedDocs = (r) => (isPO
    ? [...receipts.filter((g) => g.purchaseOrderId === r.id && g.status !== "cancelled").map((g) => ({ no: g.grnNo, date: g.receiveDate, what: L("মাল গ্রহণ", "Goods received") })),
      ...bills.filter((p) => p.purchaseOrderId === r.id && p.status !== "cancelled").map((p) => ({ no: p.invoiceNo, date: p.invoiceDate, what: L("পারচেজ বিল", "Purchase bill") }))]
    : (() => { const b = billOfReceipt(r, bills); return b ? [{ no: b.invoiceNo, date: b.invoiceDate, what: L("পারচেজ বিল", "Purchase bill") }] : []; })());

  // The printed page follows this device's Print Options for the document (what to hide, covering letter, terms).
  const docHtml = (r) => purchaseDocHtml({ doc: r, kind, options: loadDocPrintOptions(kind), title: K.print, noKey: K.noKey, dateKey: K.dateKey, shopName, cur, vendors, bn });
  const print = (r) => printWithSettings(docHtml(r), { lang, previewOverride: loadDocPrintOptions(kind).showPreview });
  const [printOptOpen, setPrintOptOpen] = useState(false);
  const docWhatsApp = (r) => {
    const vm = vendors.find((v) => v.id === r.vendorId);
    const t = docTotals(r.items || [], isPO);
    return {
      html: docHtml(r), fileName: pdfFileName(noOf(r), r.vendorName), phone: partyPhone(vm) || r.vendorMobile || "",
      text: docMessage({ bn: lang === "bn", shop: shopName, docType: isPO ? L("পারচেজ অর্ডার", "Purchase order") : L("মাল গ্রহণ (GRN)", "Goods received note"),
        no: noOf(r), date: r[K.dateKey], total: isPO ? t.grand : null, cur, party: r.vendorName || "" }),
    };
  };

  const shell = (titleLeft, titleRight, children) => (
    <div ref={rootRef} className="si-root"style={fitH ? { height: fitH } : undefined}>
      <style>{PM_CSS}</style>
      <style>{SI_CSS}</style>
      <div className="pm-reference-title"><strong style={{ color: K.accent }}>{titleLeft}</strong><span>{titleRight}</span></div>
      {children}
      {printOptOpen && <DocPrintOptionsWindow kind={kind} lang={lang} onClose={() => setPrintOptOpen(false)} />}
    </div>
  );
  const pmInputStyle = mobile
    ? { width: "100%", height: 42, padding: "6px 10px", border: "1px solid #cbd5e1", borderRadius: 8, background: "#fff", color: "#07101c", font: "15px Tahoma, Arial, sans-serif", outline: "none", boxSizing: "border-box" }
    : { width: "100%", height: 20, padding: "1px 4px", border: "1px solid #8797a9", borderRadius: 0, background: "#fff", color: "#07101c", font: "11px Tahoma, Arial, sans-serif", outline: "none", boxSizing: "border-box" };

  // Memoized: re-renders on every keystroke anywhere in the form, not just search/filters. Must
  // run before the "form"/"detail"early returns below, since hooks can't be conditionally skipped.
  const sorted = useMemo(() => [...rows].sort((a, b) => String(b[K.dateKey] || b.createdAt || "").localeCompare(String(a[K.dateKey] || a.createdAt || "")) || String(noOf(b)).localeCompare(String(noOf(a)))), [rows, K.dateKey]);
  const withState = useMemo(() => sorted.map((r) => ({ r, st: stateOf(r) })), [sorted, bills, receipts, isPO]);
  const pendingStates = isPO ? ["open", "partial"] : ["confirmed"];
  const invoicedStates = isPO ? ["received", "invoiced", "closed"] : ["billed"];
  const filtered = useMemo(() => withState.filter(({ r, st }) => {
    if (filter === "active" && st === "cancelled") return false;
    if (filter === "cancelled" && st !== "cancelled") return false;
    if (!inDateRange(r, K.dateKey, dFrom, dTo)) return false;
    if (filter === "pending" && !pendingStates.includes(st)) return false;
    if (filter === "invoiced" && !invoicedStates.includes(st)) return false;
    if (filter === "approval" && !(st !== "cancelled" && approvalOf(r) === "pending")) return false;
    const q = search.trim().toLowerCase();
    return !q || [noOf(r), r.vendorName, r.note, r.supplierRef, r.purchaseOrderNo, r.sourceOrderNo, r.backorderOrderNo, ...(r.items || []).map((it) => `${it.name} ${it.code || ""}`)].join(" ").toLowerCase().includes(q);
  }), [withState, filter, search, isPO, dFrom, dTo]);
  const liveRows = useMemo(() => withState.filter(({ st }) => st !== "cancelled"), [withState]);
  const pendingCount = useMemo(() => withState.filter(({ st }) => pendingStates.includes(st)).length, [withState, isPO]);
  const approvalCount = useMemo(() => (isPO ? withState.filter(({ r, st }) => st !== "cancelled" && approvalOf(r) === "pending").length : 0), [withState, isPO]);
  const invoicedCount = useMemo(() => withState.filter(({ st }) => invoicedStates.includes(st)).length, [withState, isPO]);
  const missingCount = useMemo(() => isPO
    ? withState.filter(({ st }) => pendingStates.includes(st)).reduce((n, { r }) => n + pendingProductCount(r, bills, receipts), 0)
    : 0, [withState, bills, receipts, isPO, pendingStates]);
  const value = useMemo(() => liveRows.reduce((t, { r }) => t + n2(r.grandTotal), 0), [liveRows]);
  // purchase order list report (poList.js): pending quantity / value and approval per shown order, totals, print, Excel
  const poRows = useMemo(() => (isPO ? filtered.map(({ r }) => ({ order: r, ...orderPending(r, bills, receipts) })) : []), [isPO, filtered, bills, receipts]);
  const poTot = useMemo(() => poListTotals(poRows), [poRows]);
  const pendingValueAll = useMemo(() => (isPO ? poListTotals(liveRows.map(({ r }) => orderPending(r, bills, receipts))).pendingValue : 0), [isPO, liveRows, bills, receipts]);
  const APPROVAL_LABEL = { pending: [L("অনুমোদন বাকি", "Needs approval"), "#b45309"], approved: [L("অনুমোদিত", "Approved"), "#15803d"], rejected: [L("অনুমোদন হয়নি", "Rejected"), "#b91c1c"] };
  // goods received note list report (grnList.js): received against billed per shown note, totals, print, Excel
  const isGrn = kind === "grn";
  const grnRows = useMemo(() => (isGrn ? filtered.map(({ r }) => ({ grn: r, ...grnBilling(r, bills, rows) })) : []), [isGrn, filtered, bills, rows]);
  const grnTot = useMemo(() => grnListTotals(grnRows), [grnRows]);
  const notBilledAll = useMemo(() => (isGrn ? grnListTotals(liveRows.map(({ r }) => grnBilling(r, bills, rows))).notBilledValue : 0), [isGrn, liveRows, bills, rows]);
  const printGrnList = () => {
    printWithSettings(generateStatementHTML({
      shopName, title: L("মাল গ্রহণ (GRN) তালিকা", "GOODS RECEIVED NOTES"), subtitle: listPeriod,
      partyLine: [FILTER_LABEL[filter], search.trim() && `${L("খোঁজ", "Search")}: ${search.trim()}`].filter(Boolean).join(" · "),
      cols: [{ label: L("তারিখ", "Date") }, { label: L("নম্বর", "No") }, { label: L("সাপ্লায়ার", "Supplier") }, { label: L("সাপ্লায়ার DN", "Supplier DN") },
        { label: `${L("এসেছে", "Received")} (${cur})`, align: "right" }, { label: L("বিল হয়েছে", "Billed"), align: "right" }, { label: L("বিল হয়নি", "Not billed"), align: "right" },
        { label: L("দামের পার্থক্য", "Rate difference"), align: "right" }, { label: L("বিল", "Bill") }],
      rows: grnRows.map((r) => [fmtDay(r.grn.receiveDate), r.grn.grnNo || "", r.grn.vendorName || "", r.grn.supplierRef || "", fm(r.receivedValue),
        r.state === "billed" ? fm(r.billedValue) : "", r.notBilledValue ? fm(r.notBilledValue) : "", r.rateDiff ? fm(r.rateDiff) : "",
        r.state === "cancelled" ? L("বাতিল", "Cancelled") : r.bill?.no || ""]),
      foot: [L("মোট", "Total"), L(`${grnTot.liveCount}টি`, `${grnTot.liveCount} note(s)`), "", "", fm(grnTot.receivedValue), fm(grnTot.billedValue), fm(grnTot.notBilledValue), fm(grnTot.rateDiff), ""],
    }), { lang });
  };
  const exportGrnList = async () => {
    try { await saveTextFile(grnListFileName(dFrom, dTo), csvText(grnListCsvRows(grnRows))); } catch { /* the save dialog was closed */ }
  };
  const FILTER_LABEL = { active: L("চালু", "Active"), pending: isPO ? L("বাকি আছে", "Pending") : L("বিল হয়নি", "Not billed"), invoiced: isPO ? L("ইনভয়েস হয়েছে", "Invoiced") : L("বিল হয়েছে", "Billed"), approval: L("অনুমোদন বাকি", "Needs approval"), cancelled: L("বাতিল", "Cancelled"), cancelledToo: L("সব (বাতিলসহ)", "All (with cancelled)") };
  const listPeriod = `${dFrom ? fmtDay(dFrom) : L("শুরু", "Start")} — ${dTo ? fmtDay(dTo) : L("আজ", "Today")}`;
  const printPoList = () => {
    const stateName = (r) => { const x = STATUS[r.state] || STATUS.open; return bn ? x[0] : x[1]; };
    printWithSettings(generateStatementHTML({
      shopName, title: L("পারচেজ অর্ডার তালিকা", "PURCHASE ORDERS"), subtitle: listPeriod,
      partyLine: [FILTER_LABEL[filter], search.trim() && `${L("খোঁজ", "Search")}: ${search.trim()}`].filter(Boolean).join(" · "),
      cols: [{ label: L("তারিখ", "Date") }, { label: L("নম্বর", "No") }, { label: L("সাপ্লায়ার", "Supplier") }, { label: L("কবে আসবে", "Expected") }, { label: `${L("মূল্য", "Value")} (${cur})`, align: "right" },
        { label: L("বাকি পরিমাণ", "Pending qty"), align: "right" }, { label: L("বাকি মূল্য", "Pending value"), align: "right" }, { label: L("অবস্থা", "Status") }, { label: L("অনুমোদন", "Approval") }],
      rows: poRows.map((r) => [fmtDay(r.order.orderDate), r.order.orderNo || "", r.order.vendorName || "", fmtDay(r.order.expectedDate), fm(r.value), r.pendingQty ? String(r.pendingQty) : "", r.pendingValue ? fm(r.pendingValue) : "",
        stateName(r), APPROVAL_LABEL[r.approval]?.[0] || ""]),
      foot: [L("মোট", "Total"), L(`${poTot.liveCount}টি`, `${poTot.liveCount} order(s)`), "", "", fm(poTot.value), String(poTot.pendingQty), fm(poTot.pendingValue), "", ""],
    }), { lang });
  };
  const exportPoList = async () => {
    try { await saveTextFile(poListFileName(dFrom, dTo), csvText(poListCsvRows(poRows))); } catch { /* the save dialog was closed */ }
  };

  // A vendor often sends several delivery notes before one combined bill — pick several (same
  // vendor, not yet billed) and make one Purchase Invoice covering all of them.
  const combinable = kind === "grn" && canManage && !!onMakePurchase;
  useEffect(() => { setCombineSel(new Set()); }, [kind]);
  const selVendorId = useMemo(() => {
    if (!combineSel.size) return null;
    return rows.find((r) => r.id === [...combineSel][0])?.vendorId || null;
  }, [combineSel, rows]);
  const toggleCombineSel = (r) => setCombineSel((prev) => {
    const next = new Set(prev);
    if (next.has(r.id)) next.delete(r.id); else next.add(r.id);
    return next;
  });
  const combineIntoInvoice = () => {
    const selRows = rows.filter((r) => combineSel.has(r.id));
    if (selRows.length < 2) return;
    const vendorId = selRows[0].vendorId;
    if (selRows.some((r) => r.vendorId !== vendorId)) { toast?.(L("একই সাপ্লায়ারের নোট বাছুন", "Select notes from the same supplier only"), "err"); return; }
    const docs = selRows.map((r) => ({ ...r, docNo: noOf(r) }));
    const mergedLines = docs.flatMap((d) => forBill(d.items || []));
    onMakePurchase(kind, {
      id: docs[0].id, docNo: docs.map((d) => d.docNo).join(", "), ids: docs.map((d) => d.id), nos: docs.map((d) => d.docNo),
      vendorId: docs[0].vendorId, vendorName: docs[0].vendorName, vendorMobile: docs[0].vendorMobile, supplierRef: "", note: "",
    }, mergedLines);
    setCombineSel(new Set());
  };

  // Minimizing the wide-desktop windowed form reveals the list behind it (matching Sales/Purchase Invoice).
  const showList = view === "list" || (view === "form" && wideDesktop && win.min);
  if (showList) {
    return (
      <>
        {shell(T("title"), `${liveRows.length} ${L("টি", "entries")}`, (
          <>
            <div className="si-toolbar">
              {canManage && <button type="button"className="pm-btn pm-btn--primary"onClick={openNew}>+ {T("newBtn")}</button>}
              <span className="si-toolbar-gap" />
              {kind === "grn" && onOpenRelatedTab && (
                <DocKindSwitch
                  lang={lang}
                  value="goodsReceipt"
                  onChange={onOpenRelatedTab}
                  options={[
                    { key: "purchase", bn: "পারচেজ বিল", en: "Purchase bills" },
                    { key: "goodsReceipt", bn: "মাল গ্রহণ (GRN)", en: "Goods receipt (GRN)" },
                  ]}
                />
              )}
              <div className="si-pills">
                {[["active", L("চালু", "Active"), liveRows.length], ["pending", isPO ? L("বাকি আছে", "Pending") : L("বিল হয়নি", "Not billed"), pendingCount], ["invoiced", isPO ? L("ইনভয়েস হয়েছে", "Invoiced") : L("বিল হয়েছে", "Billed"), invoicedCount], ...(approvalCount > 0 ? [["approval", L("অনুমোদন বাকি", "Needs approval"), approvalCount]] : []), ["cancelled", L("বাতিল", "Cancelled"), withState.length - liveRows.length], ["cancelledToo", L("সব (বাতিলসহ)", "All (with cancelled)"), withState.length]].map(([k, label, count]) => (
                  <button key={k} type="button" className={`pm-btn-secondary${filter === k ? " is-active" : ""}`} onClick={() => setFilter(k)}>{label} ({count})</button>
                ))}
              </div>
              <DocDateRange from={dFrom} to={dTo} onFrom={setDFrom} onTo={setDTo} lang={lang} mobile={mobile} />
              {isPO && canPrint && <button type="button" className="pm-btn-secondary" onClick={printPoList} disabled={!poRows.length}>{L("প্রিন্ট", "Print")}</button>}
              {isPO && canPrint && <button type="button" className="pm-btn-secondary" onClick={exportPoList} disabled={!poRows.length}>Excel</button>}
              {isGrn && canPrint && <button type="button" className="pm-btn-secondary" onClick={printGrnList} disabled={!grnRows.length}>{L("প্রিন্ট", "Print")}</button>}
              {isGrn && canPrint && <button type="button" className="pm-btn-secondary" onClick={exportGrnList} disabled={!grnRows.length}>Excel</button>}
              <div className="si-search"style={{ minWidth: mobile ? "100%" : 240 }}>
                <input ref={listSearchRef} className="pm-input"value={search} onChange={(e) => setSearch(e.target.value)} placeholder={L(`নম্বর, সাপ্লায়ার বা পণ্য…${hintFind()}`, `Number, supplier or item…${hintFind()}`)} />
                {search && <button type="button"onClick={() => setSearch("")}>✕</button>}
              </div>
            </div>
            <div className="si-kpis">
              <div className="si-kpi"><span>{L("মোট", "Total")}</span><b>{liveRows.length}</b></div>
              <div className="si-kpi"><span>{isPO ? L("মাল বাকি", "Pending") : L("বিল হয়নি", "Not billed")}</span><b style={{ color: "#b45309" }}>{pendingCount}</b></div>
              {isPO && <div className="si-kpi"><span>{L("পাওয়া যায়নি", "Not received")}</span><b style={{ color: "#b45309" }}>{missingCount}</b></div>}
              {isPO && approvalCount > 0 && <div className="si-kpi"><span>{L("অনুমোদন বাকি", "Needs approval")}</span><b style={{ color: "#b45309" }}>{approvalCount}</b></div>}
              <div className="si-kpi"><span>{isPO ? L("ইনভয়েস হয়েছে", "Invoiced") : L("বিল হয়েছে", "Billed")}</span><b style={{ color: "#15803d" }}>{invoicedCount}</b></div>
              <div className="si-kpi"><span>{L("মূল্য", "Value")}</span><b>{cur} {fm(value)}</b></div>
              {isGrn && <div className="si-kpi"><span>{L("বিল না হওয়া মালের মূল্য", "Value not billed yet")}</span><b style={{ color: "#b45309" }}>{cur} {fm(notBilledAll)}</b></div>}
              {isPO && <div className="si-kpi"><span>{L("আসতে বাকি মালের মূল্য", "Value still to come")}</span><b style={{ color: "#b45309" }}>{cur} {fm(pendingValueAll)}</b></div>}
            </div>
            {combinable && combineSel.size > 0 && (
              <div className="si-toolbar"style={{ background: "#ecfdf5", border: "1px solid #10b981", borderRadius: 8 }}>
                <span className="si-strong">{L(`${combineSel.size}টি বাছাই করা হয়েছে`, `${combineSel.size} selected`)}</span>
                <span className="si-toolbar-gap" />
                {combineSel.size >= 2
                  ? <button type="button"className="pm-btn pm-btn--primary"onClick={combineIntoInvoice}> {L(`${combineSel.size}টি একসাথে বিল বানান`, `Combine ${combineSel.size} into one Purchase Bill`)}</button>
                  : <span className="si-hint">{L("একই সাপ্লায়ারের আরো অন্তত ১টি বেছে নিন", "Select at least one more from the same supplier")}</span>}
                <button type="button"className="pm-btn-secondary"onClick={() => setCombineSel(new Set())}>{L("বাতিল", "Clear")}</button>
              </div>
            )}
            <div className="si-main is-all">
              <div className="si-box">
                {filtered.length > 0 && (mobile ? filtered.map(({ r, st }, ri) => (
                  <div key={r.id} style={{ display: "flex", alignItems: "center", gap: 2 }}>
                    {combinable && st === "confirmed" && r.status !== "cancelled" && (
                      <input type="checkbox"style={{ marginLeft: 8, width: 18, height: 18, flexShrink: 0 }}
                        checked={combineSel.has(r.id)}
                        disabled={combineSel.size > 0 && !combineSel.has(r.id) && selVendorId && r.vendorId !== selVendorId}
                        onChange={() => toggleCombineSel(r)} />
                    )}
                    <button type="button"className="si-mrow"style={{ flex: 1, ...(r.status === "cancelled" ? { opacity: 0.6 } : undefined) }} onClick={() => { setSel(r); setView("detail"); }}>
                      <div className="si-mrow-top"><span style={{ color: K.accent }}>{noOf(r)}</span>{badge(r)}</div>
                      <div className="si-mrow-sub"><span>{fmtDay(r[K.dateKey])} · {r.vendorName || (r.sourceOrderNo ? L("সাপ্লায়ার বাছুন", "Pick supplier") : "")}{isPO && poRows[ri]?.pendingLines > 0 ? ` · ${poRows[ri].pendingLines} ${L("পাওয়া যায়নি", "not received")} (${cur} ${fm(poRows[ri].pendingValue)})` : ""}</span><span>{cur} {fm(r.grandTotal)}</span></div>
                    </button>
                  </div>
                )) : (
                  <table className="pm-table">
                    <thead><tr>
                      {combinable && <th style={{ width: 28 }} />}
                      <th style={{ width: 80 }}>{L("তারিখ", "Date")}</th>
                      <th style={{ width: 100 }}>{L("নম্বর", "No")}</th>
                      <th>{L("সাপ্লায়ার", "Supplier")}</th>
                      <th style={{ width: 110 }}>{isPO ? L("কবে আসবে", "Expected") : L("সাপ্লায়ার DN", "Supplier DN")}</th>
                      <th style={{ width: 90 }} className="si-center">{L("লাইন", "Lines")}</th>
                      <th style={{ width: 110 }} className="si-num">{L("মূল্য", "Value")}</th>
                      {isGrn && <th style={{ width: 100 }} className="si-num">{L("বিল হয়েছে", "Billed")}</th>}
                      {isGrn && <th style={{ width: 100 }} className="si-num">{L("বিল হয়নি", "Not billed")}</th>}
                      {isGrn && <th style={{ width: 100 }} className="si-num" title={L("বিলে যে দাম ধরা হয়েছে − GRN-এর দাম (একই পরিমাণে)", "What the bill charged − the note's value (same quantity)")}>{L("দামের পার্থক্য", "Rate diff")}</th>}
                      {isGrn && <th style={{ width: 90 }}>{L("বিল", "Bill")}</th>}
                      {isPO && <th style={{ width: 90 }} className="si-num">{L("বাকি পরিমাণ", "Pending qty")}</th>}
                      {isPO && <th style={{ width: 110 }} className="si-num">{L("বাকি মূল্য", "Pending value")}</th>}
                      <th style={{ width: 120 }} className="si-center">{L("অবস্থা", "Status")}</th>
                      {isPO && <th style={{ width: 110 }} className="si-center">{L("অনুমোদন", "Approval")}</th>}
                    </tr></thead>
                    <tbody>
                      {filtered.map(({ r, st }, ri) => (
                        <tr key={r.id} className="pm-clickable"onClick={() => { setSel(r); setView("detail"); }} style={r.status === "cancelled" ? { color: "#6b7280" } : undefined}>
                          {combinable && (
                            <td className="si-center"onClick={(e) => e.stopPropagation()}>
                              {st === "confirmed" && r.status !== "cancelled" && (
                                <input type="checkbox"checked={combineSel.has(r.id)}
                                  disabled={combineSel.size > 0 && !combineSel.has(r.id) && selVendorId && r.vendorId !== selVendorId}
                                  onChange={() => toggleCombineSel(r)} />
                              )}
                            </td>
                          )}
                          <td>{fmtDay(r[K.dateKey])}</td>
                          <td className="si-strong"style={{ color: r.status === "cancelled" ? undefined : K.accent }}>{noOf(r)}</td>
                          <td title={r.vendorName}>{r.vendorName || (r.sourceOrderNo ? L("সাপ্লায়ার বাছুন", "Pick supplier") : "")}</td>
                          <td>{isPO ? fmtDay(r.expectedDate) : (r.supplierRef || "")}</td>
                          <td className="si-center">{(r.items || []).length}{isPO && poRows[ri]?.pendingLines > 0 ? <span style={{ color: "#b45309" }}> · {poRows[ri].pendingLines} {L("বাকি", "left")}</span> : null}</td>
                          <td className="si-num">{fm(r.grandTotal)}</td>
                          {isGrn && <td className="si-num">{grnRows[ri]?.state === "billed" ? fm(grnRows[ri].billedValue) : ""}</td>}
                          {isGrn && <td className="si-num" style={{ color: "#b45309" }} title={grnRows[ri]?.notBilledQty ? L(`${grnRows[ri].notBilledQty} পরিমাণ`, `${grnRows[ri].notBilledQty} qty`) : undefined}>{grnRows[ri]?.notBilledValue ? fm(grnRows[ri].notBilledValue) : ""}</td>}
                          {isGrn && <td className="si-num" style={{ color: grnRows[ri]?.rateDiff > 0 ? "#b91c1c" : grnRows[ri]?.rateDiff < 0 ? "#15803d" : undefined }}>{grnRows[ri]?.rateDiff ? fm(grnRows[ri].rateDiff) : ""}</td>}
                          {isGrn && <td>{grnRows[ri]?.bill?.no || ""}</td>}
                          {isPO && <td className="si-num">{poRows[ri]?.pendingQty ? poRows[ri].pendingQty : ""}</td>}
                          {isPO && <td className="si-num" style={{ color: "#b45309" }}>{poRows[ri]?.pendingValue ? fm(poRows[ri].pendingValue) : ""}</td>}
                          <td className="si-center">{badge(r, { withApproval: !isPO })}</td>
                          {isPO && <td className="si-center" style={{ color: APPROVAL_LABEL[poRows[ri]?.approval]?.[1] }}>{APPROVAL_LABEL[poRows[ri]?.approval]?.[0] || ""}</td>}
                        </tr>
                      ))}
                    </tbody>
                    {isGrn && filtered.length > 0 && (
                      <tfoot><tr>
                        <td colSpan={combinable ? 6 : 5} className="si-strong">{L(`মোট ${grnTot.liveCount}টি নোট`, `Total ${grnTot.liveCount} note(s)`)}{grnTot.count > grnTot.liveCount ? L(` (বাতিল ${grnTot.count - grnTot.liveCount}টি বাদে)`, ` (${grnTot.count - grnTot.liveCount} cancelled left out)`) : ""}</td>
                        <td className="si-num si-strong">{fm(grnTot.receivedValue)}</td>
                        <td className="si-num si-strong">{fm(grnTot.billedValue)}</td>
                        <td className="si-num si-strong" style={{ color: "#b45309" }}>{fm(grnTot.notBilledValue)}</td>
                        <td className="si-num si-strong">{fm(grnTot.rateDiff)}</td>
                        <td colSpan={2} />
                      </tr></tfoot>
                    )}
                    {isPO && filtered.length > 0 && (
                      <tfoot><tr>
                        <td colSpan={5} className="si-strong">{L(`মোট ${poTot.liveCount}টি অর্ডার`, `Total ${poTot.liveCount} order(s)`)}{poTot.count > poTot.liveCount ? L(` (বাতিল ${poTot.count - poTot.liveCount}টি বাদে)`, ` (${poTot.count - poTot.liveCount} cancelled left out)`) : ""}</td>
                        <td className="si-num si-strong">{fm(poTot.value)}</td>
                        <td className="si-num si-strong">{poTot.pendingQty || ""}</td>
                        <td className="si-num si-strong" style={{ color: "#b45309" }}>{fm(poTot.pendingValue)}</td>
                        <td colSpan={2} />
                      </tr></tfoot>
                    )}
                  </table>
                ))}
                {!filtered.length && <div className="si-empty">{rows.length ? L("এই ফিল্টারে কিছু নেই", "Nothing matches") : T("empty")}</div>}
              </div>
            </div>
            <div className="si-statusbar">
              <span>{L("দেখাচ্ছে", "Showing")} <b>{filtered.length}</b> / {rows.length}</span>
              <span>{T("hint")}</span>
            </div>
          </>
        ))}
        {view === "form" && win.min && (
          <MinimizedChip title={`${K.print}${form.vendorName ? " — " + form.vendorName : ""}`} onRestore={win.restore} onClose={backToList} lang={lang} />
        )}
      </>
    );
  }

  // ══════ WIDE-DESKTOP WINDOWED FORM (matches Sales/Purchase Invoice's floating window) ══════
  // Purchase order: the same window as the purchase bill and the sales order (header, entry row, product strip,
  // lines, totals, action bar and their keys), in order mode. The order keeps its own save, approval and print.
  if (view === "form" && usesBillForm) {
    const toPi = (l) => ({ discountPerc: "0", discountFlat: "", salePrice: "", ...l, id: l.key });
    const fromPi = ({ id, ...l }) => ({ ...l, key: id || l.key });
    const setPiLines = (upd) => setLines((prev) => (typeof upd === "function" ? upd(prev.map(toPi)) : upd).map(fromPi));
    const FIELD = { invoiceDate: "date", expectedDate: "extra" };
    const setPoField = (k, v) => {
      if (k && typeof k === "object") { Object.entries(k).forEach(([kk, vv]) => setF(FIELD[kk] || kk, vv)); return; }
      setF(FIELD[k] || k, v);
    };
    const poForm = {
      invoiceDate: form.date || "", expectedDate: form.extra || "", refNo: form.refNo || "", note: form.note || "",
      vendorId: form.vendorId || "", vendorName: form.vendorName || "", vendorMobile: form.vendorMobile || "",
      supplierInvoiceNo: "", paymentMethod: "credit", amountPaid: "",
    };
    const t = docTotals(lines.map((l) => ({ qty: l.qty, unitCost: l.unitCost, taxPerc: l.taxPerc })), true);
    // newest first, as the bill window steps with < >
    const orderRows = rows.slice()
      .sort((a, b) => String(b[K.dateKey] || "").localeCompare(String(a[K.dateKey] || "")) || String(noOf(b)).localeCompare(String(noOf(a))))
      .map((r) => ({ ...r, invoiceNo: noOf(r), invoiceDate: r[K.dateKey] }));
    const savedOrder = editId ? rows.find((r) => r.id === editId) : null;
    return (
      <div style={docWinFrameStyle(win.max)}>
        {printOptOpen && <DocPrintOptionsWindow kind={kind} lang={lang} onClose={() => setPrintOptOpen(false)} />}
        <div onDoubleClick={win.toggleMax} style={docWinTitleChrome(win.max)}>
          <strong style={{ color: "#c2410c" }}>{K.print}{editId ? ` — ${L("এডিট", "Edit")}` : ""}</strong>
          <span style={{ flex: 1 }} />
          {canPrint && <button type="button" style={btn("#e7eef9", C.label, { height: 22, marginRight: 8 })} onClick={() => setPrintOptOpen(true)}>{L("প্রিন্ট অপশন", "Print Options")}</button>}
          <WindowButtons win={win} lang={lang} light onClose={backToList} />
        </div>
        <PurchaseInvoiceDesktopForm docMode="order" lang={lang} shopId={shopId} shop={shop} products={products} vendors={vendors}
          invoices={orderRows} historyInvoices={bills}
          form={poForm} setField={setPoField} lines={lines.map(toPi)} setLines={setPiLines}
          current={{ discountPerc: "0", discountFlat: "", salePrice: "", ...current }} setCurrent={setCurrent}
          totals={{ sub: t.sub, disc: 0, tax: t.tax, adjustment: 0, grand: t.grand }} paid={0} balance={0}
          invoiceNo={savedOrder ? noOf(savedOrder) : L("নতুন", "New")} editInvoiceId={editId} saving={saving} nameRef={nameRef} qtyRef={qtyRef}
          helpers={{ piCalcLine, piFmt2, piN2, PI_PAY_METHODS, PI_STATUSES: {}, PI_UNITS, emptyCurrent }}
          onSelectProduct={selectCurrentProduct} onChangeCurrentUnit={changeCurrentUnit} onAddCurrent={addCurrentItem}
          onDelLine={removeLine} onPickVendor={pickVendor}
          onConfirm={save} onSaveDraft={() => {}} onClose={backToList}
          onNew={() => { if (leaveOk()) openNew(); }}
          onOpenInvoice={(r) => { if (!leaveOk()) return; const doc = rows.find((x) => x.id === r.id); if (doc) { setSel(doc); setEditId(null); setView("detail"); } }}
          onOpenProductMaster={onOpenProductMaster || undefined} toast={toast}
          canPrint={!!canPrint} onPrintDoc={() => print(formDoc())} />
      </div>
    );
  }

  if (view === "form" && wideDesktop) {
    const totals = docTotals(lines.map((l) => ({ qty: l.qty, unitCost: l.unitCost, taxPerc: l.taxPerc })), isPO);
    const activeVendors = vendors.filter((v) => !["inactive", "blocked"].includes(v.status || "active"));
    return (
      <div style={docWinFrameStyle(win.max)}>
        {printOptOpen && <DocPrintOptionsWindow kind={kind} lang={lang} onClose={() => setPrintOptOpen(false)} />}
        {showHistory && (
          <div data-si-modal-open="">
            <PurchaseHistoryModal lang={lang} invoices={bills} excludeId="" product={currentProduct} productName={current.name}
              vendorId={form.vendorId} vendorName={form.vendorName} piCalcLine={piCalcLine} piFmt2={piFmt2} piN2={piN2}
              onClose={() => setShowHistory(false)} onOpen={() => setShowHistory(false)} />
          </div>
        )}
        {productSearchSeed !== null && (
          <div data-si-modal-open="">
            <style>{PM_CSS}</style>
            <GlobalSearchModal products={products} showCost
              initialFields={Object.keys(productSearchSeed).length ? productSearchSeed : null}
              rowTitle={bn ? "Double-click বা Enter চাপলে যোগ হবে" : "Double-click or press Enter to select"}
              onSelect={(p) => { setProductSearchSeed(null); selectCurrentProduct(p); }}
              onClose={() => { setProductSearchSeed(null); setTimeout(() => { if (document.activeElement === document.body) nameRef.current?.focus(); }, 120); }} />
          </div>
        )}
        {showFind && (
          <div data-si-modal-open="">
            <PurchaseSearchModal lang={lang} piFmt2={piFmt2} showPay={false} noLabel={isPO ? "PO No" : "GRN No"} refLabel={isPO ? "Ref No" : "Supplier DN No"}
              invoices={rows.map((r) => ({ ...r, invoiceNo: noOf(r), invoiceDate: r[K.dateKey], supplierInvoiceNo: isPO ? (r.refNo || "") : (r.supplierRef || r.refNo || "") }))}
              onClose={() => setShowFind(false)}
              onPick={(r) => { setShowFind(false); if (!leaveOk()) return; setSel(rows.find((x) => x.id === r.id) || r); setEditId(null); setView("detail"); }} />
          </div>
        )}
        <div onDoubleClick={win.toggleMax} style={docWinTitleChrome(win.max)}>
          <strong style={{ color: "#c2410c" }}>{K.print}{editId ? ` — ${L("এডিট", "Edit")}` : ""}</strong>
          <WindowButtons win={win} lang={lang} light onClose={backToList} />
        </div>
        <div style={{ flex: 1, minHeight: 0, overflow: "auto", background: C.panel, border: `1px solid ${C.border}`, padding: 10, display: "flex", flexDirection: "column", gap: 8 }}>
          <div style={{ display: "grid", gridTemplateColumns: "120px 1fr 140px 140px 1fr", gap: 8 }}>
            <div><div style={lbl}>{L("তারিখ", "Date")} *</div><DateField style={inp()} value={form.date || ""} onChange={(e) => setF("date", e.target.value)} /></div>
            <div>
              <div style={lbl}>{L("সাপ্লায়ার", "Supplier")} *</div>
              <div style={{ display: "flex", gap: 4 }}>
                <input style={inp({ flex: 1 })} list={`vendors-${kind}-wd`} value={form.vendorName || ""} onChange={(e) => pickVendorByName(e.target.value)} placeholder={L("নাম লিখুন বা বাছুন", "Type or pick")} />
                <button type="button"onClick={() => setVendorPickerOpen(true)} title="Home: vendor list · Ctrl+O: new vendor"style={btn("#e7eef9", C.label, { height: 26, padding: "0 6px", fontSize: 11, whiteSpace: "nowrap" })}>▼ Home</button>
              </div>
              <datalist id={`vendors-${kind}-wd`}>{activeVendors.map((v) => <option key={v.id} value={v.vendorName} />)}</datalist>
              {vendorPickerOpen && (
                <PartyPickerWindow title="Select Vendor"columns={VENDOR_PICKER_COLS} items={activeVendors} lang={lang} partyWord="vendor"modalId="vendor-picker"
                  onClose={() => setVendorPickerOpen(false)}
                  onPick={(v) => { setVendorPickerOpen(false); pickVendor(v); setTimeout(() => nameRef.current?.focus(), 60); }} />
              )}
            </div>
            {isPO
              ? <div><div style={lbl}>{L("কবে আসবে", "Expected on")}</div><DateField style={inp()} value={form.extra || ""} onChange={(e) => setF("extra", e.target.value)} /></div>
              : <div><div style={lbl}>{L("সাপ্লায়ারের DN নং", "Supplier DN No")}</div><input style={inp()} value={form.extra || ""} onChange={(e) => setF("extra", e.target.value)} /></div>}
            <div><div style={lbl}>Ref.Number</div><input style={inp()} value={form.refNo || ""} onChange={(e) => setF("refNo", e.target.value)} /></div>
            <div><div style={lbl}>{L("নোট", "Note")}</div><input style={inp()} value={form.note || ""} onChange={(e) => setF("note", e.target.value)} /></div>
          </div>

          <div style={{ display: "grid", gridTemplateColumns: isPO ? "minmax(180px,1fr) minmax(180px,1fr) 90px 90px 90px 70px 70px" : "minmax(180px,1fr) minmax(180px,1fr) 90px 90px 90px 70px", gap: 6, alignItems: "end", background: "#eef3fb", border: `1px solid ${C.border}`, padding: 6 }}>
            <div><div style={lbl}>{L("পণ্যের নাম", "Product name")}</div>
              <ProductNameLookup products={products} value={current.name} inputRef={nameRef}
                onChange={(v) => { setCodeChoices(null); setCurrent((c) => ({ ...c, name: v, productId: null })); }}
                onPickName={pickName} onEnterClosed={() => (current.productId ? qtyRef : codeRef).current?.focus()}
                style={inp({ fontWeight: 700 })} />
            </div>
            <div><div style={lbl}>Code</div>
              <ProductCodeLookup products={products} value={current.code} inputRef={codeRef} openSignal={codeOpenSignal}
                choices={codeChoices} placeholder={bn ? "স্ক্যান করুন + Enter" : "Scan + Enter"}
                onChange={(v) => setCurrent((c) => ({ ...c, code: v }))}
                onPick={selectCurrentProduct} onExactLookup={exactCodeLookup}
                selectedProduct={products.find((p) => p.id === current.productId) || null}
                onEnterEmpty={() => qtyRef.current?.focus()}
                onNotFound={() => toast?.(L("এই Code/Barcode-এর কোনো পণ্য পাওয়া যায়নি", "No product found for this code/barcode"), "err")}
                style={inp()} />
            </div>
            <div><div style={lbl}>{L("পরিমাণ", "Qty")}</div><input ref={qtyRef} style={inp({ textAlign: "right" })} inputMode="decimal"value={current.qty} onChange={(e) => setCurrent((c) => ({ ...c, qty: e.target.value }))} onKeyDown={enterAdd} /></div>
            <div><div style={lbl}>{L("একক", "Unit")}</div>
              <select style={inp()} value={current.unit} onChange={(e) => changeCurrentUnit(e.target.value)}>
                {siUnitOptionsFor(products.find((p) => p.id === current.productId), current.unit).map((u) => <option key={u} value={u}>{u}</option>)}
              </select>
            </div>
            <div><div style={lbl}>{isPO ? L("দাম", "Rate") : L("দাম", "Rate")}</div><input style={inp({ textAlign: "right", fontWeight: 700 })} inputMode="decimal"value={current.unitCost} onChange={(e) => setCurrent((c) => ({ ...c, unitCost: e.target.value }))} onKeyDown={enterAdd} /></div>
            {isPO && <div><div style={lbl}>VAT%</div><input style={inp({ textAlign: "right" })} inputMode="decimal"value={current.taxPerc} onChange={(e) => setCurrent((c) => ({ ...c, taxPerc: e.target.value }))} onKeyDown={enterAdd} /></div>}
            <div style={{ display: "flex", gap: 4 }}>
              <button type="button"style={btn("#15803d", "#fff", { flex: 1 })} onClick={addCurrentItem}>{editLineKey ? L("আপডেট", "Update") : L("যোগ", "Add")}</button>
              {editLineKey && <button type="button"title={L("এডিট বাতিল", "Cancel edit")} style={btn("#e7eef9", C.label, { padding: "0 8px" })} onClick={cancelLineEdit}>✕</button>}
            </div>
          </div>

          <div style={{ ...docProductStrip, color: C.label }}>
            {currentProduct ? (
              <>
                {stockOfCurrent == null
                  ? <span>{L("স্টক", "Stock")}: …</span>
                  : <StockBadgeLabel stock={stockOfCurrent} unit={currentProduct.unit} product={currentProduct} shopId={shopId} shop={shop} lang={lang} as="span" style={{ fontSize: 12.5 }} />}
                <span title={L("শেষ ক্রয় বিলের দাম (ছাড়ের পর, VAT ছাড়া) ও তারিখ; কেনা না থাকলে Product Master-এর দাম", "Latest purchase bill cost (after discount, excl. VAT) and date; Product Master cost if never bought")}>
                  Lnd. Cost: <span style={{ color: "#1e3a8a" }}>{lastBuyOfCurrent ? `${fm(lastBuyOfCurrent.cost)} (${fmtDay(lastBuyOfCurrent.date)})` : fm(currentProduct.landingCost)}</span>
                </span>
                <span>Avg. Cost: <span style={{ color: "#1e3a8a" }}>{fm(currentProduct.averageCost || currentProduct.landingCost)}</span></span>
                <span>MRP: <span style={{ color: "#1e3a8a" }}>{fm(currentProduct.mrp)}</span></span>
                <span>Rack: {splitRack(currentProduct.rackLocation).rack || "—"}</span>
                {currentProduct.brand && <span>Brand: {currentProduct.brand}</span>}
              </>
            ) : (
              <span style={{ color: "#4b5f86", fontWeight: 600 }}>
                {L("পণ্য বাছাই করলে Stock, Cost আর শেষ কেনা দাম এখানে দেখাবে", "Select a product to see Stock, Cost and the last purchase cost")}
              </span>
            )}
          </div>

          <div style={{ flex: 1, minHeight: 0, overflow: "auto", border: `1px solid ${C.border}`, background: "#fff" }}>
            <table style={{ width: "100%", borderCollapse: "collapse" }}>
              <thead><tr>
                <th style={th}>#</th><th style={{ ...th, textAlign: "left", width: "28%" }}>{L("পণ্য", "Item")}</th><th style={{ ...th, textAlign: "left", width: 130 }}>Code/Model</th><th style={th}>{L("পরিমাণ", "Qty")}</th><th style={th}>{L("একক", "Unit")}</th><th style={th}>{L("দাম", "Rate")}</th>{isPO && <th style={th}>VAT%</th>}{isPO && <th style={th}>Net Value</th>}{isPO && <th style={th}>VAT Amt</th>}<th style={th}>{L("মোট", "Amount")}</th><th style={th} />
              </tr></thead>
              <tbody>
                {lines.map((l, i) => {
                  const netVal = n2(l.qty) * n2(l.unitCost);
                  const vatAmt = isPO ? (netVal * n2(l.taxPerc)) / 100 : 0;
                  return (
                  <tr key={l.key} onClick={() => editLine(l)} title={L("বদলাতে ক্লিক করুন", "Click to edit")} style={{ cursor: "pointer", background: l.key === editLineKey ? "#fff7d6" : undefined }}>
                    <td style={td}>{i + 1}</td>
                    <td style={{ ...td, textAlign: "left" }}>{l.name}</td>
                    <td style={{ ...td, textAlign: "left" }}>{l.code}</td>
                    <td style={{ ...td, textAlign: "right" }}>{l.qty}</td>
                    <td style={td}>{l.unit}</td>
                    <td style={n2(l.unitCost) > 0 ? { ...td, textAlign: "right" } : { ...td, textAlign: "right", color: C.red, fontWeight: 800 }}>{n2(l.unitCost) > 0 ? l.unitCost : "0"}</td>
                    {isPO && <td style={{ ...td, textAlign: "right" }}>{l.taxPerc}</td>}
                    {isPO && <td style={td}>{fm(netVal)}</td>}
                    {isPO && <td style={td}>{fm(vatAmt)}</td>}
                    <td style={td}>{fm(netVal + vatAmt)}</td>
                    <td style={td}><button type="button"style={btn("#fee2e2", C.red, { height: 20, padding: "0 6px" })} onClick={(e) => { e.stopPropagation(); removeLine(l.key); }}>✕</button></td>
                  </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <div style={{ display: "flex", gap: 6 }}>
              <button type="button"style={btn()} onClick={backToList}>{L("তালিকা", "List")}</button>
              {canPrint && <button type="button"style={btn()} onClick={() => setPrintOptOpen(true)}>{L("প্রিন্ট অপশন", "Print Options")}</button>}
              {canPrint && <button type="button"title="Ctrl+P" style={btn()} disabled={!keysRef.current.canPrint()} onClick={() => keysRef.current.onPrint()}>{L("প্রিন্ট", "Print")} (Ctrl+P)</button>}
              <span style={{ alignSelf: "center", fontSize: 11, color: "#4b5f86" }}>F7 {L("খোঁজ", "Find")} · F8 {L("আগের দাম", "History")} · F9 {L("নতুন পণ্য", "New product")} · F10 {L("পণ্য খোঁজ", "Product search")} · Home {L("সাপ্লায়ার", "Vendor")} · Ctrl+O {L("নতুন সাপ্লায়ার", "New vendor")} · Ctrl+N {L("নতুন", "New")}</span>
            </div>
            <div style={{ display: "flex", gap: 14, alignItems: "center", fontWeight: 800, color: C.label }}>
              <span>{L("পণ্য", "Lines")}: {lines.length}</span>
              {isPO && <span>VAT: {fm(totals.tax)}</span>}
              <span>{L("মোট", "Total")}: {cur} {fm(isPO ? totals.grand : totals.sub)}</span>
              <button type="button"title="Ctrl+S" disabled={saving || !lines.length} style={btn("#15803d", "#fff")} onClick={save}>{saving ? L("সেভ হচ্ছে…", "Saving…") : ` ${L("সেভ", "Save")}${hintSave(saving)}`}</button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (view === "form" && !wideDesktop) {
    const totals = docTotals(lines.map((l) => ({ qty: l.qty, unitCost: l.unitCost, taxPerc: l.taxPerc })), isPO);
    const activeVendors = vendors.filter((v) => !["inactive", "blocked"].includes(v.status || "active"));
    return shell(editId ? L("এডিট", "Edit") : T("newBtn"), T("title"), (
      <>
        <div className="si-body">
          <div className="si-hint"style={{ padding: "2px 4px" }}> {T("hint")}</div>
          <fieldset className="pm-panel"style={{ margin: 0 }}>
            <legend className="pm-panel-legend">{L("তথ্য", "Details")}{form.purchaseOrderNo ? ` · PO ${form.purchaseOrderNo}` : ""}</legend>
            <div className={mobile ? undefined : "si-grid2"} style={mobile ? { display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 } : { gridTemplateColumns: "140px minmax(220px,1fr) 160px 160px minmax(0,1fr)", paddingTop: 3 }}>
              <div className="si-field"style={mobile ? { gridColumn: "1 / -1" } : undefined}><span className="pm-label">{L("সাপ্লায়ার", "Supplier")} *</span>
                <input className="pm-input"list={`vendors-${kind}`} value={form.vendorName || ""} onChange={(e) => pickVendorByName(e.target.value)} placeholder={L("নাম লিখুন বা বাছুন", "Type or pick")} />
                <datalist id={`vendors-${kind}`}>{activeVendors.map((v) => <option key={v.id} value={v.vendorName} />)}</datalist>
              </div>
              <div className="si-field"><span className="pm-label">{L("তারিখ", "Date")} *</span><DateField className="pm-input"value={form.date || ""} onChange={(e) => setF("date", e.target.value)} /></div>
              {isPO
                ? <div className="si-field"><span className="pm-label">{L("কবে আসবে", "Expected on")}</span><DateField className="pm-input"value={form.extra || ""} onChange={(e) => setF("extra", e.target.value)} /></div>
                : <div className="si-field"><span className="pm-label">{L("সাপ্লায়ারের DN নং", "Supplier DN No")}</span><input className="pm-input"value={form.extra || ""} onChange={(e) => setF("extra", e.target.value)} /></div>}
              <div className="si-field"><span className="pm-label">Ref.Number</span><input className="pm-input"value={form.refNo || ""} onChange={(e) => setF("refNo", e.target.value)} /></div>
              <div className="si-field"style={mobile ? { gridColumn: "1 / -1" } : undefined}><span className="pm-label">{L("নোট", "Note")}</span><input className="pm-input"value={form.note || ""} onChange={(e) => setF("note", e.target.value)} /></div>
            </div>
          </fieldset>
          <fieldset className="pm-panel"style={{ margin: 0, flex: mobile ? undefined : 1, minHeight: 0, display: "flex", flexDirection: "column" }}>
            <legend className="pm-panel-legend">{L("পণ্য", "Items")}</legend>
            <div className="si-panel-body"style={{ display: "flex", flexDirection: "column", gap: 4, minHeight: 0, flex: 1 }}>
              <div className="si-entry">
                <div className="si-field">
                  <span className="pm-label">{L("পণ্যের নাম", "Product name")}</span>
                  <ProductNameLookup products={products} value={current.name} inputRef={nameRef}
                    onChange={(v) => { setCodeChoices(null); setCurrent((c) => ({ ...c, name: v, productId: null })); }}
                    onPickName={pickName} onEnterClosed={() => (current.productId ? qtyRef : codeRef).current?.focus()}
                    style={{ ...pmInputStyle, fontWeight: 700 }} />
                </div>
                <div className="si-grid2">
                  <div className="si-field">
                    <span className="pm-label">Code / Model</span>
                    <ProductCodeLookup products={products} value={current.code} inputRef={codeRef} openSignal={codeOpenSignal}
                      choices={codeChoices} placeholder="Code / Model"
                      onChange={(v) => setCurrent((c) => ({ ...c, code: v }))}
                      onPick={selectCurrentProduct} onExactLookup={exactCodeLookup}
                      selectedProduct={products.find((p) => p.id === current.productId) || null}
                      onEnterEmpty={() => qtyRef.current?.focus()}
                      onNotFound={() => toast?.(L("এই Code/Barcode-এর কোনো পণ্য পাওয়া যায়নি", "No product found for this code/barcode"), "err")}
                      style={pmInputStyle} />
                  </div>
                  <div className="si-field"><span className="pm-label">{L("ব্র্যান্ড", "Brand")}</span><input className="pm-input"value={current.brand} onChange={(e) => setCurrent((c) => ({ ...c, brand: e.target.value }))} /></div>
                </div>
                <div className="si-grid3"style={{ gridTemplateColumns: isPO ? "minmax(0,1fr) minmax(0,1fr) minmax(0,1fr) 70px" : "minmax(0,1fr) minmax(0,1fr) minmax(0,1fr)" }}>
                  <div className="si-field"><span className="pm-label">{L("পরিমাণ", "Qty")}</span><input ref={qtyRef} type="number"min="0"step="any"inputMode="decimal"className="pm-input"style={{ textAlign: "center" }} value={current.qty} onChange={(e) => setCurrent((c) => ({ ...c, qty: e.target.value }))} onKeyDown={enterAdd} /></div>
                  <div className="si-field">
                    <span className="pm-label">{L("একক", "Unit")}</span>
                    <select className="pm-input"value={current.unit} onChange={(e) => changeCurrentUnit(e.target.value)}>
                      {siUnitOptionsFor(products.find((p) => p.id === current.productId), current.unit).map((u) => <option key={u} value={u}>{u}</option>)}
                    </select>
                  </div>
                  <div className="si-field"><span className="pm-label">{isPO ? L("দাম", "Rate") : L("দাম (ঐচ্ছিক)", "Rate (optional)")}</span><input type="number"min="0"step="any"inputMode="decimal"className="pm-input"style={{ fontWeight: 700 }} value={current.unitCost} onChange={(e) => setCurrent((c) => ({ ...c, unitCost: e.target.value }))} onKeyDown={enterAdd} /></div>
                  {isPO && <div className="si-field"><span className="pm-label">VAT%</span><input type="number"min="0"step="any"inputMode="decimal"className="pm-input"value={current.taxPerc} onChange={(e) => setCurrent((c) => ({ ...c, taxPerc: e.target.value }))} onKeyDown={enterAdd} /></div>}
                </div>
                <div style={{ display: "flex", gap: 4, alignItems: "center" }}>
                  <button type="button"className="pm-btn pm-btn--primary"style={{ flex: 1, minHeight: mobile ? 38 : 24 }} onClick={addCurrentItem}> {L("পণ্য যোগ করুন", "Add Item")}</button>
                  {n2(current.qty) > 0 && n2(current.unitCost) > 0 && (
                    <b style={{ color: K.accent, whiteSpace: "nowrap" }}>= {cur} {fm(n2(current.qty) * n2(current.unitCost) * (1 + (isPO ? n2(current.taxPerc) : 0) / 100))}</b>
                  )}
                </div>
              </div>
              <div className="si-box"style={{ flex: mobile ? undefined : 1, minHeight: 100 }}>
                {!lines.length && <div className="si-empty">{L("উপরে খুঁজে পণ্য যোগ করুন", "Search above and add products")}</div>}
                {lines.length > 0 && (
                  <table className="pm-table">
                    <thead><tr>
                      <th style={{ width: 26 }} className="si-center">#</th>
                      <th>{L("পণ্য", "Item")}</th>
                      {!mobile && <th style={{ width: 90 }}>Code/Model</th>}
                      <th style={{ width: mobile ? 64 : 90 }} className="si-num">{L("পরিমাণ", "Qty")}</th>
                      {!mobile && <th style={{ width: 60 }}>{L("একক", "Unit")}</th>}
                      <th style={{ width: mobile ? 74 : 100 }} className="si-num">{isPO ? L("দাম", "Rate") : L("দাম (ঐচ্ছিক)", "Rate (optional)")}</th>
                      {isPO && !mobile && <th style={{ width: 64 }} className="si-num">VAT %</th>}
                      {isPO && !mobile && <th style={{ width: 90 }} className="si-num">Net Value</th>}
                      {isPO && !mobile && <th style={{ width: 90 }} className="si-num">VAT Amt</th>}
                      {!mobile && <th style={{ width: 100 }} className="si-num">{L("মোট", "Amount")}</th>}
                      <th style={{ width: 28 }} />
                    </tr></thead>
                    <tbody>
                      {lines.map((l, i) => {
                        const netVal = n2(l.qty) * n2(l.unitCost);
                        const vatAmt = isPO ? (netVal * n2(l.taxPerc)) / 100 : 0;
                        return (
                        <tr key={l.key}>
                          <td className="si-center">{i + 1}</td>
                          <td className="si-strong"title={l.name}>{l.name}{mobile && l.code ? <span className="si-muted"> · {l.code}</span> : null}</td>
                          {!mobile && <td>{l.code}</td>}
                          <td style={{ padding: "1px 2px" }}><input type="number"min="0"step="any"inputMode="decimal"className="pm-input"style={{ textAlign: "right" }} value={l.qty} onChange={(e) => updLine(l.key, { qty: e.target.value })} /></td>
                          {!mobile && <td>{l.unit}</td>}
                          <td style={{ padding: "1px 2px" }}><input type="number"min="0"step="any"inputMode="decimal"className="pm-input"style={{ textAlign: "right" }} value={l.unitCost} onChange={(e) => updLine(l.key, { unitCost: e.target.value })} /></td>
                          {isPO && !mobile && <td style={{ padding: "1px 2px" }}><input type="number"min="0"step="any"inputMode="decimal"className="pm-input"style={{ textAlign: "right" }} value={l.taxPerc} onChange={(e) => updLine(l.key, { taxPerc: e.target.value })} /></td>}
                          {isPO && !mobile && <td className="si-num">{fm(netVal)}</td>}
                          {isPO && !mobile && <td className="si-num">{fm(vatAmt)}</td>}
                          {!mobile && <td className="si-num">{fm(netVal + vatAmt)}</td>}
                          <td className="si-center"><button type="button"className="pm-btn-secondary pm-btn--danger"style={{ minHeight: 17, padding: "0 5px" }} onClick={() => removeLine(l.key)}>✕</button></td>
                        </tr>
                        );
                      })}
                    </tbody>
                  </table>
                )}
              </div>
              <div style={{ display: "flex", gap: 14, justifyContent: "flex-end", fontWeight: 700 }}>
                <span>{L("পণ্য", "Lines")}: {lines.length}</span>
                {isPO && <span>VAT: {fm(totals.tax)}</span>}
                <span style={{ color: K.accent }}>{L("মোট", "Total")}: {cur} {fm(isPO ? totals.grand : totals.sub)}</span>
              </div>
            </div>
          </fieldset>
        </div>
        <div className={`si-actions${mobile ? " si-sticky-actions" : ""}`}>
          <button type="button"className="pm-btn-secondary"disabled={saving} onClick={backToList}>← {L("তালিকা", "List")}</button>
          <span className="si-toolbar-gap" />
          <button type="button"title="Ctrl+S" className="pm-btn pm-btn--primary"disabled={saving || !lines.length} onClick={save}>
            {saving ? L("সেভ হচ্ছে…", "Saving…") : ` ${L("সেভ করুন", "Save")}${hintSave(saving)}`}
          </button>
        </div>
      </>
    ));
  }

  if (view === "detail" && sel) {
    const r = rows.find((x) => x.id === sel.id) || sel;
    const st = stateOf(r);
    const pl = isPO ? orderLines(r, bills, receipts) : (r.items || []);
    const remaining = isPO ? pl.filter((l) => l.remaining > 1e-9).map((l) => ({ ...l, qty: l.remaining })) : (r.items || []);
    const nothingIn = isPO ? pl.every((l) => l.received <= 1e-9) : st !== "billed";
    const live = r.status !== "cancelled";
    const released = !isPO || orderIsReleased(r);
    const canBill = canManage && live && released && (isPO ? ["open", "partial"].includes(st) && remaining.length > 0 : st === "confirmed");
    const ap = isPO && live ? approvalOf(r) : "none";
    // What each goods received note / bill made from this order says against the order (a bill made from a received note is the same goods).
    const diffGroups = isPO ? [
      ...receipts.filter((g) => g.purchaseOrderId === r.id && g.status !== "cancelled").map((g) => ({ no: g.grnNo, diffs: orderDifferences(r, g.items, { purchaseInvoices: bills, goodsReceipts: receipts, excludeGrnId: g.id }) })),
      ...bills.filter((p) => p.purchaseOrderId === r.id && !p.goodsReceiptId && p.status !== "cancelled").map((p) => ({ no: p.invoiceNo, diffs: orderDifferences(r, p.items, { purchaseInvoices: bills, goodsReceipts: receipts, excludeBillId: p.id }) })),
    ] : [];
    const links = linkedDocs(r);
    const t = docTotals(r.items || [], isPO);
    return shell(<>{noOf(r)} {badge(r)}</>, T("title"), (
      <>
        <div className="si-body">
          <fieldset className="pm-panel"style={{ margin: 0 }}>
            <legend className="pm-panel-legend">{L("তথ্য", "Details")}</legend>
            <div className="si-panel-body"style={{ paddingTop: 3, display: "grid", gridTemplateColumns: mobile ? "1fr" : "1fr 1fr", gap: 4 }}>
              <div><b style={{ color: K.accent }}>{noOf(r)}</b> · {fmtDay(r[K.dateKey])}</div>
              <div>{L("সাপ্লায়ার", "Supplier")}: <b>{r.vendorName}</b>{r.vendorMobile ? ` · ${r.vendorMobile}` : ""}</div>
              {r.refNo && <div>Ref.Number: <b>{r.refNo}</b></div>}
              {isPO && r.expectedDate && <div>{L("কবে আসবে", "Expected on")}: {fmtDay(r.expectedDate)}</div>}
              {!isPO && r.supplierRef && <div>{L("সাপ্লায়ারের DN নং", "Supplier DN No")}: {r.supplierRef}</div>}
              {r.purchaseOrderNo && <div>{L("পারচেজ অর্ডার", "Purchase Order")}: <b>{r.purchaseOrderNo}</b></div>}
              {r.sourceOrderNo && <div>{L("আগের অর্ডার", "From order")}: <b>{r.sourceOrderNo}</b> — {L("যে পণ্য পাওয়া যায়নি", "items not received")}</div>}
              {r.backorderOrderNo && <div>{L("পাওয়া যায়নি — নতুন অর্ডার", "Not received — new order")}: <b style={{ color: "#b45309" }}>{r.backorderOrderNo}</b></div>}
              {r.note && <div className="si-muted">{r.note}</div>}
              <div className="si-muted">{L("লিখেছেন", "By")}: {r.createdByName || "—"}</div>
              {ap === "pending" && <div style={{ gridColumn: "1 / -1", color: "#b45309", fontWeight: 700 }}>{releaseBlockReason(r, bn)}{approvalLimit > 0 ? ` (${L("সীমা", "limit")} ${cur} ${fm(approvalLimit)})` : ""}</div>}
              {ap === "rejected" && <div style={{ gridColumn: "1 / -1", color: "#b91c1c", fontWeight: 700 }}>{releaseBlockReason(r, bn)}{r.rejectedByName ? ` - ${r.rejectedByName}` : ""}</div>}
              {ap === "approved" && <div style={{ gridColumn: "1 / -1", color: "#15803d" }}>{L("অনুমোদন করেছেন", "Approved by")}: <b>{r.approvedByName || "-"}</b>{r.approvedAt ? ` · ${fmtDay(r.approvedAt)}` : ""}{r.approvalNote ? ` · ${r.approvalNote}` : ""}</div>}
              {links.length > 0 && <div style={{ gridColumn: "1 / -1" }}>{L("যা হয়েছে", "Made from it")}: {links.map((d) => `${d.what} ${d.no} (${fmtDay(d.date)})`).join(" · ")}</div>}
            </div>
          </fieldset>
          {isPO && diffGroups.length > 0 && (
            <fieldset className="pm-panel"style={{ margin: 0 }}>
              <legend className="pm-panel-legend">{L("অর্ডারের সাথে তফাত", "Differences from the order")}</legend>
              <div className="si-panel-body"style={{ paddingTop: 3 }}>
                {diffGroups.every((g) => !g.diffs.length) && <div style={{ color: "#15803d" }}>{L("যা এসেছে সব অর্ডারের সাথে মিলছে", "Everything received matches the order")}</div>}
                {diffGroups.filter((g) => g.diffs.length).map((g) => (
                  <div key={g.no} style={{ marginBottom: 4 }}>
                    <b>{g.no}</b>
                    {differenceLines(g.diffs, bn).map((text, i) => <div key={i} style={{ color: g.diffs[i].level === "warn" ? "#b91c1c" : "#64748b", paddingLeft: 10 }}>{text}</div>)}
                  </div>
                ))}
              </div>
            </fieldset>
          )}
          {isPO && remaining.length > 0 && live && released && (
            <div className="si-hint"style={{ color: "#b45309", fontWeight: 700 }}>
              {L("যে পণ্য আসেনি, «পাওয়া যায়নি» টিক দিন — তারপর ইনভয়েস করুন। টিক দেওয়া পণ্য আলাদা অর্ডারে যাবে।", "Tick “Not received” on products that did not arrive, then invoice. Ticked products go to a new purchase order.")}
              {notGot.size > 0 ? ` · ${notGot.size} ${L("টি টিক দেওয়া", "ticked")}` : ""}
            </div>
          )}
          <div className="si-box">
            <table className="pm-table">
              <thead><tr>
                <th style={{ width: 26 }} className="si-center">#</th>
                <th>{L("পণ্য", "Item")}</th>
                {!mobile && <th style={{ width: 90 }}>Code/Model</th>}
                <th style={{ width: 80 }} className="si-num">{isPO ? L("অর্ডার", "Ordered") : L("এসেছে", "Received")}</th>
                {isPO && <th style={{ width: 80 }} className="si-num">{L("এসেছে", "Received")}</th>}
                {isPO && <th style={{ width: 80 }} className="si-num">{L("বাকি", "Pending")}</th>}
                {isPO && canBill && <th style={{ width: 110 }} className="si-center">{L("পাওয়া যায়নি", "Not received")}</th>}
                <th style={{ width: 60 }}>{L("একক", "Unit")}</th>
                <th style={{ width: 90 }} className="si-num">{L("দাম", "Rate")}</th>
                <th style={{ width: 100 }} className="si-num">{L("মোট", "Amount")}</th>
              </tr></thead>
              <tbody>
                {pl.map((it, i) => (
                  <tr key={i}>
                    <td className="si-center">{i + 1}</td>
                    <td className="si-strong"title={it.name}>{it.name}{mobile && it.code ? <span className="si-muted"> · {it.code}</span> : null}</td>
                    {!mobile && <td>{it.code}</td>}
                    <td className="si-num">{fq(it.qty)}</td>
                    {isPO && <td className="si-num"style={{ color: "#15803d" }}>{fq(it.received)}</td>}
                    {isPO && <td className="si-num si-strong"style={{ color: it.remaining > 0 ? "#b45309" : "#64748b" }}>{fq(it.remaining)}</td>}
                    {isPO && canBill && (
                      <td className="si-center"onClick={(e) => e.stopPropagation()}>
                        {it.remaining > 1e-9 && (
                          <label style={{ display: "inline-flex", alignItems: "center", gap: 4, cursor: "pointer", fontWeight: 800, color: notGot.has(orderLineKey(it)) ? "#b45309" : "#64748b" }}>
                            <input type="checkbox"checked={notGot.has(orderLineKey(it))} onChange={() => toggleNotGot(orderLineKey(it))} />
                            {L("পাওয়া যায়নি", "Not received")}
                          </label>
                        )}
                      </td>
                    )}
                    <td>{it.unit || ""}</td>
                    <td className="si-num">{n2(it.unitCost) > 0 ? fm(it.unitCost) : "—"}</td>
                    <td className="si-num">{n2(it.unitCost) > 0 ? fm(n2(it.qty) * n2(it.unitCost)) : "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div style={{ display: "flex", gap: 14, justifyContent: "flex-end", fontWeight: 700, padding: 4 }}>
              {isPO && <span>VAT: {fm(t.tax)}</span>}
              <span style={{ color: K.accent }}>{L("মোট", "Total")}: {cur} {fm(isPO ? t.grand : t.sub)}</span>
            </div>
          </div>
        </div>
        <div className={`si-actions${mobile ? " si-sticky-actions" : ""}`}>
          <button type="button"className="pm-btn-secondary"onClick={backToList}>← {L("তালিকা", "List")}</button>
          {canPrint && <button type="button"className="pm-btn-secondary"onClick={() => print(r)}> {L("প্রিন্ট", "Print")}</button>}
          {canPrint && <button type="button"className="pm-btn-secondary"onClick={() => setPrintOptOpen(true)}> {L("প্রিন্ট অপশন", "Print Options")}</button>}
          {canPrint && r.status !== "cancelled" && released && <WhatsAppButton lang={lang} toast={toast} className="pm-btn-secondary" build={() => docWhatsApp(r)} />}
          {canPrint && isPO && r.status !== "cancelled" && released && <button type="button"className="pm-btn-secondary"onClick={() => emailOrder(r)}> {L("ইমেইল", "E-mail")}</button>}
          {isPO && isOwner && ap === "pending" && <button type="button"className="pm-btn pm-btn--primary"onClick={() => decide(r, "approve")}> {L("অনুমোদন", "Approve")}</button>}
          {isPO && isOwner && ap === "pending" && <button type="button"className="pm-btn-secondary pm-btn--danger"onClick={() => decide(r, "reject")}> {L("অনুমোদন নয়", "Reject")}</button>}
          {isPO && isOwner && ap === "rejected" && <button type="button"className="pm-btn-secondary"onClick={() => decide(r, "approve")}> {L("তবুও অনুমোদন", "Approve anyway")}</button>}
          {canBill && isPO && onMakeReceipt && <button type="button"className="pm-btn"onClick={() => onMakeReceipt({ ...r, docNo: noOf(r) }, forBill(remaining))}> {L("মাল গ্রহণ করুন", "Receive Goods")}</button>}
          {canBill && onMakePurchase && <button type="button"className="pm-btn pm-btn--primary"onClick={() => billFromOrder(r, remaining)}> {notGot.size ? L("ইনভয়েস + বাকি অর্ডার", "Invoice + leftover order") : L("পারচেজ বিল বানান", "Make Purchase Bill")}</button>}
          <span className="si-toolbar-gap" />
          {mine(r) && live && nothingIn && <button type="button"className="pm-btn-secondary"onClick={() => openEdit(r)}> {L("এডিট", "Edit")}</button>}
          {mine(r) && isPO && st === "partial" && <button type="button"className="pm-btn-secondary"onClick={() => { if (window.confirm(L("বাকি মাল আর আসবে না — অর্ডারটা বন্ধ করবেন?", "The rest will not come — close this order?"))) setStatus(r, "closed", L("অর্ডার বন্ধ হয়েছে", "Order closed")); }}> {L("বন্ধ করুন", "Close")}</button>}
          {mine(r) && isPO && r.status === "closed" && <button type="button"className="pm-btn-secondary"onClick={() => setStatus(r, "open", L("অর্ডার আবার খোলা হয়েছে", "Order reopened"))}> {L("আবার খুলুন", "Reopen")}</button>}
          {mine(r) && live && nothingIn && <button type="button"className="pm-btn-secondary pm-btn--danger"onClick={() => { if (window.confirm(L(`${noOf(r)} বাতিল করবেন?${isPO ? "" : "স্টক থেকে বাদ যাবে।"}`, `Cancel ${noOf(r)}?${isPO ? "" : "Its stock is taken back out."}`))) setStatus(r, "cancelled", L("বাতিল হয়েছে", "Cancelled")); }}> {L("বাতিল", "Cancel")}</button>}
          {!nothingIn && live && !isPO && <span className="si-hint">{L("বিল হয়ে গেছে — বদলাতে আগে পারচেজ বিল বাতিল করুন", "Already billed — cancel the purchase bill first to change it")}</span>}
          {canDelete && !live && <button type="button"className="pm-btn-secondary pm-btn--danger"onClick={() => remove(r)}> {L("মুছুন", "Delete")}</button>}
        </div>
      </>
    ));
  }

  return null;
}
