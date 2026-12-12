import test from "node:test";
import assert from "node:assert/strict";
import { dnInvoicing, dnListCsvRows, dnListFileName, dnListTotals, invoicesOfNote } from "./dnList.js";

const line = (productId, unit, qty, unitPrice) => ({ productId, unit, qty, unitPrice, lineTotal: qty * unitPrice, vatAmt: 0 });
const dn = (id, items, extra = {}) => ({ id, invoiceNo: id, invoiceDate: "2026-12-01", customerName: "Al Noor", status: "confirmed", items, grandTotal: items.reduce((t, it) => t + it.lineTotal, 0), ...extra });
const d1 = dn("DN-1", [line("a", "Pcs", 10, 10), line("b", "Box", 2, 50)]);
const d2 = dn("DN-2", [line("a", "Pcs", 5, 10)], { status: "invoiced", salesOrderNo: "SO-7", invoiceDate: "2026-12-05" });
const d3 = dn("DN-3", [line("a", "Pcs", 4, 10)], { status: "invoiced" });
// SI-1 bills 4 of DN-2's 5 at 11 + 5% VAT (lineTotal 46.20, vatAmt 2.20) -> 1 piece went out not billed
const sis = [
  { id: "s1", invoiceNo: "SI-1", invoiceDate: "2026-12-06", status: "paid", deliveryNoteId: "dn-2", items: [{ productId: "a", unit: "Pcs", qty: 4, unitPrice: 11, lineTotal: 46.2, vatAmt: 2.2 }] },
  { id: "s2", invoiceNo: "SI-2", invoiceDate: "2026-12-06", status: "cancelled", deliveryNoteId: "DN-1", items: [line("a", "Pcs", 10, 10)] },
  { id: "s3", invoiceNo: "SI-3", invoiceDate: "2026-12-07", status: "confirmed", deliveryNoteId: "DN-3", items: [line("a", "Pcs", 4, 10)] },
];
const row = (note) => ({ note, ...dnInvoicing(note, sis, "2026-12-12") });

test("invoices of a note: live, matched by id without case", () => {
  assert.deepEqual(invoicesOfNote(d2, sis).map((s) => s.invoiceNo), ["SI-1"]);
  assert.deepEqual(invoicesOfNote(d1, sis), []);
});

test("not invoiced, invoiced short and fully invoiced notes", () => {
  assert.deepEqual(dnInvoicing(d1, sis, "2026-12-12"), { state: "notInvoiced", invoices: [], deliveredQty: 12, deliveredValue: 200, invoicedQty: 0, invoicedValue: 0,
    pendingQty: 12, pendingValue: 200, shortQty: 0, shortValue: 0, ageDays: 11, value: 200 });
  assert.deepEqual(dnInvoicing(d2, sis, "2026-12-12"), { state: "invoiced", invoices: [{ id: "s1", no: "SI-1", date: "2026-12-06" }], deliveredQty: 5, deliveredValue: 50,
    invoicedQty: 4, invoicedValue: 44, pendingQty: 0, pendingValue: 0, shortQty: 1, shortValue: 10, ageDays: null, value: 50 });
  const full = dnInvoicing(d3, sis, "2026-12-12");
  assert.deepEqual([full.state, full.invoicedQty, full.shortQty, full.pendingQty], ["invoiced", 4, 0, 0]);
  for (const status of ["cancelled", "draft"]) {
    const x = dnInvoicing({ ...d1, status }, sis, "2026-12-12");
    assert.deepEqual([x.state, x.pendingQty, x.shortQty, x.ageDays], [status, 0, 0, null]);
  }
});

test("totals leave cancelled and draft notes out; CSV rows", () => {
  const rows = [row(d1), row(d2), row(d3), row({ ...d1, id: "DN-9", invoiceNo: "DN-9", status: "cancelled" })];
  assert.deepEqual(dnListTotals(rows), { count: 4, liveCount: 3, value: 290, deliveredQty: 21, deliveredValue: 290, invoicedQty: 8, invoicedValue: 84,
    pendingQty: 12, pendingValue: 200, shortQty: 1, shortValue: 10, pendingNotes: 1, oldestDays: 11 });
  const csv = dnListCsvRows(rows);
  assert.equal(csv[0].join("|"), "Date|DN No|Customer|Sales Order|Delivered Qty|Delivered Value|Invoiced Qty|Invoiced Value|Not Invoiced Qty|Not Invoiced Value|Days Out|Not Billed Qty|Not Billed Value|Invoice No|Status");
  assert.deepEqual(csv[1], ["2026-12-01", "DN-1", "Al Noor", "", "12", "200.00", "0", "0.00", "12", "200.00", "11", "0", "0.00", "", "Not invoiced"]);
  assert.deepEqual(csv[2], ["2026-12-05", "DN-2", "Al Noor", "SO-7", "5", "50.00", "4", "44.00", "0", "0.00", "", "1", "10.00", "SI-1", "Invoiced"]);
  assert.deepEqual(csv[5], ["Total", "3 note(s)", "", "", "21", "290.00", "8", "84.00", "12", "200.00", "oldest 11", "1", "10.00", "", "1 not invoiced"]);
  assert.equal(dnListFileName("2026-12-01", ""), "delivery-notes-2026-12-01_today.csv");
});
