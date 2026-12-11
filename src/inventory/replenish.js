// Replenishment: which products need buying, how much, and from whom. Pure rules - the screens only show the result.
//
// Stock the buyer can count on ("available") = in stock + still on order (open purchase orders, not yet received)
//   - reserved (open sales orders). A product is listed when its available stock is at or below its reorder point.
// Reorder point:
//   manual product: the Min Stock Level typed on the product.
//   auto product:   average daily sales x (supplier lead days + safety days), never below the typed Min Stock Level.
// Average daily sales = net units sold (sales + delivery notes - sales returns) over the look-back window, divided by the
// days in that window (a young product uses its own history, never fewer than MIN_RATE_DAYS days).
// A product whose stock is low but is fully covered by an open purchase order is not listed as "to buy"; it is returned
// separately as "covered" so the buyer can still see it.
import { itemBaseQty, unitFactorFor } from "./unitConversion.js";
import { lineNetCost } from "./lastPurchaseCost.js";
import { orderLines } from "../purchase/purchaseDocs.js";

const num = (v) => { const x = parseFloat(String(v ?? "").replace(/,/g, "")); return Number.isFinite(x) ? x : 0; };
const r4 = (v) => Math.round((Number(v) || 0) * 10000) / 10000;
const day = (v) => String(v || "").slice(0, 10);
const DAY_MS = 86400000;
const dayNo = (iso) => { const [y, m, d] = day(iso).split("-").map(Number); return y ? Date.UTC(y, (m || 1) - 1, d || 1) / DAY_MS : NaN; };
const shiftDay = (iso, delta) => { const t = new Date((dayNo(iso) + delta) * DAY_MS); return `${t.getUTCFullYear()}-${String(t.getUTCMonth() + 1).padStart(2, "0")}-${String(t.getUTCDate()).padStart(2, "0")}`; };
const daysBetween = (a, b) => Math.round(dayNo(b) - dayNo(a));
const localToday = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
const live = (d, shopId) => d && !d.isDeleted && !d.deleted && (!shopId || !d.shopId || d.shopId === shopId);

export const MIN_RATE_DAYS = 14;
export const POLICY_DEFAULTS = { leadDays: 7, safetyDays: 3, cycleDays: 30, lookbackDays: 90, earlyWarning: false };
const POLICY_LIMITS = { leadDays: [0, 365], safetyDays: [0, 365], cycleDays: [1, 365], lookbackDays: [MIN_RATE_DAYS, 730] };

/** The shop's replenishment settings (shop.reorderPolicy), every value checked and defaulted. */
export function reorderPolicyOf(shop) {
  const p = shop?.reorderPolicy || {};
  const out = { earlyWarning: p.earlyWarning === true };
  Object.keys(POLICY_LIMITS).forEach((k) => {
    const raw = p[k];
    const v = raw === "" || raw == null ? NaN : Number(raw);
    const [lo, hi] = POLICY_LIMITS[k];
    out[k] = Number.isFinite(v) && v >= lo && v <= hi ? Math.round(v) : POLICY_DEFAULTS[k];
  });
  return out;
}

/** The product's levels: { min, max, qty } (0 when not set). */
export const reorderLevels = (p) => ({ min: Math.max(0, num(p?.reorderMin)), max: Math.max(0, num(p?.reorderMax)), qty: Math.max(0, num(p?.reorderQty)) });
export const reorderModeOf = (p) => (String(p?.reorderMode || "").toLowerCase() === "auto" ? "auto" : "manual");

/** Lead and safety days for a product: its own when typed, else the shop's. */
export function productDays(p, policy = POLICY_DEFAULTS) {
  const own = (v) => (v === "" || v == null || !Number.isFinite(Number(v)) || Number(v) < 0 ? null : Math.round(Number(v)));
  return { leadDays: own(p?.leadTimeDays) ?? policy.leadDays, safetyDays: own(p?.safetyDays) ?? policy.safetyDays };
}

/**
 * The level at which a product must be bought again. perDay = its average daily sales (see salesRates).
 * Manual product: the typed Min Stock Level. Auto product: perDay x (lead + safety days), never below the typed Min.
 */
export function reorderPointOf(p, perDay = 0, policy = POLICY_DEFAULTS) {
  const { min } = reorderLevels(p);
  if (reorderModeOf(p) !== "auto") return min;
  const days = productDays(p, policy);
  const rate = Number(perDay) > 0 ? Number(perDay) : 0;
  return Math.max(min, rate > 0 ? Math.ceil(rate * (days.leadDays + days.safetyDays)) : 0);
}

/** Products worth counting stock for: a Min Stock Level, or the automatic mode. */
export const watchedProducts = (products) => (products || []).filter((p) => p?.id && !p.isDeleted && !p.deleted && (reorderLevels(p).min > 0 || reorderModeOf(p) === "auto"));

/**
 * movements: reports/stockHub.js stockMovements(). -> Map(productId -> { perDay, sold, days }) for the given products.
 */
export function salesRates(products, movements, { today = localToday(), lookbackDays = POLICY_DEFAULTS.lookbackDays } = {}) {
  const ids = new Set((products || []).filter((p) => p?.id).map((p) => p.id));
  const start = shiftDay(today, -(Math.max(MIN_RATE_DAYS, lookbackDays) - 1));
  const acc = new Map();
  (movements || []).forEach((mv) => {
    if (!ids.has(mv.productId) || mv.date > today) return;
    const a = acc.get(mv.productId) || { sold: 0, returned: 0, first: "" };
    if (!a.first || mv.date < a.first) a.first = mv.date;
    if (mv.date >= start) {
      if (mv.kind === "sale" || mv.kind === "delivery") a.sold += mv.qtyOut;
      else if (mv.kind === "salesReturn") a.returned += mv.qtyIn;
    }
    acc.set(mv.productId, a);
  });
  const out = new Map();
  acc.forEach((a, id) => {
    const net = Math.max(0, a.sold - a.returned);
    const from = a.first && a.first > start ? a.first : start;
    const days = Math.max(MIN_RATE_DAYS, daysBetween(from, today) + 1);
    out.set(id, { perDay: net / days, sold: r4(net), days });
  });
  return out;
}

/**
 * Open purchase orders -> what is still to arrive per product, in base units.
 * -> { qty: Map(productId -> base qty), nos: Map(productId -> [order no]) }. Cancelled, closed and rejected orders are left out;
 * an order waiting for approval still counts (it is going to be placed, so it must not be suggested again).
 */
export function onOrderByProduct(products, orders, purchaseInvoices, goodsReceipts, shopId = "") {
  const byId = new Map((products || []).filter((p) => p?.id).map((p) => [p.id, p]));
  const qty = new Map();
  const nos = new Map();
  (orders || []).forEach((order) => {
    if (!live(order, shopId) || ["cancelled", "closed"].includes(order.status) || String(order.approval || "").toLowerCase() === "rejected") return;
    orderLines(order, purchaseInvoices || [], goodsReceipts || []).forEach((l) => {
      const p = l.productId ? byId.get(l.productId) : null;
      if (!p || !(l.remaining > 1e-9)) return;
      qty.set(p.id, r4((qty.get(p.id) || 0) + l.remaining * unitFactorFor(p, l.unit)));
      const list = nos.get(p.id) || [];
      if (order.orderNo && !list.includes(order.orderNo)) list.push(order.orderNo);
      nos.set(p.id, list);
    });
  });
  return { qty, nos };
}

/** Open sales orders (not yet invoiced or delivered) -> Map(productId -> base qty promised to customers). */
export function reservedByProduct(products, salesOrders, shopId = "") {
  const byId = new Map((products || []).filter((p) => p?.id).map((p) => [p.id, p]));
  const out = new Map();
  (salesOrders || []).forEach((so) => {
    if (!live(so, shopId) || so.status !== "open") return;
    (so.items || []).forEach((it) => {
      const p = it?.productId ? byId.get(it.productId) : null;
      if (!p) return;
      const q = itemBaseQty(it, p);
      if (q > 0) out.set(p.id, r4((out.get(p.id) || 0) + q));
    });
  });
  return out;
}

/**
 * Who sold this product to the shop, newest first, one entry per supplier with the cost of their latest bill line.
 * -> Map(productId -> [{ vendorId, vendorName, cost, date, invoiceNo, cheapest }]). cost = landing cost per base unit, VAT left out.
 * "cheapest" marks the lowest cost among suppliers used in the last 12 months (all of them when none is that recent),
 * only when there is more than one supplier to compare.
 */
export function supplierOptions(purchaseInvoices, productIds = null, shopId = "", today = localToday()) {
  const only = productIds == null ? null : (productIds instanceof Set ? productIds : new Set(productIds));
  const per = new Map();
  (purchaseInvoices || []).forEach((inv) => {
    if (!inv || inv.status === "cancelled" || inv.status === "draft" || inv.isDeleted || inv.deleted) return;
    if (inv.source === "openingBalance" || inv.internalTransfer === true || inv.sourceType === "branch_transfer") return;
    if (shopId && inv.shopId && inv.shopId !== shopId) return;
    const date = day(inv.invoiceDate);
    const vendorName = String(inv.vendorName || "").trim();
    const vendorKey = inv.vendorId || vendorName.toLowerCase();
    if (!date || !vendorKey) return;
    const stamp = `${date}\t${String(inv.createdAt || inv.updatedAt || "")}`;
    (inv.items || []).forEach((it) => {
      const pid = it?.productId;
      if (!pid || (only && !only.has(pid))) return;
      const cost = lineNetCost(it);
      if (!(cost > 0)) return;
      const m = per.get(pid) || new Map();
      const prior = m.get(vendorKey);
      if (!prior || stamp >= prior.stamp) m.set(vendorKey, { stamp, vendorId: inv.vendorId || "", vendorName, cost, date, invoiceNo: String(inv.invoiceNo || "") });
      per.set(pid, m);
    });
  });
  const yearAgo = shiftDay(today, -365);
  const out = new Map();
  per.forEach((m, pid) => {
    const list = [...m.values()].sort((a, b) => b.stamp.localeCompare(a.stamp)).map(({ stamp, ...o }) => o);
    const recent = list.filter((o) => o.date >= yearAgo);
    const pool = recent.length ? recent : list;
    const best = list.length > 1 ? Math.min(...pool.map((o) => o.cost)) : null;
    let marked = false;
    out.set(pid, list.map((o) => {
      const cheapest = best != null && pool.includes(o) && o.cost === best && !marked;
      if (cheapest) marked = true;
      return { ...o, cheapest };
    }));
  });
  return out;
}

const urgencyOf = (stock, daysLeft, days) => {
  if (stock <= 0) return "out";
  if (daysLeft != null && daysLeft < days.leadDays) return "urgent";
  if (daysLeft != null && daysLeft <= days.leadDays + days.safetyDays) return "soon";
  return "low";
};
const URGENCY_RANK = { out: 0, urgent: 1, soon: 2, low: 3 };

/** The supplier a row starts with: the product's preferred one, else the newest supplier from the bills. */
export function defaultSupplier(p, options = [], vendorsById = null) {
  const prefId = String(p?.preferredVendorId || "");
  if (prefId && (!vendorsById || vendorsById.has(prefId))) {
    const v = vendorsById?.get(prefId);
    return { vendorId: prefId, vendorName: v?.vendorName || p.preferredVendorName || "", source: "preferred" };
  }
  const last = options[0];
  if (last && (last.vendorId || last.vendorName)) return { vendorId: last.vendorId || "", vendorName: last.vendorName || "", source: "last" };
  return { vendorId: "", vendorName: "", source: "" };
}

/**
 * ctx: { stockMap, rates, onOrder: { qty, nos }, reserved, policy, suppliers, vendors, today } - everything but stockMap is optional.
 * -> { rows, covered }: rows = products to buy now (most urgent first), covered = low products already fully on order.
 * row: { id, code, name, brand, category, rack, unit, stock, onOrder, onOrderNos, reserved, available, min (the reorder point),
 *        manualMin, max, reorderQty, short, suggest, out, urgency, mode, perDay, daysLeft, leadDays, safetyDays,
 *        vendorId, vendorName, vendorSource, suppliers, cost, costSource }
 */
export function replenishRows(products, ctx = {}) {
  const { stockMap, rates, onOrder, reserved, suppliers } = ctx;
  const policy = ctx.policy || POLICY_DEFAULTS;
  const vendorsById = ctx.vendors ? new Map(ctx.vendors.filter((v) => v?.id).map((v) => [v.id, v])) : null;
  const rows = [];
  const covered = [];
  watchedProducts(products).forEach((p) => {
    const { min, max, qty } = reorderLevels(p);
    const mode = reorderModeOf(p);
    const days = productDays(p, policy);
    const stock = r4(num(stockMap?.get(p.id)));
    const incoming = r4(onOrder?.qty?.get(p.id) || 0);
    const held = r4(reserved?.get(p.id) || 0);
    const available = r4(stock + incoming - held);
    const perDay = rates?.get(p.id)?.perDay || 0;
    const point = reorderPointOf(p, perDay, policy);
    if (point <= 0) return;
    const free = r4(stock - held);
    const daysLeft = perDay > 0 ? (free > 0 ? r4(free / perDay) : 0) : null;
    const horizon = days.leadDays + days.safetyDays;
    // Early warning (a shop setting): also list a product that is above its level but will run out before a new order can arrive.
    const byRate = policy.earlyWarning === true && perDay > 0;
    if (free > point && !(byRate && daysLeft <= horizon)) return; // enough on the shelf
    const options = suppliers?.get(p.id) || [];
    const pick = defaultSupplier(p, options, vendorsById);
    const priced = options.find((o) => (pick.vendorId && o.vendorId === pick.vendorId) || (!pick.vendorId && pick.vendorName && o.vendorName === pick.vendorName)) || options[0] || null;
    const fallbackCost = num(p.landingCost) || num(p.averageCost);
    let suggest;
    if (qty > 0) suggest = qty;
    else if (max > 0) suggest = max - available;
    else if (perDay > 0 && (mode === "auto" || byRate)) suggest = Math.ceil(perDay * (horizon + policy.cycleDays)) - available;
    else suggest = point - available;
    suggest = Math.max(0, r4(suggest));
    if (mode === "auto" || byRate) suggest = Math.ceil(suggest);
    const row = {
      id: p.id, code: p.code || p.barcode || "", name: p.name || p.id, brand: p.brand || p.company || "", category: String(p.category || "").trim(),
      rack: p.rackLocation || "", unit: p.unit || "Pcs", stock, onOrder: incoming, onOrderNos: onOrder?.nos?.get(p.id) || [], reserved: held, available,
      min: point, manualMin: min, max, reorderQty: qty, short: r4(point - available), suggest, out: stock <= 0,
      urgency: urgencyOf(stock, daysLeft, days), mode, perDay: r4(perDay), daysLeft, leadDays: days.leadDays, safetyDays: days.safetyDays,
      vendorId: pick.vendorId, vendorName: pick.vendorName, vendorSource: pick.source, suppliers: options,
      cost: priced ? priced.cost : fallbackCost, costSource: priced ? "bill" : (fallbackCost ? "master" : ""),
    };
    // Covered: what is on order brings it to its level (or above). Nothing on order and exactly at the level is still listed.
    const levelOk = available > point || (incoming > 0 && available >= point);
    const rateOk = !byRate || available / perDay > horizon || (incoming > 0 && available / perDay >= horizon);
    (levelOk && rateOk ? covered : rows).push(row);
  });
  const order = (a, b) => URGENCY_RANK[a.urgency] - URGENCY_RANK[b.urgency] || b.short - a.short || a.name.localeCompare(b.name);
  return { rows: rows.sort(order), covered: covered.sort(order) };
}
