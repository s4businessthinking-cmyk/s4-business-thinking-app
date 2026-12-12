const n2 = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const q4 = (v) => parseFloat(n2(v).toFixed(4));

const BILL_LIVE = ["confirmed", "paid", "partial"];
const GRN_LIVE = ["confirmed", "invoiced"];
export const orderLineKey = (it) => `${it.productId || String(it.name || "").trim().toLowerCase()}|${it.unit || ""}`;
const lineKey = orderLineKey;

// What arrived against a purchase order: its goods received notes plus bills made straight from it
// (a bill made from a goods received note is the same goods, so it is not counted twice).
export function receivedByOrder(order, purchaseInvoices = [], goodsReceipts = []) {
  const got = new Map();
  const add = (items) => (items || []).forEach((it) => { const k = lineKey(it); got.set(k, (got.get(k) || 0) + n2(it.qty)); });
  goodsReceipts.filter((g) => g?.purchaseOrderId === order.id && GRN_LIVE.includes(g.status)).forEach((g) => add(g.items));
  purchaseInvoices.filter((p) => p?.purchaseOrderId === order.id && !p.goodsReceiptId && BILL_LIVE.includes(p.status)).forEach((p) => add(p.items));
  return got;
}

export function orderLines(order, purchaseInvoices, goodsReceipts) {
  const got = receivedByOrder(order, purchaseInvoices, goodsReceipts);
  return (order.items || []).map((it) => {
    const k = lineKey(it);
    const received = Math.min(n2(it.qty), got.get(k) || 0);
    got.set(k, Math.max(0, (got.get(k) || 0) - received));
    const backordered = Math.min(n2(it.qty) - received, n2(it.backorderedQty));
    return { ...it, received: q4(received), backordered: q4(backordered), remaining: q4(Math.max(0, n2(it.qty) - received - backordered)) };
  });
}

export function orderProgress(order, purchaseInvoices, goodsReceipts) {
  if (order.status === "cancelled") return "cancelled";
  const lines = orderLines(order, purchaseInvoices, goodsReceipts);
  const anyIn = lines.some((l) => l.received > 0);
  if (lines.length && lines.every((l) => l.remaining <= 1e-9)) {
    return lines.some((l) => l.backordered > 1e-9) ? "invoiced" : "received";
  }
  if (order.status === "closed") return "closed";
  return anyIn ? "partial" : "open";
}

export function pendingProductCount(order, purchaseInvoices, goodsReceipts) {
  return orderLines(order, purchaseInvoices, goodsReceipts).filter((l) => l.remaining > 1e-9).length;
}

// Lines still on the order after this bill — goods the supplier did not send.
export function shortageAfterBill(order, billedItems = [], purchaseInvoices = [], goodsReceipts = []) {
  const billed = new Map();
  (billedItems || []).forEach((it) => { const k = lineKey(it); billed.set(k, (billed.get(k) || 0) + n2(it.qty)); });
  return orderLines(order, purchaseInvoices, goodsReceipts).map((l) => {
    const take = Math.min(l.remaining, billed.get(lineKey(l)) || 0);
    billed.set(lineKey(l), Math.max(0, (billed.get(lineKey(l)) || 0) - take));
    return { ...l, billed: q4(take), shortage: q4(l.remaining - take) };
  }).filter((l) => l.shortage > 1e-9);
}

export function applyBackorderToOrder(order, shortageLines = []) {
  const extra = new Map();
  shortageLines.forEach((l) => extra.set(lineKey(l), (extra.get(lineKey(l)) || 0) + n2(l.shortage ?? l.qty)));
  return (order.items || []).map((it) => {
    const add = extra.get(lineKey(it)) || 0;
    if (add <= 0) return it;
    extra.delete(lineKey(it));
    return { ...it, backorderedQty: q4(n2(it.backorderedQty) + add) };
  });
}

export function mergeOrderItems(existing = [], incoming = []) {
  const list = existing.map((it) => ({ ...it }));
  incoming.forEach((n) => {
    const i = list.findIndex((it) => lineKey(it) === lineKey(n));
    if (i >= 0) {
      const qty = q4(n2(list[i].qty) + n2(n.qty));
      list[i] = { ...list[i], ...n, qty, lineTotal: q4(qty * n2(n.unitCost ?? list[i].unitCost) * (1 + n2(n.taxPerc ?? list[i].taxPerc) / 100)) };
    } else list.push(n);
  });
  return list;
}

export function backorderItemsFromShortage(shortageLines = []) {
  return shortageLines.map((l) => {
    const qty = n2(l.shortage ?? l.qty);
    return {
      productId: l.productId || null, name: l.name, code: l.code || "", brand: l.brand || "", unit: l.unit || "Pcs", unitFactor: l.unitFactor || 1,
      qty, unitCost: n2(l.unitCost), taxPerc: n2(l.taxPerc), lineTotal: q4(qty * n2(l.unitCost) * (1 + n2(l.taxPerc) / 100)),
    };
  });
}

// Ids compared without case: an earlier build saved goodsReceiptIds in capitals (utils/capsSavedText.js).
export const sameDocId = (a, b) => !!a && !!b && String(a).toLowerCase() === String(b).toLowerCase();

export function billOfReceipt(grn, purchaseInvoices = []) {
  return purchaseInvoices.find((p) => p.status !== "cancelled" && (sameDocId(p?.goodsReceiptId, grn.id) || (p?.goodsReceiptIds || []).some((id) => sameDocId(id, grn.id)))) || null;
}

export function docTotals(items = [], withTax = true) {
  let sub = 0, tax = 0;
  items.forEach((it) => {
    const line = n2(it.qty) * n2(it.unitCost);
    sub += line;
    if (withTax) tax += (line * n2(it.taxPerc)) / 100;
  });
  return { sub: q4(sub), tax: q4(tax), grand: q4(sub + tax) };
}
// ---- Close the loop: what a received note or bill says against the order it was made from -------------------------------
// Each difference: { kind, level, name, unit, ... }. level "warn" = needs a look (more than ordered, not ordered, other unit,
// other rate); level "info" = a normal part-delivery (less than still due). The order's own earlier receipts are counted:
// excludeGrnId / excludeBillId leave out the document being checked, so a saved one compares the same as one still being typed.
const RATE_TOLERANCE = 0.005;
export function orderDifferences(order, items, { purchaseInvoices = [], goodsReceipts = [], excludeBillId = "", excludeGrnId = "" } = {}) {
  if (!order) return [];
  const before = orderLines(order,
    purchaseInvoices.filter((p) => p?.id !== excludeBillId), goodsReceipts.filter((g) => g?.id !== excludeGrnId));
  const got = new Map();
  (items || []).forEach((it) => {
    if (!(n2(it.qty) > 0)) return;
    const k = lineKey(it);
    const cur = got.get(k) || { ...it, qty: 0, cost: 0 };
    cur.cost += n2(it.qty) * n2(it.unitCost);
    cur.qty = q4(cur.qty + n2(it.qty));
    got.set(k, cur);
  });
  const out = [];
  const seen = new Set();
  before.forEach((l) => {
    const k = lineKey(l);
    seen.add(k);
    const g = got.get(k);
    const gotQty = g ? g.qty : 0;
    if (gotQty > l.remaining + 1e-9) out.push({ kind: "over", level: "warn", name: l.name, unit: l.unit, ordered: q4(n2(l.qty)), remaining: l.remaining, got: gotQty, excess: q4(gotQty - l.remaining) });
    else if (l.remaining > 1e-9 && gotQty + 1e-9 < l.remaining) out.push({ kind: "short", level: "info", name: l.name, unit: l.unit, ordered: q4(n2(l.qty)), remaining: l.remaining, got: gotQty, missing: q4(l.remaining - gotQty) });
    if (g && n2(l.unitCost) > 0 && g.cost > 0 && Math.abs(g.cost / g.qty - n2(l.unitCost)) / n2(l.unitCost) > RATE_TOLERANCE) {
      const rate = g.cost / g.qty;
      out.push({ kind: "price", level: "warn", name: l.name, unit: l.unit, orderedRate: n2(l.unitCost), gotRate: q4(rate), pct: Math.round(((rate - n2(l.unitCost)) / n2(l.unitCost)) * 1000) / 10 });
    }
  });
  got.forEach((g, k) => {
    if (seen.has(k)) return;
    const sameProduct = g.productId && before.some((l) => l.productId === g.productId);
    out.push(sameProduct
      ? { kind: "unit", level: "warn", name: g.name, unit: g.unit, orderedUnit: before.filter((l) => l.productId === g.productId).map((l) => l.unit).join(", "), got: g.qty }
      : { kind: "extra", level: "warn", name: g.name, unit: g.unit, got: g.qty });
  });
  return out;
}

/** The differences as plain sentences. */
export function differenceLines(diffs, bn = false) {
  const f = (v) => String(q4(v));
  return (diffs || []).map((d) => {
    if (d.kind === "over") return bn ? `${d.name}: অর্ডারে বাকি ${f(d.remaining)} ${d.unit}, এসেছে ${f(d.got)} - ${f(d.excess)} বেশি` : `${d.name}: ${f(d.remaining)} ${d.unit} still due, ${f(d.got)} came - ${f(d.excess)} more than ordered`;
    if (d.kind === "short") return bn ? `${d.name}: অর্ডারে বাকি ${f(d.remaining)} ${d.unit}, এসেছে ${f(d.got)} - ${f(d.missing)} কম (বাকি থাকবে)` : `${d.name}: ${f(d.remaining)} ${d.unit} still due, ${f(d.got)} came - ${f(d.missing)} short (stays open)`;
    if (d.kind === "price") return bn ? `${d.name}: অর্ডারের রেট ${f(d.orderedRate)}, এবার ${f(d.gotRate)} (${d.pct > 0 ? "+" : ""}${d.pct}%)` : `${d.name}: ordered at ${f(d.orderedRate)}, now ${f(d.gotRate)} (${d.pct > 0 ? "+" : ""}${d.pct}%)`;
    if (d.kind === "unit") return bn ? `${d.name}: অর্ডারে একক ${d.orderedUnit}, এবার ${d.unit}` : `${d.name}: ordered in ${d.orderedUnit}, now in ${d.unit}`;
    return bn ? `${d.name}: অর্ডারে ছিল না, ${f(d.got)} ${d.unit} এসেছে` : `${d.name}: not on the order, ${f(d.got)} ${d.unit} came`;
  });
}