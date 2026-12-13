// Credit Note and Debit Note registers for the Books hub. A credit note is what the shop gives a customer back -
// a sales return (goods) or a value note (money only, no goods); a debit note is the same raised on a supplier
// (purchase return / value note). One row per note of the period, in date order, with the bill it was raised
// against, its value before VAT, VAT and total, and how it was settled: taken off the bill's balance, refunded in
// cash / bank, or kept on the party as an advance (returns/returnList.js returnSettlement).
// Cancelled notes are left out of the register and its totals, and counted apart.

import { dayOf, inRange } from "./reportFilters.js";
import { returnSettlement } from "../returns/returnList.js";

const r2 = (v) => Math.round(((Number(v) || 0) + Number.EPSILON) * 100) / 100;
const MONEY = ["subtotal", "vat", "total", "offBill", "refunded", "advance"];

/**
 * returns: salesReturns (kind "credit") or purchaseReturns (kind "debit"). opts: { shopId, from, to, kind }.
 * -> { rows, totals: { count, goods, valueNotes, cancelled, subtotal, vat, total, offBill, refunded, advance } }
 * row: { id, date, no, valueNote, party, invoiceId, billNo, supplierBillNo, reason, qty, subtotal, vat, total,
 *        offBill, refunded, advance, refundMethod }
 */
export function noteRegister(returns, { shopId = "", from = "", to = "", kind = "credit" } = {}) {
  const mine = (returns || []).filter((r) => r && (!shopId || r.shopId === shopId) && inRange(dayOf(r.returnDate || r.createdAt), from, to));
  const rows = mine.filter((r) => r.status !== "cancelled").map((r) => {
    const s = returnSettlement(r);
    return {
      id: r.id, date: dayOf(r.returnDate || r.createdAt), no: r.returnNo || "", valueNote: s.valueNote, party: r.partyName || "",
      invoiceId: r.invoiceId || "", billNo: r.invoiceNo || "", supplierBillNo: kind === "debit" ? r.supplierInvoiceNo || "" : "", reason: r.reason || "",
      qty: s.qty, subtotal: s.subtotal, vat: s.vat, total: s.total, offBill: s.offBill, refunded: s.refunded, advance: s.advance,
      refundMethod: s.refunded > 0 ? r.refundMethod || "" : "",
    };
  }).sort((a, b) => a.date.localeCompare(b.date) || String(a.no).localeCompare(String(b.no), undefined, { numeric: true }));
  const totals = { count: rows.length, goods: rows.filter((r) => !r.valueNote).length, valueNotes: rows.filter((r) => r.valueNote).length, cancelled: mine.length - rows.length };
  MONEY.forEach((k) => { totals[k] = r2(rows.reduce((t, r) => t + r[k], 0)); });
  return { rows, totals };
}
