import test from "node:test";
import assert from "node:assert/strict";
import { noteRegister } from "./noteRegister.js";
import { buildGlobalLedger } from "../ledger/globalLedger.js";

const S = "s1";
const salesReturns = [
  // goods back, refunded in cash
  { id: "sr1", shopId: S, status: "confirmed", returnNo: "SR-0001", returnDate: "2026-12-05", invoiceId: "si1", invoiceNo: "SI-0001", partyId: "c1", partyName: "Alpha", reason: "Damaged",
    items: [{ productId: "p1", qty: 1, amount: 10.5, vatAmt: 0.5 }], subtotal: 10, totalVat: 0.5, total: 10.5, appliedToInvoice: 0, refundAmount: 10.5, refundMethod: "cash" },
  // a value note (rate difference), taken off the bill's balance
  { id: "sr2", shopId: S, status: "confirmed", returnNo: "SR-0002", returnDate: "2026-12-03", invoiceId: "si2", invoiceNo: "SI-0002", partyId: "c2", partyName: "Beta", reason: "Rate difference",
    noteType: "value", items: [], subtotal: 20, totalVat: 1, total: 21, appliedToInvoice: 21, refundAmount: 0 },
  // kept on the customer as an advance
  { id: "sr3", shopId: S, status: "confirmed", returnNo: "SR-0003", returnDate: "2026-12-07", invoiceId: "si1", invoiceNo: "SI-0001", partyId: "c1", partyName: "Alpha",
    items: [{ productId: "p1", qty: 2, amount: 21, vatAmt: 1 }], subtotal: 20, totalVat: 1, total: 21, appliedToInvoice: 0, refundAmount: 21, refundMode: "advance" },
  { id: "sr4", shopId: S, status: "cancelled", returnNo: "SR-0004", returnDate: "2026-12-08", partyName: "Alpha", items: [], total: 99, totalVat: 0 },
  { id: "sr5", shopId: S, status: "confirmed", returnNo: "SR-0005", returnDate: "2026-11-30", partyName: "Old", items: [], total: 50, totalVat: 0 },
  { id: "sr6", shopId: "other", status: "confirmed", returnNo: "SR-9", returnDate: "2026-12-05", partyName: "Other shop", items: [], total: 70, totalVat: 0 },
];
const DEC = { shopId: S, from: "2026-12-01", to: "2026-12-31" };

test("credit note register: the period's live notes in date order, value notes marked, how each was settled", () => {
  const reg = noteRegister(salesReturns, { ...DEC, kind: "credit" });
  assert.deepEqual(reg.rows.map((r) => [r.date, r.no, r.valueNote, r.party, r.billNo, r.qty, r.subtotal, r.vat, r.total, r.offBill, r.refunded, r.advance, r.refundMethod]), [
    ["2026-12-03", "SR-0002", true, "Beta", "SI-0002", 0, 20, 1, 21, 21, 0, 0, ""],
    ["2026-12-05", "SR-0001", false, "Alpha", "SI-0001", 1, 10, 0.5, 10.5, 0, 10.5, 0, "cash"],
    ["2026-12-07", "SR-0003", false, "Alpha", "SI-0001", 2, 20, 1, 21, 0, 0, 21, ""],
  ]);
  assert.deepEqual(reg.totals, { count: 3, goods: 2, valueNotes: 1, cancelled: 1, subtotal: 50, vat: 2.5, total: 52.5, offBill: 21, refunded: 10.5, advance: 21 });
  // every note is settled one way: the three ways add up to the total
  assert.equal(reg.totals.offBill + reg.totals.refunded + reg.totals.advance, reg.totals.total);
});

test("debit note register: the supplier's bill no kept; nothing in the period is an empty register", () => {
  const purchaseReturns = [{ id: "pr1", shopId: S, status: "confirmed", returnNo: "PR-0001", returnDate: "2026-12-06", invoiceId: "pi1", invoiceNo: "PI-0001", supplierInvoiceNo: "GULF-77", partyName: "Gulf",
    items: [{ productId: "p1", qty: 2, amount: 8.4, vatAmt: 0.4 }], subtotal: 8, totalVat: 0.4, total: 8.4, appliedToInvoice: 0, refundAmount: 8.4, refundMethod: "bank_transfer" }];
  const reg = noteRegister(purchaseReturns, { ...DEC, kind: "debit" });
  assert.deepEqual(reg.rows.map((r) => [r.no, r.billNo, r.supplierBillNo, r.total, r.refunded, r.refundMethod]), [["PR-0001", "PI-0001", "GULF-77", 8.4, 8.4, "bank_transfer"]]);
  // the same field is not shown on a credit note
  assert.equal(noteRegister(purchaseReturns, { ...DEC, kind: "credit" }).rows[0].supplierBillNo, "");
  assert.deepEqual(noteRegister([], DEC), { rows: [], totals: { count: 0, goods: 0, valueNotes: 0, cancelled: 0, subtotal: 0, vat: 0, total: 0, offBill: 0, refunded: 0, advance: 0 } });
});

test("the register's total is what the ledger posted to Sales Return for the period", () => {
  const data = { salesInvoices: [], purchaseInvoices: [], salesReturns };
  const { accounts, postings } = buildGlobalLedger(data, { shopId: S, customers: [{ id: "c1", customerName: "Alpha" }, { id: "c2", customerName: "Beta" }] });
  const key = [...accounts.values()].find((a) => a.name === "Sales Return").key;
  const posted = postings.filter((p) => p.key === key && p.date >= DEC.from && p.date <= DEC.to).reduce((t, p) => t + p.dr - p.cr, 0);
  const reg = noteRegister(salesReturns, { ...DEC, kind: "credit" });
  assert.equal(Math.round(posted * 100) / 100, reg.totals.subtotal);
});
