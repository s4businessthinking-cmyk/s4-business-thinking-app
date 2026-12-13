// Stock Hub: on hand, stock movement (moving items), item ledger, valuation and locations (rack / branch / transfers)
// in one screen. Read-only; worked out from the saved documents with the same rules as the stock shown on products.
import React, { useEffect, useMemo, useRef, useState } from "react";
import { PM_CSS } from "../product-master/pmStyles";
import { SI_CSS, usePmFitHeight, usePmMobile } from "../sales-invoice/siSkin";
import { offlineList, offlinePatch } from "../offline/offlineRepository";
import { computeStockMap, loadInvoiceRows, rowsOf } from "../inventory/stockFromInvoices";
import { printWithSettings } from "../print/printSettings.js";
import { generateStatementHTML } from "../print/printDesign.js";
import { saveTextFile } from "../utils/saveTextFile.js";
import { splitRack } from "../sales-invoice/rackLocation.js";
import { BRANCH_TRANSFER_COLLECTIONS, loadBranchTransferSettings } from "../branch-transfer/branchTransferService.js";
import { BRANCH_TRANSFER_STATUSES, remainingQuantityForLine, statusLabel } from "../branch-transfer/branchTransferDomain.js";
import { branchSalesMap } from "../branch-transfer/BranchTransferNative.jsx";
import { lastPurchaseCosts, unitCostsAt, valuationMethodOf } from "./stockValuation.js";
import { saveShopRecord } from "../offline/shopService";
import { logAudit } from "../utils/auditLog.js";
import GodownsPanel from "../inventory/GodownsPanel.jsx";
import BatchExpiryPanel from "../inventory/BatchExpiryPanel.jsx";
import { stockDocsUpTo } from "./balanceSheet.js";
import { batchStockByProduct } from "../inventory/batchStock.js";
import { r2 } from "./reportFilters.js";
import { openingStockRegister } from "./openingStock.js";
import { batchRegister } from "./batchRegister.js";
import { deactivatePatch, deactivatedItems, isInactiveProduct, reactivatePatch } from "../products/productStatus.js";
import { branchStock, itemLedger, movementByProduct, movingItems, MOVING_FAST_DAYS, MOVING_SLOW_DAYS, onHandAt, productMatches, stockMovements, valuation } from "./stockHub.js";
import DateField from "../components/DateField.jsx";

const money = (v) => r2(v).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const qf = (v) => (Math.round((Number(v) || 0) * 1000) / 1000).toLocaleString("en-US", { maximumFractionDigits: 3 });
const localDay = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const monthStart = () => { const d = new Date(); return localDay(new Date(d.getFullYear(), d.getMonth(), 1)); };
const daysAgo = (n) => { const d = new Date(); d.setDate(d.getDate() - n); return localDay(d); };
// a quantity this large is almost always a typing slip in the opening stock; it is shown, never hidden
const HUGE_QTY = 10000000;
const fmtDay = (d) => (d ? String(d).slice(0, 10).split("-").reverse().join("/") : "");
const csvCell = (v) => { const s = String(v ?? ""); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };

const TABS = [
  { id: "onhand", bn: "হাতে স্টক", en: "Stock on hand" },
  { id: "moving", bn: "মুভিং আইটেম", en: "Moving Item" },
  { id: "movement", bn: "স্টক ইন-আউট", en: "Stock in-out" },
  { id: "ledger", bn: "পণ্যের স্টক খাতা", en: "Item stock ledger" },
  { id: "valuation", bn: "স্টকের দাম", en: "Stock value" },
  { id: "opening", bn: "ওপেনিং স্টক", en: "Opening stock" },
  { id: "locations", bn: "র‍্যাক / ব্রাঞ্চ", en: "Rack / branch" },
  { id: "godowns", bn: "ওয়্যারহাউস / গোডাউন", en: "Warehouse / godown" },
  { id: "inactive", bn: "বন্ধ করা আইটেম", en: "Deactivated items" },
  { id: "batches", bn: "ব্যাচ অনুযায়ী স্টক", en: "Batch wise stock" },
  // only when a batch has an expiry date (inventory/batchExpiry.js)
  { id: "expiry", bn: "ব্যাচের মেয়াদ", en: "Batch expiry" },
];
// Staff lack full purchase/sales history, so rack/branch/godown/batch splits from local bills are wrong (NEW-08).
const OWNER_ONLY_TABS = new Set(["locations", "godowns", "batches", "expiry"]);
const KIND_LABEL = {
  purchase: ["ক্রয়", "Purchase"], goodsReceipt: ["মাল রিসিভ (GRN)", "Goods received"], sale: ["বিক্রয়", "Sale"],
  delivery: ["ডেলিভারি নোট", "Delivery note"], salesReturn: ["সেলস রিটার্ন", "Sales return"], purchaseReturn: ["পারচেজ রিটার্ন", "Purchase return"],
  adjustment: ["স্টক সমন্বয়", "Stock adjustment"], warranty: ["ওয়ারেন্টি রিপ্লেস", "Warranty replacement"],
  loosen: ["পণ্য খোলা (লুজ)", "Product loosening"], bundle: ["কিট বানানো", "Product bundling"],
  branchOut: ["ব্রাঞ্চে পাঠানো", "Sent to branch"], branchIn: ["ট্রান্সফারে রিসিভ", "Received by transfer"],
};
const CLOSED_TRANSFER = new Set([BRANCH_TRANSFER_STATUSES.RECEIVED, BRANCH_TRANSFER_STATUSES.CANCELLED]);
// One plain sentence per tab so nobody has to guess what a screen is for.
const TAB_HELP = {
  onhand: ["এই তারিখ পর্যন্ত প্রতিটি প্রোডাক্ট এখন কতটা হাতে আছে। লাল সারি = স্টক মাইনাস (বিক্রি বা ইস্যু বেশি হয়ে গেছে)। সারিতে ক্লিক করলে ওই প্রোডাক্টের খাতা খোলে।",
    "How much of each product you hold as at the date. A red row means stock is below zero (more went out than came in). Click a row to open that product's ledger."],
  moving: ["কোন প্রোডাক্ট দ্রুত বিক্রি হচ্ছে, কোনটা ধীরে, আর কোনটা একেবারেই বিক্রি হচ্ছে না (পড়ে থাকা মাল) - বেছে নেওয়া সময়ের বিক্রির হিসাবে। হাতের মাল বিক্রির হারে কত দিন চলবে সেটাই 'দিন চলবে'।",
    "Which products sell fast, which sell slowly and which do not sell at all (dead stock) in the chosen period. 'Lasts' is how many days the stock on hand lasts at the period's sales rate."],
  movement: ["বেছে নেওয়া সময়ে প্রতিটি প্রোডাক্টের মোট কত ঢুকেছে আর কত বেরিয়েছে (ক্রয়, বিক্রয়, রিটার্ন, সমন্বয় সব মিলিয়ে)। 'প্রতিটি ডকুমেন্ট' দিলে বিল ধরে ধরে দেখায়।",
    "Total quantity in and out per product in the chosen period (purchases, sales, returns, adjustments together). Tick 'Each document' to see it bill by bill."],
  ledger: ["একটি প্রোডাক্টের শুরু থেকে শেষ পর্যন্ত প্রতিটি ঢোকা-বেরোনো, চলতি ব্যালেন্সসহ। প্রোডাক্ট বাছুন বা অন্য ট্যাবের সারিতে ক্লিক করুন।",
    "Every movement of one product with a running balance. Choose a product, or click a row on another tab."],
  valuation: ["হাতে থাকা মালের টাকার মূল্য = পরিমাণ × খরচ দাম। মাইনাস স্টকের মূল্য ধরা হয় না।",
    "Money value of the stock on hand = quantity x cost price. Negative stock is not valued."],
  opening: ["প্রতিটি প্রোডাক্ট কত মাল নিয়ে শুরু করেছিল - প্রোডাক্ট মাস্টারের Opening Stock Entry বা ইমপোর্ট থেকে। এর উপরেই ক্রয়-বিক্রয় যোগ-বিয়োগ হয়ে হাতে স্টক হয়।",
    "The stock each product started with - from Opening Stock Entry on the product master, or an import. Purchases and sales are added on top of it to give the stock on hand."],
  locations: ["ব্রাঞ্চে কত মাল আছে, পথে থাকা ট্রান্সফার, আর র‍্যাক অনুযায়ী মালের জায়গা।",
    "Stock at branches, transfers still on the way, and where goods sit by rack."],
  godowns: ["প্রতিটি গোডাউনে কত মাল আছে এবং গোডাউন থেকে গোডাউনে মাল সরানো।", "Stock in each godown, and moving goods from one godown to another."],
  inactive: ["যে প্রোডাক্ট বন্ধ করা - মোছা নয়। স্টক, বিল আর ইতিহাস থাকে, সব রিপোর্টে আসে, কিন্তু নতুন বিক্রয় / ক্রয় / রিটার্নের লাইনে আর বাছা যায় না। 'চালু করুন' চাপলে আবার ফিরে আসে।",
    "Products switched off, not deleted. Stock, bills and history stay and every report still counts them, but they can no longer be picked on a new sales / purchase / return line. 'Reactivate' brings one back."],
  batches: ["প্রতিটি ব্যাচ - কোন বিলে এসেছে, কত ঢুকেছে, কত বেরিয়েছে, কত বাকি। ব্যাচ ছাড়া রাখা মাল 'মূল স্টক' সারিতে, তাই একটা প্রোডাক্টের সব সারি যোগ করলে তার হাতে স্টক হয়।",
    "Every batch - the bill it came on, how much came in, went out and is left. Stock kept without a batch is the 'Main stock' row, so a product's rows add up to its stock on hand."],
  expiry: ["ব্যাচ অনুযায়ী মেয়াদ - কোন ব্যাচের মেয়াদ শেষ বা শেষ হতে চলেছে।", "Batches by expiry date - which are expired or about to expire."],
};
const TAB_HEAD = {
  onhand: ["হাতে স্টক - প্রতিটি প্রোডাক্ট কতটা আছে", "Stock on hand - how much of every product"],
  moving: ["মুভিং আইটেম - কোনটা দ্রুত, কোনটা ধীর, কোনটা বিক্রি নেই", "Moving Item - fast, slow and not-moving products"],
  movement: ["স্টক ইন-আউট - কী ঢুকেছে, কী বেরিয়েছে", "Stock in-out - what came in and what went out"],
  ledger: ["পণ্যের স্টক খাতা - একটি প্রোডাক্ট, বিল ধরে ধরে", "Item stock ledger - one product, bill by bill"],
  valuation: ["স্টকের দাম - মালে আটকে থাকা টাকা", "Stock value - money tied up in stock"],
  opening: ["ওপেনিং স্টক রেজিস্টার", "Opening Stock Register"],
  locations: ["র‍্যাক / ব্রাঞ্চ - মাল কোথায় আছে", "Rack / branch - where the stock sits"],
  godowns: ["ওয়্যারহাউস / গোডাউন - গোডাউন অনুযায়ী স্টক", "Warehouse / godown - stock in each godown"],
  inactive: ["বন্ধ করা আইটেম", "Deactivated items"],
  batches: ["স্টক রেজিস্টার - ব্যাচ অনুযায়ী", "Stock Register - batch wise"],
  expiry: ["ব্যাচের মেয়াদ", "Batch expiry"],
};
const MOVING_STATUS = {
  fast: ["দ্রুত", "Fast", "fast"], medium: ["মাঝারি", "Medium", "medium"], slow: ["ধীর", "Slow", "slow"], dead: ["বিক্রি নেই", "Not moving", "dead"],
};
// Summary figures wrap instead of being cut off with an ellipsis.
const SH_CSS = `
.sh-kpis { grid-template-columns: repeat(auto-fit, minmax(130px, 1fr)); }
.sh-kpis .si-kpi b { white-space: normal; overflow: visible; text-overflow: clip; overflow-wrap: anywhere; font-variant-numeric: tabular-nums; }
.sh-table { width: 100%; border-collapse: collapse; font-size: 11.5px; }
.sh-table th { text-align: left; background: #e8eef7; padding: 3px 5px; border-bottom: 1px solid #8797a9; white-space: nowrap; position: sticky; top: 0; z-index: 1; }
.sh-table td { padding: 3px 5px; border-bottom: 1px solid #e2e8f0; }
.sh-table .num { text-align: right; white-space: nowrap; font-variant-numeric: tabular-nums; }
.sh-table tfoot td { font-weight: 700; border-top: 1px solid #7d94b7; background: #f8fafc; }
.sh-table tr.is-neg td { background: #fef2f2; color: #991b1b; }
.sh-badge { display: inline-block; min-width: 64px; text-align: center; padding: 1px 8px; border-radius: 10px; font-size: 10.5px; font-weight: 700; }
.sh-badge.fast { background: #dcfce7; color: #166534; }
.sh-badge.medium { background: #dbeafe; color: #1e40af; }
.sh-badge.slow { background: #fef3c7; color: #92400e; }
.sh-badge.dead { background: #fee2e2; color: #991b1b; }
.sh-kpis .si-kpi.is-click { cursor: pointer; }
.sh-kpis .si-kpi.is-on { outline: 2px solid #2f5fa7; outline-offset: -2px; }
.sh-lbl { font-size: 11px; color: #475569; white-space: nowrap; }
.sh-help { margin: 2px 6px; padding: 4px 8px; background: #f1f6fd; border: 1px solid #c5d5ea; border-radius: 3px; font-size: 11.5px; color: #1e293b; }
.sh-table tr.is-link { cursor: pointer; }
.sh-table tr.is-link:hover td { background: #eef4ff; }
`;

export default function StockHubReport({ lang = "en", shopId, products = [], shopName = "", toast, canPrint = false, canSeeCost = false, cur = "AED",
  shop = null, user = null, profile = null, isOwner = false, canMove = false, onShopUpdated, canManageProducts = false, onProductPatched = null }) {
  const bn = lang === "bn";
  const L = (b, e) => (bn ? b : e);
  const [tab, setTab] = useState("onhand");
  const visibleTabs = useMemo(
    () => TABS.filter((t) => isOwner || !OWNER_ONLY_TABS.has(t.id)),
    [isOwner],
  );
  useEffect(() => {
    if (!isOwner && OWNER_ONLY_TABS.has(tab)) setTab("onhand");
  }, [isOwner, tab]);
  const [asOf, setAsOf] = useState(() => localDay());
  const [from, setFrom] = useState(() => daysAgo(89));
  const [movingFilter, setMovingFilter] = useState("");
  const [sortBy, setSortBy] = useState("name");
  const [to, setTo] = useState(() => localDay());
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("");
  const [onlyNegative, setOnlyNegative] = useState(false);
  const [showZero, setShowZero] = useState(false);
  const [batchInStock, setBatchInStock] = useState(false);
  const [offId, setOffId] = useState("");
  const [offReason, setOffReason] = useState("");
  const [statusBusy, setStatusBusy] = useState("");
  const [moveDetail, setMoveDetail] = useState(false);
  const [kind, setKind] = useState("");
  const [ledgerId, setLedgerId] = useState("");
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [tick, setTick] = useState(0);
  const mobile = usePmMobile();
  const rootRef = useRef(null);
  const fitH = usePmFitHeight(rootRef, mobile, tab);

  useEffect(() => {
    let cancelled = false;
    setError("");
    Promise.all([
      loadInvoiceRows(),
      offlineList(BRANCH_TRANSFER_COLLECTIONS.STOCK_BALANCES).catch(() => []),
      offlineList(BRANCH_TRANSFER_COLLECTIONS.BRANCHES).catch(() => []),
      offlineList(BRANCH_TRANSFER_COLLECTIONS.TRANSFERS).catch(() => []),
      loadBranchTransferSettings(shopId).catch(() => null),
    ]).then(([rows, bal, br, tr, bts]) => {
      if (cancelled) return;
      const mine = (list) => rowsOf(list).filter((d) => d && !d.isDeleted && (!shopId || !d.shopId || d.shopId === shopId));
      setData({ rows, balances: mine(bal), branches: mine(br), transfers: mine(tr), filePerBranch: bts?.companyFilePerBranch !== false });
    }).catch((err) => { console.warn("[S4 Stock Hub] load failed", err); if (!cancelled) setError(String(err?.message || err)); });
    return () => { cancelled = true; };
  }, [shopId, tick]);

  useEffect(() => {
    const refresh = () => { if (document.visibilityState !== "hidden") setTick((v) => v + 1); };
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => { window.removeEventListener("focus", refresh); document.removeEventListener("visibilitychange", refresh); };
  }, []);

  const day = asOf || localDay();
  const productById = useMemo(() => new Map(products.filter((p) => p?.id).map((p) => [p.id, p])), [products]);
  const movements = useMemo(() => (data ? stockMovements(products, data.rows, shopId) : null), [data, products, shopId]);
  const qtyNow = useMemo(() => (movements ? onHandAt(products, movements) : null), [movements, products]);
  const qtyAt = useMemo(() => (movements ? onHandAt(products, movements, day) : null), [movements, products, day]);

  // Same stock the product screens show; a product that disagrees with this hub is reported, never hidden.
  const mismatch = useMemo(() => {
    if (!data || !qtyNow) return [];
    const r = data.rows;
    const shop = computeStockMap(products, r.purchaseInvoices, r.salesInvoices, shopId, r.deliveryNotes, r.extras);
    const bad = [];
    shop.forEach((q, id) => { if (Math.abs(q - (qtyNow.get(id) || 0)) > 1e-6) bad.push(id); });
    return bad;
  }, [data, qtyNow, products, shopId]);

  // cost of a unit on `day` at the shop's valuation method (stockValuation.js), the same the Balance Sheet uses
  const method = valuationMethodOf(shop);
  const avgCost = useMemo(() => {
    if (!data || !canSeeCost) return new Map();
    return unitCostsAt(method, products, data.rows, { shopId, upTo: day });
  }, [data, products, shopId, day, canSeeCost, method]);
  const [savingMethod, setSavingMethod] = useState(false);
  const setMethod = async (next) => {
    if (!isOwner || savingMethod || next === method) return;
    if (!window.confirm(L(
      next === "fifo"
        ? "স্টকের মূল্য FIFO (আগে কেনা মাল আগে বিক্রি) পদ্ধতিতে হবে। লাভ-ক্ষতির ক্রয়মূল্য, ব্যালেন্স শিটের স্টক, স্টক হাব আর লেজারের স্টক এন্ট্রি সব এই পদ্ধতিতে আবার হিসাব হবে - আগের তারিখের রিপোর্টেও। সেভ করা ভাউচার বদলায় না। কোনো বছর বন্ধ করা থাকলে আবার দেখে নিন। চালাবেন?"
        : "স্টকের মূল্য আবার গড় খরচে হবে। সব রিপোর্ট গড় খরচে আবার হিসাব হবে - আগের তারিখেও। সেভ করা ভাউচার বদলায় না। চালাবেন?",
      next === "fifo"
        ? "Stock will be valued first in, first out (FIFO). Cost of goods sold, the Balance Sheet stock, the Stock Hub and the ledger's stock entries are all worked out again this way - past dates included. Saved vouchers do not change. If a year is already closed, check it again. Continue?"
        : "Stock will be valued at average cost again. Every report is worked out again at average cost - past dates included. Saved vouchers do not change. Continue?"))) return;
    setSavingMethod(true);
    try {
      const updated = await saveShopRecord(shopId, { stockValuationMethod: next }, { ownerUid: user?.uid || shop?.ownerUid });
      onShopUpdated?.(updated);
      logAudit({ shopId, user, profile, action: "edit", collection: "shops", docId: shopId, docNo: "Stock valuation", note: `Stock valuation method: ${next === "fifo" ? "FIFO" : "Average cost"}` });
      toast?.(L("স্টক মূল্যায়ন পদ্ধতি সেভ হয়েছে", "Stock valuation method saved"));
    } catch (e) { toast?.(e?.message || String(e), "err"); } finally { setSavingMethod(false); }
  };

  const categories = useMemo(() => [...new Set(products.map((p) => String(p.category || "").trim()).filter(Boolean))].sort(), [products]);
  const listed = useMemo(() => products.filter((p) => p?.id && productMatches(p, search) && (!category || String(p.category || "").trim() === category)), [products, search, category]);
  const listedIds = useMemo(() => new Set(listed.map((p) => p.id)), [listed]);

  const kindName = (k) => { const x = KIND_LABEL[k]; return x ? L(x[0], x[1]) : k; };
  const nameOf = (id) => productById.get(id)?.name || id;
  const codeOf = (id) => productById.get(id)?.code || productById.get(id)?.barcode || "";

  // On hand
  const onHandRows = useMemo(() => {
    if (!qtyAt) return [];
    const byName = (a, b) => String(a.p.name || "").localeCompare(String(b.p.name || ""));
    const valueOf = (r) => (r.qty > 0 ? r.qty * (avgCost.get(r.p.id) || 0) : 0);
    const sorter = sortBy === "neg" ? (a, b) => (b.qty < 0) - (a.qty < 0) || byName(a, b)
      : sortBy === "qtyDesc" ? (a, b) => b.qty - a.qty || byName(a, b)
        : sortBy === "valueDesc" ? (a, b) => valueOf(b) - valueOf(a) || byName(a, b)
          : byName;
    return listed.map((p) => ({ p, qty: qtyAt.get(p.id) || 0 }))
      .filter((r) => (onlyNegative ? r.qty < 0 : showZero || Math.abs(r.qty) > 1e-9))
      .sort(sorter);
  }, [qtyAt, listed, onlyNegative, showZero, sortBy, avgCost]);
  const hugeRows = useMemo(() => (qtyAt ? listed.filter((p) => Math.abs(qtyAt.get(p.id) || 0) >= HUGE_QTY) : []), [qtyAt, listed]);
  const negativeCount = useMemo(() => (qtyAt ? listed.filter((p) => (qtyAt.get(p.id) || 0) < 0).length : 0), [qtyAt, listed]);

  // Movement
  const movementIn = useMemo(() => (movements ? movements.filter((m) => listedIds.has(m.productId) && (!kind || m.kind === kind)) : []), [movements, listedIds, kind]);
  const byProduct = useMemo(() => movementByProduct(movementIn, { from, to }), [movementIn, from, to]);
  const movingRows = useMemo(() => [...byProduct.entries()].map(([id, r]) => ({ id, ...r })).sort((a, b) => b.out - a.out || b.in - a.in), [byProduct]);
  const movementLines = useMemo(() => movementIn.filter((m) => (!from || m.date >= from) && (!to || m.date <= to)), [movementIn, from, to]);
  const badRange = !!(from && to && from > to);

  // Moving Item: judged on every listed product (not only the ones that moved), stock counted as at the end of the period
  const moveEnd = to || localDay();
  const movingCost = useMemo(() => (tab === "moving" && data && canSeeCost ? unitCostsAt(method, products, data.rows, { shopId, upTo: moveEnd }) : new Map()), [tab, data, products, shopId, moveEnd, canSeeCost, method]);
  const moving = useMemo(() => {
    if (!movements || tab !== "moving" || badRange) return null;
    const res = movingItems(listed, movements, onHandAt(products, movements, moveEnd), { from, to: moveEnd, cost: canSeeCost ? movingCost : null });
    const rank = { fast: 0, medium: 1, slow: 2, dead: 3 };
    const rows = res.rows.filter((r) => !movingFilter || r.status === movingFilter)
      .sort((a, b) => rank[a.status] - rank[b.status] || (a.status === "dead" ? b.value - a.value || b.onHand - a.onHand : b.sold - a.sold));
    return { ...res, shown: rows };
  }, [movements, tab, badRange, listed, products, moveEnd, from, canSeeCost, movingCost, movingFilter]);

  // Item ledger
  const ledgerChoices = useMemo(() => listed.slice(0, 300), [listed]);
  const ledgerProduct = productById.get(ledgerId) || null;
  const ledger = useMemo(() => (movements && ledgerProduct ? itemLedger(products, movements, ledgerProduct.id, { from, to }) : null), [movements, products, ledgerProduct, from, to]);

  // Valuation
  // valBy "last": the same stock at the last purchase price - a view on this tab only, the books keep their method
  const [valBy, setValBy] = useState("books");
  const lastCost = useMemo(() => (tab === "valuation" && valBy === "last" && data && canSeeCost ? lastPurchaseCosts(products, data.rows, { shopId, upTo: day }) : null), [tab, valBy, data, products, shopId, day, canSeeCost]);
  const booksVal = useMemo(() => (qtyAt ? valuation(listed, qtyAt, avgCost) : null), [qtyAt, listed, avgCost]);
  const val = useMemo(() => (lastCost && qtyAt ? valuation(listed, qtyAt, lastCost) : booksVal), [lastCost, qtyAt, listed, booksVal]);
  const byLast = !!lastCost;
  const costLabel = byLast ? L("শেষ ক্রয়মূল্য", "Last purchase price") : L("গড় খরচ", "Avg cost");

  // Opening stock register (openingStock.js): the listed products that started with a quantity
  const opening = useMemo(() => openingStockRegister(listed), [listed]);

  // Deactivated items (products/productStatus.js): the listed products that are switched off, with today's stock
  const inactive = useMemo(() => deactivatedItems(listed, qtyNow || new Map()), [listed, qtyNow]);
  const offChoices = useMemo(() => listed.filter((p) => !isInactiveProduct(p)).slice(0, 300), [listed]);
  const setProductStatus = async (id, off) => {
    const p = productById.get(id);
    if (!canManageProducts || !p || statusBusy) return;
    const stock = qtyNow?.get(id) || 0;
    if (!window.confirm(off
      ? L(`"${p.name}" বন্ধ করবেন? নতুন বিলে আর বাছা যাবে না${Math.abs(stock) > 1e-9 ? `; হাতে ${qf(stock)} আছে, সেটা স্টকেই থাকবে` : ""}। পরে আবার চালু করা যায়।`,
        `Deactivate "${p.name}"? It can no longer be picked on new bills${Math.abs(stock) > 1e-9 ? `; ${qf(stock)} on hand stays in stock` : ""}. It can be reactivated later.`)
      : L(`"${p.name}" আবার চালু করবেন?`, `Reactivate "${p.name}"?`))) return;
    setStatusBusy(id);
    try {
      const who = { by: user?.uid || "", byName: profile?.personName || profile?.name || "" };
      const patch = off ? deactivatePatch({ ...who, reason: offReason }) : reactivatePatch(who);
      await offlinePatch("products", id, patch, p);
      onProductPatched?.(id, patch);
      logAudit({ shopId, user, profile, action: "edit", collection: "products", docId: id, docNo: p.code || "", note: `${off ? "Deactivated" : "Reactivated"}: ${p.name}${off && offReason.trim() ? ` - ${offReason.trim()}` : ""}` });
      toast?.(off ? L("প্রোডাক্ট বন্ধ করা হয়েছে", "Product deactivated") : L("প্রোডাক্ট আবার চালু হয়েছে", "Product reactivated"));
      if (off) { setOffId(""); setOffReason(""); }
      if (navigator.onLine) window.S4Offline?.syncNow?.().catch(() => {});
    } catch (e) { toast?.(e?.message || String(e), "err"); } finally { setStatusBusy(""); }
  };

  // Stock register batch wise (batchRegister.js): every batch as at the date, with the stock of that date for the main stock
  const batchReg = useMemo(() => {
    if (tab !== "batches" || !data || !qtyAt) return null;
    return batchRegister(batchStockByProduct(products, stockDocsUpTo(data.rows, day), shopId, qtyAt), listed, { inStockOnly: batchInStock, today: day });
  }, [tab, data, qtyAt, products, shopId, day, listed, batchInStock]);

  // Locations
  const branch = useMemo(() => {
    if (!data || !qtyNow) return null;
    const sold = branchSalesMap(products, data.rows.salesInvoices, data.rows.deliveryNotes, shopId);
    return branchStock(data.balances, sold, qtyNow, data.branches, { filePerBranch: data.filePerBranch });
  }, [data, qtyNow, products, shopId]);
  const branchRows = useMemo(() => (branch ? branch.rows.filter((r) => listedIds.has(r.productId)) : []), [branch, listedIds]);
  const openTransfers = useMemo(() => (data ? data.transfers.filter((t) => !CLOSED_TRANSFER.has(t.status))
    .map((t) => ({ t, qty: (t.items || []).filter((it) => !it.productId || listedIds.has(it.productId)).reduce((s, it) => s + remainingQuantityForLine(t, it), 0) }))
    .filter((x) => x.qty > 1e-9).sort((a, b) => String(b.t.createdAt || "").localeCompare(String(a.t.createdAt || ""))) : []), [data, listedIds]);
  const rackRows = useMemo(() => (qtyNow ? listed.filter((p) => String(p.rackLocation || "").trim())
    .map((p) => ({ p, ...splitRack(p.rackLocation), qty: qtyNow.get(p.id) || 0 }))
    .sort((a, b) => a.rack.localeCompare(b.rack, undefined, { numeric: true }) || a.floor.localeCompare(b.floor, undefined, { numeric: true }) || a.bin.localeCompare(b.bin, undefined, { numeric: true })) : []), [listed, qtyNow]);
  const noRack = useMemo(() => listed.filter((p) => !String(p.rackLocation || "").trim() && (qtyNow?.get(p.id) || 0) > 0).length, [listed, qtyNow]);

  // One table per tab, shared by screen totals, print and CSV.
  const sheet = () => {
    const codeCol = L("কোড", "Code"), prodCol = L("প্রোডাক্ট", "Product"), qtyCol = L("পরিমাণ", "Qty");
    if (tab === "onhand") {
      const cols = [codeCol, prodCol, L("ব্র্যান্ড", "Brand"), L("ক্যাটাগরি", "Category"), L("র‍্যাক", "Rack"), L("ইউনিট", "Unit"), qtyCol, ...(canSeeCost ? [`${L("মূল্য", "Value")} (${cur})`] : [])];
      const rows = onHandRows.map(({ p, qty }) => [p.code || p.barcode || "", p.name, p.brand || "", p.category || "", p.rackLocation || "", p.unit || "", qf(qty), ...(canSeeCost ? [qty > 0 ? money(qty * (avgCost.get(p.id) || 0)) : ""] : [])]);
      return { title: `${L("হাতে স্টক", "STOCK ON HAND")} — ${fmtDay(day)}`, cols, rows, num: [6, 7], foot: ["", `${onHandRows.length} ${L("টি প্রোডাক্ট", "products")}`, "", "", "", "", qf(onHandRows.reduce((t, r) => t + r.qty, 0)), ...(canSeeCost ? [money(onHandRows.reduce((t, r) => t + (r.qty > 0 ? r.qty * (avgCost.get(r.p.id) || 0) : 0), 0))] : [])] };
    }
    if (tab === "moving") {
      const list = moving?.shown || [];
      const cols = [codeCol, prodCol, L("অবস্থা", "Status"), L("বিক্রি", "Sold"), L("কেনা", "Bought"), L("হাতে", "On hand"), L("দিন চলবে", "Lasts (days)"), L("শেষ বিক্রি", "Last sold"), L("কত দিন বিক্রি নেই", "Days since sale"), ...(canSeeCost ? [`${L("মূল্য", "Value")} (${cur})`] : [])];
      const rows = list.map((r) => [codeOf(r.id), nameOf(r.id), L(MOVING_STATUS[r.status][0], MOVING_STATUS[r.status][1]), qf(r.sold), qf(r.bought), qf(r.onHand), r.cover == null ? "" : String(Math.round(r.cover)), fmtDay(r.lastSold), r.idleDays == null ? "" : String(r.idleDays), ...(canSeeCost ? [money(r.value)] : [])]);
      return { title: `${L("মুভিং আইটেম", "MOVING ITEMS")} — ${fmtDay(from)} - ${fmtDay(moveEnd)}`, cols, rows, num: [3, 4, 5, 6, 8, ...(canSeeCost ? [9] : [])], foot: ["", `${list.length}`, "", qf(list.reduce((t, r) => t + r.sold, 0)), "", "", "", "", "", ...(canSeeCost ? [money(list.reduce((t, r) => t + r.value, 0))] : [])] };
    }
    if (tab === "movement" && !moveDetail) {
      const cols = [codeCol, prodCol, L("ঢুকেছে", "In"), L("বেরিয়েছে", "Out"), L("নিট", "Net"), L("ডকুমেন্ট", "Docs"), L("শেষ মুভমেন্ট", "Last moved"), L("এখন হাতে", "On hand now")];
      const rows = movingRows.map((r) => [codeOf(r.id), nameOf(r.id), qf(r.in), qf(r.out), qf(r.net), String(r.docs), fmtDay(r.last), qf(qtyNow?.get(r.id) || 0)]);
      return { title: `${L("মুভিং আইটেম", "MOVING ITEMS")} — ${fmtDay(from)} - ${fmtDay(to)}`, cols, rows, num: [2, 3, 4, 5, 7], foot: ["", `${movingRows.length}`, qf(movingRows.reduce((t, r) => t + r.in, 0)), qf(movingRows.reduce((t, r) => t + r.out, 0)), qf(movingRows.reduce((t, r) => t + r.net, 0)), "", "", ""] };
    }
    if (tab === "movement") {
      const cols = [L("তারিখ", "Date"), L("ধরন", "Kind"), L("নং", "No"), L("পার্টি", "Party"), codeCol, prodCol, L("ঢুকেছে", "In"), L("বেরিয়েছে", "Out")];
      const rows = movementLines.map((m) => [fmtDay(m.date), kindName(m.kind), m.no, m.party, codeOf(m.productId), nameOf(m.productId), m.qtyIn ? qf(m.qtyIn) : "", m.qtyOut ? qf(m.qtyOut) : ""]);
      return { title: `${L("স্টক মুভমেন্ট", "STOCK MOVEMENT")} — ${fmtDay(from)} - ${fmtDay(to)}`, cols, rows, num: [6, 7], foot: ["", "", "", "", "", `${movementLines.length}`, qf(movementLines.reduce((t, m) => t + m.qtyIn, 0)), qf(movementLines.reduce((t, m) => t + m.qtyOut, 0))] };
    }
    if (tab === "ledger") {
      const cols = [L("তারিখ", "Date"), L("ধরন", "Kind"), L("নং", "No"), L("পার্টি", "Party"), L("ঢুকেছে", "In"), L("বেরিয়েছে", "Out"), L("ব্যালেন্স", "Balance")];
      if (!ledger) return { title: L("আইটেম লেজার", "ITEM LEDGER"), cols, rows: [], num: [4, 5, 6], foot: null };
      const rows = [["", "", "", L("ওপেনিং", "Opening"), "", "", qf(ledger.opening)], ...ledger.lines.map((m) => [fmtDay(m.date), kindName(m.kind), m.no, m.party, m.qtyIn ? qf(m.qtyIn) : "", m.qtyOut ? qf(m.qtyOut) : "", qf(m.balance)])];
      return { title: `${L("আইটেম লেজার", "ITEM LEDGER")} — ${fmtDay(from)} - ${fmtDay(to)}`, party: `${ledgerProduct.code || ""} ${ledgerProduct.name} (${ledgerProduct.unit || "Pcs"})`.trim(), cols, rows, num: [4, 5, 6], foot: ["", "", "", L("সমাপনী", "Closing"), qf(ledger.qtyIn), qf(ledger.qtyOut), qf(ledger.closing)] };
    }
    if (tab === "inactive") {
      const cols = [codeCol, prodCol, L("ব্র্যান্ড", "Brand"), L("ক্যাটাগরি", "Category"), L("ইউনিট", "Unit"), L("হাতে স্টক", "Stock on hand"), L("বন্ধের তারিখ", "Deactivated on"), L("করেছেন", "By"), L("কারণ", "Reason")];
      const rows = inactive.rows.map((r) => [r.code, r.name, r.brand, r.category, r.unit, qf(r.qty), fmtDay(r.date), r.by, r.reason]);
      return { title: L("বন্ধ করা আইটেম", "DEACTIVATED ITEMS"), cols, rows, num: [5], foot: ["", `${inactive.totals.count} ${L("টি প্রোডাক্ট", "products")}`, "", "", "", qf(inactive.totals.qty), "", "", ""] };
    }
    if (tab === "batches") {
      const list = batchReg?.rows || [];
      const t = batchReg?.totals;
      const cols = [codeCol, prodCol, L("ব্যাচ নং", "Batch No"), L("ক্রয়ের তারিখ", "Purchase date"), L("বিল নং", "Bill No"), L("সাপ্লায়ার", "Supplier"), L("মেয়াদ", "Expiry"),
        L("ঢুকেছে", "In"), L("বেরিয়েছে", "Out"), L("বাকি", "Stock"), ...(canSeeCost ? [`${L("ব্যাচের খরচ", "Batch cost")} (${cur})`, `${L("মূল্য", "Value")} (${cur})`] : [])];
      const rows = list.map((r) => (r.kind === "main"
        ? [r.code, r.name, L("মূল স্টক (ব্যাচ ছাড়া)", "Main stock (no batch)"), "", "", "", "", "", "", qf(r.stock), ...(canSeeCost ? ["", ""] : [])]
        : [r.code, r.name, r.batchNo, fmtDay(r.date), r.invoiceNo, r.vendor, fmtDay(r.expiry), qf(r.qtyIn), qf(r.qtyOut), qf(r.stock), ...(canSeeCost ? [r.cost ? money(r.cost) : "", r.stock > 0 ? money(r.value) : ""] : [])]));
      return { title: `${L("স্টক রেজিস্টার - ব্যাচ অনুযায়ী", "STOCK REGISTER - BATCH WISE")} — ${fmtDay(day)}`, cols, rows, num: [7, 8, 9, 10, 11],
        foot: t ? ["", `${t.products} ${L("টি প্রোডাক্ট", "products")}`, `${t.batches} ${L("টি ব্যাচ", "batches")}`, "", "", "", "", qf(t.qtyIn), qf(t.qtyOut), qf(t.stock), ...(canSeeCost ? ["", money(t.value)] : [])] : null };
    }
    if (tab === "opening") {
      const cols = [codeCol, prodCol, L("ব্র্যান্ড", "Brand"), L("ক্যাটাগরি", "Category"), L("ইউনিট", "Unit"), L("ওয়্যারহাউস", "Warehouse"), L("র‍্যাক", "Rack"), L("ওপেনিং পরিমাণ", "Opening qty"),
        ...(canSeeCost ? [`${L("ওপেনিং রেট", "Opening rate")} (${cur})`, `${L("মূল্য", "Value")} (${cur})`] : [])];
      const rows = opening.rows.map((r) => [r.code, r.name, r.brand, r.category, r.unit, r.warehouse, r.rack, qf(r.qty),
        ...(canSeeCost ? [r.rate ? money(r.rate) : "", r.qty > 0 ? money(r.value) : L("মাইনাস", "negative")] : [])]);
      return { title: L("ওপেনিং স্টক রেজিস্টার", "OPENING STOCK REGISTER"), cols, rows, num: [7, 8, 9],
        foot: ["", `${opening.totals.count} ${L("টি প্রোডাক্ট", "products")}`, "", "", "", "", "", qf(opening.totals.qty), ...(canSeeCost ? ["", money(opening.totals.value)] : [])] };
    }
    if (tab === "valuation") {
      const cols = [codeCol, prodCol, L("ক্যাটাগরি", "Category"), qtyCol, `${costLabel} (${cur})`, `${L("মূল্য", "Value")} (${cur})`];
      const rows = (val?.rows || []).map((r) => [r.code, r.name, r.category, qf(r.qty), r.qty > 0 ? money(r.cost) : "", r.qty > 0 ? money(r.value) : L("মাইনাস", "negative")]);
      return { title: `${L("স্টকের মূল্য", "STOCK VALUATION")}${byLast ? ` (${L("শেষ ক্রয়মূল্যে", "AT LAST PURCHASE PRICE")})` : ""} — ${fmtDay(day)}`, cols, rows, num: [3, 4, 5], foot: ["", `${rows.length}`, "", "", "", money(val?.total || 0)] };
    }
    const cols = [L("ব্রাঞ্চ", "Branch"), codeCol, prodCol, L("পাঠানো / রিসিভ", "Received"), L("ব্রাঞ্চে বিক্রি", "Sold at branch"), L("ব্রাঞ্চে এখন", "At branch now")];
    const rows = branchRows.map((r) => [r.branchName, codeOf(r.productId), nameOf(r.productId), qf(r.received), qf(r.sold), qf(r.current)]);
    const rackPart = rackRows.map((r) => [`${L("র‍্যাক", "Rack")} ${[r.rack, r.floor, r.bin].filter(Boolean).join(" / ")}`, r.p.code || "", r.p.name, "", "", qf(r.qty)]);
    return { title: L("র‍্যাক / ব্রাঞ্চ স্টক", "RACK / BRANCH STOCK"), cols, rows: [...rows, ...(rows.length && rackPart.length ? [["", "", "", "", "", ""]] : []), ...rackPart], num: [3, 4, 5], foot: null };
  };

  const print = () => {
    const s = sheet();
    printWithSettings(generateStatementHTML({
      shopName, title: s.title.toUpperCase(), subtitle: search || category ? [search, category].filter(Boolean).join(" · ") : "", partyLine: s.party || "",
      cols: s.cols.map((label, i) => ({ label, align: s.num.includes(i) ? "right" : undefined })), rows: s.rows, ...(s.foot ? { foot: s.foot } : {}),
    }), { lang });
  };
  const exportCsv = async () => {
    const s = sheet();
    const text = "\uFEFF" + [s.cols, ...s.rows, ...(s.foot ? [s.foot] : [])].map((r) => r.map((c) => csvCell(String(c ?? "").trim())).join(",")).join("\r\n");
    try { await saveTextFile(tab === "opening" ? "opening-stock-register.csv" : tab === "inactive" ? "deactivated-items.csv" : `stock-${tab}-${tab === "onhand" || tab === "valuation" || tab === "batches" ? day : `${from || "start"}_${to || "today"}`}.csv`, text); } catch (e) { toast?.(e.message || String(e), "err"); }
  };

  const openLedger = (id) => { setLedgerId(id); setTab("ledger"); };
  const kpi = (label, value, color, onClick = null, active = false) => (
    <div className={`si-kpi${onClick ? " is-click" : ""}${active ? " is-on" : ""}`} title={`${label}: ${value}`} onClick={onClick || undefined}><span>{label}</span><b style={{ color }}>{value}</b></div>
  );
  const usesAsOf = tab === "onhand" || tab === "valuation" || tab === "godowns" || tab === "batches" || tab === "expiry";
  const usesRange = tab === "movement" || tab === "ledger" || tab === "moving";
  const tabTitle = (() => { const x = TABS.find((t) => t.id === tab); return x ? (bn ? x.bn : x.en) : ""; })();
  const showMethod = canSeeCost && (tab === "onhand" || tab === "moving" || tab === "valuation" || tab === "godowns");
  const ready = !!movements;
  // batches with their expiry (batchStock.js), only for the products that have batches
  const batchMap = useMemo(() => (data?.rows ? batchStockByProduct(products, stockDocsUpTo(data.rows, day), shopId, new Map()) : new Map()), [data, products, shopId, day]);
  const hasExpiry = useMemo(() => [...batchMap.values()].some((info) => info.batches.some((b) => b.expiry)), [batchMap]);
  const warn = { color: "#b45309", fontWeight: 700, marginTop: 3 };
  const tableBox = { overflow: "auto", maxHeight: mobile ? undefined : 460 };

  return (
    <div ref={rootRef} className="si-root" style={fitH ? { height: fitH } : undefined}>
      <style>{PM_CSS}</style>
      <style>{SI_CSS}</style>
      <style>{SH_CSS}</style>
      <div className="pm-reference-title">
        <strong> {TAB_HEAD[tab] ? L(TAB_HEAD[tab][0], TAB_HEAD[tab][1]) : tabTitle}</strong>
        <span>{usesAsOf ? `${L("পর্যন্ত", "As at")} ${fmtDay(day)}` : usesRange ? `${fmtDay(from) || L("শুরু", "Start")} — ${fmtDay(to) || L("আজ", "Today")}` : L("এখন", "Now")}</span>
      </div>
      {TAB_HELP[tab] && <div className="sh-help">{L(TAB_HELP[tab][0], TAB_HELP[tab][1])}</div>}
      <div className="si-toolbar">
        <div className="si-pills">
          {visibleTabs.filter((t) => t.id !== "expiry" || hasExpiry || tab === "expiry").map((t) => (
            <button key={t.id} type="button" className={`pm-btn-secondary${tab === t.id ? " is-active" : ""}`} onClick={() => setTab(t.id)}>{bn ? t.bn : t.en}</button>
          ))}
        </div>
        <span className="si-toolbar-gap" />
        {canPrint && tab !== "godowns" && tab !== "expiry" && (tab !== "valuation" || canSeeCost) && <button type="button" className="pm-btn pm-btn--primary" onClick={print} disabled={!ready || (tab === "ledger" && !ledger)}> {L("প্রিন্ট", "Print")}</button>}
        {canPrint && tab !== "godowns" && tab !== "expiry" && (tab !== "valuation" || canSeeCost) && <button type="button" className="pm-btn-secondary" onClick={exportCsv} disabled={!ready || (tab === "ledger" && !ledger)}> Excel</button>}
        <button type="button" className="pm-btn-secondary" onClick={() => setTick((v) => v + 1)}> {L("রিফ্রেশ", "Refresh")}</button>
        {canSeeCost && tab === "valuation" && (
          <>
            <span className="sh-lbl">{L("মূল্য দেখুন:", "Value at:")}</span>
            <select className="pm-input" style={{ width: 240 }} value={valBy} onChange={(e) => setValBy(e.target.value)} aria-label="Value at"
              title={L("শেষ ক্রয়মূল্যে দেখা শুধু এই ট্যাবের জন্য; লাভ-ক্ষতি, Balance Sheet আর খাতা বইয়ের নিয়মেই থাকে", "The last purchase price is a view on this tab only; the P&L, Balance Sheet and ledger keep the books' method")}>
              <option value="books">{L("হিসাবের বইয়ের খরচ", "Books cost")}</option>
              <option value="last">{L("শেষ ক্রয়মূল্য (শুধু দেখা)", "Last purchase price (view only)")}</option>
            </select>
          </>
        )}
        {showMethod && (
          <>
            <span className="sh-lbl" title={L("স্টকের টাকার মূল্য কোন খরচ ধরে হিসাব হবে", "Which cost is used to put a money value on the stock")}>{L("মূল্য ধরার নিয়ম:", "Value method:")}</span>
            <select className="pm-input" style={{ width: 150 }} value={method} disabled={!isOwner || savingMethod} onChange={(e) => setMethod(e.target.value)}
              title={isOwner ? L("স্টকের টাকার মূল্য গড় খরচে না FIFO-তে হবে (মালিক বদলাতে পারেন; সব রিপোর্টে একই হবে)", "Average cost or FIFO for the money value of stock (the owner can change it; every report follows)") : L("শুধু মালিক বদলাতে পারেন", "Only the owner can change it")}>
              <option value="average">{L("গড় খরচ", "Average cost")}</option>
              <option value="fifo">{L("FIFO (আগে কেনা আগে বিক্রি)", "FIFO (first in, first out)")}</option>
            </select>
          </>
        )}
      </div>
      {canSeeCost && method === "fifo" && (
        <div className="si-hint" style={{ margin: "2px 6px" }}>
          {L("স্টকের মূল্য FIFO: আগে কেনা মাল আগে বের হয় ধরে হিসাব। হাতে থাকা মালের মূল্য = শেষের দিকে কেনা লেয়ারের খরচ। লাভ-ক্ষতি, ব্যালেন্স শিট আর লেজার একই পদ্ধতিতে।",
            "Stock is valued FIFO: what was bought first leaves first, so stock on hand carries the cost of the latest layers. The P&L, Balance Sheet and ledger use the same method.")}
        </div>
      )}
      <div className="si-toolbar">
        <input className="pm-input" style={{ width: mobile ? "100%" : 220 }} value={search} onChange={(e) => setSearch(e.target.value)} placeholder={L("কোড, নাম, ব্র্যান্ড বা র‍্যাক", "Code, name, brand or rack")} />
        {categories.length > 0 && (
          <select className="pm-input" style={{ width: mobile ? "100%" : 160 }} value={category} onChange={(e) => setCategory(e.target.value)}>
            <option value="">{L("সব ক্যাটাগরি", "All categories")}</option>
            {categories.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
        )}
        {tab === "moving" && (
          <select className="pm-input" style={{ width: mobile ? "100%" : 190 }} value={movingFilter} onChange={(e) => setMovingFilter(e.target.value)} title={L("কোন ধরনের প্রোডাক্ট দেখবেন", "Which kind of product to show")}>
            <option value="">{L("সব অবস্থা", "All kinds")}</option>
            {Object.keys(MOVING_STATUS).map((k) => <option key={k} value={k}>{L(MOVING_STATUS[k][0], MOVING_STATUS[k][1])}</option>)}
          </select>
        )}
        {tab === "batches" && (
          <label className="pm-btn-secondary" style={{ display: "inline-flex", alignItems: "center", gap: 4, cursor: "pointer" }}>
            <input type="checkbox" checked={batchInStock} onChange={(e) => setBatchInStock(e.target.checked)} /> {L("শুধু যেগুলোতে মাল আছে", "In stock only")}
          </label>
        )}
        {tab === "onhand" && (
          <>
            <select className="pm-input" style={{ width: mobile ? "100%" : 170 }} value={sortBy} onChange={(e) => setSortBy(e.target.value)} title={L("সাজানোর নিয়ম", "Sort order")}>
              <option value="name">{L("সাজান: নাম", "Sort: name")}</option>
              <option value="neg">{L("সাজান: মাইনাস আগে", "Sort: negative first")}</option>
              <option value="qtyDesc">{L("সাজান: বেশি পরিমাণ আগে", "Sort: largest qty first")}</option>
              {canSeeCost && <option value="valueDesc">{L("সাজান: বেশি মূল্য আগে", "Sort: highest value first")}</option>}
            </select>
            <label className="pm-btn-secondary" style={{ display: "inline-flex", alignItems: "center", gap: 4, cursor: "pointer" }}>
              <input type="checkbox" checked={onlyNegative} onChange={(e) => setOnlyNegative(e.target.checked)} /> {L("শুধু মাইনাস", "Negative only")}
            </label>
            <label className="pm-btn-secondary" style={{ display: "inline-flex", alignItems: "center", gap: 4, cursor: "pointer" }}>
              <input type="checkbox" checked={showZero} onChange={(e) => setShowZero(e.target.checked)} /> {L("শূন্যও দেখান", "Show zero")}
            </label>
          </>
        )}
        {tab === "movement" && (
          <>
            <select className="pm-input" style={{ width: mobile ? "100%" : 160 }} value={kind} onChange={(e) => setKind(e.target.value)}>
              <option value="">{L("সব ধরন", "All kinds")}</option>
              {Object.keys(KIND_LABEL).map((k) => <option key={k} value={k}>{kindName(k)}</option>)}
            </select>
            <label className="pm-btn-secondary" style={{ display: "inline-flex", alignItems: "center", gap: 4, cursor: "pointer" }}>
              <input type="checkbox" checked={moveDetail} onChange={(e) => setMoveDetail(e.target.checked)} /> {L("প্রতিটি ডকুমেন্ট", "Each document")}
            </label>
          </>
        )}
        {tab === "ledger" && (
          <select className="pm-input" style={{ width: mobile ? "100%" : 260 }} value={ledgerId} onChange={(e) => setLedgerId(e.target.value)}>
            <option value="">{L("প্রোডাক্ট বাছুন", "Choose a product")}{listed.length > ledgerChoices.length ? ` (${L("খুঁজে কমান", "search to narrow")})` : ""}</option>
            {ledgerProduct && !ledgerChoices.includes(ledgerProduct) && <option value={ledgerProduct.id}>{ledgerProduct.code} {ledgerProduct.name}</option>}
            {ledgerChoices.map((p) => <option key={p.id} value={p.id}>{[p.code, p.name].filter(Boolean).join("  ")}</option>)}
          </select>
        )}
        <span className="si-toolbar-gap" />
        {usesAsOf && (
          <>
            <button type="button" className={`pm-btn-secondary${day === localDay() ? " is-active" : ""}`} onClick={() => setAsOf(localDay())}>{L("আজ", "Today")}</button>
            <DateField className="pm-input" style={{ width: mobile ? "48%" : 130 }} value={asOf} onChange={(e) => setAsOf(e.target.value)} title={L("যে তারিখ পর্যন্ত", "As at date")} />
          </>
        )}
        {usesRange && (
          <>
            <button type="button" className={`pm-btn-secondary${from === daysAgo(29) && to === localDay() ? " is-active" : ""}`} onClick={() => { setFrom(daysAgo(29)); setTo(localDay()); }}>{L("৩০ দিন", "30 days")}</button>
            <button type="button" className={`pm-btn-secondary${from === daysAgo(89) && to === localDay() ? " is-active" : ""}`} onClick={() => { setFrom(daysAgo(89)); setTo(localDay()); }}>{L("৯০ দিন", "90 days")}</button>
            <button type="button" className={`pm-btn-secondary${from === daysAgo(364) && to === localDay() ? " is-active" : ""}`} onClick={() => { setFrom(daysAgo(364)); setTo(localDay()); }}>{L("১ বছর", "1 year")}</button>
            <button type="button" className={`pm-btn-secondary${from === monthStart() && to === localDay() ? " is-active" : ""}`} onClick={() => { setFrom(monthStart()); setTo(localDay()); }}>{L("এই মাস", "This month")}</button>
            <button type="button" className={`pm-btn-secondary${!from && !to ? " is-active" : ""}`} onClick={() => { setFrom(""); setTo(""); }}>{L("সব সময়", "All time")}</button>
            <DateField className="pm-input" style={{ width: mobile ? "calc(50% - 2px)" : 120, borderColor: badRange ? "#b91c1c" : undefined }} value={from} onChange={(e) => setFrom(e.target.value)} />
            <DateField className="pm-input" style={{ width: mobile ? "calc(50% - 2px)" : 120, borderColor: badRange ? "#b91c1c" : undefined }} value={to} onChange={(e) => setTo(e.target.value)} />
          </>
        )}
      </div>

      {ready && (
        <div className="si-kpis sh-kpis">
          {tab === "onhand" && <>
            {kpi(onlyNegative ? L("মাইনাস প্রোডাক্ট", "Negative products") : showZero ? L("তালিকায় প্রোডাক্ট", "Products listed") : L("স্টকে থাকা প্রোডাক্ট", "Products in stock"), String(onHandRows.length))}
            {kpi(L("মোট পরিমাণ (সব ইউনিট মিলিয়ে)", "Total qty (all units)"), qf(onHandRows.reduce((t, r) => t + Math.max(0, r.qty), 0)))}
            {kpi(L("মাইনাস স্টক (ক্লিক করে দেখুন)", "Negative stock (click to filter)"), String(negativeCount), negativeCount ? "#b91c1c" : "#15803d", () => setOnlyNegative((v) => !v), onlyNegative)}
            {canSeeCost && val && kpi(L("স্টকের মূল্য", "Stock value"), `${cur} ${money(val.total)}`, "#15803d")}
          </>}
          {tab === "moving" && moving && <>
            {kpi(L("দ্রুত", "Fast"), String(moving.counts.fast), "#166534", () => setMovingFilter((v) => (v === "fast" ? "" : "fast")), movingFilter === "fast")}
            {kpi(L("মাঝারি", "Medium"), String(moving.counts.medium), "#1e40af", () => setMovingFilter((v) => (v === "medium" ? "" : "medium")), movingFilter === "medium")}
            {kpi(L("ধীর", "Slow"), String(moving.counts.slow), "#92400e", () => setMovingFilter((v) => (v === "slow" ? "" : "slow")), movingFilter === "slow")}
            {kpi(L("বিক্রি নেই (পড়ে থাকা)", "Not moving (dead stock)"), String(moving.counts.dead), moving.counts.dead ? "#b91c1c" : "#15803d", () => setMovingFilter((v) => (v === "dead" ? "" : "dead")), movingFilter === "dead")}
            {canSeeCost && kpi(L("পড়ে থাকা মালের মূল্য", "Dead stock value"), `${cur} ${money(moving.deadValue)}`, moving.deadValue ? "#b91c1c" : undefined)}
          </>}
          {tab === "movement" && <>
            {kpi(L("যে প্রোডাক্ট নড়েছে", "Products moved"), String(movingRows.length))}
            {kpi(L("ঢুকেছে", "Qty in"), qf(movingRows.reduce((t, r) => t + r.in, 0)), "#15803d")}
            {kpi(L("বেরিয়েছে", "Qty out"), qf(movingRows.reduce((t, r) => t + r.out, 0)), "#b91c1c")}
            {kpi(L("ডকুমেন্ট লাইন", "Document lines"), String(movementLines.length))}
          </>}
          {tab === "ledger" && ledger && <>
            {kpi(L("ওপেনিং", "Opening"), qf(ledger.opening))}
            {kpi(L("ঢুকেছে", "In"), qf(ledger.qtyIn), "#15803d")}
            {kpi(L("বেরিয়েছে", "Out"), qf(ledger.qtyOut), "#b91c1c")}
            {kpi(L("সমাপনী", "Closing"), qf(ledger.closing), ledger.closing < 0 ? "#b91c1c" : undefined)}
            {kpi(L("এখন হাতে", "On hand now"), qf(qtyNow?.get(ledgerProduct.id) || 0))}
          </>}
          {tab === "inactive" && <>
            {kpi(L("বন্ধ করা প্রোডাক্ট", "Deactivated products"), String(inactive.totals.count))}
            {kpi(L("যেগুলোতে এখনো স্টক", "Still holding stock"), String(inactive.totals.withStock), inactive.totals.withStock ? "#b45309" : undefined)}
            {kpi(L("তাদের মোট স্টক", "Their stock on hand"), qf(inactive.totals.qty))}
          </>}
          {tab === "batches" && batchReg && <>
            {kpi(L("ব্যাচ", "Batches"), `${batchReg.totals.batches} (${L("মাল আছে", "in stock")} ${batchReg.totals.inStock})`)}
            {kpi(L("প্রোডাক্ট", "Products"), String(batchReg.totals.products))}
            {kpi(L("ঢুকেছে / বেরিয়েছে", "In / Out"), `${qf(batchReg.totals.qtyIn)} / ${qf(batchReg.totals.qtyOut)}`)}
            {kpi(L("বাকি (মূল স্টক সহ)", "Stock (with main stock)"), qf(batchReg.totals.stock))}
            {canSeeCost && kpi(L("ব্যাচের মূল্য", "Batch value"), `${cur} ${money(batchReg.totals.value)}`, "#15803d")}
            {kpi(L("মেয়াদ শেষ, মাল আছে", "Expired, in stock"), String(batchReg.totals.expired), batchReg.totals.expired ? "#b91c1c" : undefined)}
          </>}
          {tab === "opening" && <>
            {kpi(L("প্রোডাক্ট", "Products"), String(opening.totals.count))}
            {kpi(L("মোট ওপেনিং পরিমাণ", "Total opening qty"), qf(opening.totals.qty))}
            {canSeeCost && kpi(L("ওপেনিং স্টকের মূল্য", "Opening stock value"), `${cur} ${money(opening.totals.value)}`, "#15803d")}
            {canSeeCost && kpi(L("রেট নেই", "No rate"), String(opening.totals.unpriced), opening.totals.unpriced ? "#b45309" : undefined)}
            {kpi(L("মাইনাস ওপেনিং", "Negative opening"), String(opening.totals.negative), opening.totals.negative ? "#b91c1c" : undefined)}
          </>}
          {tab === "valuation" && val && <>
            {canSeeCost && kpi(byLast ? L("মোট মূল্য (শেষ ক্রয়মূল্যে)", "Total value (last purchase price)") : L("মোট মূল্য (গড় খরচে)", "Total value (average cost)"), `${cur} ${money(val.total)}`, "#15803d")}
            {canSeeCost && byLast && booksVal && kpi(L("হিসাবের বইয়ের মূল্য থেকে পার্থক্য", "Difference from the books' value"), `${cur} ${money(val.total - booksVal.total)}`, Math.abs(val.total - booksVal.total) >= 0.005 ? "#b45309" : undefined)}
            {kpi(L("প্রোডাক্ট", "Products"), String(val.rows.length))}
            {kpi(L("ক্রয়মূল্য নেই", "No purchase cost"), String(val.unpriced), val.unpriced ? "#b45309" : undefined)}
            {kpi(L("মাইনাস (মূল্য ধরা হয়নি)", "Negative (not valued)"), String(val.negative), val.negative ? "#b91c1c" : undefined)}
          </>}
          {tab === "locations" && branch && <>
            {kpi(L("ব্রাঞ্চ", "Branches"), String(data.branches.length))}
            {kpi(L("ব্রাঞ্চে মোট", "Qty at branches"), qf(branchRows.reduce((t, r) => t + Math.max(0, r.current), 0)))}
            {kpi(L("পথে থাকা ট্রান্সফার", "Open transfers"), String(openTransfers.length))}
            {kpi(L("র‍্যাক ছাড়া (স্টক আছে)", "In stock, no rack"), String(noRack), noRack ? "#b45309" : undefined)}
          </>}
        </div>
      )}

      <div className="si-body">
        {error && <div className="si-paid-box is-due">{L("ডেটা পড়া যায়নি: ", "Could not load: ")}{error}</div>}
        {ready && tab === "expiry" && (
          <BatchExpiryPanel lang={lang} shopId={shopId} shop={shop} user={user} profile={profile} isOwner={isOwner} canPrint={canPrint} canSeeCost={canSeeCost}
            products={products} batchMap={batchMap} day={day} cur={cur} toast={toast} shopName={shopName} onShopUpdated={onShopUpdated} filterIds={search || category ? listedIds : null} />
        )}
        {ready && tab === "godowns" && (
          <GodownsPanel lang={lang} shopId={shopId} shop={shop} user={user} profile={profile} isOwner={isOwner} canMove={canMove} canPrint={canPrint} canSeeCost={canSeeCost}
            products={products} movements={movements} avgCost={avgCost} day={day} cur={cur} toast={toast} shopName={shopName} onShopUpdated={onShopUpdated} filterIds={search || category ? listedIds : null} />
        )}
        {badRange && usesRange && <div className="si-paid-box is-due">{L("শুরুর তারিখ শেষের তারিখের পরে — তারিখ ঠিক করুন", "The start date is after the end date — fix the dates")}</div>}
        {mismatch.length > 0 && (
          <div className="si-paid-box is-due">{L(`${mismatch.length}টি প্রোডাক্টের হিসাব প্রোডাক্ট পেজের স্টকের সাথে মেলেনি: ${mismatch.slice(0, 5).map(nameOf).join(", ")}`, `${mismatch.length} product(s) do not agree with the stock on the product screen: ${mismatch.slice(0, 5).map(nameOf).join(", ")}`)}</div>
        )}
        {tab === "onhand" && hugeRows.length > 0 && (
          <div className="si-paid-box is-due">{L(
            `${hugeRows.length}টি প্রোডাক্টের পরিমাণ অস্বাভাবিক বড় (১ কোটি বা বেশি): ${hugeRows.slice(0, 3).map((p) => `${p.name} = ${qf(qtyAt.get(p.id))}`).join(", ")}। সম্ভবত ওপেনিং স্টকে ভুল সংখ্যা বসেছে - প্রোডাক্ট মাস্টারে দেখুন। এতে 'মোট পরিমাণ' ভুল দেখাচ্ছে।`,
            `${hugeRows.length} product(s) have an unusually large quantity (10 million or more): ${hugeRows.slice(0, 3).map((p) => `${p.name} = ${qf(qtyAt.get(p.id))}`).join(", ")}. Most likely a wrong opening stock - check the Product Master. It also throws off the total quantity.`)}</div>
        )}
        {!ready && !error && <div className="si-empty">{L("লোড হচ্ছে…", "Loading…")}</div>}

        {ready && tab === "moving" && !badRange && moving && (
          <fieldset className="pm-panel" style={{ margin: 0 }}>
            <legend className="pm-panel-legend">{L("মুভিং আইটেম", "Moving Item")} — {fmtDay(moving.period.from)} {L("থেকে", "to")} {fmtDay(moving.period.to)} ({moving.period.days} {L("দিন", "days")})</legend>
            <div className="si-panel-body" style={tableBox}>
              <table className="sh-table">
                <thead><tr>
                  <th>{L("কোড", "Code")}</th><th>{L("প্রোডাক্ট", "Product")}</th><th>{L("অবস্থা", "Status")}</th>
                  <th className="num" title={L("সময়ের মধ্যে বিক্রি ও ডেলিভারি, সেলস রিটার্ন বাদে", "Sales and deliveries in the period, less sales returns")}>{L("বিক্রি", "Sold")}</th>
                  {!mobile && <th className="num">{L("কেনা", "Bought")}</th>}
                  <th className="num">{L("হাতে", "On hand")}</th>
                  <th className="num" title={L("হাতের মাল এই বিক্রির হারে কত দিন চলবে", "How many days the stock on hand lasts at this sales rate")}>{L("দিন চলবে", "Lasts (days)")}</th>
                  {!mobile && <th>{L("শেষ বিক্রি", "Last sold")}</th>}
                  {!mobile && <th className="num">{L("কত দিন বিক্রি নেই", "Days since sale")}</th>}
                  {canSeeCost && <th className="num">{L("মূল্য", "Value")}</th>}
                </tr></thead>
                <tbody>
                  {moving.shown.map((r) => {
                    const p = productById.get(r.id);
                    return (
                      <tr key={r.id} className={`is-link${r.onHand < 0 ? " is-neg" : ""}`} onClick={() => openLedger(r.id)} title={L("আইটেম লেজার খুলুন", "Open item ledger")}>
                        <td>{codeOf(r.id)}</td><td>{nameOf(r.id)}</td>
                        <td><span className={`sh-badge ${r.status}`}>{L(MOVING_STATUS[r.status][0], MOVING_STATUS[r.status][1])}</span></td>
                        <td className="num" style={{ fontWeight: 700 }}>{r.sold ? qf(r.sold) : "-"}</td>
                        {!mobile && <td className="num">{r.bought ? qf(r.bought) : "-"}</td>}
                        <td className="num">{qf(r.onHand)} <span style={{ color: "#64748b" }}>{p?.unit || ""}</span></td>
                        <td className="num">{r.cover == null ? "-" : Math.round(r.cover)}</td>
                        {!mobile && <td>{r.lastSold ? fmtDay(r.lastSold) : L("কখনো না", "Never")}</td>}
                        {!mobile && <td className="num">{r.idleDays == null ? "-" : r.idleDays}</td>}
                        {canSeeCost && <td className="num">{r.onHand > 0 ? money(r.value) : ""}</td>}
                      </tr>
                    );
                  })}
                  {!moving.shown.length && <tr><td colSpan={10} className="si-empty">{L("এই বাছাইয়ে কোনো প্রোডাক্ট নেই", "No product in this selection")}</td></tr>}
                </tbody>
                {moving.shown.length > 0 && (
                  <tfoot><tr>
                    <td colSpan={3}>{L("মোট", "Total")} - {moving.shown.length} {L("টি প্রোডাক্ট", "products")}</td>
                    <td className="num">{qf(moving.shown.reduce((t, r) => t + r.sold, 0))}</td>
                    <td colSpan={mobile ? 2 : 5} />
                    {canSeeCost && <td className="num">{money(moving.shown.reduce((t, r) => t + r.value, 0))}</td>}
                  </tr></tfoot>
                )}
              </table>
            </div>
          </fieldset>
        )}
        {ready && tab === "moving" && !badRange && moving && (
          <div className="si-note">{L(
            `কীভাবে ভাগ হয়: বিক্রি = সময়ের মধ্যে বিক্রি + ডেলিভারি নোট, সেলস রিটার্ন বাদে। দিন চলবে = হাতের মাল ÷ দিনে গড় বিক্রি। দ্রুত = ${MOVING_FAST_DAYS} দিনের মধ্যে ফুরাবে; মাঝারি = ${MOVING_FAST_DAYS + 1} থেকে ${MOVING_SLOW_DAYS} দিন; ধীর = ${MOVING_SLOW_DAYS} দিনের বেশি লাগবে; বিক্রি নেই = মাল আছে কিন্তু এই সময়ে একটাও বিক্রি হয়নি। সময় বাড়ালে বা কমালে ভাগ বদলাবে। স্টকে নেই এবং বিক্রিও নেই এমন প্রোডাক্ট এখানে আসে না।`,
            `How products are grouped: Sold = sales + delivery notes in the period, less sales returns. Lasts = stock on hand ÷ average sales per day. Fast = runs out within ${MOVING_FAST_DAYS} days; Medium = ${MOVING_FAST_DAYS + 1} to ${MOVING_SLOW_DAYS} days; Slow = more than ${MOVING_SLOW_DAYS} days; Not moving = stock on hand but nothing sold in the period. Change the period and the groups change. Products with no stock and no sale are not listed.`)}</div>
        )}

        {ready && tab === "onhand" && (
          <fieldset className="pm-panel" style={{ margin: 0 }}>
            <legend className="pm-panel-legend">{L("হাতে স্টক", "Stock on hand")} — {fmtDay(day)}</legend>
            <div className="si-panel-body" style={tableBox}>
              <table className="sh-table">
                <thead><tr>
                  <th>{L("কোড", "Code")}</th><th>{L("প্রোডাক্ট", "Product")}</th>{!mobile && <th>{L("ব্র্যান্ড", "Brand")}</th>}{!mobile && <th>{L("ক্যাটাগরি", "Category")}</th>}{!mobile && <th>{L("র‍্যাক", "Rack")}</th>}
                  <th className="num">{L("পরিমাণ", "Qty")}</th>{canSeeCost && <th className="num">{L("গড় খরচ", "Unit cost")}</th>}{canSeeCost && <th className="num">{L("মূল্য", "Value")}</th>}
                </tr></thead>
                <tbody>
                  {onHandRows.map(({ p, qty }) => (
                    <tr key={p.id} className={`is-link${qty < 0 ? " is-neg" : ""}`} onClick={() => openLedger(p.id)} title={L("আইটেম লেজার খুলুন", "Open item ledger")}>
                      <td>{p.code || p.barcode || ""}</td><td>{p.name}</td>{!mobile && <td>{p.brand || ""}</td>}{!mobile && <td>{p.category || ""}</td>}{!mobile && <td>{p.rackLocation || ""}</td>}
                      <td className="num" style={{ fontWeight: 700 }}>{qf(qty)} <span style={{ color: "#64748b", fontWeight: 400 }}>{p.unit || ""}</span></td>
                      {canSeeCost && <td className="num" style={{ color: qty > 0 && !avgCost.get(p.id) ? "#b45309" : undefined }}>{qty > 0 ? money(avgCost.get(p.id) || 0) : ""}</td>}
                      {canSeeCost && <td className="num">{qty > 0 ? money(qty * (avgCost.get(p.id) || 0)) : ""}</td>}
                    </tr>
                  ))}
                  {!onHandRows.length && <tr><td colSpan={9} className="si-empty">{onlyNegative ? L("কোনো মাইনাস স্টক নেই", "No negative stock") : L("কিছু নেই", "Nothing")}</td></tr>}
                </tbody>
                {onHandRows.length > 0 && (
                  <tfoot><tr>
                    <td colSpan={mobile ? 2 : 5}>{L("মোট", "Total")} - {onHandRows.length} {L("টি প্রোডাক্ট", "products")}</td>
                    <td className="num">{qf(onHandRows.reduce((t, r) => t + r.qty, 0))}</td>
                    {canSeeCost && <td />}
                    {canSeeCost && <td className="num">{money(onHandRows.reduce((t, r) => t + (r.qty > 0 ? r.qty * (avgCost.get(r.p.id) || 0) : 0), 0))}</td>}
                  </tr></tfoot>
                )}
              </table>
            </div>
          </fieldset>
        )}

        {ready && tab === "movement" && !badRange && (
          <fieldset className="pm-panel" style={{ margin: 0 }}>
            <legend className="pm-panel-legend">{moveDetail ? L("প্রতিটি ডকুমেন্ট", "Each document") : L("প্রোডাক্ট অনুযায়ী ইন-আউট (বেশি বেরিয়েছে আগে)", "In-out by product (most out first)")}</legend>
            <div className="si-panel-body" style={tableBox}>
              {!moveDetail ? (
                <table className="sh-table">
                  <thead><tr><th>{L("কোড", "Code")}</th><th>{L("প্রোডাক্ট", "Product")}</th><th className="num">{L("ঢুকেছে", "In")}</th><th className="num">{L("বেরিয়েছে", "Out")}</th><th className="num">{L("নিট", "Net")}</th>{!mobile && <th>{L("শেষ মুভমেন্ট", "Last moved")}</th>}<th className="num">{L("এখন হাতে", "On hand")}</th></tr></thead>
                  <tbody>
                    {movingRows.map((r) => (
                      <tr key={r.id} className={`is-link${(qtyNow?.get(r.id) || 0) < 0 ? " is-neg" : ""}`} onClick={() => openLedger(r.id)} title={L("আইটেম লেজার খুলুন", "Open item ledger")}>
                        <td>{codeOf(r.id)}</td><td>{nameOf(r.id)}</td><td className="num">{qf(r.in)}</td><td className="num">{qf(r.out)}</td>
                        <td className="num" style={{ color: r.net < 0 ? "#b91c1c" : "#15803d" }}>{qf(r.net)}</td>{!mobile && <td>{fmtDay(r.last)}</td>}<td className="num">{qf(qtyNow?.get(r.id) || 0)}</td>
                      </tr>
                    ))}
                    {!movingRows.length && <tr><td colSpan={7} className="si-empty">{L("এই সময়ে কোনো মুভমেন্ট নেই", "Nothing moved in this period")}</td></tr>}
                  </tbody>
                </table>
              ) : (
                <table className="sh-table">
                  <thead><tr><th>{L("তারিখ", "Date")}</th><th>{L("ধরন", "Kind")}</th><th>{L("নং", "No")}</th>{!mobile && <th>{L("পার্টি", "Party")}</th>}<th>{L("প্রোডাক্ট", "Product")}</th><th className="num">{L("ঢুকেছে", "In")}</th><th className="num">{L("বেরিয়েছে", "Out")}</th></tr></thead>
                  <tbody>
                    {movementLines.map((m, i) => (
                      <tr key={`${m.col}:${m.docId}:${m.productId}:${i}`} className="is-link" onClick={() => openLedger(m.productId)}>
                        <td>{fmtDay(m.date)}</td><td>{kindName(m.kind)}</td><td>{m.no}</td>{!mobile && <td>{m.party}</td>}<td>{nameOf(m.productId)}</td>
                        <td className="num" style={{ color: "#15803d" }}>{m.qtyIn ? qf(m.qtyIn) : ""}</td><td className="num" style={{ color: "#b91c1c" }}>{m.qtyOut ? qf(m.qtyOut) : ""}</td>
                      </tr>
                    ))}
                    {!movementLines.length && <tr><td colSpan={7} className="si-empty">{L("এই সময়ে কোনো মুভমেন্ট নেই", "Nothing moved in this period")}</td></tr>}
                  </tbody>
                </table>
              )}
            </div>
          </fieldset>
        )}

        {ready && tab === "ledger" && !badRange && (
          <fieldset className="pm-panel" style={{ margin: 0 }}>
            <legend className="pm-panel-legend">{ledgerProduct ? `${ledgerProduct.code || ""} ${ledgerProduct.name} (${ledgerProduct.unit || "Pcs"})` : L("আইটেম লেজার", "Item ledger")}</legend>
            <div className="si-panel-body" style={tableBox}>
              {!ledger ? (
                <div className="si-empty">{L("উপর থেকে প্রোডাক্ট বাছুন, বা হাতে স্টক / মুভমেন্ট-এর কোনো সারিতে ক্লিক করুন।", "Choose a product above, or click a row on On hand / Movement.")}</div>
              ) : (
                <table className="sh-table">
                  <thead><tr><th>{L("তারিখ", "Date")}</th><th>{L("ধরন", "Kind")}</th><th>{L("নং", "No")}</th>{!mobile && <th>{L("পার্টি", "Party")}</th>}<th className="num">{L("ঢুকেছে", "In")}</th><th className="num">{L("বেরিয়েছে", "Out")}</th><th className="num">{L("ব্যালেন্স", "Balance")}</th></tr></thead>
                  <tbody>
                    <tr style={{ fontWeight: 700 }}><td colSpan={mobile ? 3 : 4}>{L("ওপেনিং", "Opening")}{from ? ` (${fmtDay(from)} ${L("এর আগে", "before")})` : ` (${L("প্রোডাক্ট মাস্টার", "product master")})`}</td><td /><td /><td className="num">{qf(ledger.opening)}</td></tr>
                    {ledger.lines.map((m, i) => (
                      <tr key={`${m.col}:${m.docId}:${i}`} className={m.balance < 0 ? "is-neg" : ""}>
                        <td>{fmtDay(m.date)}</td><td>{kindName(m.kind)}</td><td>{m.no}</td>{!mobile && <td>{m.party}</td>}
                        <td className="num" style={{ color: "#15803d" }}>{m.qtyIn ? qf(m.qtyIn) : ""}</td><td className="num" style={{ color: "#b91c1c" }}>{m.qtyOut ? qf(m.qtyOut) : ""}</td><td className="num" style={{ fontWeight: 700 }}>{qf(m.balance)}</td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot><tr><td colSpan={mobile ? 3 : 4}>{L("সমাপনী", "Closing")}</td><td className="num">{qf(ledger.qtyIn)}</td><td className="num">{qf(ledger.qtyOut)}</td><td className="num">{qf(ledger.closing)}</td></tr></tfoot>
                </table>
              )}
            </div>
          </fieldset>
        )}

        {ready && tab === "inactive" && (
          <fieldset className="pm-panel" style={{ margin: 0 }}>
            <legend className="pm-panel-legend">{L(`বন্ধ করা আইটেম (${inactive.totals.count})`, `Deactivated items (${inactive.totals.count})`)}</legend>
            <div className="si-panel-body" style={tableBox}>
              {canManageProducts && (
                <div style={{ display: "flex", flexWrap: "wrap", gap: 6, alignItems: "center", marginBottom: 6 }}>
                  <span className="sh-lbl">{L("একটা প্রোডাক্ট বন্ধ করুন:", "Deactivate a product:")}</span>
                  <select className="pm-input" style={{ width: mobile ? "100%" : 280 }} value={offId} onChange={(e) => setOffId(e.target.value)}>
                    <option value="">{L("প্রোডাক্ট বাছুন", "Choose a product")}{listed.length - inactive.totals.count > offChoices.length ? ` (${L("খুঁজে কমান", "search to narrow")})` : ""}</option>
                    {offChoices.map((p) => <option key={p.id} value={p.id}>{[p.code, p.name].filter(Boolean).join("  ")}</option>)}
                  </select>
                  <input className="pm-input" style={{ width: mobile ? "100%" : 240 }} value={offReason} onChange={(e) => setOffReason(e.target.value)} placeholder={L("কারণ (ঐচ্ছিক)", "Reason (optional)")} maxLength={120} />
                  <button type="button" className="pm-btn-secondary" disabled={!offId || !!statusBusy} onClick={() => setProductStatus(offId, true)}>{L("বন্ধ করুন", "Deactivate")}</button>
                </div>
              )}
              {!inactive.rows.length ? <div className="si-empty">{L("কোনো প্রোডাক্ট বন্ধ করা নেই", "No deactivated products")}</div> : (
                <table className="sh-table">
                  <thead><tr>
                    <th>{L("কোড", "Code")}</th><th>{L("প্রোডাক্ট", "Product")}</th><th>{L("ক্যাটাগরি", "Category")}</th><th>{L("ইউনিট", "Unit")}</th><th className="num">{L("হাতে স্টক", "Stock on hand")}</th>
                    <th>{L("বন্ধের তারিখ", "Deactivated on")}</th><th>{L("করেছেন", "By")}</th><th>{L("কারণ", "Reason")}</th>{canManageProducts && <th />}
                  </tr></thead>
                  <tbody>
                    {inactive.rows.map((r) => (
                      <tr key={r.id}>
                        <td>{r.code}</td><td className="is-link" style={{ cursor: "pointer", textDecoration: "underline" }} onClick={() => openLedger(r.id)} title={L("স্টক খাতা খুলুন", "Open the stock ledger")}>{r.name}</td>
                        <td>{r.category}</td><td>{r.unit}</td>
                        <td className="num" style={{ fontWeight: 700, color: r.qty < 0 ? "#b91c1c" : Math.abs(r.qty) > 1e-9 ? "#b45309" : undefined }}>{qf(r.qty)}</td>
                        <td>{fmtDay(r.date)}</td><td>{r.by}</td><td>{r.reason}</td>
                        {canManageProducts && <td style={{ textAlign: "right" }}><button type="button" className="pm-btn-secondary" disabled={!!statusBusy} onClick={() => setProductStatus(r.id, false)}>{L("চালু করুন", "Reactivate")}</button></td>}
                      </tr>
                    ))}
                  </tbody>
                  <tfoot><tr><td colSpan={4}>{L("মোট", "Total")}</td><td className="num">{qf(inactive.totals.qty)}</td><td colSpan={canManageProducts ? 4 : 3} /></tr></tfoot>
                </table>
              )}
              <div className="si-muted" style={{ marginTop: 4 }}>
                {L("বন্ধ করা প্রোডাক্ট মোছা হয় না: স্টক, খরচ আর পুরনো বিল যেমন ছিল তেমন থাকে, স্টক ও হিসাবের সব রিপোর্টে আসে। শুধু নতুন বিক্রয়, ক্রয় আর রিটার্নের লাইনে প্রোডাক্ট খোঁজার তালিকায় আর আসে না। স্টক থাকা অবস্থায় বন্ধ করলে সেটা কমলা রঙে দেখায় - আগে মাল শেষ করা ভালো। বন্ধ / চালু করা অডিট লগে লেখা হয়।",
                  "A deactivated product is not deleted: its stock, cost and old bills stay as they were and every stock and accounts report still counts it. It only stops appearing in the product search on new sales, purchase and return lines. Stock still held by one is shown in orange - it is better to clear the stock first. Deactivating / reactivating is written to the audit log.")}
                {!canManageProducts && L(" বন্ধ / চালু করতে প্রোডাক্ট ম্যানেজ করার অনুমতি লাগে।", " Deactivating / reactivating needs the manage-products permission.")}
              </div>
            </div>
          </fieldset>
        )}

        {ready && tab === "batches" && batchReg && (
          <fieldset className="pm-panel" style={{ margin: 0 }}>
            <legend className="pm-panel-legend">{L(`ব্যাচ (${batchReg.totals.batches})`, `Batches (${batchReg.totals.batches})`)} — {fmtDay(day)}</legend>
            <div className="si-panel-body" style={tableBox}>
              {!batchReg.rows.length ? <div className="si-empty">{L("কোনো ব্যাচ নেই - পারচেজ বিলের লাইনে ব্যাচ নং দিলে এখানে আসবে", "No batches - a purchase line with a batch no shows here")}</div> : (
                <table className="sh-table">
                  <thead><tr>
                    <th>{L("কোড", "Code")}</th><th>{L("প্রোডাক্ট", "Product")}</th><th>{L("ব্যাচ নং", "Batch No")}</th><th>{L("ক্রয়ের তারিখ", "Purchase date")}</th><th>{L("বিল নং", "Bill No")}</th>
                    <th>{L("সাপ্লায়ার", "Supplier")}</th><th>{L("মেয়াদ", "Expiry")}</th><th className="num">{L("ঢুকেছে", "In")}</th><th className="num">{L("বেরিয়েছে", "Out")}</th><th className="num">{L("বাকি", "Stock")}</th>
                    {canSeeCost && <th className="num">{L("ব্যাচের খরচ", "Batch cost")}</th>}{canSeeCost && <th className="num">{L("মূল্য", "Value")}</th>}
                  </tr></thead>
                  <tbody>
                    {batchReg.rows.map((r) => (r.kind === "main" ? (
                      <tr key={r.key} className="is-link" onClick={() => openLedger(r.productId)}>
                        <td>{r.code}</td><td>{r.name}</td><td colSpan={7} style={{ fontStyle: "italic", color: "#475569" }}>{L("মূল স্টক (ব্যাচ ছাড়া)", "Main stock (no batch)")}</td>
                        <td className="num" style={{ color: r.stock < 0 ? "#b91c1c" : undefined }}>{qf(r.stock)}</td>{canSeeCost && <td />}{canSeeCost && <td />}
                      </tr>
                    ) : (
                      <tr key={r.key} className={`is-link${r.stock < 0 ? " is-neg" : ""}`} onClick={() => openLedger(r.productId)}>
                        <td>{r.code}</td><td>{r.name}</td><td style={{ fontWeight: 700 }}>{r.batchNo}</td><td>{fmtDay(r.date)}</td><td>{r.invoiceNo}</td><td>{r.vendor}</td>
                        <td style={{ color: r.expired ? "#b91c1c" : undefined, fontWeight: r.expired ? 700 : undefined }}>{fmtDay(r.expiry)}{r.expired ? ` (${L("শেষ", "expired")})` : ""}</td>
                        <td className="num">{qf(r.qtyIn)}</td><td className="num">{qf(r.qtyOut)}</td><td className="num" style={{ fontWeight: 700 }}>{qf(r.stock)}</td>
                        {canSeeCost && <td className="num">{r.cost ? money(r.cost) : ""}</td>}{canSeeCost && <td className="num">{r.stock > 0 ? money(r.value) : ""}</td>}
                      </tr>
                    )))}
                  </tbody>
                  <tfoot><tr>
                    <td colSpan={7}>{L("মোট", "Total")}</td><td className="num">{qf(batchReg.totals.qtyIn)}</td><td className="num">{qf(batchReg.totals.qtyOut)}</td><td className="num">{qf(batchReg.totals.stock)}</td>
                    {canSeeCost && <td />}{canSeeCost && <td className="num">{cur} {money(batchReg.totals.value)}</td>}
                  </tr></tfoot>
                </table>
              )}
              <div className="si-muted" style={{ marginTop: 4 }}>
                {L("ব্যাচ = পারচেজ বিলের যে লাইনে ব্যাচ নং দেওয়া। বিক্রয় / রিটার্ন ব্যাচ কমায়-বাড়ায় শুধু তখনই, যখন তার লাইনে সেই ব্যাচ নং থাকে; নইলে মূল স্টক থেকে যায়। মূল্য = বাকি x ওই ব্যাচের নিজের ক্রয়মূল্য (VAT ছাড়া); মূল স্টকের মূল্য এখানে নেই - 'স্টকের দাম' ট্যাবে দেখুন। মেয়াদ থাকলে দেখায়, না থাকলে ঘর খালি। সারিতে ক্লিক করলে প্রোডাক্টের স্টক খাতা।",
                  "A batch is a purchase line that carries a batch no. A sale / return moves a batch only when its line names that batch; otherwise it comes off the main stock. Value = stock x the batch's own purchase cost (before VAT); the main stock is not valued here - see the 'Stock value' tab. Expiry is shown when the batch has one. Click a row for the product's stock ledger.")}
              </div>
            </div>
          </fieldset>
        )}

        {ready && tab === "opening" && (
          <fieldset className="pm-panel" style={{ margin: 0 }}>
            <legend className="pm-panel-legend">{L(`ওপেনিং স্টক (${opening.totals.count})`, `Opening stock (${opening.totals.count})`)}</legend>
            <div className="si-panel-body" style={tableBox}>
              {!opening.rows.length ? <div className="si-empty">{L("কোনো প্রোডাক্টে ওপেনিং স্টক দেওয়া হয়নি", "No product has an opening stock")}</div> : (
                <table className="sh-table">
                  <thead><tr>
                    <th>{L("কোড", "Code")}</th><th>{L("প্রোডাক্ট", "Product")}</th><th>{L("ক্যাটাগরি", "Category")}</th><th>{L("ইউনিট", "Unit")}</th>
                    <th>{L("ওয়্যারহাউস", "Warehouse")}</th><th>{L("র‍্যাক", "Rack")}</th><th className="num">{L("ওপেনিং পরিমাণ", "Opening qty")}</th>
                    {canSeeCost && <th className="num">{L("ওপেনিং রেট", "Opening rate")}</th>}{canSeeCost && <th className="num">{L("মূল্য", "Value")}</th>}
                  </tr></thead>
                  <tbody>
                    {opening.rows.map((r) => (
                      <tr key={r.id} className={`is-link${r.qty < 0 ? " is-neg" : ""}`} onClick={() => openLedger(r.id)}>
                        <td>{r.code}</td><td>{r.name}</td><td>{r.category}</td><td>{r.unit}</td><td>{r.warehouse}</td><td>{r.rack}</td>
                        <td className="num">{qf(r.qty)}</td>
                        {canSeeCost && <td className="num" style={{ color: r.qty > 0 && !r.rate ? "#b45309" : undefined }} title={r.rateFrom === "landing" ? L("ওপেনিং রেট দেওয়া নেই - ল্যান্ডিং কস্ট ধরা", "No opening rate - the landing cost is used") : undefined}>
                          {r.rate ? `${money(r.rate)}${r.rateFrom === "landing" ? " *" : ""}` : L("নেই", "none")}</td>}
                        {canSeeCost && <td className="num" style={{ fontWeight: 700 }}>{r.qty > 0 ? money(r.value) : L("মাইনাস", "negative")}</td>}
                      </tr>
                    ))}
                  </tbody>
                  <tfoot><tr><td colSpan={6}>{L("মোট", "Total")}</td><td className="num">{qf(opening.totals.qty)}</td>{canSeeCost && <td />}{canSeeCost && <td className="num">{cur} {money(opening.totals.value)}</td>}</tr></tfoot>
                </table>
              )}
              <div className="si-muted" style={{ marginTop: 4 }}>
                {L("মূল্য = পরিমাণ x ওপেনিং রেট; রেট না থাকলে ল্যান্ডিং কস্ট (* চিহ্ন)। এই মোটই ব্যালেন্স শিটের ওপেনিং স্টক। মাইনাস ওপেনিংয়ের মূল্য ধরা হয় না। ওপেনিং স্টকের কোনো তারিখ নেই - এটা সব লেনদেনের আগের শুরু। বদলাতে প্রোডাক্ট মাস্টারে Opening Stock Entry। সারিতে ক্লিক করলে সেই প্রোডাক্টের স্টক খাতা।",
                  "Value = quantity x opening rate; with no opening rate the landing cost is used (marked *). This total is the Balance Sheet's opening stock. A negative opening has no value. Opening stock has no date - it is the start before every entry. Change it with Opening Stock Entry on the product master. Click a row for that product's stock ledger.")}
              </div>
            </div>
          </fieldset>
        )}

        {ready && tab === "valuation" && val && (
          <div className={mobile ? "" : "si-cols"} style={mobile ? { display: "flex", flexDirection: "column", gap: 4 } : { alignItems: "start", gridTemplateColumns: "minmax(0, 2fr) minmax(0, 1fr)" }}>
            <fieldset className="pm-panel" style={{ margin: 0 }}>
              <legend className="pm-panel-legend">{L("প্রোডাক্ট অনুযায়ী", "By product")} — {fmtDay(day)}</legend>
              <div className="si-panel-body" style={tableBox}>
                {!canSeeCost ? (
                  <div className="si-empty">{L("ক্রয়মূল্য দেখার অনুমতি নেই, তাই মূল্য দেখানো হচ্ছে না।", "You are not allowed to see purchase cost, so values are hidden.")}</div>
                ) : (
                  <table className="sh-table">
                    <thead><tr><th>{L("কোড", "Code")}</th><th>{L("প্রোডাক্ট", "Product")}</th><th className="num">{L("পরিমাণ", "Qty")}</th><th className="num">{costLabel}</th><th className="num">{L("মূল্য", "Value")}</th></tr></thead>
                    <tbody>
                      {[...val.rows].sort((a, b) => b.value - a.value || a.qty - b.qty).map((r) => (
                        <tr key={r.id} className={`is-link${r.qty < 0 ? " is-neg" : ""}`} onClick={() => openLedger(r.id)}>
                          <td>{r.code}</td><td>{r.name}</td><td className="num">{qf(r.qty)}</td>
                          <td className="num" style={{ color: r.qty > 0 && !r.cost ? "#b45309" : undefined }}>{r.qty > 0 ? money(r.cost) : ""}</td>
                          <td className="num" style={{ fontWeight: 700 }}>{r.qty > 0 ? money(r.value) : L("মাইনাস", "negative")}</td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot><tr><td colSpan={4}>{L("মোট", "Total")}</td><td className="num">{cur} {money(val.total)}</td></tr></tfoot>
                  </table>
                )}
              </div>
            </fieldset>
            {canSeeCost && (
              <fieldset className="pm-panel" style={{ margin: 0 }}>
                <legend className="pm-panel-legend">{L("ক্যাটাগরি অনুযায়ী", "By category")}</legend>
                <div className="si-panel-body" style={tableBox}>
                  <table className="sh-table">
                    <thead><tr><th>{L("ক্যাটাগরি", "Category")}</th><th className="num">{L("পরিমাণ", "Qty")}</th><th className="num">{L("মূল্য", "Value")}</th></tr></thead>
                    <tbody>{val.byCategory.map((c) => <tr key={c.name} className="is-link" onClick={() => setCategory(c.name === "-" ? "" : c.name)}><td>{c.name}</td><td className="num">{qf(c.qty)}</td><td className="num">{money(c.value)}</td></tr>)}</tbody>
                  </table>
                </div>
              </fieldset>
            )}
          </div>
        )}

        {ready && tab === "locations" && branch && (
          <div className={mobile ? "" : "si-cols"} style={mobile ? { display: "flex", flexDirection: "column", gap: 4 } : { alignItems: "start" }}>
            <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
              <fieldset className="pm-panel" style={{ margin: 0 }}>
                <legend className="pm-panel-legend">{L("ব্রাঞ্চের স্টক", "Branch stock")}</legend>
                <div className="si-panel-body" style={tableBox}>
                  {!data.branches.length && !branchRows.length ? (
                    <div className="si-empty">{L("কোনো ব্রাঞ্চ সেট করা নেই। Branch ট্রান্সফার চালু করলে এখানে দেখাবে।", "No branches set up. Branch transfer stock will show here once it is used.")}</div>
                  ) : (
                    <table className="sh-table">
                      <thead><tr><th>{L("ব্রাঞ্চ", "Branch")}</th><th>{L("প্রোডাক্ট", "Product")}</th><th className="num">{L("রিসিভ", "Received")}</th><th className="num">{L("বিক্রি", "Sold")}</th><th className="num">{L("এখন", "Now")}</th><th className="num">{L("মেইন দোকানে", "At main shop")}</th></tr></thead>
                      <tbody>
                        {branchRows.map((r) => (
                          <tr key={`${r.branchId}|${r.productId}`} className={`is-link${r.current < 0 ? " is-neg" : ""}`} onClick={() => openLedger(r.productId)}>
                            <td>{r.branchName}</td><td>{nameOf(r.productId)}</td><td className="num">{qf(r.received)}</td><td className="num">{qf(r.sold)}</td>
                            <td className="num" style={{ fontWeight: 700 }}>{qf(r.current)}</td><td className="num" style={{ color: (branch.main.get(r.productId) || 0) < 0 ? "#b91c1c" : undefined }}>{qf(branch.main.get(r.productId) || 0)}</td>
                          </tr>
                        ))}
                        {!branchRows.length && <tr><td colSpan={6} className="si-empty">{L("ব্রাঞ্চে কোনো স্টক নেই", "No stock at branches")}</td></tr>}
                      </tbody>
                    </table>
                  )}
                </div>
              </fieldset>
              {openTransfers.length > 0 && (
                <fieldset className="pm-panel" style={{ margin: 0 }}>
                  <legend className="pm-panel-legend">{L("খোলা ট্রান্সফার (এখনো পুরো রিসিভ হয়নি)", "Open transfers (not fully received)")}</legend>
                  <div className="si-panel-body" style={tableBox}>
                    <table className="sh-table">
                      <thead><tr><th>{L("নং", "No")}</th><th>{L("তারিখ", "Date")}</th><th>{L("ব্রাঞ্চ", "Branch")}</th><th>{L("অবস্থা", "Status")}</th><th className="num">{L("বাকি পরিমাণ", "Qty pending")}</th></tr></thead>
                      <tbody>{openTransfers.map(({ t, qty }) => <tr key={t.id}><td>{t.transferNo || ""}</td><td>{fmtDay(t.createdAt)}</td><td>{t.branchName || ""}</td><td>{statusLabel(t.status, lang)}</td><td className="num">{qf(qty)}</td></tr>)}</tbody>
                    </table>
                  </div>
                </fieldset>
              )}
            </div>
            <fieldset className="pm-panel" style={{ margin: 0 }}>
              <legend className="pm-panel-legend">{L("র‍্যাক অনুযায়ী", "By rack")} ({rackRows.length})</legend>
              <div className="si-panel-body" style={tableBox}>
                <table className="sh-table">
                  <thead><tr><th>{L("র‍্যাক", "Rack")}</th><th>{L("তাক", "Floor")}</th><th>{L("বিন", "Bin")}</th><th>{L("প্রোডাক্ট", "Product")}</th><th className="num">{L("হাতে", "On hand")}</th></tr></thead>
                  <tbody>
                    {rackRows.map((r) => (
                      <tr key={r.p.id} className={`is-link${r.qty < 0 ? " is-neg" : ""}`} onClick={() => openLedger(r.p.id)}>
                        <td>{r.rack}</td><td>{r.floor}</td><td>{r.bin}</td><td>{r.p.name}</td><td className="num">{qf(r.qty)}</td>
                      </tr>
                    ))}
                    {!rackRows.length && <tr><td colSpan={5} className="si-empty">{L("কোনো প্রোডাক্টে র‍্যাক লেখা নেই (প্রোডাক্ট মাস্টার > Rack)", "No product has a rack yet (Product Master > Rack)")}</td></tr>}
                  </tbody>
                </table>
              </div>
            </fieldset>
          </div>
        )}

        {ready && (
          <div className="si-note">
            {L(
              "সেভ করা ডকুমেন্ট থেকে হিসাব, প্রোডাক্ট পেজের স্টকের একই নিয়মে: ওপেনিং স্টক + confirmed ক্রয়, মাল রিসিভ, সেলস রিটার্ন ও ওয়ারেন্টি রিপ্লেস − বিক্রি, ডেলিভারি নোট ও পারচেজ রিটার্ন ± স্টক সমন্বয়। ডেলিভারি নোট / GRN-এর সাথে যুক্ত বিল শুধু পার্থক্যটুকু নাড়ায়; ব্রাঞ্চ ট্রান্সফারের ভেতরের ক্রয় বিল স্টক নাড়ায় না। Draft ও বাতিল ধরা হয়নি। পরিমাণ বেস ইউনিটে। মূল্য = হাতে পরিমাণ × ওই তারিখ পর্যন্ত গড় ক্রয়মূল্য (VAT বাদে), ব্যালেন্স শিটের মতোই; মাইনাস স্টকের মূল্য ধরা হয় না। পণ্য খোলা, কিট বানানো আর ব্রাঞ্চে পাঠানো খাতায় আলাদা নামে দেখায়। ব্রাঞ্চের স্টক = ব্রাঞ্চে রিসিভ − ব্রাঞ্চ থেকে বিক্রি; " + (data?.filePerBranch !== false ? "প্রতিটা ব্রাঞ্চের আলাদা company file, তাই ব্রাঞ্চে পাঠানো মাল এই দোকানের স্টক থেকে বাদ যায় আর মেইন দোকান = এই মোট।" : "মেইন দোকান = মোট − ব্রাঞ্চ।"),
              "Worked out from the saved documents with the same rules as the stock on the product screen: opening stock + confirmed purchases, goods received, sales returns and warranty replacements − sales, delivery notes and purchase returns ± stock adjustments. A bill linked to a delivery note / GRN moves only the difference; branch-transfer purchase bills move nothing. Drafts and cancelled documents are not counted. Quantities are in base units. Value = quantity on hand × average purchase cost up to that date (VAT excluded), as on the Balance Sheet; negative stock is not valued. Loosening, bundling and goods sent to a branch are named as such in the ledger. Branch stock = received at the branch − sold from the branch; " + (data?.filePerBranch !== false ? "each branch keeps its own company file, so goods sent to a branch leave this shop's stock and the main shop = this total." : "main shop = total − branches.")
            )}
            {negativeCount > 0 && tab !== "onhand" && <div style={warn}>{L(`${negativeCount}টি প্রোডাক্টের স্টক মাইনাস — হাতে স্টক ট্যাবে "শুধু মাইনাস" দেখুন।`, `${negativeCount} product(s) have negative stock — see "Negative only" on the On hand tab.`)}</div>}
            {tab === "valuation" && val?.unpriced > 0 && <div style={warn}>{L(`${val.unpriced}টি প্রোডাক্টের ক্রয়মূল্য নেই, তাই মূল্য 0 ধরা হয়েছে।`, `${val.unpriced} product(s) in stock have no purchase cost, so they are valued at 0.`)}</div>}
          </div>
        )}
      </div>
      <div className="si-statusbar">
        {ready && <span>{L("প্রোডাক্ট মাস্টারে প্রোডাক্ট", "Products in master")} <b>{listed.length}</b></span>}
        {ready && <span>{L("মুভমেন্ট লাইন", "Movement lines")} <b>{movements.length}</b></span>}
        <span>{L("উইন্ডোতে ফিরলে নিজে থেকে রিফ্রেশ হয়", "Refreshes automatically when you come back to the window")}</span>
      </div>
    </div>
  );
}
