import test from "node:test";
import assert from "node:assert/strict";
import { grnBilling, grnListCsvRows, grnListFileName, grnListTotals } from "./grnList.js";

const grn = (id, items, extra = {}) => ({ id, grnNo: id, receiveDate: "2026-12-02", vendorName: "Gulf Parts", status: "confirmed", items, ...extra });
const a = (qty, unitCost) => ({ productId: "a", unit: "Pcs", qty, unitCost });
const b = (qty, unitCost) => ({ productId: "b", unit: "Box", qty, unitCost });
const g1 = grn("GRN-1", [a(10, 5), b(2, 100)]);
const g2 = grn("GRN-2", [a(4, 5)]);
const g3 = grn("GRN-3", [a(3, 5)]);
const g4 = grn("GRN-4", [a(1, 5)], { status: "cancelled" });
const receipts = [g1, g2, g3, g4];
// GRN-1 billed alone: 10 a at 5.5 (dearer), 1 b at 100 (one box not on the bill), 5% VAT on top
const pi1 = { id: "p1", invoiceNo: "PI-1", invoiceDate: "2026-12-03", status: "confirmed", goodsReceiptId: "GRN-1",
  items: [{ productId: "a", unit: "Pcs", qty: 10, unitCost: 5.5, lineTotal: 57.75, taxAmt: 2.75 }, { productId: "b", unit: "Box", qty: 1, unitCost: 100, lineTotal: 105, taxAmt: 5 }] };
// GRN-2 and GRN-3 combined into one bill of 6 a (one short) at 5
const pi2 = { id: "p2", invoiceNo: "PI-2", invoiceDate: "2026-12-04", status: "paid", goodsReceiptId: "GRN-2", goodsReceiptIds: ["GRN-2", "GRN-3"],
  items: [{ productId: "a", unit: "Pcs", qty: 6, unitCost: 5, lineTotal: 30, taxAmt: 0 }] };
const pi0 = { id: "p0", invoiceNo: "PI-0", status: "cancelled", goodsReceiptId: "GRN-3", items: [a(3, 9)] };
const bills = [pi0, pi1, pi2];
const row = (g) => ({ grn: g, ...grnBilling(g, bills, receipts) });

test("received against billed: own bill, combined bill shared in note order, not billed, cancelled", () => {
  assert.deepEqual(grnBilling(g1, bills, receipts), { state: "billed", bill: { id: "p1", no: "PI-1", date: "2026-12-03" }, receivedQty: 12, receivedValue: 250,
    billedQty: 11, billedValue: 155, notBilledQty: 1, notBilledValue: 100, rateDiff: 5 });
  const r2_ = grnBilling(g2, bills, receipts), r3 = grnBilling(g3, bills, receipts);
  assert.deepEqual([r2_.bill.no, r2_.billedQty, r2_.billedValue, r2_.notBilledQty], ["PI-2", 4, 20, 0]);
  assert.deepEqual([r3.bill.no, r3.billedQty, r3.billedValue, r3.notBilledQty, r3.notBilledValue], ["PI-2", 2, 10, 1, 5]);
  const none = grnBilling(g3, [pi0], receipts);
  assert.deepEqual([none.state, none.bill, none.notBilledQty, none.notBilledValue], ["notBilled", null, 3, 15]);
  assert.deepEqual([grnBilling(g4, bills, receipts).state, grnBilling(g4, bills, receipts).notBilledValue], ["cancelled", 0]);
});

test("totals leave cancelled notes out; CSV rows", () => {
  const rows = [row(g1), row(g2), row(g3), row(g4), { grn: grn("GRN-5", [b(1, 80)]), ...grnBilling(grn("GRN-5", [b(1, 80)]), bills, receipts) }];
  assert.deepEqual(grnListTotals(rows), { count: 5, liveCount: 4, notBilledCount: 1, receivedQty: 20, receivedValue: 365, billedQty: 17, billedValue: 185, notBilledQty: 3, notBilledValue: 185, rateDiff: 5 });
  const csv = grnListCsvRows(rows);
  assert.equal(csv[0].join("|"), "Date|GRN No|Supplier|Supplier DN|Order No|Received Qty|Received Value|Billed Qty|Billed Value|Not Billed Qty|Not Billed Value|Rate Difference|Bill No|Status");
  assert.deepEqual(csv[1], ["2026-12-02", "GRN-1", "Gulf Parts", "", "", "12", "250.00", "11", "155.00", "1", "100.00", "5.00", "PI-1", "Billed"]);
  assert.equal(csv[5][13], "Not billed");
  assert.deepEqual(csv[6].slice(0, 2), ["Total", "4 note(s)"]);
  assert.deepEqual(grnListTotals([]).receivedValue, 0);
  assert.equal(grnListFileName("", "2026-12-31"), "goods-received-notes-start_2026-12-31.csv");
});

test("a combined bill saved with capital ids is still shared over its notes", () => {
  const g = (id, qty) => ({ id, grnNo: id, status: "confirmed", items: [{ productId: "a", unit: "PCS", qty, unitCost: 6 }] });
  const notes = [g("5bd8d2fa", 3), g("03685121", 4)];
  const pi = { id: "p", invoiceNo: "PI-0002", status: "confirmed", goodsReceiptId: "5bd8d2fa", goodsReceiptIds: ["5BD8D2FA", "03685121"],
    items: [{ productId: "a", unit: "PCS", qty: 3, unitCost: 6, lineTotal: 18 }, { productId: "a", unit: "PCS", qty: 3, unitCost: 6, lineTotal: 18 }] };
  // the live check: GRN-0003 (3) first, GRN-0002 (4) second, the bill 6 -> 18.00 billed each, GRN-0002 one piece (6.00) not billed
  assert.deepEqual(notes.map((n) => { const r = grnBilling(n, [pi], notes); return [r.bill?.no, r.billedQty, r.billedValue, r.notBilledQty, r.notBilledValue]; }),
    [["PI-0002", 3, 18, 0, 0], ["PI-0002", 3, 18, 1, 6]]);
});
