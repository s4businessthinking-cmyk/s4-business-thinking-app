import test from "node:test";
import assert from "node:assert/strict";
import { returnListCsvRows, returnListFileName, returnListTotals, returnSettlement } from "./returnList.js";

const ret = (returnNo, extra = {}) => ({ id: returnNo, returnNo, returnDate: "2026-12-05", invoiceNo: "SI-1", partyName: "Al Noor", reason: "Damaged", status: "active",
  items: [{ qty: 2 }, { qty: 1 }], subtotal: 100, totalVat: 5, total: 105, appliedToInvoice: 105, refundAmount: 0, ...extra });
// SR-1 all off the bill; SR-2 40 off the bill, 65 refunded in cash; SR-3 refund kept as an advance; SR-4 a value note; SR-5 cancelled
const rows = [
  ret("SR-1"),
  ret("SR-2", { appliedToInvoice: 40, refundAmount: 65, refundMethod: "cash" }),
  ret("SR-3", { items: [{ qty: 4 }], subtotal: 40, totalVat: 2, total: 42, appliedToInvoice: 0, refundAmount: 42, refundMode: "advance" }),
  ret("SR-4", { noteType: "VALUE", items: [], subtotal: 20, totalVat: 1, total: 21, appliedToInvoice: 21 }),
  ret("SR-5", { status: "cancelled" }),
].map((r) => ({ ret: r, ...returnSettlement(r) }));

test("settlement per return: off bill, refunded now, kept as advance; value notes carry no quantity", () => {
  assert.deepEqual(returnSettlement(rows[0].ret), { state: "live", valueNote: false, qty: 3, subtotal: 100, vat: 5, total: 105, offBill: 105, refunded: 0, advance: 0 });
  assert.deepEqual([rows[1].offBill, rows[1].refunded, rows[1].advance], [40, 65, 0]);
  assert.deepEqual([rows[2].qty, rows[2].refunded, rows[2].advance], [4, 0, 42]);
  assert.deepEqual([rows[3].valueNote, rows[3].qty, rows[3].total], [true, 0, 21]);
  assert.equal(rows[4].state, "cancelled");
  assert.equal(returnSettlement({ total: 10.5, totalVat: 0.5 }).subtotal, 10);
});

test("totals leave cancelled returns out; CSV rows", () => {
  assert.deepEqual(returnListTotals(rows), { count: 5, liveCount: 4, valueNotes: 1, qty: 10, subtotal: 260, vat: 13, total: 273, offBill: 166, refunded: 65, advance: 42 });
  const csv = returnListCsvRows(rows);
  assert.equal(csv[0].join("|"), "Date|Return No|Bill No|Party|Reason|Qty|Before VAT|VAT|Total|Off Bill Balance|Refunded|Kept As Advance|Status");
  assert.deepEqual(csv[2], ["2026-12-05", "SR-2", "SI-1", "Al Noor", "Damaged", "3", "100.00", "5.00", "105.00", "40.00", "65.00", "0.00", "Active"]);
  assert.deepEqual([csv[4][5], csv[5][12]], ["Value note", "Cancelled"]);
  assert.deepEqual(csv[6], ["Total", "4 return(s)", "", "", "", "10", "260.00", "13.00", "273.00", "166.00", "65.00", "42.00", ""]);
  assert.equal(returnListFileName("purchase", "2026-12-01", ""), "purchase-returns-2026-12-01_today.csv");
});

test("a refund kept as an advance but saved in capitals is still an advance in the list", () => {
  const r = returnSettlement({ total: 42, totalVat: 2, items: [{ qty: 1 }], appliedToInvoice: 0, refundAmount: 42, refundMode: "ADVANCE" });
  assert.deepEqual([r.refunded, r.advance], [0, 42]);
});
