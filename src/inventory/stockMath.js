// Stock on hand from the saved documents. Pure (no storage), so the app and erp-server
// (stockBalances, kept for staff who may not read every bill) count stock the same way.
import { itemBaseQty } from "./unitConversion.js";
import { addAdjustments, addWarrantyClaims } from "./stockMovements.js";

export const STOCK_AFFECTING_STATUSES = ["confirmed", "paid", "partial"];
const DELIVERY_NOTE_STOCK_STATUSES = ["confirmed", "invoiced"];
const RETURN_STOCK_STATUSES = ["confirmed"];
export const GOODS_RECEIPT_STOCK_STATUSES = ["confirmed", "invoiced"];

/** Every collection whose documents move stock (plus products, which carry opening stock). */
export const STOCK_SOURCE_COLLECTIONS = [
  "purchaseInvoices", "salesInvoices", "deliveryNotes", "salesReturns",
  "purchaseReturns", "stockAdjustments", "goodsReceipts", "warrantyClaims",
];

function itemsByProduct(items, productById, into = new Map(), sign = 1, onlyIds = null) {
  (items || []).forEach((it) => {
    if (!it?.productId) return;
    if (onlyIds && !onlyIds.has(it.productId)) return;
    const qty = itemBaseQty(it, productById.get(it.productId));
    if (qty <= 0) return;
    into.set(it.productId, (into.get(it.productId) || 0) + sign * qty);
  });
  return into;
}

function addInvoices(invoices, shopId, into, sign, productById, statuses = STOCK_AFFECTING_STATUSES, dnById = null, grnById = null, onlyIds = null) {
  invoices.forEach((inv) => {
    if (!inv || inv.isDeleted || inv.deleted) return;
    if (shopId && inv.shopId && inv.shopId !== shopId) return;
    if (!statuses.includes(inv.status)) return;
    // A branch transfer only moves stock inside the same shop, so its internal purchase invoice is not new stock.
    if (inv.internalTransfer || inv.sourceType === "branch_transfer") return;
    // The delivery note (given or received) already moved its goods; the bill only moves what differs from the note.
    const linked = sign < 0 && inv.deliveryNoteId ? { note: dnById?.get(inv.deliveryNoteId), statuses: DELIVERY_NOTE_STOCK_STATUSES }
      : sign > 0 && inv.goodsReceiptId ? { note: grnById?.get(inv.goodsReceiptId), statuses: GOODS_RECEIPT_STOCK_STATUSES }
      : null;
    if (linked) {
      if (!linked.note) return;
      const noteCounted = !linked.note.isDeleted && !linked.note.deleted && linked.statuses.includes(linked.note.status);
      const diff = itemsByProduct(inv.items, productById, new Map(), 1, onlyIds);
      if (noteCounted) itemsByProduct(linked.note.items, productById, diff, -1, onlyIds);
      diff.forEach((q, id) => { if (Math.abs(q) > 1e-9) into.set(id, (into.get(id) || 0) + sign * q); });
      return;
    }
    itemsByProduct(inv.items, productById, into, sign, onlyIds);
  });
}

// Movement of `docs` in base units; delivery notes / goods receipts linked from a bill are looked up in `lookup`.
function movementOf(docs, lookup, shopId, productById, onlyIds) {
  const movement = new Map();
  const grnById = new Map((lookup.goodsReceipts || []).filter((g) => g?.id).map((g) => [g.id, g]));
  const dnById = new Map((lookup.deliveryNotes || []).filter((d) => d?.id).map((d) => [d.id, d]));
  addInvoices(docs.purchaseInvoices || [], shopId, movement, 1, productById, STOCK_AFFECTING_STATUSES, null, grnById, onlyIds);
  addInvoices(docs.goodsReceipts || [], shopId, movement, 1, productById, GOODS_RECEIPT_STOCK_STATUSES, null, null, onlyIds);
  addInvoices(docs.salesInvoices || [], shopId, movement, -1, productById, STOCK_AFFECTING_STATUSES, dnById, null, onlyIds);
  addInvoices(docs.deliveryNotes || [], shopId, movement, -1, productById, DELIVERY_NOTE_STOCK_STATUSES, null, null, onlyIds);
  addInvoices(docs.salesReturns || [], shopId, movement, 1, productById, RETURN_STOCK_STATUSES, null, null, onlyIds);
  addInvoices(docs.purchaseReturns || [], shopId, movement, -1, productById, RETURN_STOCK_STATUSES, null, null, onlyIds);
  addAdjustments(docs.stockAdjustments, shopId, movement, productById, onlyIds);
  addWarrantyClaims(docs.warrantyClaims, shopId, movement, productById, onlyIds);
  return movement;
}

const round4 = (v) => parseFloat(v.toFixed(4));

// Stock = opening stock + purchased + goods received − sold − delivered + sales returns − purchase returns ± adjustments, in base units.
// extras.serverStock (Map shopId -> Map productId -> qty, from erp-server stockBalances) replaces the local count for the
// products it holds; extras.pending (documents of this device never sent to the server) is added on top of it.
export function computeStockMap(products, purchaseInvoices, salesInvoices, shopId, deliveryNotes = [], extras = {}) {
  const onlyIds = extras.onlyProductIds instanceof Set && extras.onlyProductIds.size
    ? extras.onlyProductIds
    : null;
  const productById = new Map((products || []).filter((p) => p?.id && (!onlyIds || onlyIds.has(p.id))).map((p) => [p.id, p]));
  const docs = { ...extras, purchaseInvoices, salesInvoices, deliveryNotes };
  const movement = movementOf(docs, docs, shopId, productById, onlyIds);
  const server = extras.serverStock instanceof Map && shopId ? extras.serverStock.get(shopId) : null;
  const pending = server && server.size ? movementOf(extras.pending || {}, docs, shopId, productById, onlyIds) : null;
  const stock = new Map();
  productById.forEach((p, id) => {
    if (pending && server.has(id)) {
      stock.set(id, round4((Number(server.get(id)) || 0) + (pending.get(id) || 0)));
      return;
    }
    stock.set(id, round4((Number(p.openingStock) || 0) + (movement.get(id) || 0)));
  });
  return stock;
}
