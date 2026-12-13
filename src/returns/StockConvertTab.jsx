import { entryDay } from "../utils/workingDate.js";
import React, { useEffect, useMemo, useRef, useState } from "react";
import { PM_CSS } from "../product-master/pmStyles";
import { SI_CSS, usePmFitHeight, usePmMobile } from "../sales-invoice/siSkin";
import ProductPicker from "../components/ProductPicker.jsx";
import ConvertEntryRow from "./ConvertEntryRow.jsx";
import { offlineCreate, offlinePatch, offlineRemove } from "../offline/offlineRepository";
import { subscribeShopCollection } from "../offline/realtimeSync";
import { computeStockMap, loadInvoiceRows } from "../inventory/stockFromInvoices";
import { invoiceRowsCacheGen, subscribeInvoiceRowsCache } from "../inventory/stockRowsCache.js";
import { printWithSettings } from "../print/printSettings.js";
import { generateStatementHTML } from "../print/printDesign.js";
import { logAudit } from "../utils/auditLog.js";
import { MinimizedChip, useEscapeKey, useWindowState, WindowButtons } from "../components/WindowChrome.jsx";
import { C, btn, inp, lbl, td, th as thStyle } from "../sales-invoice/SalesInvoiceDesktopForm.jsx";
import { docActionBar, docNoBox, docNoHead, docNoValue, docTitleBar, docTitleText, docWinFrameStyle, docWinTitleChrome } from "../sales-invoice/docDesktopLayout.js";
import { autoSourceQty, buildConvertItems, conversionPer, lastRecipe, previewConvertNo, CONVERT_KINDS } from "./stockConvert.js";
import { bomRecipeLines } from "../inventory/manufacturingBom.js";
import { billLocationFields, billLocationsOf, hasGodowns } from "../inventory/billLocation.js";
import { MAIN_LOCATION_ID, locationPath } from "../inventory/stockLocations.js";
import { useBillLocationStock } from "../inventory/useBillLocationStock.js";
import BarcodePrintModal from "../product-master/modals/BarcodePrintModal.jsx";
import DateField from "../components/DateField.jsx";
import { useFormSaveShortcut } from "../utils/useDesktopFormShortcuts.js";
import { hintSave } from "../utils/desktopFormShortcuts.js";
import { convertByProduct, convertCsvRows, convertFileName, convertRow, convertTotals } from "./convertList.js";
import { saveTextFile } from "../utils/saveTextFile.js";
import { csvText } from "../reports/vatExport.js";

const n2 = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const fq = (v) => String(parseFloat(n2(v).toFixed(4)));
const fm = (v) => n2(v).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const localDay = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
// Average cost, the one the stock valuation uses, so a loosening moves no value between products.
const costOf = (p) => n2(p?.averageCost);

const TEXT = {
  loosen: {
    title: ["পণ্য খোলা (Loosening)", "Product Loosening"],
    newBtn: ["নতুন খোলা", "New Loosening"],
    single: ["যে পণ্য খুলবেন (stock থেকে বের হবে)", "Product to open (goes out of stock)"],
    multi: ["খুলে যা পাবেন (stock-এ ঢুকবে)", "What you get (comes into stock)"],
    per: ["প্রতি ১টিতে কত", "Per 1 opened"],
    hint: ["যেমন: ১ Box খুললে ১০ Pcs পাবেন — Box কমবে, Pcs বাড়বে", "e.g. open 1 Box to get 10 Pcs — Box goes down, Pcs goes up"],
    empty: ["এখনো কোনো পণ্য খোলা হয়নি", "No loosening yet"],
    print: "PRODUCT LOOSENING",
  },
  bundle: {
    title: ["পণ্য জোড়া / কিট (Bundling)", "Product Bundling"],
    newBtn: ["নতুন কিট বানান", "New Bundle"],
    single: ["যে কিট / সেট বানাবেন (stock-এ ঢুকবে)", "Kit / set to make (comes into stock)"],
    multi: ["কিটে যা যা লাগবে (stock থেকে বের হবে)", "Parts needed (go out of stock)"],
    per: ["প্রতি ১টি কিটে কত", "Per 1 kit"],
    hint: ["যেমন: ১টি Service Kit = ১ Filter + ৪ Litre Oil — পার্টস কমবে, কিট বাড়বে", "e.g. 1 Service Kit = 1 Filter + 4 L Oil — parts go down, kit goes up"],
    empty: ["এখনো কোনো কিট বানানো হয়নি", "No bundles yet"],
    print: "PRODUCT BUNDLING",
  },
};

export default function StockConvertTab({ kind = "loosen", lang = "en", shopId, user, profile, isOwner, canManage, canDelete = false, canPrint = false, canSeeCost = false, products = [], toast, shopName = "", shop = null, makeNo, leaveGuard = null, onOpenProductMaster, productFromMaster = null, wideDesktop = false }) {
  const bn = lang === "bn";
  const L = (b, e) => (bn ? b : e);
  const T = (key) => TEXT[kind][key][bn ? 0 : 1];
  const ACCENT = kind === "loosen" ? "#b45309" : "#7c3aed";
  const meta = CONVERT_KINDS[kind];

  const [allRows, setAllRows] = useState([]);
  const [view, setView] = useState("list");
  const [sel, setSel] = useState(null);
  const [search, setSearch] = useState("");
  const [showCancelled, setShowCancelled] = useState(false);
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [saving, setSaving] = useState(false);
  const [stockMap, setStockMap] = useState(null);
  const [stockRev, setStockRev] = useState(invoiceRowsCacheGen);
  useEffect(() => subscribeInvoiceRowsCache(setStockRev), []);
  const [date, setDate] = useState(entryDay());
  const [note, setNote] = useState("");
  const [single, setSingle] = useState(null);
  const [singleQty, setSingleQty] = useState("1");
  const [lines, setLines] = useState([]);
  const [employees, setEmployees] = useState([]);
  const [employeeId, setEmployeeId] = useState("");
  const [locationId, setLocationId] = useState("");
  const [autoQty, setAutoQty] = useState(false);
  const [barcodeFor, setBarcodeFor] = useState(null);
  const [selLineId, setSelLineId] = useState("");
  // Products being looked at in the two entry rows: their stock is loaded too so the strip under the boxes can show it.
  const [probeSrc, setProbeSrc] = useState("");
  const [probeDst, setProbeDst] = useState("");
  // Wide screens get the floating document window (as Sales / Purchase / Stock Adjustment); minimizing it shows the list behind.
  const win = useWindowState({ maximized: true });
  const mobile = usePmMobile();
  const rootRef = useRef(null);
  const fitH = usePmFitHeight(rootRef, mobile, view);

  useEffect(() => {
    if (!shopId) return undefined;
    const unsub = subscribeShopCollection({ collectionName: "stockAdjustments", shopId, onRows: (list) => setAllRows(list || []) });
    return () => { try { unsub?.(); } catch { /* ignore */ } };
  }, [shopId]);
  useEffect(() => {
    if (!shopId) return undefined;
    const unsub = subscribeShopCollection({ collectionName: "employees", shopId, onRows: (list) => setEmployees(list || []) });
    return () => { try { unsub?.(); } catch { /* ignore */ } };
  }, [shopId]);
  const staff = useMemo(() => (employees || []).filter((e) => e && !e.isDeleted && e.name && e.status !== "inactive").sort((a, b) => String(a.name).localeCompare(String(b.name))), [employees]);
  const rows = useMemo(() => allRows.filter((r) => r.kind === kind), [allRows, kind]);

  // Godowns: only a shop with a godown besides the main one sees the picker, and then the stock shown is that godown's.
  const locations = useMemo(() => billLocationsOf(shop), [shop]);
  const godowns = hasGodowns(locations);
  const locStock = useBillLocationStock({ shopId, products, locations, refreshKey: stockRev, enabled: isOwner });
  const locId = godowns && locations.some((l) => l.id === locationId) ? locationId : MAIN_LOCATION_ID;

  // Only the opened/kit product and its part lines. Full-catalog stock maps freeze large shops.
  const stockProductIdsKey = useMemo(() => {
    const ids = new Set();
    if (single?.productId) ids.add(single.productId);
    (lines || []).forEach((l) => { if (l?.productId) ids.add(l.productId); });
    if (probeSrc) ids.add(probeSrc);
    if (probeDst) ids.add(probeDst);
    return [...ids].sort().join(",");
  }, [single?.productId, lines, probeSrc, probeDst]);
  useEffect(() => {
    let cancelled = false;
    const onlyProductIds = new Set(stockProductIdsKey ? stockProductIdsKey.split(",") : []);
    if (!onlyProductIds.size) {
      setStockMap(null);
      return undefined;
    }
    setStockMap(null);
    loadInvoiceRows()
      .then((r) => {
        if (!cancelled) {
          setStockMap(computeStockMap(products, r.purchaseInvoices, r.salesInvoices, shopId, r.deliveryNotes, {
            ...r.extras,
            onlyProductIds,
          }));
        }
      })
      .catch((err) => console.warn("[S4 Convert] stock load failed", err));
    return () => { cancelled = true; };
  }, [products, shopId, stockRev, stockProductIdsKey]);
  const useLocStock = godowns && locStock.ready;
  // The godown's own quantity once picked; the whole shop's otherwise.
  const stockOf = (id) => (useLocStock ? locStock.qtyAt(locId, id) : stockMap?.has(id) ? stockMap.get(id) : null);
  const stockForSave = useLocStock ? { has: () => true, get: (id) => locStock.qtyAt(locId, id) } : stockMap;
  const productOf = (id) => products.find((p) => p.id === id);
  const barcodeOf = (p) => p?.barcode || p?.ean || p?.code || "";
  const mrpOf = (p) => p?.mrp || p?.vatInclusive || "";

  // Products still free to add (the lookup boxes list only these); memoized so typing does not rebuild the name groups.
  const usedIdsKey = [single?.productId, ...lines.map((l) => l.productId)].filter(Boolean).join(",");
  const entryPool = useMemo(() => { const used = new Set(usedIdsKey ? usedIdsKey.split(",") : []); return products.filter((p) => !used.has(p.id)); }, [products, usedIdsKey]);

  const dirty = view === "form" && (single || lines.length);
  const leaveOk = () => !dirty || window.confirm(L("এটা সেভ হয়নি। তবুও চলে যাবেন?", "This is not saved. Leave anyway?"));
  const backToList = () => { if (leaveOk()) { setSel(null); setView("list"); } };
  useEffect(() => {
    if (!leaveGuard || view === "list") return undefined;
    const guard = { leave: () => leaveOk(), back: () => { backToList(); return true; } };
    leaveGuard.current = guard;
    return () => { if (leaveGuard.current === guard) leaveGuard.current = null; };
  });
  useEscapeKey(backToList, { enabled: view !== "list", level: view === "form" ? 2 : 1 });

  const lineOf = (p, per = "") => ({ productId: p.id, name: p.name || "", code: p.code || "", unit: p.unit || "Pcs", per: String(per ?? ""), get: "" });
  // Loosening: "1 Box = 24 Pcs" from the products' Selling Rates fills an empty per; a typed per is never replaced.
  const perFromUnits = (singleProduct, part) => (kind === "loosen" ? conversionPer(singleProduct, part) : null);
  const pickSingle = (p) => {
    setSingle(lineOf(p));
    const fromBom = kind === "bundle" ? bomRecipeLines(p) : [];
    const recipe = fromBom.length ? fromBom : lastRecipe(rows, kind, p.id);
    if (recipe.length && !lines.length) {
      setLines(recipe.map((r) => { const prod = productOf(r.productId); return prod ? lineOf(prod, r.per) : null; }).filter(Boolean));
    } else if (lines.length) {
      setLines((ls) => ls.map((l) => (String(l.per).trim() === "" ? { ...l, per: String(perFromUnits(p, productOf(l.productId)) ?? "") } : l)));
    }
  };
  // per / get typed in the entry row win over the unit-based guess (get is the wanted quantity in auto mode).
  const addLine = (p, per, get) => setLines((ls) => [...ls, { ...lineOf(p, per || (single ? perFromUnits(productOf(single.productId), p) : "")), ...(get ? { get } : null) }]);
  const updLine = (id, per) => setLines((ls) => ls.map((l) => (l.productId === id ? { ...l, per } : l)));
  const updGet = (id, get) => setLines((ls) => ls.map((l) => (l.productId === id ? { ...l, get } : l)));
  const removeLine = (id) => setLines((ls) => ls.filter((l) => l.productId !== id));

  // Working the opened quantity out from what is wanted is for loosening only (a kit's quantity is the thing you want).
  const auto = kind === "loosen" && autoQty;
  const autoRes = auto ? autoSourceQty(lines.map((l) => ({ per: l.per, get: l.get, name: l.name }))) : null;
  const effectiveQty = auto ? (autoRes.singleQty || 0) : n2(singleQty);
  const toggleAuto = (on) => {
    setAutoQty(on);
    // Switching on keeps what is already entered: each line's wanted quantity starts as per x opened quantity.
    if (on) setLines((ls) => ls.map((l) => (String(l.get ?? "").trim() === "" && n2(l.per) > 0 ? { ...l, get: fq(n2(l.per) * n2(singleQty)) } : l)));
  };

  const openNew = () => {
    setDate(entryDay()); setNote(""); setSingle(null); setSingleQty("1"); setLines([]); setEmployeeId(""); setLocationId(""); setAutoQty(false); setView("form");
  };

  // New loose item: Product Master opens over this screen and the saved product comes back into the list (as Sales / Purchase do).
  const newItem = () => {
    if (!onOpenProductMaster) return toast?.(L("Product Master খোলার permission নেই", "No permission to open Product Master"), "err");
    onOpenProductMaster(kind === "loosen" && single?.name ? `${single.name} LOOSE` : "");
  };
  const handledPm = useRef(productFromMaster?.at || 0);
  useEffect(() => {
    const pm = productFromMaster;
    if (!pm?.product || pm.at === handledPm.current || view !== "form") return;
    handledPm.current = pm.at;
    if (kind === "loosen") addLine(pm.product); else pickSingle(pm.product);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [productFromMaster]);

  const save = async () => {
    if (saving) return;
    if (!date) return toast?.(L("তারিখ দিন", "Pick a date"), "err");
    if (auto && autoRes.error) return toast?.(L(`"${autoRes.line?.name || ""}": প্রতি ১টিতে কত লিখুন`, `"${autoRes.line?.name || ""}": enter how many one opened unit gives`), "err");
    const buildLines = auto ? lines.map((l) => ({ ...l, total: String(n2(l.get) > 0 ? l.get : "0") })) : lines;
    const built = buildConvertItems(kind, single, effectiveQty, buildLines, stockForSave, (id) => costOf(productOf(id)));
    if (built.error) {
      const msg = {
        noSingle: L("উপরের পণ্যটা বেছে নিন", "Pick the product at the top"),
        noQty: auto ? L("নিচের পণ্যে কতটা চান লিখুন", "Enter how many you want below") : L("কতটা লিখুন", "Enter how many"),
        noLines: L("নিচে অন্তত একটা পণ্য ও পরিমাণ দিন", "Add at least one product with a quantity below"),
        lineQty: auto
          ? L(`"${built.line?.name || ""}": কতটা চান লিখুন`, `"${built.line?.name || ""}": enter how many you want`)
          : L(`"${built.line?.name || ""}": ${T("per")} লিখুন`, `"${built.line?.name || ""}": enter ${T("per").toLowerCase()}`),
        same: L("একই পণ্য দুই দিকে রাখা যাবে না", "The same product can't be on both sides"),
      }[built.error];
      return toast?.(msg, "err");
    }
    if (built.items.some((it) => it.direction === "out" && it.stockBefore == null)) {
      return toast?.(L("স্টক এখনো লোড হচ্ছে, একটু পরে সেভ করুন", "Stock is still loading, save again in a moment"), "err");
    }
    const short = built.items.filter((it) => it.direction === "out" && it.stockBefore != null && it.qty > it.stockBefore + 1e-9);
    if (short.length && !window.confirm(L(
      `${short.map((it) => `${it.name}: আছে ${fq(it.stockBefore)}, লাগবে ${fq(it.qty)}`).join("\n")}\n\nস্টক মাইনাস হয়ে যাবে। তবুও সেভ করবেন?`,
      `${short.map((it) => `${it.name}: have ${fq(it.stockBefore)}, need ${fq(it.qty)}`).join("\n")}\n\nStock will go negative. Save anyway?`,
    ))) return;
    setSaving(true);
    try {
      const adjustNo = await makeNo(meta.serial, meta.prefix, rows.map((r) => r.adjustNo));
      const nowIso = new Date().toISOString();
      const payload = {
        shopId, kind, adjustNo, adjustDate: date, reason: kind, note: note.trim(), status: "confirmed",
        singleProductId: single.productId, singleQty: n2(effectiveQty),
        items: built.items,
        ...billLocationFields(locId, locations),
        ...(employeeId ? { employeeId, employeeName: staff.find((e) => e.id === employeeId)?.name || "" } : {}),
        createdAt: nowIso, createdBy: user?.uid || "", createdByName: profile?.personName || "",
      };
      const res = await offlineCreate("stockAdjustments", payload);
      const created = { ...res.data, id: res.documentId };
      logAudit({ shopId, user, profile, action: "create", collection: "stockAdjustments", docId: created.id, docNo: adjustNo, note: `${T("title")} · ${single.name} × ${fq(effectiveQty)}` });
      setAllRows((list) => [created, ...list.filter((r) => r.id !== created.id)]);
      toast?.(L(` ${adjustNo} সেভ হয়েছে`, ` ${adjustNo} saved`));
      if (navigator.onLine) window.S4Offline?.syncNow?.().catch(() => {});
      setSel(created); setView("detail");
    } catch (e) {
      toast?.(` ${e?.message || e}`, "err");
    } finally {
      setSaving(false);
    }
  };
  useFormSaveShortcut({ active: view === "form", saving, disabled: saving || !single || !lines.length, onSave: save });

  const canCancel = (r) => r.status !== "cancelled" && (isOwner || (canManage && r.createdBy === user?.uid));
  const cancelDoc = async (r) => {
    if (!canCancel(r)) return;
    if (!window.confirm(L(`${r.adjustNo} বাতিল করবেন? স্টক আগের মতো হয়ে যাবে।`, `Cancel ${r.adjustNo}? Stock goes back to before.`))) return;
    try {
      const nowIso = new Date().toISOString();
      const patch = { status: "cancelled", cancelledAt: nowIso, cancelledBy: user?.uid || "", updatedAt: nowIso, updatedBy: user?.uid || "" };
      await offlinePatch("stockAdjustments", r.id, patch, r);
      const updated = { ...r, ...patch };
      setAllRows((list) => list.map((x) => (x.id === r.id ? updated : x)));
      setSel((s) => (s?.id === r.id ? updated : s));
      logAudit({ shopId, user, profile, action: "cancel", collection: "stockAdjustments", docId: r.id, docNo: r.adjustNo });
      toast?.(L("বাতিল হয়েছে", "Cancelled"), "err");
      if (navigator.onLine) window.S4Offline?.syncNow?.().catch(() => {});
    } catch (e) {
      toast?.(` ${e?.message || e}`, "err");
    }
  };
  const deleteDoc = async (r) => {
    if (!canDelete || r.status !== "cancelled") return;
    if (!window.confirm(L(`${r.adjustNo} একেবারে মুছে ফেলবেন?`, `Delete ${r.adjustNo} permanently?`))) return;
    try {
      await offlineRemove("stockAdjustments", r.id);
      setAllRows((list) => list.filter((x) => x.id !== r.id));
      logAudit({ shopId, user, profile, action: "delete", collection: "stockAdjustments", docId: r.id, docNo: r.adjustNo });
      toast?.(L("মুছে ফেলা হয়েছে", "Deleted"), "err");
      setSel(null); setView("list");
      if (navigator.onLine) window.S4Offline?.syncNow?.().catch(() => {});
    } catch (e) {
      toast?.(` ${e?.message || e}`, "err");
    }
  };

  const fmtDay = (d) => (d ? String(d).slice(0, 10).split("-").reverse().join("/") : "");
  const singleItem = (r) => (r.items || []).find((it) => it.role === "single") || {};
  const multiItems = (r) => (r.items || []).filter((it) => it.role !== "single");
  const summary = (r) => {
    const s = singleItem(r);
    const parts = multiItems(r).map((it) => `${it.name} ${fq(it.qty)}`).join(" + ");
    return kind === "loosen" ? `${s.name || ""} × ${fq(s.qty)} → ${parts}` : `${parts} → ${s.name || ""} × ${fq(s.qty)}`;
  };
  // Memoized: re-renders on every keystroke anywhere in the form, not just search/filters. Must
  // run before the "form"/"detail"early returns below, since hooks can't be conditionally skipped.
  const sorted = useMemo(() => [...rows].sort((a, b) => String(b.adjustDate || b.createdAt || "").localeCompare(String(a.adjustDate || a.createdAt || ""))), [rows]);
  const filtered = useMemo(() => sorted.filter((r) => {
    if (!showCancelled && r.status === "cancelled") return false;
    const day = String(r.adjustDate || r.createdAt || "").slice(0, 10);
    if ((from && day < from) || (to && day > to)) return false;
    const q = search.trim().toLowerCase();
    return !q || [r.adjustNo, r.note, r.employeeName, summary(r)].join(" ").toLowerCase().includes(q);
  }), [sorted, showCancelled, search, from, to]); // eslint-disable-line react-hooks/exhaustive-deps
  const liveCount = useMemo(() => rows.filter((r) => r.status !== "cancelled").length, [rows]);
  const print = (r) => {
    const cols = [{ label: "#" }, { label: "Item" }, { label: "Out", align: "right" }, { label: "In", align: "right" }, { label: "Unit" }];
    const body = (r.items || []).map((it, i) => [String(i + 1), [it.name, it.code].filter(Boolean).join(" · "), it.direction === "out" ? fq(it.qty) : "", it.direction === "in" ? fq(it.qty) : "", it.unit || ""]);
    const subtitle = [r.adjustNo, fmtDay(r.adjustDate), r.employeeName ? `Employee ${r.employeeName}` : "", r.locationName ? `Godown ${r.locationName}` : "", r.note, r.status === "cancelled" ? "CANCELLED" : ""].filter(Boolean).join(" · ");
    printWithSettings(generateStatementHTML({ shopName, title: TEXT[kind].print, subtitle, cols, rows: body }), { lang });
  };
  const badge = (r) => (
    <span className="si-badge"style={{ color: r.status === "cancelled" ? "#6b7280" : ACCENT }}>
      {r.status === "cancelled" ? L("বাতিল", "Cancelled") : L("সম্পন্ন", "Done")}
    </span>
  );
  const shell = (titleLeft, titleRight, children) => (
    <div ref={rootRef} className="si-root"style={fitH ? { height: fitH } : undefined}>
      <style>{PM_CSS}</style>
      <style>{SI_CSS}</style>
      <div className="pm-reference-title"><strong style={{ color: ACCENT }}>{titleLeft}</strong><span>{titleRight}</span></div>
      {children}
    </div>
  );

  if (view === "form" && !(wideDesktop && win.min)) {
    const singleOut = kind === "loosen";
    const sq = effectiveQty;
    const sStock = single ? stockOf(single.productId) : null;
    const sp = single ? productOf(single.productId) : null;
    const exclude = [single?.productId, ...lines.map((l) => l.productId)].filter(Boolean);
    const partsCost = lines.reduce((t, l) => t + n2(l.per) * costOf(productOf(l.productId)), 0);
    const totalPer = lines.reduce((t, l) => t + n2(l.per), 0);
    const singleCost = single ? costOf(productOf(single.productId)) : 0;
    const dirColor = (out) => (out ? "#b91c1c" : "#15803d");
    const dirLegendBg = (out) => (out ? "linear-gradient(180deg, #ef4444, #b91c1c)" : "linear-gradient(180deg, #22c55e, #15803d)");
    const lineTotal = (l) => (auto ? n2(l.get) : n2(l.per) * sq);
    const totalMoved = lines.reduce((t, l) => t + lineTotal(l), 0);
    const nextNo = previewConvertNo(kind, rows.map((r) => r.adjustNo), shop?.[meta.serial]);
    const where = godowns ? locationPath(locations, locId, bn) : "";
    const stockLabel = `${L("এখন স্টক", "Stock now")}${where ? ` (${where})` : ""}`;
    const cols = godowns ? "150px 150px minmax(0,1fr) minmax(0,1fr) minmax(0,1.4fr)" : "150px 150px minmax(0,1fr) minmax(0,1.6fr)";
    const newItemBtn = onOpenProductMaster ? (
      <button type="button" className="pm-btn-secondary" style={{ whiteSpace: "nowrap" }} onClick={newItem} title="Insert">
        + {kind === "loosen" ? L("নতুন লুজ আইটেম", "New loose item") : L("নতুন কিট পণ্য", "New kit product")} <span className="si-muted">(Insert)</span>
      </button>
    ) : null;
    const priceLine = (p) => (p ? `${L("রেট (VAT সহ)", "Rate (incl)")} ${fm(p.vatInclusive)} · MRP ${fm(p.mrp)}` : "");

    // ══════ WIDE-DESKTOP WINDOWED FORM (same document window as Sales / Purchase / Stock Adjustment) ══════
    if (wideDesktop) {
      const money = (v) => (n2(v) > 0 ? fm(v) : "—");
      const tdL = { ...td, textAlign: "left" };
      const thL = { ...thStyle, textAlign: "left" };
      const newDoc = () => { if (leaveOk()) openNew(); };
      const bcLine = kind === "loosen" ? (lines.find((l) => l.productId === selLineId) || (lines.length === 1 ? lines[0] : null)) : single;
      const bcProduct = bcLine ? productOf(bcLine.productId) : null;
      const sourceColor = singleOut ? "#b91c1c" : "#15803d";
      const targetColor = singleOut ? "#15803d" : "#b91c1c";
      const section = (title, color, right, children, grow) => (
        <div style={{ border: `1px solid ${C.border}`, borderRadius: 3, background: "#fffdf6", display: "flex", flexDirection: "column", minHeight: 0, ...(grow ? { flex: 1 } : null) }}>
          <div style={{ background: color, color: "#fff", fontWeight: 800, fontSize: 12, padding: "2px 8px", display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
            <span>{title}</span>{right}
          </div>
          <div style={{ padding: 6, display: "flex", flexDirection: "column", gap: 4, minHeight: 0, ...(grow ? { flex: 1 } : null) }}>{children}</div>
        </div>
      );
      const smallBtn = (label, onClick, extra = {}, props = {}) => <button type="button" style={btn("#fff", C.label, { height: 22, padding: "0 8px", fontSize: 11, ...extra })} onClick={onClick} {...props}>{label}</button>;
      return (
        <div style={docWinFrameStyle(win.max)} onKeyDown={(e) => { if (e.key === "Insert" && (kind === "loosen" || !single)) { e.preventDefault(); newItem(); } }}>
          <style>{PM_CSS}</style>
          <style>{SI_CSS}</style>
          <div onDoubleClick={win.toggleMax} style={docWinTitleChrome(win.max)}>
            <strong style={{ color: ACCENT }}>{TEXT[kind].print}</strong>
            <WindowButtons win={win} lang={lang} light onClose={backToList} />
          </div>
          <div style={{ flex: 1, minHeight: 0, overflow: "auto", background: C.panel, border: `1px solid ${C.border}`, padding: 8, display: "flex", flexDirection: "column", gap: 6 }}>
            <div style={{ display: "grid", gridTemplateColumns: "130px 1fr 150px", gap: 8, alignItems: "stretch" }}>
              <div style={docNoBox} title={L("সেভ করার সময় এই নম্বরই বসবে (অন্য ডিভাইসে আগে সেভ হলে বদলাতে পারে)", "This number is used on save (it can change if another device saved first)")}>
                <div style={docNoHead}>{L("নম্বর", "REF. NO")}</div>
                <div style={{ ...docNoValue, color: ACCENT }}>{nextNo}</div>
              </div>
              <div style={{ ...docTitleBar, flexDirection: "column", padding: "2px 8px" }}>
                <span style={{ ...docTitleText, color: ACCENT }}>{T("title")}</span>
                <span style={{ fontSize: 10.5, color: "#4b5f86", fontWeight: 600 }}>{T("hint")}</span>
              </div>
              <div><div style={lbl}>{L("তারিখ", "Date")} *</div><DateField style={inp()} value={date} onChange={(e) => setDate(e.target.value)} /></div>
            </div>
            <div style={{ display: "grid", gridTemplateColumns: godowns ? "1fr 1fr 2fr" : "1fr 2fr", gap: 8 }}>
              <div><div style={lbl}>{L("কর্মচারী", "Employee")}</div>
                <select style={inp()} value={employeeId} onChange={(e) => setEmployeeId(e.target.value)}>
                  <option value="">{L("— বাছা হয়নি —", "— Not set —")}</option>
                  {staff.map((e) => <option key={e.id} value={e.id}>{e.name}{e.code ? ` · ${e.code}` : ""}</option>)}
                </select></div>
              {godowns && (
                <div><div style={lbl}>{L("গুদাম / লোকেশন", "Godown / location")}</div>
                  <select style={inp()} value={locId} onChange={(e) => setLocationId(e.target.value)}
                    title={L("স্টক এই গুদামে হিসাব হবে - মোট স্টক একই থাকে", "The stock is counted at this location - the shop total does not change")}>
                    {locations.map((l) => <option key={l.id} value={l.id}>{locationPath(locations, l.id, bn)}</option>)}
                  </select></div>
              )}
              <div><div style={lbl}>{L("নোট", "Note")}</div><input style={inp()} value={note} onChange={(e) => setNote(e.target.value)} /></div>
            </div>

            {section(`${singleOut ? "−" : "+"} ${T("single")}`, sourceColor,
              kind === "bundle" ? newItemBtn : null,
              <>
                {!single && (
                  <ConvertEntryRow products={entryPool} stockOf={stockOf} lang={lang} showCost={isOwner} autoFocus onProbe={setProbeSrc}
                    qtyLabel={L("পরিমাণ", "Qty")} qtyDefault="1" addLabel={L("বাছুন", "Select")}
                    onCommit={(p, q) => { pickSingle(p); setSingleQty(q || "1"); }} onError={(m) => toast?.(m, "err")} />
                )}
                <div style={{ border: `1px solid ${C.border}`, background: "#fff", overflow: "auto", maxHeight: 120 }}>
                  <table style={{ width: "100%", borderCollapse: "collapse" }}>
                    <thead><tr>
                      <th style={thStyle}>#</th><th style={thL}>{L("পণ্য", "Product")}</th><th style={thL}>{L("কোড", "Code")}</th><th style={thL}>{L("বারকোড", "Barcode")}</th>
                      <th style={thStyle}>{stockLabel}</th><th style={{ ...thStyle, width: 120 }}>{L("পরিমাণ", "Qty")}</th><th style={thL}>{L("একক", "Unit")}</th>
                      <th style={thStyle}>{L("খরচ", "Cost")}</th><th style={thStyle}>{L("রেট (VAT সহ)", "Rate (incl)")}</th><th style={thStyle}>MRP</th><th style={thStyle}>{L("পরে", "After")}</th><th style={thStyle} />
                    </tr></thead>
                    <tbody>
                      {single ? (
                        <tr>
                          <td style={td}>1</td>
                          <td style={{ ...tdL, fontWeight: 700 }}>{single.name}</td>
                          <td style={tdL}>{single.code || ""}</td>
                          <td style={tdL}>{sp?.barcode || sp?.ean || ""}</td>
                          <td style={td}>{sStock == null ? "…" : fq(sStock)}</td>
                          <td style={td}>
                            <input type="number" min="0" step="any" inputMode="decimal" style={inp({ textAlign: "right", height: 20, fontWeight: 700, ...(auto ? { background: "#eef2f7" } : null) })}
                              value={auto ? fq(sq) : singleQty} readOnly={auto} onChange={(e) => setSingleQty(e.target.value)}
                              title={auto ? L("নিচে যা চান তা থেকে হিসাব হয়েছে", "Worked out from what you want below") : undefined} />
                          </td>
                          <td style={tdL}>{single.unit}</td>
                          <td style={td}>{money(singleCost)}</td>
                          <td style={td}>{money(sp?.vatInclusive)}</td>
                          <td style={td}>{money(sp?.mrp)}</td>
                          <td style={{ ...td, fontWeight: 700, color: sStock != null && sStock + (singleOut ? -sq : sq) < 0 ? C.red : undefined }}>{sStock == null || !(sq > 0) ? "—" : fq(sStock + (singleOut ? -sq : sq))}</td>
                          <td style={td}><button type="button" style={btn("#fee2e2", C.red, { height: 20, padding: "0 6px" })} onClick={() => setSingle(null)} title={L("বদলান", "Change")}>✕</button></td>
                        </tr>
                      ) : (
                        <tr><td colSpan={12} style={{ ...td, textAlign: "center", color: "#64748b" }}>{L("উপরে খুঁজে পণ্য বাছুন", "Search above and pick the product")}</td></tr>
                      )}
                    </tbody>
                  </table>
                </div>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, flexWrap: "wrap", fontSize: 11.5, fontWeight: 700, color: C.label }}>
                  <span>{L("মোট", "Total")}: <b>{single ? `${fq(sq)} ${single.unit}` : "—"}</b>{kind === "loosen" && singleCost > 0 && sq > 0 ? ` · ${L("মূল্য", "Value")} ${fm(singleCost * sq)}` : ""}</span>
                  {kind === "loosen" && (
                    <label style={{ display: "flex", alignItems: "center", gap: 4, cursor: "pointer" }} title={L("চালু থাকলে নিচে কতটা চান লিখুন, কতটা খুলতে হবে নিজে হিসাব হবে", "When on, enter how many you want below and the quantity to open is worked out for you")}>
                      <input type="checkbox" checked={autoQty} onChange={(e) => toggleAuto(e.target.checked)} /> {L("কতটা খুলতে হবে নিজে হিসাব করুন", "Work out the quantity to open from what I want")}
                    </label>
                  )}
                </div>
              </>)}

            {section(`${singleOut ? "+" : "−"} ${T("multi")}`, targetColor,
              kind === "loosen" ? newItemBtn : null,
              <>
                <ConvertEntryRow products={entryPool} stockOf={stockOf} lang={lang} showCost={isOwner} onProbe={setProbeDst} autoFocus={!!single && !lines.length}
                  qtyLabel={auto ? L("কতটা চান", "Qty wanted") : T("per")} addLabel={L("যোগ", "Add")}
                  suggestQty={(p) => (auto || !single ? "" : perFromUnits(productOf(single.productId), p) ?? "")}
                  onCommit={(p, q) => (auto ? addLine(p, "", q) : addLine(p, q))} onError={(m) => toast?.(m, "err")} />
                <div style={{ flex: 1, minHeight: 90, overflow: "auto", border: `1px solid ${C.border}`, background: "#fff" }}>
                  <table style={{ width: "100%", borderCollapse: "collapse" }}>
                    <thead><tr>
                      <th style={thStyle}>#</th><th style={thL}>{L("পণ্য", "Product")}</th><th style={thL}>{L("কোড", "Code")}</th><th style={thL}>{L("বারকোড", "Barcode")}</th>
                      <th style={thStyle}>{stockLabel}</th><th style={thStyle}>{L("রেট (VAT সহ)", "Rate (incl)")}</th><th style={thStyle}>MRP</th>
                      <th style={{ ...thStyle, width: 110 }}>{T("per")}</th>
                      <th style={{ ...thStyle, width: 110 }}>{auto ? L("কতটা চান", "Qty wanted") : L("মোট", "Total")}</th>
                      <th style={thL}>{L("একক", "Unit")}</th><th style={thStyle}>{L("পরে", "After")}</th><th style={thStyle} />
                    </tr></thead>
                    <tbody>
                      {lines.map((l, i) => {
                        const cur = stockOf(l.productId);
                        const lp = productOf(l.productId);
                        const total = lineTotal(l);
                        const after = cur == null || !(total > 0) ? null : cur + (singleOut ? total : -total);
                        const picked = (bcLine?.productId === l.productId);
                        return (
                          <tr key={l.productId} onClick={() => setSelLineId(l.productId)} style={{ background: picked ? C.sel : i % 2 ? C.rowAlt : "#fff", cursor: "pointer" }}>
                            <td style={td}>{i + 1}</td>
                            <td style={{ ...tdL, fontWeight: 700 }}>{l.name}</td>
                            <td style={tdL}>{l.code || ""}</td>
                            <td style={tdL}>{lp?.barcode || lp?.ean || ""}</td>
                            <td style={td}>{cur == null ? "…" : fq(cur)}</td>
                            <td style={td}>{money(lp?.vatInclusive)}</td>
                            <td style={td}>{money(lp?.mrp)}</td>
                            <td style={td}><input type="number" min="0" step="any" inputMode="decimal" style={inp({ textAlign: "right", height: 20 })} value={l.per} onChange={(e) => updLine(l.productId, e.target.value)} /></td>
                            {auto ? (
                              <td style={td}><input type="number" min="0" step="any" inputMode="decimal" style={inp({ textAlign: "right", height: 20, fontWeight: 700 })} value={l.get} onChange={(e) => updGet(l.productId, e.target.value)} /></td>
                            ) : (
                              <td style={{ ...td, fontWeight: 700, color: targetColor }}>{total > 0 ? `${singleOut ? "+" : "−"}${fq(total)}` : "—"}</td>
                            )}
                            <td style={tdL}>{l.unit}</td>
                            <td style={{ ...td, color: after != null && after < 0 ? C.red : undefined, fontWeight: after != null && after < 0 ? 700 : 400 }}>{after == null ? "—" : fq(after)}</td>
                            <td style={td}><button type="button" style={btn("#fee2e2", C.red, { height: 20, padding: "0 6px" })} onClick={(e) => { e.stopPropagation(); removeLine(l.productId); }}>✕</button></td>
                          </tr>
                        );
                      })}
                      {!lines.length && <tr><td colSpan={12} style={{ ...td, textAlign: "center", color: "#64748b" }}>{L("উপরে খুঁজে পণ্য যোগ করুন", "Search above and add products")}</td></tr>}
                    </tbody>
                  </table>
                </div>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, flexWrap: "wrap", fontSize: 11.5, fontWeight: 700, color: C.label }}>
                  <span>
                    {L("মোট", "Total")} {singleOut ? L("ঢুকবে", "in") : L("বের হবে", "out")}: <b>{fq(totalMoved)}</b>
                    {kind === "loosen" && sq > 0 && totalMoved > 0 && singleCost > 0 ? ` · ${L("প্রতি পিসের খরচ", "Cost per piece")} ${fm((singleCost * sq) / totalMoved)}` : ""}
                    {kind === "bundle" && partsCost > 0 ? ` · ${L("১টি কিটের পার্টসের খরচ", "Parts cost of 1 kit")} ${fm(partsCost)}${sq > 0 ? ` · ${L("মোট", "Total")} ${fm(partsCost * sq)}` : ""}` : ""}
                  </span>
                  {smallBtn(L("বারকোড প্রিন্ট", "Print Barcode"), () => setBarcodeFor(bcProduct), {}, { disabled: !bcProduct, title: bcProduct ? bcProduct.name : L("একটা লাইন বাছুন", "Pick a line") })}
                </div>
              </>, true)}
          </div>
          <div style={docActionBar}>
            <div style={{ display: "flex", gap: 4 }}>
              <button type="button" style={btn()} disabled={saving} onClick={backToList}>← {L("তালিকা", "List")}</button>
              <button type="button" style={btn()} disabled={saving} onClick={newDoc}>{L("নতুন", "New")}</button>
            </div>
            <button type="button" title="Ctrl+S" disabled={saving || !single || !lines.length} style={btn("#15803d", "#fff")} onClick={save}>
              {saving ? L("সেভ হচ্ছে…", "Saving…") : ` ${L("সেভ করুন", "Save")}${hintSave(saving)}`}
            </button>
          </div>
          {barcodeFor && <BarcodePrintModal productName={barcodeFor.name} barcode={barcodeOf(barcodeFor)} mrp={mrpOf(barcodeFor)} onClose={() => setBarcodeFor(null)} notify={(m, k) => toast?.(m, k === "err" ? "err" : undefined)} />}
        </div>
      );
    }

    return shell(T("newBtn"), T("title"), (
      <>
        <div className="si-body" onKeyDown={(e) => { if (e.key === "Insert" && (kind === "loosen" || !single)) { e.preventDefault(); newItem(); } }}>
          <div className="si-hint"style={{ padding: "2px 4px" }}> {T("hint")}</div>
          <fieldset className="pm-panel"style={{ margin: 0 }}>
            <legend className="pm-panel-legend">{L("তথ্য", "Details")}</legend>
            <div className={mobile ? "si-panel-body" : "si-grid2"} style={mobile ? undefined : { gridTemplateColumns: cols, paddingTop: 3 }}>
              <div className="si-field"><span className="pm-label">{L("নম্বর", "Ref no")}</span>
                <input className="pm-input"readOnly value={nextNo} title={L("সেভ করার সময় এই নম্বরই বসবে (অন্য ডিভাইসে আগে সেভ হলে বদলাতে পারে)", "This number is used on save (it can change if another device saved first)")} style={{ fontWeight: 800, color: ACCENT, background: "#f1f5f9" }} /></div>
              <div className="si-field"><span className="pm-label">{L("তারিখ", "Date")} *</span><DateField className="pm-input"value={date} onChange={(e) => setDate(e.target.value)} /></div>
              <div className="si-field"><span className="pm-label">{L("কর্মচারী", "Employee")}</span>
                <select className="pm-input"value={employeeId} onChange={(e) => setEmployeeId(e.target.value)}>
                  <option value="">{L("— বাছা হয়নি —", "— Not set —")}</option>
                  {staff.map((e) => <option key={e.id} value={e.id}>{e.name}{e.code ? ` · ${e.code}` : ""}</option>)}
                </select></div>
              {godowns && (
                <div className="si-field"><span className="pm-label">{L("গুদাম / লোকেশন", "Godown / location")}</span>
                  <select className="pm-input"value={locId} onChange={(e) => setLocationId(e.target.value)}
                    title={L("স্টক এই গুদামে হিসাব হবে - মোট স্টক একই থাকে", "The stock is counted at this location - the shop total does not change")}>
                    {locations.map((l) => <option key={l.id} value={l.id}>{locationPath(locations, l.id, bn)}</option>)}
                  </select></div>
              )}
              <div className="si-field"><span className="pm-label">{L("নোট", "Note")}</span><input className="pm-input"value={note} onChange={(e) => setNote(e.target.value)} /></div>
            </div>
          </fieldset>

          <fieldset className="pm-panel"style={{ margin: 0 }}>
            <legend className="pm-panel-legend"style={{ background: dirLegendBg(singleOut) }}>{singleOut ? "−" : "+"} {T("single")}</legend>
            <div className="si-panel-body">
              {!single && (
                <div style={{ display: "flex", gap: 6, alignItems: "flex-start" }}>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <ProductPicker products={products} exclude={exclude} stockOf={stockOf} onPick={pickSingle} autoFocus={!mobile} mobile={mobile} lang={lang}
                      placeholder={L("নাম, কোড বা বারকোড লিখুন / স্ক্যান করুন…", "Type or scan name, code or barcode…")} />
                  </div>
                  {kind === "bundle" && newItemBtn}
                </div>
              )}
              {single && (
                <div style={{ display: "grid", gridTemplateColumns: mobile ? "1fr" : "minmax(0,1fr) 130px 150px auto", gap: 6, alignItems: "center" }}>
                  <div><b>{single.name}</b>{single.code ? <span className="si-muted"> · {single.code}</span> : null}
                    <div className="si-muted">{stockLabel}: <b>{sStock == null ? "…" : fq(sStock)}</b> {single.unit}{singleCost > 0 ? ` · ${L("খরচ", "Cost")} ${fm(singleCost)}` : ""}{sp ? ` · ${priceLine(sp)}` : ""}</div>
                  </div>
                  <input type="number"min="0"step="any"inputMode="decimal"className="pm-input"style={{ textAlign: "right", ...(auto ? { background: "#f1f5f9", fontWeight: 700 } : null) }}
                    value={auto ? fq(sq) : singleQty} readOnly={auto} onChange={(e) => setSingleQty(e.target.value)} placeholder={L("কতটা", "How many")}
                    title={auto ? L("নিচে যা চান তা থেকে হিসাব হয়েছে", "Worked out from what you want below") : undefined} />
                  <div style={{ fontWeight: 800, color: dirColor(singleOut) }}>{singleOut ? "−" : "+"}{fq(sq)} {single.unit}
                    {sStock != null && sq > 0 && <div className="si-muted"style={{ fontWeight: 400 }}>{L("পরে", "After")}: {fq(sStock + (singleOut ? -sq : sq))}</div>}
                  </div>
                  <button type="button"className="pm-btn-secondary pm-btn--danger"onClick={() => setSingle(null)}>✕ {L("বদলান", "Change")}</button>
                </div>
              )}
              {kind === "loosen" && (
                <label className="pm-check"style={{ marginTop: 2 }} title={L("চালু থাকলে নিচে কতটা চান লিখুন, কতটা খুলতে হবে নিজে হিসাব হবে", "When on, enter how many you want below and the quantity to open is worked out for you")}>
                  <input type="checkbox"checked={autoQty} onChange={(e) => toggleAuto(e.target.checked)} /> {L("কতটা খুলতে হবে নিজে হিসাব করুন", "Work out the quantity to open from what I want")}
                </label>
              )}
              {single && kind === "bundle" && (
                <div><button type="button"className="pm-btn-secondary"onClick={() => setBarcodeFor(sp)} disabled={!sp}>{L("বারকোড প্রিন্ট", "Print barcode")}</button></div>
              )}
            </div>
          </fieldset>

          <fieldset className="pm-panel"style={{ margin: 0, flex: mobile ? undefined : 1, minHeight: 0, display: "flex", flexDirection: "column" }}>
            <legend className="pm-panel-legend"style={{ background: dirLegendBg(!singleOut) }}>{singleOut ? "+" : "−"} {T("multi")}</legend>
            <div className="si-panel-body"style={{ display: "flex", flexDirection: "column", gap: 4, minHeight: 0, flex: 1 }}>
              <div style={{ display: "flex", gap: 6, alignItems: "flex-start" }}>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <ProductPicker products={products} exclude={exclude} stockOf={stockOf} onPick={addLine} mobile={mobile} lang={lang}
                    placeholder={L("পণ্য যোগ করুন — নাম, কোড বা বারকোড…", "Add product — name, code or barcode…")} />
                </div>
                {kind === "loosen" && newItemBtn}
              </div>
              <div className="si-box"style={{ flex: mobile ? undefined : 1, minHeight: 90 }}>
                {!lines.length && <div className="si-empty">{L("উপরে খুঁজে পণ্য যোগ করুন", "Search above and add products")}</div>}
                {lines.length > 0 && (
                  <table className="pm-table">
                    <thead><tr>
                      <th style={{ width: 26 }} className="si-center">#</th>
                      <th>{L("পণ্য", "Item")}</th>
                      {!mobile && <th style={{ width: 84 }} className="si-num">{L("এখন স্টক", "Stock now")}</th>}
                      {!mobile && <th style={{ width: 80 }} className="si-num">{L("রেট", "Rate")}</th>}
                      {!mobile && <th style={{ width: 70 }} className="si-num">MRP</th>}
                      <th style={{ width: mobile ? 80 : 110 }} className="si-num">{T("per")}</th>
                      <th style={{ width: mobile ? 80 : 110 }} className="si-num">{auto ? L("কতটা চান", "Qty wanted") : L("মোট", "Total")}</th>
                      {!mobile && <th style={{ width: 84 }} className="si-num">{L("পরে", "After")}</th>}
                      {kind === "loosen" && <th style={{ width: 66 }} />}
                      <th style={{ width: 28 }} />
                    </tr></thead>
                    <tbody>
                      {lines.map((l, i) => {
                        const cur = stockOf(l.productId);
                        const lp = productOf(l.productId);
                        const total = lineTotal(l);
                        const after = cur == null ? null : cur + (singleOut ? total : -total);
                        return (
                          <tr key={l.productId}>
                            <td className="si-center">{i + 1}</td>
                            <td className="si-strong"title={l.name}>{l.name}{l.code ? <span className="si-muted"> · {l.code}</span> : null}</td>
                            {!mobile && <td className="si-num">{cur == null ? "…" : fq(cur)} {l.unit}</td>}
                            {!mobile && <td className="si-num">{lp && n2(lp.vatInclusive) > 0 ? fm(lp.vatInclusive) : "—"}</td>}
                            {!mobile && <td className="si-num">{lp && n2(lp.mrp) > 0 ? fm(lp.mrp) : "—"}</td>}
                            <td style={{ padding: "1px 2px" }}><input type="number"min="0"step="any"inputMode="decimal"className="pm-input"style={{ textAlign: "right" }} value={l.per} onChange={(e) => updLine(l.productId, e.target.value)} /></td>
                            {auto ? (
                              <td style={{ padding: "1px 2px" }}><input type="number"min="0"step="any"inputMode="decimal"className="pm-input"style={{ textAlign: "right", fontWeight: 700 }} value={l.get} onChange={(e) => updGet(l.productId, e.target.value)} /></td>
                            ) : (
                              <td className="si-num si-strong"style={{ color: dirColor(!singleOut) }}>{total > 0 ? `${singleOut ? "+" : "−"}${fq(total)}` : "—"}</td>
                            )}
                            {!mobile && <td className="si-num"style={after != null && after < 0 ? { color: "#b91c1c", fontWeight: 700 } : undefined}>{after != null && total > 0 ? fq(after) : "—"}</td>}
                            {kind === "loosen" && <td className="si-center"><button type="button"className="pm-btn-secondary"style={{ minHeight: 17, padding: "0 5px" }} disabled={!lp} onClick={() => setBarcodeFor(lp)}>{L("বারকোড", "Barcode")}</button></td>}
                            <td className="si-center"><button type="button"className="pm-btn-secondary pm-btn--danger"style={{ minHeight: 17, padding: "0 5px" }} onClick={() => removeLine(l.productId)}>✕</button></td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                )}
              </div>
              {lines.length > 0 && (
                <div className="si-muted"style={{ display: "flex", gap: 14, flexWrap: "wrap" }}>
                  <span>{L("মোট", "Total")} {singleOut ? L("ঢুকবে", "in") : L("বের হবে", "out")}: <b>{fq(totalMoved)}</b></span>
                  {kind === "loosen" && singleCost > 0 && sq > 0 && <span>{L("খোলা পণ্যের মূল্য", "Value of what is opened")}: <b>{fm(singleCost * sq)}</b></span>}
                </div>
              )}
              {kind === "bundle" && partsCost > 0 && <div className="si-muted">{L("১টি কিটের পার্টসের খরচ", "Parts cost of 1 kit")}: <b>{fm(partsCost)}</b>{sq > 0 ? ` · ${L("মোট", "Total")} ${fm(partsCost * sq)}` : ""}</div>}
              {kind === "loosen" && !auto && singleCost > 0 && totalPer > 0 && <div className="si-muted">{L("খোলার পর প্রতি পিসের খরচ পড়বে", "Cost of each piece after opening")}: <b>{fm(singleCost / totalPer)}</b></div>}
              {kind === "loosen" && auto && singleCost > 0 && totalMoved > 0 && sq > 0 && <div className="si-muted">{L("খোলার পর প্রতি পিসের খরচ পড়বে", "Cost of each piece after opening")}: <b>{fm((singleCost * sq) / totalMoved)}</b></div>}
            </div>
          </fieldset>
        </div>
        <div className={`si-actions${mobile ? " si-sticky-actions" : ""}`}>
          <button type="button"className="pm-btn-secondary"disabled={saving} onClick={backToList}>← {L("তালিকা", "List")}</button>
          <span className="si-toolbar-gap" />
          <button type="button"title="Ctrl+S" className="pm-btn pm-btn--primary"disabled={saving || !single || !lines.length} onClick={save}>
            {saving ? L("সেভ হচ্ছে…", "Saving…") : ` ${L("সেভ করুন", "Save")}${hintSave(saving)}`}
          </button>
        </div>
        {barcodeFor && <BarcodePrintModal productName={barcodeFor.name} barcode={barcodeOf(barcodeFor)} mrp={mrpOf(barcodeFor)} onClose={() => setBarcodeFor(null)} notify={(m, k) => toast?.(m, k === "err" ? "err" : undefined)} />}
      </>
    ));
  }

  if (view === "detail" && sel) {
    const r = rows.find((x) => x.id === sel.id) || sel;
    // Step through the documents the list is showing (newest first): "Previous" goes to the older one.
    const at = filtered.findIndex((x) => x.id === r.id);
    const older = at >= 0 ? filtered[at + 1] : null;
    const newer = at > 0 ? filtered[at - 1] : null;
    return shell(<>{r.adjustNo} {badge(r)}</>, T("title"), (
      <>
        <div className="si-body">
          <fieldset className="pm-panel"style={{ margin: 0 }}>
            <legend className="pm-panel-legend">{L("তথ্য", "Details")}</legend>
            <div className="si-panel-body"style={{ paddingTop: 3 }}>
              <div><b style={{ color: ACCENT }}>{r.adjustNo}</b> · {fmtDay(r.adjustDate)} · {r.createdByName || ""}</div>
              {(r.employeeName || r.locationName) && (
                <div className="si-muted">
                  {r.employeeName ? `${L("কর্মচারী", "Employee")}: ${r.employeeName}` : ""}
                  {r.employeeName && r.locationName ? " · " : ""}
                  {r.locationName ? `${L("গুদাম", "Godown")}: ${r.locationName}` : ""}
                </div>
              )}
              {r.note && <div className="si-muted">{r.note}</div>}
              <div style={{ fontWeight: 700 }}>{summary(r)}</div>
              {r.status === "cancelled" && <div style={{ color: "#b91c1c" }}>{L("বাতিল", "Cancelled")} {fmtDay(r.cancelledAt)}</div>}
            </div>
          </fieldset>
          <div className="si-box">
            <table className="pm-table">
              <thead><tr>
                <th style={{ width: 26 }} className="si-center">#</th>
                <th>{L("পণ্য", "Item")}</th>
                <th style={{ width: 90 }} className="si-num">{L("আগে", "Before")}</th>
                <th style={{ width: 90 }} className="si-num">{L("বের হলো", "Out")}</th>
                <th style={{ width: 90 }} className="si-num">{L("ঢুকলো", "In")}</th>
                <th style={{ width: 60 }}>{L("একক", "Unit")}</th>
                <th style={{ width: 70 }} />
              </tr></thead>
              <tbody>
                {(r.items || []).map((it, i) => (
                  <tr key={i}>
                    <td className="si-center">{i + 1}</td>
                    <td className="si-strong"title={it.name}>{it.name}{it.code ? <span className="si-muted"> · {it.code}</span> : null}</td>
                    <td className="si-num">{it.stockBefore == null ? "—" : fq(it.stockBefore)}</td>
                    <td className="si-num si-strong"style={{ color: "#b91c1c" }}>{it.direction === "out" ? `−${fq(it.qty)}` : ""}</td>
                    <td className="si-num si-strong"style={{ color: "#15803d" }}>{it.direction === "in" ? `+${fq(it.qty)}` : ""}</td>
                    <td>{it.unit || ""}</td>
                    <td className="si-center">{it.direction === "in" && productOf(it.productId) && r.status !== "cancelled"
                      ? <button type="button"className="pm-btn-secondary"style={{ minHeight: 17, padding: "0 5px" }} onClick={() => setBarcodeFor(productOf(it.productId))}>{L("বারকোড", "Barcode")}</button> : null}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
        <div className={`si-actions${mobile ? " si-sticky-actions" : ""}`}>
          <button type="button"className="pm-btn-secondary"onClick={backToList}>← {L("তালিকা", "List")}</button>
          <button type="button"className="pm-btn-secondary"disabled={!older} onClick={() => setSel(older)} title={L("আগের (পুরনো) এন্ট্রি", "Previous (older) entry")}>‹ {L("আগের", "Prev")}</button>
          <button type="button"className="pm-btn-secondary"disabled={!newer} onClick={() => setSel(newer)} title={L("পরের (নতুন) এন্ট্রি", "Next (newer) entry")}>{L("পরের", "Next")} ›</button>
          {canPrint && <button type="button"className="pm-btn-secondary"onClick={() => print(r)}> {L("প্রিন্ট", "Print")}</button>}
          <span className="si-toolbar-gap" />
          {canCancel(r) && <button type="button"className="pm-btn-secondary pm-btn--danger"onClick={() => cancelDoc(r)}> {L("বাতিল করুন", "Cancel")}</button>}
          {canDelete && r.status === "cancelled" && <button type="button"className="pm-btn-secondary pm-btn--danger"onClick={() => deleteDoc(r)}> {L("মুছুন", "Delete")}</button>}
        </div>
        {barcodeFor && <BarcodePrintModal productName={barcodeFor.name} barcode={barcodeOf(barcodeFor)} mrp={mrpOf(barcodeFor)} onClose={() => setBarcodeFor(null)} notify={(m, k) => toast?.(m, k === "err" ? "err" : undefined)} />}
      </>
    ));
  }

  // list report of the shown entries: quantities, cost moved (only with cost permission) and the same by product (convertList.js)
  const listRows = filtered.map((d) => ({ doc: d, ...convertRow(d) }));
  const listTot = convertTotals(listRows);
  const byProduct = convertByProduct(listRows);
  const money = (v) => n2(v).toFixed(2);
  const QL = kind === "loosen"
    ? { single: L("খোলা পণ্য", "Opened"), singleQty: L("খোলা হয়েছে", "Opened qty"), partsQty: L("পাওয়া পিস", "Pieces got") }
    : { single: L("বানানো কিট", "Kit made"), singleQty: L("কিট", "Kits made"), partsQty: L("লাগা পার্টস", "Parts used") };
  const today = localDay();
  const d0 = new Date();
  const quick = [
    ["all", L("সব", "All"), "", ""],
    ["today", L("আজ", "Today"), today, today],
    ["month", L("এই মাস", "This month"), `${d0.getFullYear()}-${String(d0.getMonth() + 1).padStart(2, "0")}-01`, today],
    ["year", L("এই বছর", "This year"), `${d0.getFullYear()}-01-01`, today],
  ];
  const activeQuick = quick.find(([, , f, t]) => f === from && t === to)?.[0];
  const partsText = (x) => x.parts.map((p) => `${p.name} ${fq(p.qty)}`).join(" + ");
  const printList = () => {
    const num = (label) => ({ label, align: "right" });
    printWithSettings(generateStatementHTML({
      shopName, title: `${TEXT[kind].print} - ${L("তালিকা", "LIST")}`,
      subtitle: from || to ? `${from ? fmtDay(from) : L("শুরু", "Start")} - ${to ? fmtDay(to) : L("আজ", "Today")}` : L("সব তারিখ", "All dates"),
      partyLine: [showCancelled && L("বাতিলসহ", "Cancelled shown"), search.trim() && `${L("খোঁজ", "Search")}: ${search.trim()}`].filter(Boolean).join(" · "),
      cols: [{ label: L("তারিখ", "Date") }, { label: L("নম্বর", "No") }, { label: QL.single }, num(QL.singleQty), { label: kind === "loosen" ? L("পাওয়া গেছে", "Got") : L("পার্টস", "Parts") },
        num(QL.partsQty), ...(canSeeCost ? [num(L("খরচ সরলো", "Cost moved"))] : []), { label: L("কর্মচারী", "Employee") }, { label: L("অবস্থা", "Status") }],
      rows: listRows.map((x) => [fmtDay(x.doc.adjustDate), x.doc.adjustNo || "", x.single.name, `${fq(x.single.qty)} ${x.single.unit}`.trim(), partsText(x), fq(x.partsQty),
        ...(canSeeCost ? [x.value == null ? "-" : money(x.value)] : []), x.doc.employeeName || "", x.state === "cancelled" ? L("বাতিল", "Cancelled") : ""]),
      foot: [L("মোট", "Total"), L(`${listTot.liveCount}টি`, `${listTot.liveCount} entr${listTot.liveCount === 1 ? "y" : "ies"}`), "", fq(listTot.singleQty), "", fq(listTot.partsQty), ...(canSeeCost ? [money(listTot.value)] : []), "", ""],
      summaryLines: [
        ...byProduct.map((g) => `${g.name}: ${g.times} · ${fq(g.singleQty)} ${g.unit} → ${g.parts.map((p) => `${p.name} ${fq(p.qty)}`).join(" + ")}${canSeeCost ? ` · ${money(g.value)}` : ""}`),
        ...(canSeeCost && listTot.uncosted ? [L(`${listTot.uncosted}টি এন্ট্রিতে খরচ রাখা নেই (পুরনো, বা সেভের সময় কোনো পণ্যের ক্রয়মূল্য ছিল না)`, `${listTot.uncosted} entr${listTot.uncosted === 1 ? "y has" : "ies have"} no cost saved (older, or a product had no purchase cost when saved)`)] : []),
      ],
    }), { lang });
  };
  const exportList = async () => {
    try { await saveTextFile(convertFileName(kind, from, to), csvText(convertCsvRows(listRows, { kind, withValue: canSeeCost }))); } catch { /* the save dialog was closed */ }
  };

  return (<>{shell(T("title"), `${liveCount} ${L("টি", "entries")}`, (
    <>
      <div className="si-toolbar">
        {canManage && <button type="button"className="pm-btn pm-btn--primary"onClick={openNew}>+ {T("newBtn")}</button>}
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
      <div className="si-kpis">
        <div className="si-kpi"><span>{L("এন্ট্রি", "Entries")}</span><b>{listTot.liveCount}</b></div>
        <div className="si-kpi"><span>{QL.singleQty}</span><b style={{ color: ACCENT }}>{fq(listTot.singleQty)}</b></div>
        <div className="si-kpi"><span>{QL.partsQty}</span><b>{fq(listTot.partsQty)}</b></div>
        {canSeeCost && <div className="si-kpi" title={kind === "loosen" ? L("খোলা পণ্যের ক্রয়মূল্য, যা পাওয়া পিসগুলোতে ভাগ হয়েছে", "Purchase cost of what was opened, spread over the pieces got") : L("লাগা পার্টসের ক্রয়মূল্য, যা বানানো কিটের খরচ হয়েছে", "Purchase cost of the parts used, which became the cost of the kits made")}><span>{L("খরচ সরলো", "Cost moved")}</span><b>{money(listTot.value)}</b></div>}
      </div>
      {byProduct.length > 0 && (
        <div className="si-hint" style={{ padding: "2px 6px", display: "flex", flexWrap: "wrap", gap: "4px 14px" }}>
          {byProduct.map((g) => (
            <span key={g.productId || g.name}><b>{g.name}</b> {g.times}× · {fq(g.singleQty)} {g.unit} → {g.parts.map((p) => `${p.name} ${fq(p.qty)}`).join(" + ")}{canSeeCost ? ` · ${money(g.value)}` : ""}</span>
          ))}
        </div>
      )}
      <div className="si-toolbar">
        <div className="si-search"style={{ minWidth: mobile ? "100%" : 260 }}>
          <input className="pm-input"value={search} onChange={(e) => setSearch(e.target.value)} placeholder={L("নম্বর, নোট বা পণ্য…", "Number, note or item…")} />
          {search && <button type="button"onClick={() => setSearch("")}>✕</button>}
        </div>
        <label className="pm-check"><input type="checkbox"checked={showCancelled} onChange={(e) => setShowCancelled(e.target.checked)} /> {L("বাতিলগুলোও", "Show cancelled")}</label>
      </div>
      <div className="si-main is-all">
        <div className="si-box">
          {filtered.length > 0 && (mobile ? filtered.map((r) => (
            <button key={r.id} type="button"className="si-mrow"onClick={() => { setSel(r); setView("detail"); }} style={r.status === "cancelled" ? { opacity: 0.6 } : undefined}>
              <div className="si-mrow-top"><span style={{ color: ACCENT }}>{r.adjustNo}</span>{badge(r)}</div>
              <div className="si-mrow-sub"><span>{fmtDay(r.adjustDate)}</span><span>{r.createdByName || ""}</span></div>
              <div className="si-mrow-sub"><span>{summary(r)}</span></div>
            </button>
          )) : (
            <table className="pm-table">
              <thead><tr>
                <th style={{ width: 80 }}>{L("তারিখ", "Date")}</th>
                <th style={{ width: 90 }}>{L("নম্বর", "No")}</th>
                <th>{L("কী থেকে কী", "Conversion")}</th>
                <th style={{ width: 84 }} className="si-num">{QL.singleQty}</th>
                <th style={{ width: 84 }} className="si-num">{QL.partsQty}</th>
                {canSeeCost && <th style={{ width: 90 }} className="si-num">{L("খরচ সরলো", "Cost moved")}</th>}
                <th style={{ width: 110 }}>{L("কর্মচারী", "Employee")}</th>
                <th style={{ width: 160 }}>{L("নোট", "Note")}</th>
                <th style={{ width: 100 }}>{L("লিখেছেন", "By")}</th>
                <th style={{ width: 76 }} className="si-center">{L("অবস্থা", "Status")}</th>
              </tr></thead>
              <tbody>
                {listRows.map(({ doc: r, single: s, partsQty, value }) => (
                  <tr key={r.id} className="pm-clickable"onClick={() => { setSel(r); setView("detail"); }} style={r.status === "cancelled" ? { color: "#6b7280" } : undefined}>
                    <td>{fmtDay(r.adjustDate)}</td>
                    <td className="si-strong"style={{ color: r.status === "cancelled" ? undefined : ACCENT }}>{r.adjustNo}</td>
                    <td title={summary(r)}>{summary(r)}</td>
                    <td className="si-num">{fq(s.qty)} {s.unit}</td>
                    <td className="si-num">{fq(partsQty)}</td>
                    {canSeeCost && <td className="si-num" title={value == null && r.status !== "cancelled" ? L("খরচ রাখা নেই: পুরনো এন্ট্রি, বা সেভের সময় কোনো পণ্যের ক্রয়মূল্য ছিল না", "No cost saved: an older entry, or a product had no purchase cost when saved") : undefined}>{value == null ? "-" : money(value)}</td>}
                    <td>{r.employeeName || ""}</td>
                    <td title={r.note || ""}>{r.note || ""}</td>
                    <td>{r.createdByName || ""}</td>
                    <td className="si-center">{badge(r)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="si-strong">
                  <td colSpan={3}>{L(`মোট · ${listTot.liveCount}টি`, `Total · ${listTot.liveCount} entr${listTot.liveCount === 1 ? "y" : "ies"}`)}</td>
                  <td className="si-num">{fq(listTot.singleQty)}</td>
                  <td className="si-num">{fq(listTot.partsQty)}</td>
                  {canSeeCost && <td className="si-num">{money(listTot.value)}</td>}
                  <td colSpan={4} />
                </tr>
              </tfoot>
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
  {view === "form" && wideDesktop && win.min && <MinimizedChip title={T("title")} onRestore={win.restore} onClose={backToList} lang={lang} />}
  </>);
}
