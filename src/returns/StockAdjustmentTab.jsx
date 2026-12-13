import { entryDay } from "../utils/workingDate.js";
import React, { useEffect, useMemo, useRef, useState } from "react";
import { PM_CSS } from "../product-master/pmStyles";
import { SI_CSS, usePmFitHeight, usePmMobile } from "../sales-invoice/siSkin";
import { filterProducts, findExactProductMatch } from "../utils/productSearch.js";
import { offlineCreate, offlinePatch, offlineRemove } from "../offline/offlineRepository";
import { subscribeShopCollection } from "../offline/realtimeSync";
import { computeStockMap, loadInvoiceRows } from "../inventory/stockFromInvoices";
import { invoiceRowsCacheGen, subscribeInvoiceRowsCache } from "../inventory/stockRowsCache.js";
import { printWithSettings } from "../print/printSettings.js";
import { generateStatementHTML } from "../print/printDesign.js";
import { logAudit } from "../utils/auditLog.js";
import { MinimizedChip, useEscapeKey, useWindowState, WindowButtons } from "../components/WindowChrome.jsx";
import { C, btn, inp, lbl, td, th } from "../sales-invoice/SalesInvoiceDesktopForm.jsx";
import { docWinFrameStyle, docWinTitleChrome } from "../sales-invoice/docDesktopLayout.js";
import { countDraftKey, countSheetRows, countSummary, groupValues } from "./stockCount.js";
import DateField from "../components/DateField.jsx";
import { useFormSaveShortcut } from "../utils/useDesktopFormShortcuts.js";
import { hintSave } from "../utils/desktopFormShortcuts.js";
import { stockLedgerEntries } from "../ledger/stockLedger.js";
import { valuationMethodOf } from "../reports/stockValuation.js";
import { adjustmentCsvRows, adjustmentFileName, adjustmentRow, adjustmentTotals, adjustmentValues, adjustmentsByReason } from "./adjustmentList.js";
import { saveTextFile } from "../utils/saveTextFile.js";
import { csvText } from "../reports/vatExport.js";

function readCountDraft(shopId) {
  try { return JSON.parse(localStorage.getItem(countDraftKey(shopId)) || "null") || null; } catch { return null; }
}

const n2 = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const fq = (v) => String(parseFloat(n2(v).toFixed(4)));
const localDay = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

export const ADJUST_REASONS = [
  { key: "count", bn: "গোনার পর কম/বেশি", en: "Stock count difference" },
  { key: "damaged", bn: "নষ্ট / ভাঙা", en: "Damaged" },
  { key: "lost", bn: "হারানো / চুরি", en: "Lost / Stolen" },
  { key: "expired", bn: "মেয়াদ শেষ", en: "Expired" },
  { key: "found", bn: "পাওয়া গেছে", en: "Found" },
  { key: "sample", bn: "স্যাম্পল / নিজের ব্যবহার", en: "Sample / Own use" },
  { key: "other", bn: "অন্যান্য", en: "Other" },
];

const ACCENT = "#0891b2";

export default function StockAdjustmentTab({ lang = "en", th, shopId, user, profile, isOwner, canManage, canDelete = false, canPrint = false, canSeeCost = false, shop = null, products = [], isDesktop, wideDesktop = false, toast, shopName = "", makeNo, leaveGuard = null }) {
  const bn = lang === "bn";
  const L = (b, e) => (bn ? b : e);
  const reasonLabel = (key) => (ADJUST_REASONS.find((r) => r.key === key) || ADJUST_REASONS[ADJUST_REASONS.length - 1])[bn ? "bn" : "en"];

  const [rows, setRows] = useState([]);
  const [view, setView] = useState("list");
  const [sel, setSel] = useState(null);
  const [search, setSearch] = useState("");
  const [showCancelled, setShowCancelled] = useState(false);
  const [saving, setSaving] = useState(false);
  const [stockMap, setStockMap] = useState(null);
  const [stockRev, setStockRev] = useState(invoiceRowsCacheGen);
  useEffect(() => subscribeInvoiceRowsCache(setStockRev), []);

  const [date, setDate] = useState(entryDay());
  const [reason, setReason] = useState("count");
  const [note, setNote] = useState("");
  const [prodQ, setProdQ] = useState("");
  const [lines, setLines] = useState([]);
  const [current, setCurrent] = useState(null);
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [counted, setCounted] = useState({});
  const [countDate, setCountDate] = useState(localDay());
  const [countBy, setCountBy] = useState("");
  const [countVal, setCountVal] = useState("");
  const [countQ, setCountQ] = useState("");
  const [onlyInStock, setOnlyInStock] = useState(false);
  const [onlyDiff, setOnlyDiff] = useState(false);
  const [countLimit, setCountLimit] = useState(300);
  const mobile = usePmMobile();
  const rootRef = useRef(null);
  const fitH = usePmFitHeight(rootRef, mobile, view);
  const win = useWindowState({ maximized: true });
  useEffect(() => { if (view !== "form") win.restore(); }, [view]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (view !== "count") return;
    try {
      const hasAny = Object.values(counted).some((v) => String(v ?? "").trim() !== "");
      if (hasAny) localStorage.setItem(countDraftKey(shopId), JSON.stringify({ date: countDate, counted, savedAt: new Date().toISOString() }));
      else localStorage.removeItem(countDraftKey(shopId));
    } catch { /* storage full or blocked */ }
  }, [view, counted, countDate, shopId]);

  useEffect(() => {
    if (!shopId) return undefined;
    const unsub = subscribeShopCollection({ collectionName: "stockAdjustments", shopId, onRows: (list) => setRows((list || []).filter((r) => !r.kind && !r.branchTransferOut)) });
    return () => { try { unsub?.(); } catch { /* ignore */ } };
  }, [shopId]);

  const leaveOk = () => view !== "form" || !lines.length || window.confirm(L("এই সমন্বয় সেভ হয়নি। তবুও চলে যাবেন?", "This adjustment is not saved. Leave anyway?"));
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

  // Form: only line products. Count sheet: filtered group/search IDs; unfiltered (or whole-catalog
  // onlyInStock) still needs every product — full map. Never empty-Set → full-catalog fallthrough.
  const stockProductIdsKey = useMemo(() => {
    if (view === "form") {
      const ids = new Set();
      if (current?.productId) ids.add(current.productId);
      (lines || []).forEach((l) => { if (l?.productId) ids.add(l.productId); });
      return [...ids].sort().join(",");
    }
    if (view === "count") {
      const narrowed = Boolean(countBy && countVal) || Boolean(String(countQ || "").trim());
      if (!narrowed) return "*";
      const ids = new Set();
      countSheetRows(products, { by: countBy, value: countVal, q: countQ, onlyInStock: false })
        .forEach((p) => { if (p?.id) ids.add(p.id); });
      Object.entries(counted || {}).forEach(([id, v]) => {
        if (id && String(v ?? "").trim() !== "") ids.add(id);
      });
      return [...ids].sort().join(",");
    }
    return "";
  }, [view, current?.productId, lines, products, countBy, countVal, countQ, counted]);
  useEffect(() => {
    if (view !== "form" && view !== "count") return undefined;
    let cancelled = false;
    // null = idle/loading (falsy for gates). Never use an empty Map — that looked "loaded".
    if (stockProductIdsKey !== "*" && !stockProductIdsKey) {
      setStockMap(null);
      return undefined;
    }
    const onlyProductIds = stockProductIdsKey === "*"
      ? null
      : new Set(stockProductIdsKey.split(","));
    setStockMap(null);
    loadInvoiceRows()
      .then((r) => {
        if (cancelled) return;
        setStockMap(computeStockMap(products, r.purchaseInvoices, r.salesInvoices, shopId, r.deliveryNotes, {
          ...r.extras,
          ...(onlyProductIds ? { onlyProductIds } : {}),
        }));
      })
      .catch((err) => console.warn("[S4 Adjust] stock load failed", err));
    return () => { cancelled = true; };
  }, [view, products, shopId, stockRev, stockProductIdsKey]);

  const sorted = useMemo(() => [...rows].sort((a, b) => String(b.adjustDate || b.createdAt || "").localeCompare(String(a.adjustDate || a.createdAt || ""))), [rows]);
  // Memoized: re-renders on every keystroke anywhere in the form, not just search/filters.
  const filtered = useMemo(() => sorted.filter((r) => {
    if (!showCancelled && r.status === "cancelled") return false;
    const day = String(r.adjustDate || r.createdAt || "").slice(0, 10);
    if ((from && day < from) || (to && day > to)) return false;
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return [r.adjustNo, r.note, reasonLabel(r.reason), ...(r.items || []).map((it) => `${it.name} ${it.code || ""}`)].join(" ").toLowerCase().includes(q);
  }), [sorted, showCancelled, from, to, search]);

  // Value of each adjustment, the ledger's own figure (ledger/stockLedger.js): only for users who may see cost.
  const [adjValues, setAdjValues] = useState(null);
  useEffect(() => {
    if (view !== "list" || !canSeeCost || !products.length) { setAdjValues(null); return undefined; }
    let cancelled = false;
    loadInvoiceRows()
      .then((r) => { if (!cancelled) setAdjValues(adjustmentValues(stockLedgerEntries(r, { shopId, products, method: valuationMethodOf(shop) }))); })
      .catch((err) => console.warn("[S4 Adjust] value load failed", err));
    return () => { cancelled = true; };
  }, [view, canSeeCost, products, shopId, shop?.stockValuationMethod, stockRev, rows]); // eslint-disable-line react-hooks/exhaustive-deps

  const prodMatches = useMemo(() => {
    if (!prodQ.trim()) return [];
    const taken = new Set(lines.map((l) => l.productId));
    if (current?.productId) taken.add(current.productId);
    return filterProducts(products.filter((p) => p && !p.isDeleted && !p.deleted && p.name && !taken.has(p.id)), prodQ, { limit: 20, includeInactive: true });
  }, [prodQ, products, lines, current]);

  const stockOf = (id) => (stockMap?.has(id) ? stockMap.get(id) : null);
  // Picking a product only fills the entry card below — it's added to the list by the Add
  // button (or Enter in its qty field), matching Sales/Purchase's entry-row-then-Add pattern.
  const selectCurrentProduct = (p) => {
    setCurrent({ productId: p.id, name: p.name || "", code: p.code || "", unit: p.unit || p.baseUnit || "Pcs", mode: "count", counted: "", direction: "out", qty: "" });
    setProdQ("");
  };
  const addCurrentItem = () => {
    if (!current?.productId) return;
    if (lines.some((l) => l.productId === current.productId)) {
      toast?.(L("এই পণ্য আগেই তালিকায় আছে", "This product is already in the list"));
      return;
    }
    const r = resolved(current);
    if (!r || r.qty <= 0) { toast?.(L("কতটা লিখুন", "Enter how many"), "err"); return; }
    setLines((ls) => [...ls, current]);
    setCurrent(null);
  };
  const updLine = (id, patch) => setLines((ls) => ls.map((l) => (l.productId === id ? { ...l, ...patch } : l)));
  const updCurrent = (patch) => setCurrent((c) => (c ? { ...c, ...patch } : c));
  const resolved = (l) => {
    if (l.mode === "count") {
      if (String(l.counted).trim() === "") return null;
      const cur = stockOf(l.productId);
      if (cur == null) return null;
      const diff = parseFloat((n2(l.counted) - cur).toFixed(4));
      if (Math.abs(diff) < 1e-9) return { direction: "in", qty: 0 };
      return { direction: diff > 0 ? "in" : "out", qty: Math.abs(diff) };
    }
    return n2(l.qty) > 0 ? { direction: l.direction, qty: n2(l.qty) } : null;
  };

  const save = async () => {
    if (saving) return;
    if (!date) return toast?.(L("তারিখ দিন", "Pick a date"), "err");
    const counting = lines.filter((l) => l.mode === "count" && String(l.counted).trim() !== "");
    if (counting.length && (!stockMap || counting.some((l) => !stockMap.has(l.productId)))) {
      return toast?.(L("স্টক এখনো লোড হচ্ছে, একটু পরে সেভ করুন", "Stock is still loading, save again in a moment"), "err");
    }
    const negative = lines.find((l) => (l.mode === "count" ? n2(l.counted) < 0 : n2(l.qty) < 0));
    if (negative) return toast?.(L(` "${negative.name}": সংখ্যা মাইনাস হতে পারে না`, ` "${negative.name}": quantity can't be negative`), "err");
    const built = lines.map((l) => ({ l, r: resolved(l) })).filter(({ r }) => r && r.qty > 0);
    if (!built.length) return toast?.(L("অন্তত একটা পণ্যের কম/বেশি লিখুন", "Enter a change for at least one product"), "err");
    setSaving(true);
    try {
      const adjustNo = await makeNo("lastSASerial", "SA", rows.map((r) => r.adjustNo));
      const nowIso = new Date().toISOString();
      const payload = {
        shopId, adjustNo, adjustDate: date, reason, note: note.trim(), status: "confirmed",
        items: built.map(({ l, r }) => ({
          productId: l.productId, name: l.name, code: l.code, unit: l.unit, unitFactor: 1,
          direction: r.direction, qty: r.qty, stockBefore: stockOf(l.productId), countedQty: l.mode === "count" ? n2(l.counted) : null,
        })),
        createdAt: nowIso, createdBy: user?.uid || "", createdByName: profile?.personName || "",
      };
      const res = await offlineCreate("stockAdjustments", payload);
      const created = { ...res.data, id: res.documentId };
      logAudit({ shopId, user, profile, action: "create", collection: "stockAdjustments", docId: created.id, docNo: adjustNo, note: `${payload.items.length} item(s) · ${reasonLabel(reason)}` });
      setRows((list) => [created, ...list.filter((r) => r.id !== created.id)]);
      toast?.(L(` ${adjustNo} সেভ হয়েছে`, ` ${adjustNo} saved`));
      if (navigator.onLine) window.S4Offline?.syncNow?.().catch(() => {});
      setSel(created); setView("detail");
    } catch (e) {
      toast?.(` ${e?.message || e}`, "err");
    } finally {
      setSaving(false);
    }
  };

  const openCount = () => {
    const draft = readCountDraft(shopId);
    setCounted(draft?.counted || {});
    setCountDate(draft?.date || localDay());
    setCountQ(""); setOnlyDiff(false);
    if (draft?.counted && Object.keys(draft.counted).length) {
      toast?.(L(`আগের অসমাপ্ত গণনা খোলা হলো (${Object.keys(draft.counted).length}টি পণ্য)`, `Resumed the unfinished count (${Object.keys(draft.counted).length} items)`));
    }
    setView("count");
  };

  const saveCount = async () => {
    if (saving) return;
    if (!countDate) return toast?.(L("তারিখ দিন", "Pick a date"), "err");
    const countedIds = Object.entries(counted || {}).filter(([, v]) => String(v ?? "").trim() !== "").map(([id]) => id);
    if (!stockMap || countedIds.some((id) => !stockMap.has(id))) {
      return toast?.(L("স্টক এখনো লোড হচ্ছে, একটু পরে সেভ করুন", "Stock is still loading, save again in a moment"), "err");
    }
    const sum = countSummary(products, counted, stockOf);
    const negative = Object.entries(counted).find(([, v]) => String(v ?? "").trim() !== "" && n2(v) < 0);
    if (negative) return toast?.(L("গোনা সংখ্যা মাইনাস হতে পারে না", "Counted quantity can't be negative"), "err");
    if (!sum.entered) return toast?.(L("অন্তত একটা পণ্যের গোনা সংখ্যা লিখুন", "Enter the count for at least one product"), "err");
    if (!sum.diffs.length) {
      if (!window.confirm(L(`${sum.entered}টি পণ্য গোনা হয়েছে, সব সিস্টেমের সাথে মিলে গেছে — কোনো সমন্বয় লাগবে না। গণনাটা শেষ করে মুছে দেব?`, `${sum.entered} items counted and all match the system — no adjustment needed. Finish and clear this count?`))) return;
      setCounted({}); try { localStorage.removeItem(countDraftKey(shopId)); } catch { /* ignore */ }
      setView("list");
      return;
    }
    if (!window.confirm(L(
      `${sum.entered}টি পণ্য গোনা হয়েছে। ${sum.diffs.length}টিতে পার্থক্য: ${sum.short}টি কম, ${sum.extra}টি বেশি। এগুলো একটা স্টক সমন্বয় হিসেবে সেভ হবে আর স্টক গোনা সংখ্যার সমান হয়ে যাবে। চালিয়ে যাবেন?`,
      `${sum.entered} items counted. ${sum.diffs.length} differ: ${sum.short} short, ${sum.extra} extra. They will be saved as one stock adjustment and stock will match the count. Continue?`
    ))) return;
    setSaving(true);
    try {
      const adjustNo = await makeNo("lastSASerial", "SA", rows.map((r) => r.adjustNo));
      const nowIso = new Date().toISOString();
      const payload = {
        shopId, adjustNo, adjustDate: countDate, reason: "count", physicalCount: true,
        note: L(`ফিজিক্যাল স্টক গণনা · ${sum.entered}টি পণ্য গোনা`, `Physical stock count · ${sum.entered} items counted`), status: "confirmed",
        countedItems: sum.entered,
        items: sum.diffs.map((d) => ({
          productId: d.product.id, name: d.product.name || "", code: d.product.code || "", unit: d.product.unit || d.product.baseUnit || "Pcs", unitFactor: 1,
          direction: d.diff > 0 ? "in" : "out", qty: Math.abs(d.diff), stockBefore: d.system, countedQty: d.counted,
        })),
        createdAt: nowIso, createdBy: user?.uid || "", createdByName: profile?.personName || "",
      };
      const res = await offlineCreate("stockAdjustments", payload);
      const created = { ...res.data, id: res.documentId };
      logAudit({ shopId, user, profile, action: "create", collection: "stockAdjustments", docId: created.id, docNo: adjustNo, note: `Physical count · ${payload.items.length} difference(s)` });
      setRows((list) => [created, ...list.filter((r) => r.id !== created.id)]);
      setCounted({}); try { localStorage.removeItem(countDraftKey(shopId)); } catch { /* ignore */ }
      toast?.(L(` ${adjustNo} সেভ হয়েছে — স্টক গোনা সংখ্যার সাথে মিলিয়ে দেওয়া হলো`, ` ${adjustNo} saved — stock now matches the count`));
      if (navigator.onLine) window.S4Offline?.syncNow?.().catch(() => {});
      setSel(created); setView("detail");
    } catch (e) {
      toast?.(` ${e?.message || e}`, "err");
    } finally {
      setSaving(false);
    }
  };
  const countSumShortcut = useMemo(() => countSummary(products, counted, stockOf), [products, counted, stockOf]);
  const formHasCountLines = lines.some((l) => l.mode === "count" && String(l.counted).trim() !== "");
  useFormSaveShortcut({ active: view === "form", saving, disabled: saving || !lines.length || (formHasCountLines && !stockMap), onSave: save });
  useFormSaveShortcut({ active: view === "count", saving, disabled: saving || !stockMap || !countSumShortcut.entered, onSave: saveCount });

  const printCountSheet = (sheetRows, withNumbers) => {
    const cols = [{ label: "#" }, { label: "Item" }, { label: "Code" }, { label: "Rack" }, { label: "System", align: "right" }, { label: "Counted", align: "right" }, { label: "Diff", align: "right" }];
    const body = sheetRows.map((p, i) => {
      const sys = stockOf(p.id);
      const c = counted[p.id];
      const has = withNumbers && String(c ?? "").trim() !== "";
      const diff = has && sys != null ? parseFloat((n2(c) - sys).toFixed(4)) : null;
      return [String(i + 1), p.name || "", p.code || "", p.rackLocation || "", sys == null ? "—" : fq(sys), has ? fq(c) : "____________", diff == null ? "" : `${diff > 0 ? "+" : ""}${fq(diff)}`];
    });
    const subtitle = [countDate, countBy && countVal ? `${countVal}` : "", withNumbers ? "Count result" : "Blank count sheet"].filter(Boolean).join(" · ");
    printWithSettings(generateStatementHTML({ shopName, title: "PHYSICAL STOCK COUNT", subtitle, cols, rows: body }), { lang });
  };

  const canCancel = (r) => r.status !== "cancelled" && (isOwner || (canManage && r.createdBy === user?.uid));

  const cancelAdj = async (r) => {
    if (!canCancel(r)) return;
    if (!window.confirm(L(`${r.adjustNo} বাতিল করবেন? স্টক আগের মতো হয়ে যাবে।`, `Cancel ${r.adjustNo}? Stock goes back to before.`))) return;
    try {
      const nowIso = new Date().toISOString();
      const patch = { status: "cancelled", cancelledAt: nowIso, cancelledBy: user?.uid || "", updatedAt: nowIso, updatedBy: user?.uid || "" };
      await offlinePatch("stockAdjustments", r.id, patch, r);
      const updated = { ...r, ...patch };
      setRows((list) => list.map((x) => (x.id === r.id ? updated : x)));
      setSel((s) => (s?.id === r.id ? updated : s));
      logAudit({ shopId, user, profile, action: "cancel", collection: "stockAdjustments", docId: r.id, docNo: r.adjustNo });
      toast?.(L("বাতিল হয়েছে", "Cancelled"), "err");
      if (navigator.onLine) window.S4Offline?.syncNow?.().catch(() => {});
    } catch (e) {
      toast?.(` ${e?.message || e}`, "err");
    }
  };

  const deleteAdj = async (r) => {
    if (!canDelete || r.status !== "cancelled") return;
    if (!window.confirm(L(`${r.adjustNo} একেবারে মুছে ফেলবেন?`, `Delete ${r.adjustNo} permanently?`))) return;
    try {
      await offlineRemove("stockAdjustments", r.id);
      setRows((list) => list.filter((x) => x.id !== r.id));
      logAudit({ shopId, user, profile, action: "delete", collection: "stockAdjustments", docId: r.id, docNo: r.adjustNo });
      toast?.(L("মুছে ফেলা হয়েছে", "Deleted"), "err");
      setSel(null); setView("list");
      if (navigator.onLine) window.S4Offline?.syncNow?.().catch(() => {});
    } catch (e) {
      toast?.(` ${e?.message || e}`, "err");
    }
  };

  const print = (r) => {
    const cols = [{ label: "#" }, { label: "Item" }, { label: "Before", align: "right" }, { label: "Change", align: "right" }, { label: "Unit" }];
    const body = (r.items || []).map((it, i) => [String(i + 1), [it.name, it.code].filter(Boolean).join(" · "), it.stockBefore == null ? "—" : fq(it.stockBefore), `${it.direction === "out" ? "-" : "+"}${fq(it.qty)}`, it.unit || ""]);
    const subtitle = [r.adjustNo, r.adjustDate, reasonLabel(r.reason), r.note, r.status === "cancelled" ? "CANCELLED" : ""].filter(Boolean).join(" · ");
    printWithSettings(generateStatementHTML({ shopName, title: "STOCK ADJUSTMENT", subtitle, cols, rows: body }), { lang });
  };

  const fmtDay = (d) => (d ? String(d).slice(0, 10).split("-").reverse().join("/") : "");
  const backToList = () => { if (leaveOk()) { setSel(null); setView("list"); } };
  const openNew = () => { setDate(entryDay()); setReason("count"); setNote(""); setLines([]); setCurrent(null); setProdQ(""); setView("form"); };
  const removeLine = (id) => setLines((ls) => ls.filter((x) => x.productId !== id));
  const onProdKey = (e) => {
    if (e.key !== "Enter") return;
    e.preventDefault();
    const taken = new Set(lines.map((l) => l.productId));
    const exact = findExactProductMatch(products.filter((p) => p && !p.isDeleted && !taken.has(p.id)), { code: prodQ, includeInactive: true });
    const pick = exact || (prodMatches.length === 1 ? prodMatches[0] : null);
    if (pick) selectCurrentProduct(pick);
    else if (lines.some((l) => findExactProductMatch([products.find((p) => p.id === l.productId)].filter(Boolean), { code: prodQ, includeInactive: true }))) {
      toast?.(L("এই পণ্য আগেই তালিকায় আছে", "This product is already in the list"));
      setProdQ("");
    }
  };
  const badge = (r) => (
    <span className="si-badge"style={{ color: r.status === "cancelled" ? "#6b7280" : ACCENT }}>
      {r.status === "cancelled" ? L("বাতিল", "Cancelled") : L("সম্পন্ন", "Done")}
    </span>
  );
  const vRow = (label, value, opts = {}) => (
    <div className="pm-form-row">
      <span className="pm-label">{label}</span>
      <div className={`si-val${opts.strong ? " is-strong" : ""}`} style={opts.color ? { color: opts.color } : undefined}>{value}</div>
    </div>
  );
  const changeText = (r) => (!r ? "—" : r.qty === 0 ? L("পরিবর্তন নেই", "No change") : `${r.direction === "out" ? "−" : "+"}${fq(r.qty)}`);
  const changeColor = (r) => (!r || r.qty === 0 ? "#64748b" : r.direction === "out" ? "#b91c1c" : "#15803d");
  const shell = (titleLeft, titleRight, children) => (
    <div ref={rootRef} className="si-root"style={fitH ? { height: fitH } : undefined}>
      <style>{PM_CSS}</style>
      <style>{SI_CSS}</style>
      <div className="pm-reference-title">
        <strong style={{ color: ACCENT }}>{titleLeft}</strong>
        <span>{titleRight}</span>
      </div>
      {children}
    </div>
  );

  // Minimizing the wide-desktop windowed form reveals the list behind it (matching Sales/Purchase Invoice).
  const showList = view === "list" || (view === "form" && wideDesktop && win.min);
  if (showList) {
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
    const sumDir = (dir) => liveShown.reduce((t, r) => t + (r.items || []).filter((it) => it.direction === dir).length, 0);
    const openDetail = (r) => { setSel(r); setView("detail"); };
    // list report of the shown adjustments: quantity out / in, value and the same by reason (adjustmentList.js)
    const showValue = canSeeCost && !!adjValues;
    const listRows = filtered.map((a) => ({ adj: a, ...adjustmentRow(a, adjValues || new Map()) }));
    const listTot = adjustmentTotals(listRows);
    const REASON_KEYS = ADJUST_REASONS.map((x) => x.key);
    const byReason = adjustmentsByReason(listRows, REASON_KEYS);
    const money = (v) => n2(v).toFixed(2);
    const periodText = from || to ? `${from ? fmtDay(from) : L("শুরু", "Start")} - ${to ? fmtDay(to) : L("আজ", "Today")}` : L("সব তারিখ", "All dates");
    const printList = () => {
      const num = (label) => ({ label, align: "right" });
      printWithSettings(generateStatementHTML({
        shopName, title: L("স্টক সমন্বয় তালিকা", "STOCK ADJUSTMENTS"), subtitle: periodText,
        partyLine: [showCancelled && L("বাতিলসহ", "Cancelled shown"), search.trim() && `${L("খোঁজ", "Search")}: ${search.trim()}`].filter(Boolean).join(" · "),
        cols: [{ label: L("তারিখ", "Date") }, { label: L("নম্বর", "No") }, { label: L("কারণ", "Reason") }, { label: L("নোট", "Note") }, num(L("লাইন", "Lines")),
          num(L("কমেছে", "Qty out")), num(L("বেড়েছে", "Qty in")), ...(showValue ? [num(L("মূল্য (ক্ষতি +)", "Value (loss +)"))] : []), { label: L("অবস্থা", "Status") }],
        rows: listRows.map((x) => [fmtDay(x.adj.adjustDate), x.adj.adjustNo || "", reasonLabel(x.adj.reason), x.adj.note || "", String(x.lines),
          x.qtyOut ? fq(x.qtyOut) : "", x.qtyIn ? fq(x.qtyIn) : "", ...(showValue ? [money(x.value)] : []), x.state === "cancelled" ? L("বাতিল", "Cancelled") : ""]),
        foot: [L("মোট", "Total"), L(`${listTot.liveCount}টি`, `${listTot.liveCount} adjustment(s)`), "", "", "", fq(listTot.qtyOut), fq(listTot.qtyIn), ...(showValue ? [money(listTot.value)] : []), ""],
        summaryLines: [
          ...byReason.map((g) => `${reasonLabel(g.reason)}: ${g.count} · ${L("কমেছে", "out")} ${fq(g.qtyOut)} · ${L("বেড়েছে", "in")} ${fq(g.qtyIn)}${showValue ? ` · ${money(g.value)}` : ""}`),
          ...(showValue ? [L(`ক্ষতি ${money(listTot.loss)} · পাওয়া ${money(listTot.gain)} · নিট ${money(listTot.value)} (ক্রয়মূল্যে, লেজারের সমান)`,
            `Loss ${money(listTot.loss)} · found ${money(listTot.gain)} · net ${money(listTot.value)} (at purchase cost, as in the ledger)`)] : []),
        ],
      }), { lang });
    };
    const exportList = async () => {
      try { await saveTextFile(adjustmentFileName(from, to), csvText(adjustmentCsvRows(listRows, { reasonName: reasonLabel, reasonKeys: REASON_KEYS, withValue: showValue }))); } catch { /* the save dialog was closed */ }
    };
    const itemSummary = (r) => `${(r.items || []).slice(0, 3).map((it) => `${it.name} ${it.direction === "out" ? "−" : "+"}${fq(it.qty)}`).join(" · ")}${(r.items || []).length > 3 ? ` +${r.items.length - 3}` : ""}`;
    return (
      <>
        {shell(L("স্টক সমন্বয়", "Stock Adjustment"), `${liveShown.length} ${L("টি", "entries")}`, (
          <>
            <div className="si-toolbar">
              {canManage && <button type="button"className="pm-btn pm-btn--primary"onClick={openNew}>+ {L("নতুন সমন্বয়", "New Adjustment")}</button>}
              {canManage && <button type="button"className="pm-btn-secondary"onClick={openCount}> {L("ফিজিক্যাল স্টক গণনা", "Physical stock count")}{readCountDraft(shopId) ? " •" : ""}</button>}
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
            <div className="si-kpis"style={showValue && !mobile ? { gridTemplateColumns: "repeat(6, minmax(0, 1fr))" } : undefined}>
              <div className="si-kpi"><span>{L("সমন্বয়", "Adjustments")}</span><b>{liveShown.length}</b></div>
              <div className="si-kpi"><span>{L("পণ্য লাইন", "Item lines")}</span><b>{liveShown.reduce((t, r) => t + (r.items || []).length, 0)}</b></div>
              <div className="si-kpi"><span>{L("কমানো লাইন", "Reduced lines")}</span><b style={{ color: "#b91c1c" }}>{sumDir("out")}</b></div>
              <div className="si-kpi"><span>{L("বাড়ানো লাইন", "Added lines")}</span><b style={{ color: "#15803d" }}>{sumDir("in")}</b></div>
              {showValue && <div className="si-kpi" title={L("ক্রয়মূল্যে, লেজারের Stock Adjustment-এর সমান", "At purchase cost, the same as the ledger's Stock Adjustment")}><span>{L("ক্ষতির মূল্য", "Loss value")}</span><b style={{ color: "#b91c1c" }}>{money(listTot.loss)}</b></div>}
              {showValue && <div className="si-kpi"><span>{L("পাওয়া মালের মূল্য", "Found value")}</span><b style={{ color: "#15803d" }}>{money(listTot.gain)}</b></div>}
            </div>
            {byReason.length > 0 && (
              <div className="si-hint" style={{ padding: "2px 6px", display: "flex", flexWrap: "wrap", gap: "4px 14px" }}>
                {byReason.map((g) => (
                  <span key={g.reason}><b>{reasonLabel(g.reason)}</b> {g.count} · −{fq(g.qtyOut)} +{fq(g.qtyIn)}{showValue ? ` · ${money(g.value)}` : ""}</span>
                ))}
              </div>
            )}
            <div className="si-filters">
              <div className="si-search">
                <input className="pm-input"value={search} onChange={(e) => setSearch(e.target.value)} placeholder={L("নম্বর, কারণ, নোট বা পণ্য…", "Number, reason, note or item…")} />
                {search && <button type="button"onClick={() => setSearch("")}>✕</button>}
              </div>
              <label className="pm-check"><input type="checkbox"checked={showCancelled} onChange={(e) => setShowCancelled(e.target.checked)} /> {L("বাতিলগুলোও দেখাও", "Show cancelled")}</label>
            </div>
            <div className="si-main is-all">
              <div className="si-box">
                {mobile ? filtered.map((r) => (
                  <button key={r.id} type="button"className="si-mrow"onClick={() => openDetail(r)} style={r.status === "cancelled" ? { opacity: 0.6 } : undefined}>
                    <div className="si-mrow-top"><span style={{ color: ACCENT }}>{r.adjustNo}</span>{badge(r)}</div>
                    <div className="si-mrow-sub"><span>{fmtDay(r.adjustDate)} · {reasonLabel(r.reason)}</span><span>{(r.items || []).length} {L("টি পণ্য", "items")}</span></div>
                    <div className="si-mrow-sub"><span>{itemSummary(r)}</span></div>
                  </button>
                )) : filtered.length > 0 && (
                  <table className="pm-table">
                    <thead><tr>
                      <th style={{ width: 80 }}>{L("তারিখ", "Date")}</th>
                      <th style={{ width: 90 }}>{L("নম্বর", "No")}</th>
                      <th style={{ width: 170 }}>{L("কারণ", "Reason")}</th>
                      <th>{L("পণ্য", "Items")}</th>
                      <th style={{ width: 56 }} className="si-center">{L("লাইন", "Lines")}</th>
                      <th style={{ width: 64 }} className="si-num">{L("কমেছে", "Qty out")}</th>
                      <th style={{ width: 64 }} className="si-num">{L("বেড়েছে", "Qty in")}</th>
                      {showValue && <th style={{ width: 90 }} className="si-num" title={L("ক্ষতি যোগ, পাওয়া মাল বিয়োগ; ক্রয়মূল্যে", "Loss plus, found minus; at purchase cost")}>{L("মূল্য", "Value")}</th>}
                      <th style={{ width: 160 }}>{L("নোট", "Note")}</th>
                      <th style={{ width: 100 }}>{L("লিখেছেন", "By")}</th>
                      <th style={{ width: 76 }} className="si-center">{L("অবস্থা", "Status")}</th>
                    </tr></thead>
                    <tbody>
                      {listRows.map(({ adj: r, qtyOut, qtyIn, value }) => (
                        <tr key={r.id} className="pm-clickable"onClick={() => openDetail(r)} style={r.status === "cancelled" ? { color: "#6b7280" } : undefined}>
                          <td>{fmtDay(r.adjustDate)}</td>
                          <td className="si-strong"style={{ color: r.status === "cancelled" ? undefined : ACCENT }}>{r.adjustNo}</td>
                          <td>{reasonLabel(r.reason)}</td>
                          <td title={itemSummary(r)}>{itemSummary(r)}</td>
                          <td className="si-center">{(r.items || []).length}</td>
                          <td className="si-num" style={{ color: qtyOut ? "#b91c1c" : undefined }}>{qtyOut ? `−${fq(qtyOut)}` : "-"}</td>
                          <td className="si-num" style={{ color: qtyIn ? "#15803d" : undefined }}>{qtyIn ? `+${fq(qtyIn)}` : "-"}</td>
                          {showValue && <td className="si-num">{r.status === "cancelled" ? "-" : money(value)}</td>}
                          <td title={r.note || ""}>{r.note || ""}</td>
                          <td>{r.createdByName || ""}</td>
                          <td className="si-center">{badge(r)}</td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot>
                      <tr className="si-strong">
                        <td colSpan={5}>{L(`মোট · ${listTot.liveCount}টি সমন্বয়`, `Total · ${listTot.liveCount} adjustment(s)`)}</td>
                        <td className="si-num">{listTot.qtyOut ? `−${fq(listTot.qtyOut)}` : "-"}</td>
                        <td className="si-num">{listTot.qtyIn ? `+${fq(listTot.qtyIn)}` : "-"}</td>
                        {showValue && <td className="si-num">{money(listTot.value)}</td>}
                        <td colSpan={3} />
                      </tr>
                    </tfoot>
                  </table>
                )}
                {!filtered.length && (
                  <div className="si-empty">
                    {rows.length ? L("এই ফিল্টারে কিছু নেই", "Nothing matches these filters") : L("এখনো কোনো সমন্বয় নেই", "No adjustments yet")}
                  </div>
                )}
              </div>
            </div>
            <div className="si-statusbar">
              <span>{L("দেখাচ্ছে", "Showing")} <b>{filtered.length}</b> / {rows.length}</span>
              <span>{L("স্টক সমন্বয় করলে সাথে সাথে স্টকে যোগ/বিয়োগ হয়; বাতিল করলে আগের মতো হয়", "Adjustments change stock immediately; cancelling puts it back")}</span>
            </div>
          </>
        ))}
        {view === "form" && win.min && (
          <MinimizedChip title={L("স্টক সমন্বয়", "Stock Adjustment")} onRestore={win.restore} onClose={backToList} lang={lang} />
        )}
      </>
    );
  }

  // ══════ WIDE-DESKTOP WINDOWED FORM (matches Sales/Purchase Invoice's floating window) ══════
  if (view === "form" && wideDesktop) {
    const counting = lines.some((l) => l.mode === "count");
    const wdModeButtons = (l, onUpdate) => (
      <div style={{ display: "flex", gap: 4 }}>
        <button type="button"style={btn(l.mode === "count" ? "#dbe6f5" : "#fff", C.label, { height: 22, padding: "0 8px", fontSize: 11 })} onClick={() => onUpdate({ mode: "count" })}>{L("গুনে পাওয়া", "Counted")}</button>
        <button type="button"style={btn(l.mode === "change" && l.direction === "out" ? "#fee2e2" : "#fff", l.mode === "change" && l.direction === "out" ? C.red : C.label, { height: 22, padding: "0 8px", fontSize: 11 })} onClick={() => onUpdate({ mode: "change", direction: "out" })}>− {L("কমান", "Reduce")}</button>
        <button type="button"style={btn(l.mode === "change" && l.direction === "in" ? "#dcfce7" : "#fff", l.mode === "change" && l.direction === "in" ? C.green : C.label, { height: 22, padding: "0 8px", fontSize: 11 })} onClick={() => onUpdate({ mode: "change", direction: "in" })}>+ {L("বাড়ান", "Add")}</button>
      </div>
    );
    const wdQtyInput = (l, onUpdate, onEnter) => (l.mode === "count"
      ? <input style={inp({ textAlign: "right", height: 20 })} inputMode="decimal"value={l.counted} onChange={(e) => onUpdate({ counted: e.target.value })} onKeyDown={onEnter} placeholder={L("আসলে কত আছে", "Actually there")} />
      : <input style={inp({ textAlign: "right", height: 20 })} inputMode="decimal"value={l.qty} onChange={(e) => onUpdate({ qty: e.target.value })} onKeyDown={onEnter} placeholder={L("কতটা", "How many")} />);
    const enterAddCurrentWd = (e) => { if (e.key === "Enter") { e.preventDefault(); addCurrentItem(); } };
    return (
      <div style={docWinFrameStyle(win.max)}>
        <div onDoubleClick={win.toggleMax} style={docWinTitleChrome(win.max)}>
          <strong style={{ color: "#c2410c" }}>STOCK ADJUSTMENT</strong>
          <WindowButtons win={win} lang={lang} light onClose={backToList} />
        </div>
        <div style={{ flex: 1, minHeight: 0, overflow: "auto", background: C.panel, border: `1px solid ${C.border}`, padding: 10, display: "flex", flexDirection: "column", gap: 8 }}>
          <div style={{ display: "grid", gridTemplateColumns: "120px 220px 1fr", gap: 8 }}>
            <div><div style={lbl}>{L("তারিখ", "Date")} *</div><DateField style={inp()} value={date} onChange={(e) => setDate(e.target.value)} /></div>
            <div><div style={lbl}>{L("কারণ", "Reason")}</div>
              <select style={inp()} value={reason} onChange={(e) => setReason(e.target.value)}>{ADJUST_REASONS.map((r) => <option key={r.key} value={r.key}>{bn ? r.bn : r.en}</option>)}</select>
            </div>
            <div><div style={lbl}>{L("নোট", "Note")}</div><input style={inp()} value={note} onChange={(e) => setNote(e.target.value)} /></div>
          </div>

          <div style={{ position: "relative" }}>
            <div style={lbl}>{L("পণ্য যোগ করুন", "Add product")}</div>
            <input style={inp()} value={prodQ} onChange={(e) => setProdQ(e.target.value)} onKeyDown={onProdKey} autoFocus
              placeholder={L("নাম, কোড বা বারকোড লিখুন / স্ক্যান করুন…", "Type or scan name, code or barcode…")} />
            {prodMatches.length > 0 && (
              <div style={{ position: "absolute", top: "100%", left: 0, right: 0, zIndex: 50, maxHeight: 200, overflowY: "auto", background: "#fff", border: `1px solid ${C.border}` }}>
                {prodMatches.map((p) => (
                  <button key={p.id} type="button"style={{ display: "flex", justifyContent: "space-between", width: "100%", padding: "4px 8px", border: 0, borderBottom: "1px solid #eef3fb", background: "#fff", cursor: "pointer", font: "inherit", textAlign: "left" }} onClick={() => selectCurrentProduct(p)}>
                    <span><b>{p.name}</b>{p.code ? <span style={{ color: "#64748b" }}> · {p.code}</span> : null}</span>
                    <span style={{ color: ACCENT, fontWeight: 700 }}>{stockOf(p.id) == null ? "…" : fq(stockOf(p.id))} {p.unit || ""}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
          {current && (
            <div style={{ background: "#eef3fb", border: `1px solid ${C.border}`, padding: 8, display: "flex", flexDirection: "column", gap: 6 }}>
              <div style={{ display: "flex", justifyContent: "space-between" }}>
                <b>{current.name}{current.code ? ` · ${current.code}` : ""}</b>
                <span>{L("এখন স্টক", "Stock now")}: <b>{stockOf(current.productId) == null ? "…" : fq(stockOf(current.productId))}</b> {current.unit}</span>
              </div>
              {wdModeButtons(current, updCurrent)}
              <div style={{ display: "grid", gridTemplateColumns: "140px 1fr", gap: 8, alignItems: "center" }}>
                {wdQtyInput(current, updCurrent, enterAddCurrentWd)}
                <div style={{ textAlign: "right", fontWeight: 700, color: changeColor(resolved(current)) }}>{changeText(resolved(current))}</div>
              </div>
              <div style={{ display: "flex", gap: 4 }}>
                <button type="button"style={btn("#15803d", "#fff")} onClick={addCurrentItem}>{L("পণ্য যোগ করুন", "Add Item")}</button>
                <button type="button"style={btn()} onClick={() => setCurrent(null)}>{L("বাদ", "Cancel")}</button>
              </div>
            </div>
          )}

          <div style={{ flex: 1, minHeight: 0, overflow: "auto", border: `1px solid ${C.border}`, background: "#fff" }}>
            <table style={{ width: "100%", borderCollapse: "collapse" }}>
              <thead><tr>
                <th style={th}>#</th><th style={{ ...th, textAlign: "left" }}>{L("পণ্য", "Item")}</th><th style={{ ...th, textAlign: "left" }}>{L("কোড", "Code")}</th><th style={th}>{L("এখন স্টক", "Stock now")}</th><th style={{ ...th, textAlign: "left" }}>{L("ধরন", "Mode")}</th><th style={th}>{L("সংখ্যা", "Qty")}</th><th style={th}>{L("পরিবর্তন", "Change")}</th><th style={th}>{L("পরে", "After")}</th><th style={th} />
              </tr></thead>
              <tbody>
                {lines.map((l, i) => {
                  const cur = stockOf(l.productId);
                  const r = resolved(l);
                  const after = cur == null || !r ? null : cur + (r.direction === "out" ? -r.qty : r.qty);
                  return (
                    <tr key={l.productId}>
                      <td style={td}>{i + 1}</td>
                      <td style={{ ...td, textAlign: "left" }}>{l.name}</td>
                      <td style={{ ...td, textAlign: "left" }}>{l.code || ""}</td>
                      <td style={td}>{cur == null ? "…" : fq(cur)} {l.unit}</td>
                      <td style={{ ...td, textAlign: "left" }}>{wdModeButtons(l, (patch) => updLine(l.productId, patch))}</td>
                      <td style={td}>{wdQtyInput(l, (patch) => updLine(l.productId, patch))}</td>
                      <td style={{ ...td, color: changeColor(r), fontWeight: 700 }}>{changeText(r)}</td>
                      <td style={{ ...td, color: after != null && after < 0 ? C.red : undefined, fontWeight: after != null && after < 0 ? 700 : 400 }}>{after != null && r?.qty > 0 ? fq(after) : "—"}</td>
                      <td style={td}><button type="button"style={btn("#fee2e2", C.red, { height: 20, padding: "0 6px" })} onClick={() => removeLine(l.productId)}>✕</button></td>
                    </tr>
                  );
                })}
                {!lines.length && <tr><td colSpan={9} style={{ ...td, textAlign: "center", color: "#64748b" }}>{L("উপরে পণ্য খুঁজে যোগ করুন", "Search above and add products")}</td></tr>}
              </tbody>
            </table>
          </div>

          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <button type="button"style={btn()} onClick={backToList}>{L("তালিকা", "List")}</button>
            <div style={{ display: "flex", gap: 10, alignItems: "center" }}>
              {counting && !stockMap && <span style={{ color: C.label }}> {L("স্টক লোড হচ্ছে…", "Loading stock…")}</span>}
              <button type="button"title="Ctrl+S" disabled={saving || !lines.length || (counting && !stockMap)} style={btn("#15803d", "#fff")} onClick={save}>{saving ? L("সেভ হচ্ছে…", "Saving…") : ` ${L("সমন্বয় সেভ", "Save Adjustment")}${hintSave(saving)}`}</button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (view === "form" && !wideDesktop) {
    const counting = lines.some((l) => l.mode === "count");
    const modeButtons = (l, onUpdate) => (
      <div className="si-pills"style={{ flexWrap: "nowrap" }}>
        <button type="button"className={`pm-btn-secondary${l.mode === "count" ? " is-active" : ""}`} onClick={() => onUpdate({ mode: "count" })}>{L("গুনে পাওয়া", "Counted")}</button>
        <button type="button"className={`pm-btn-secondary${l.mode === "change" && l.direction === "out" ? " is-active" : ""}`} onClick={() => onUpdate({ mode: "change", direction: "out" })}>− {L("কমান", "Reduce")}</button>
        <button type="button"className={`pm-btn-secondary${l.mode === "change" && l.direction === "in" ? " is-active" : ""}`} onClick={() => onUpdate({ mode: "change", direction: "in" })}>+ {L("বাড়ান", "Add")}</button>
      </div>
    );
    const qtyInput = (l, onUpdate, onEnter) => (l.mode === "count"
      ? <input type="number"min="0"step="any"inputMode="decimal"className="pm-input"value={l.counted} onChange={(e) => onUpdate({ counted: e.target.value })} onKeyDown={onEnter} placeholder={L("আসলে কত আছে", "Actually there")} style={{ textAlign: "right" }} />
      : <input type="number"min="0"step="any"inputMode="decimal"className="pm-input"value={l.qty} onChange={(e) => onUpdate({ qty: e.target.value })} onKeyDown={onEnter} placeholder={L("কতটা", "How many")} style={{ textAlign: "right" }} />);
    const enterAddCurrent = (e) => { if (e.key === "Enter") { e.preventDefault(); addCurrentItem(); } };

    return shell(L("নতুন স্টক সমন্বয়", "New Stock Adjustment"), L("স্টক সমন্বয়", "Stock Adjustment"), (
      <>
        <div className="si-body">
          <fieldset className="pm-panel"style={{ margin: 0 }}>
            <legend className="pm-panel-legend">{L("তথ্য", "Details")}</legend>
            <div className={mobile ? "si-panel-body" : "si-grid2"} style={mobile ? undefined : { gridTemplateColumns: "140px 220px minmax(0,1fr)", paddingTop: 3 }}>
              <div className="si-field"><span className="pm-label">{L("তারিখ", "Date")} *</span><DateField className="pm-input"value={date} onChange={(e) => setDate(e.target.value)} /></div>
              <div className="si-field"><span className="pm-label">{L("কারণ", "Reason")}</span>
                <select className="pm-input"value={reason} onChange={(e) => setReason(e.target.value)}>{ADJUST_REASONS.map((r) => <option key={r.key} value={r.key}>{bn ? r.bn : r.en}</option>)}</select>
              </div>
              <div className="si-field"><span className="pm-label">{L("নোট", "Note")}</span><input className="pm-input"value={note} onChange={(e) => setNote(e.target.value)} /></div>
            </div>
          </fieldset>

          <fieldset className="pm-panel"style={{ margin: 0 }}>
            <legend className="pm-panel-legend">{L("পণ্য যোগ করুন", "Add product")}</legend>
            <div className="si-panel-body">
              <div className="si-search"style={{ position: "relative" }}>
                <input className="pm-input"value={prodQ} onChange={(e) => setProdQ(e.target.value)} onKeyDown={onProdKey} autoFocus={!mobile}
                  placeholder={L("নাম, কোড বা বারকোড লিখুন / স্ক্যান করুন…", "Type or scan name, code or barcode…")} />
              </div>
              {prodMatches.length > 0 && (
                <div className="si-box"style={{ maxHeight: mobile ? 260 : 170 }}>
                  {prodMatches.map((p) => (
                    <button key={p.id} type="button"className="si-mrow"style={{ display: "flex", justifyContent: "space-between", gap: 8, width: "100%", padding: mobile ? undefined : "3px 6px", border: 0, borderBottom: "1px solid #e2e8f0", background: "#fff", cursor: "pointer", font: "inherit", textAlign: "left" }} onClick={() => selectCurrentProduct(p)}>
                      <span><b>{p.name}</b>{p.code ? <span className="si-muted"> · {p.code}</span> : null}{p.brand ? <span className="si-muted"> · {p.brand}</span> : null}</span>
                      <span style={{ color: ACCENT, fontWeight: 700, whiteSpace: "nowrap" }}>{stockOf(p.id) == null ? "…" : fq(stockOf(p.id))} {p.unit || ""}</span>
                    </button>
                  ))}
                </div>
              )}
              {prodQ.trim() && !prodMatches.length && <div className="si-muted">{L("কোনো পণ্য পাওয়া যায়নি", "No product found")}</div>}
              {current && (
                <div className="si-entry">
                  <div className="si-mrow-top">
                    <span className="si-strong">{current.name}{current.code ? <span className="si-muted"> · {current.code}</span> : null}</span>
                    <span className="si-muted">{L("এখন স্টক", "Stock now")}: <b>{stockOf(current.productId) == null ? "…" : fq(stockOf(current.productId))}</b> {current.unit}</span>
                  </div>
                  {modeButtons(current, updCurrent)}
                  <div className="si-grid2"style={{ alignItems: "center" }}>
                    {qtyInput(current, updCurrent, enterAddCurrent)}
                    <div style={{ textAlign: "right", fontWeight: 700, color: changeColor(resolved(current)) }}>{changeText(resolved(current))}</div>
                  </div>
                  <div style={{ display: "flex", gap: 4 }}>
                    <button type="button"className="pm-btn pm-btn--primary"style={{ flex: 1, minHeight: mobile ? 38 : 24 }} onClick={addCurrentItem}> {L("পণ্য যোগ করুন", "Add Item")}</button>
                    <button type="button"className="pm-btn-secondary"style={{ minHeight: mobile ? 38 : 24 }} onClick={() => setCurrent(null)}>{L("বাদ", "Cancel")}</button>
                  </div>
                </div>
              )}
            </div>
          </fieldset>

          <div className="si-box"style={{ flex: mobile ? undefined : 1, minHeight: 120 }}>
            {!lines.length && <div className="si-empty">{L("উপরে পণ্য খুঁজে যোগ করুন", "Search above and add products")}</div>}
            {lines.length > 0 && (mobile ? lines.map((l) => {
              const cur = stockOf(l.productId);
              const r = resolved(l);
              const after = cur == null || !r ? null : cur + (r.direction === "out" ? -r.qty : r.qty);
              return (
                <div key={l.productId} className="si-mrow"style={{ cursor: "default" }}>
                  <div className="si-mrow-top">
                    <span>{l.name}</span>
                    <button type="button"className="pm-btn-secondary pm-btn--danger"onClick={() => removeLine(l.productId)}>✕</button>
                  </div>
                  <div className="si-mrow-sub"><span>{l.code || ""}</span><span>{L("এখন", "Now")} <b>{cur == null ? "…" : fq(cur)}</b> {l.unit}</span></div>
                  <div style={{ marginTop: 4 }}>{modeButtons(l, (patch) => updLine(l.productId, patch))}</div>
                  <div className="si-grid2"style={{ marginTop: 4, alignItems: "center" }}>
                    {qtyInput(l, (patch) => updLine(l.productId, patch))}
                    <div style={{ textAlign: "right", fontWeight: 700, color: changeColor(r) }}>
                      {changeText(r)}
                      {after != null && r?.qty > 0 && <div className="si-muted"style={{ fontWeight: 400 }}>{L("পরে", "After")}: {fq(after)}</div>}
                    </div>
                  </div>
                </div>
              );
            }) : (
              <table className="pm-table">
                <thead><tr>
                  <th style={{ width: 28 }} className="si-center">#</th>
                  <th>{L("পণ্য", "Item")}</th>
                  <th style={{ width: 110 }}>{L("কোড", "Code")}</th>
                  <th style={{ width: 90 }} className="si-num">{L("এখন স্টক", "Stock now")}</th>
                  <th style={{ width: 210 }}>{L("ধরন", "Mode")}</th>
                  <th style={{ width: 100 }} className="si-num">{L("সংখ্যা", "Qty")}</th>
                  <th style={{ width: 90 }} className="si-num">{L("পরিবর্তন", "Change")}</th>
                  <th style={{ width: 80 }} className="si-num">{L("পরে", "After")}</th>
                  <th style={{ width: 30 }} />
                </tr></thead>
                <tbody>
                  {lines.map((l, i) => {
                    const cur = stockOf(l.productId);
                    const r = resolved(l);
                    const after = cur == null || !r ? null : cur + (r.direction === "out" ? -r.qty : r.qty);
                    return (
                      <tr key={l.productId} className={r?.qty > 0 ? "is-editing" : undefined}>
                        <td className="si-center">{i + 1}</td>
                        <td className="si-strong"title={l.name}>{l.name}</td>
                        <td>{l.code || ""}</td>
                        <td className="si-num">{cur == null ? "…" : fq(cur)} {l.unit}</td>
                        <td style={{ padding: "1px 2px" }}>{modeButtons(l, (patch) => updLine(l.productId, patch))}</td>
                        <td style={{ padding: "1px 2px" }}>{qtyInput(l, (patch) => updLine(l.productId, patch))}</td>
                        <td className="si-num si-strong"style={{ color: changeColor(r) }}>{changeText(r)}</td>
                        <td className="si-num"style={after != null && after < 0 ? { color: "#b91c1c", fontWeight: 700 } : undefined}>{after != null && r?.qty > 0 ? fq(after) : "—"}</td>
                        <td className="si-center"><button type="button"className="pm-btn-secondary pm-btn--danger"style={{ minHeight: 17, padding: "0 5px" }} onClick={() => removeLine(l.productId)}>✕</button></td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            ))}
          </div>
        </div>
        <div className={`si-actions${mobile ? " si-sticky-actions" : ""}`}>
          <button type="button"className="pm-btn-secondary"disabled={saving} onClick={backToList}>← {L("তালিকা", "List")}</button>
          {counting && !stockMap && <span className="si-hint"> {L("স্টক লোড হচ্ছে…", "Loading stock…")}</span>}
          <span className="si-toolbar-gap" />
          <button type="button"title="Ctrl+S" className="pm-btn pm-btn--primary"disabled={saving || !lines.length || (counting && !stockMap)} onClick={save}>
            {saving ? L("সেভ হচ্ছে…", "Saving…") : ` ${L("সমন্বয় সেভ", "Save Adjustment")}${hintSave(saving)}`}
          </button>
        </div>
      </>
    ));
  }

  if (view === "count") {
    const groupOpts = countBy ? groupValues(products, countBy) : [];
    const sheetAll = countSheetRows(products, { by: countBy, value: countVal, q: countQ, onlyInStock, stockOf });
    const diffOf = (p) => {
      const c = counted[p.id];
      const sys = stockOf(p.id);
      if (String(c ?? "").trim() === "" || sys == null) return null;
      return parseFloat((n2(c) - sys).toFixed(4));
    };
    const sheet = onlyDiff ? sheetAll.filter((p) => { const d = diffOf(p); return d != null && Math.abs(d) > 1e-9; }) : sheetAll;
    const shown = sheet.slice(0, countLimit);
    const sum = countSummary(products, counted, stockOf);
    const setC = (id, v) => setCounted((c) => ({ ...c, [id]: v }));
    const diffCell = (p) => {
      const d = diffOf(p);
      if (d == null) return <span className="si-muted">—</span>;
      if (Math.abs(d) < 1e-9) return <span style={{ color: "#15803d", fontWeight: 700 }}>✓ {L("মিলেছে", "OK")}</span>;
      return <span style={{ color: d < 0 ? "#b91c1c" : "#15803d", fontWeight: 800 }}>{d > 0 ? "+" : "−"}{fq(Math.abs(d))}</span>;
    };
    const onCountKey = (e, idx) => {
      if (e.key !== "Enter" && e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
      e.preventDefault();
      const next = rootRef.current?.querySelector(`[data-count-idx="${idx + (e.key === "ArrowUp" ? -1 : 1)}"]`);
      if (next) { next.focus(); next.select?.(); }
    };
    const countInput = (p, idx) => (
      <input type="number"min="0"step="any"inputMode="decimal"className="pm-input"data-count-idx={idx}
        value={counted[p.id] ?? ""} onChange={(e) => setC(p.id, e.target.value)} onKeyDown={(e) => onCountKey(e, idx)}
        placeholder={L("গোনা", "Count")} style={{ textAlign: "right" }} />
    );

    return shell(L("ফিজিক্যাল স্টক গণনা", "Physical Stock Count"), L("স্টক সমন্বয়", "Stock Adjustment"), (
      <>
        <div className="si-toolbar">
          <DateField className="pm-input"style={{ width: 130 }} value={countDate} onChange={(e) => setCountDate(e.target.value)} />
          <select className="pm-input"style={{ width: mobile ? "calc(50% - 2px)" : 130 }} value={countBy} onChange={(e) => { setCountBy(e.target.value); setCountVal(""); }}>
            <option value="">{L("সব পণ্য", "All products")}</option>
            <option value="company">{L("কোম্পানি / ব্র্যান্ড ধরে", "By company / brand")}</option>
            <option value="category">{L("ক্যাটাগরি ধরে", "By category")}</option>
            <option value="rack">{L("র্যাক ধরে", "By rack")}</option>
          </select>
          {countBy && (
            <select className="pm-input"style={{ width: mobile ? "calc(50% - 2px)" : 170 }} value={countVal} onChange={(e) => setCountVal(e.target.value)}>
              <option value="">{L("— বেছে নিন —", "— Pick —")}</option>
              {groupOpts.map((g) => <option key={g} value={g}>{g}</option>)}
            </select>
          )}
          <div className="si-search"style={{ minWidth: 160, flex: 1 }}>
            <input className="pm-input"value={countQ} onChange={(e) => setCountQ(e.target.value)} placeholder={L("নাম, কোড বা বারকোড…", "Name, code or barcode…")} />
            {countQ && <button type="button"onClick={() => setCountQ("")}>✕</button>}
          </div>
          <label className="pm-check"><input type="checkbox"checked={onlyInStock} onChange={(e) => setOnlyInStock(e.target.checked)} /> {L("শুধু যেগুলোর স্টক আছে", "Only items in stock")}</label>
          <label className="pm-check"><input type="checkbox"checked={onlyDiff} onChange={(e) => setOnlyDiff(e.target.checked)} /> {L("শুধু পার্থক্য", "Only differences")}</label>
        </div>
        <div className="si-kpis">
          <div className="si-kpi"><span>{L("তালিকায়", "On sheet")}</span><b>{sheet.length}</b></div>
          <div className="si-kpi"><span>{L("গোনা হয়েছে", "Counted")}</span><b>{sum.entered}</b></div>
          <div className="si-kpi"><span>{L("কম পাওয়া", "Short")}</span><b style={{ color: "#b91c1c" }}>{sum.short}{sum.shortValue > 0 ? ` · ${fq(sum.shortValue)}` : ""}</b></div>
          <div className="si-kpi"><span>{L("বেশি পাওয়া", "Extra")}</span><b style={{ color: "#15803d" }}>{sum.extra}{sum.extraValue > 0 ? ` · ${fq(sum.extraValue)}` : ""}</b></div>
        </div>
        <div className="si-main is-all">
          <div className="si-box">
            {!stockMap && <div className="si-empty"> {L("স্টক লোড হচ্ছে…", "Loading stock…")}</div>}
            {stockMap && !sheet.length && <div className="si-empty">{L("এই ফিল্টারে কোনো পণ্য নেই", "No products for this filter")}</div>}
            {stockMap && sheet.length > 0 && (mobile ? shown.map((p, idx) => (
              <div key={p.id} className="si-mrow"style={{ cursor: "default" }}>
                <div className="si-mrow-top"><span>{p.name}</span>{diffCell(p)}</div>
                <div className="si-mrow-sub"><span>{[p.code, p.rackLocation].filter(Boolean).join(" · ")}</span><span>{L("সিস্টেম", "System")} <b>{stockOf(p.id) == null ? "…" : fq(stockOf(p.id))}</b> {p.unit || ""}</span></div>
                <div style={{ marginTop: 4 }}>{countInput(p, idx)}</div>
              </div>
            )) : (
              <table className="pm-table">
                <thead><tr>
                  <th style={{ width: 36 }} className="si-center">#</th>
                  <th>{L("পণ্য", "Item")}</th>
                  <th style={{ width: 120 }}>{L("কোড", "Code")}</th>
                  <th style={{ width: 90 }}>{L("র্যাক", "Rack")}</th>
                  <th style={{ width: 100 }} className="si-num">{L("সিস্টেম স্টক", "System")}</th>
                  <th style={{ width: 120 }} className="si-num">{L("গুনে পাওয়া", "Counted")}</th>
                  <th style={{ width: 100 }} className="si-num">{L("পার্থক্য", "Difference")}</th>
                  <th style={{ width: 60 }}>{L("একক", "Unit")}</th>
                </tr></thead>
                <tbody>
                  {shown.map((p, idx) => (
                    <tr key={p.id} className={diffOf(p) ? "is-editing" : undefined}>
                      <td className="si-center">{idx + 1}</td>
                      <td className="si-strong"title={p.name}>{p.name}</td>
                      <td>{p.code || ""}</td>
                      <td>{p.rackLocation || ""}</td>
                      <td className="si-num">{stockOf(p.id) == null ? "…" : fq(stockOf(p.id))}</td>
                      <td style={{ padding: "1px 2px" }}>{countInput(p, idx)}</td>
                      <td className="si-num">{diffCell(p)}</td>
                      <td>{p.unit || ""}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ))}
            {sheet.length > shown.length && (
              <div style={{ padding: 8, textAlign: "center" }}>
                <button type="button"className="pm-btn-secondary"onClick={() => setCountLimit((x) => x + 300)}>
                  {L(`আরও দেখাও (${sheet.length - shown.length}টি বাকি)`, `Show more (${sheet.length - shown.length} left)`)}
                </button>
              </div>
            )}
          </div>
        </div>
        <div className={`si-actions${mobile ? " si-sticky-actions" : ""}`}>
          <button type="button"className="pm-btn-secondary"disabled={saving} onClick={backToList}>← {L("তালিকা", "List")}</button>
          {canPrint && <button type="button"className="pm-btn-secondary"disabled={!stockMap} onClick={() => printCountSheet(sheet, false)}> {L("খালি গণনা শীট", "Blank count sheet")}</button>}
          {canPrint && <button type="button"className="pm-btn-secondary"disabled={!stockMap || !sum.entered} onClick={() => printCountSheet(sheet, true)}> {L("ফলাফল প্রিন্ট", "Print result")}</button>}
          {sum.entered > 0 && (
            <button type="button"className="pm-btn-secondary pm-btn--danger"disabled={saving} onClick={() => {
              if (window.confirm(L("সব গোনা সংখ্যা মুছে নতুন করে শুরু করবেন?", "Clear all counted numbers and start over?"))) setCounted({});
            }}> {L("মুছে নতুন", "Clear")}</button>
          )}
          <span className="si-hint"> {L("গোনা সংখ্যা এই ডিভাইসে নিজে থেকে সেভ থাকে — পরে এসে বাকিটা গুনতে পারবেন", "Counts are kept on this device — you can come back and finish later")}</span>
          <span className="si-toolbar-gap" />
          <button type="button"title="Ctrl+S" className="pm-btn pm-btn--primary"disabled={saving || !stockMap || !sum.entered} onClick={saveCount}>
            {saving ? L("সেভ হচ্ছে…", "Saving…") : ` ${L(`গণনা শেষ — ${sum.diffs.length}টি পার্থক্য সমন্বয় করুন`, `Finish — adjust ${sum.diffs.length} difference(s)`)}${hintSave(saving)}`}
          </button>
        </div>
      </>
    ));
  }

  if (view === "detail" && sel) {
    const r = rows.find((x) => x.id === sel.id) || sel;
    const afterOf = (it) => (it.stockBefore == null ? null : n2(it.stockBefore) + (it.direction === "out" ? -n2(it.qty) : n2(it.qty)));
    return shell(<>{r.adjustNo} {badge(r)}</>, L("স্টক সমন্বয়", "Stock Adjustment"), (
      <>
        <div className="si-body">
          <fieldset className="pm-panel"style={{ margin: 0 }}>
            <legend className="pm-panel-legend">{L("তথ্য", "Details")}</legend>
            <div className={mobile ? "si-panel-body" : "si-cols"} style={{ paddingTop: 3 }}>
              <div className="si-panel-body"style={{ paddingTop: 0 }}>
                {vRow(L("নম্বর", "No"), r.adjustNo, { strong: true, color: ACCENT })}
                {vRow(L("তারিখ", "Date"), fmtDay(r.adjustDate))}
                {vRow(L("কারণ", "Reason"), reasonLabel(r.reason))}
              </div>
              <div className="si-panel-body"style={{ paddingTop: 0 }}>
                {vRow(L("নোট", "Note"), r.note || "—")}
                {vRow(L("লিখেছেন", "By"), r.createdByName || "—")}
                {r.status === "cancelled" && vRow(L("বাতিল", "Cancelled"), fmtDay(r.cancelledAt), { color: "#b91c1c" })}
              </div>
            </div>
          </fieldset>
          <div className="si-box">
            {mobile ? (r.items || []).map((it, i) => (
              <div key={i} className="si-mrow"style={{ cursor: "default" }}>
                <div className="si-mrow-top"><span>{i + 1}. {it.name}</span><span style={{ color: it.direction === "out" ? "#b91c1c" : "#15803d" }}>{it.direction === "out" ? "−" : "+"}{fq(it.qty)} {it.unit}</span></div>
                <div className="si-mrow-sub"><span>{it.code || ""}</span><span>{L("আগে", "Before")} <b>{it.stockBefore == null ? "—" : fq(it.stockBefore)}</b>{afterOf(it) != null ? <> → <b>{fq(afterOf(it))}</b></> : null}</span></div>
              </div>
            )) : (
              <table className="pm-table">
                <thead><tr>
                  <th style={{ width: 28 }} className="si-center">#</th>
                  <th>{L("পণ্য", "Item")}</th>
                  <th style={{ width: 120 }}>{L("কোড", "Code")}</th>
                  <th style={{ width: 90 }} className="si-num">{L("আগে", "Before")}</th>
                  <th style={{ width: 90 }} className="si-num">{L("গুনে পাওয়া", "Counted")}</th>
                  <th style={{ width: 90 }} className="si-num">{L("পরিবর্তন", "Change")}</th>
                  <th style={{ width: 90 }} className="si-num">{L("পরে", "After")}</th>
                  <th style={{ width: 60 }}>{L("একক", "Unit")}</th>
                </tr></thead>
                <tbody>
                  {(r.items || []).map((it, i) => (
                    <tr key={i}>
                      <td className="si-center">{i + 1}</td>
                      <td className="si-strong"title={it.name}>{it.name}</td>
                      <td>{it.code || ""}</td>
                      <td className="si-num">{it.stockBefore == null ? "—" : fq(it.stockBefore)}</td>
                      <td className="si-num">{it.countedQty == null ? "—" : fq(it.countedQty)}</td>
                      <td className="si-num si-strong"style={{ color: it.direction === "out" ? "#b91c1c" : "#15803d" }}>{it.direction === "out" ? "−" : "+"}{fq(it.qty)}</td>
                      <td className="si-num">{afterOf(it) == null ? "—" : fq(afterOf(it))}</td>
                      <td>{it.unit || ""}</td>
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
          <span className="si-toolbar-gap" />
          {canCancel(r) && <button type="button"className="pm-btn-secondary pm-btn--danger"onClick={() => cancelAdj(r)}> {L("বাতিল করুন", "Cancel")}</button>}
          {canDelete && r.status === "cancelled" && <button type="button"className="pm-btn-secondary pm-btn--danger"onClick={() => deleteAdj(r)}> {L("মুছুন", "Delete")}</button>}
        </div>
      </>
    ));
  }

  return null;
}
