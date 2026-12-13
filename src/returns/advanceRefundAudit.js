// Read-only check for the fault fixed in b4e89e5: a return saved as "keep as advance" (refundMode ADVANCE in upper
// case) still got a refund voucher, i.e. a receipt / payment for money that never moved. Lists those vouchers so
// the owner can cancel them by hand; nothing is written here.
import { isAdvanceRefund } from "./returnApplied.js";

const n = (v) => parseFloat(String(v ?? "").replace(/,/g, "")) || 0;
const live = (d) => d && !d.isDeleted && String(d.status || "").toLowerCase() !== "cancelled";

/**
 * data: { salesReturns, purchaseReturns, salesReceipts, purchasePayments } (arrays of saved documents).
 * -> [{ kind: "sales" | "purchase", returnNo, returnDate, party, amount, voucherNo, voucherId, voucherAmount }]
 */
export function wrongAdvanceVouchers(data = {}) {
  const out = [];
  const scan = (kind, returns, vouchers, noKey) => {
    const byId = new Map((vouchers || []).filter(Boolean).map((v) => [v.id, v]));
    (returns || []).forEach((r) => {
      if (!live(r) || !isAdvanceRefund(r) || !r.refundVoucherId) return;
      const v = byId.get(r.refundVoucherId);
      if (!live(v)) return;
      out.push({
        kind, returnNo: r.returnNo || r.id, returnDate: String(r.returnDate || "").slice(0, 10),
        party: r.customerName || r.vendorName || "", amount: n(r.grandTotal ?? r.totalAmount),
        voucherNo: v[noKey] || r.refundVoucherNo || v.id, voucherId: v.id, voucherAmount: n(v.totalAmount),
      });
    });
  };
  scan("sales", data.salesReturns, data.salesReceipts, "receiptNo");
  scan("purchase", data.purchaseReturns, data.purchasePayments, "paymentNo");
  return out.sort((a, b) => a.returnDate.localeCompare(b.returnDate) || String(a.returnNo).localeCompare(String(b.returnNo)));
}

const NAMES = ["salesReturns", "purchaseReturns", "salesReceipts", "purchasePayments"];
/** The four collections out of a backup / export object, wherever it nests them (arrays, or id -> document maps). */
export function collectionsFrom(root) {
  const found = {};
  const rows = (v) => (Array.isArray(v) ? v : v && typeof v === "object" ? Object.entries(v).map(([id, d]) => (d && typeof d === "object" ? { id, ...d } : null)).filter(Boolean) : []);
  const walk = (node, depth) => {
    if (!node || typeof node !== "object" || depth > 4) return;
    NAMES.forEach((name) => { if (!found[name] && node[name] && typeof node[name] === "object") found[name] = rows(node[name]); });
    if (!Array.isArray(node)) Object.values(node).forEach((child) => walk(child, depth + 1));
  };
  walk(root, 0);
  return found;
}
