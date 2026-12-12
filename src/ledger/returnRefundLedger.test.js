import test from "node:test";
import assert from "node:assert/strict";
import { buildGlobalLedger, balances } from "./globalLedger.js";
import { returnsAsLedgerVouchers } from "../returns/returnsDomain.js";
import { S, oldShapeData, ledgerOpts } from "./returnRefundLedger.fixture.js";

const nonZero = (postings) => Object.fromEntries([...balances(postings).entries()].filter(([, v]) => v !== 0).sort());
const refundLines = (postings) => postings
  .filter((p) => p.type === "refundPaid" || p.type === "refundReceived")
  .map((p) => `${p.no}:${p.key}:${p.dr}/${p.cr}`).join(" ");

// Recorded from globalLedger.js before refundMode existed (same fixture, unchanged code).
const BEFORE_BALANCES = {
  "a:adcb": 84, "a:bank": 42, "a:cash in hand": -189, "a:purchase return": -220, "a:purchase": 700, "a:sales return": 140,
  "a:sales": -360, "a:vat input": 24, "a:vat output": -11, "v:v2": -210,
};
const BEFORE_REFUNDS = "RCT-1:c:c1:42/0 RCT-1:a:cash in hand:0/42 SR-2:c:c2:21/0 SR-2:a:adcb:0/21 SR-3:c:c2:21/0 "
  + "SR-3:a:cash in hand:0/21 PMT-1:a:cash in hand:84/0 PMT-1:v:v1:0/84 PR-2:a:bank:42/0 PR-2:v:v1:0/42";

test("old-shaped returns keep the balances they had before refundMode", () => {
  const { postings } = buildGlobalLedger(oldShapeData, ledgerOpts);
  assert.deepEqual(nonZero(postings), BEFORE_BALANCES);
  assert.equal(refundLines(postings), BEFORE_REFUNDS);
});

test("refundMode paid posts the same as a return without the field", () => {
  const paid = (rows) => rows.map((r) => ({ ...r, refundMode: "paid" }));
  const data = { ...oldShapeData, salesReturns: paid(oldShapeData.salesReturns), purchaseReturns: paid(oldShapeData.purchaseReturns) };
  const { postings } = buildGlobalLedger(data, ledgerOpts);
  assert.deepEqual(nonZero(postings), BEFORE_BALANCES);
  assert.equal(refundLines(postings), BEFORE_REFUNDS);
});

const advanceData = () => ({
  salesInvoices: [{ id: "si1", shopId: S, status: "paid", invoiceNo: "SI-1", invoiceDate: "2026-10-01", customerId: "c1", grandTotal: 210, totalVat: 10, amountPaid: 210, paymentMethod: "cash" }],
  salesReturns: [{ id: "sr1", shopId: S, status: "confirmed", returnNo: "SR-1", returnDate: "2026-10-05", invoiceId: "si1", partyId: "c1", total: 42, totalVat: 2, appliedToInvoice: 0, appliedAllocations: [], refundAmount: 42, refundMethod: "", refundMode: "advance" }],
  purchaseInvoices: [{ id: "pi1", shopId: S, status: "paid", invoiceNo: "PI-1", invoiceDate: "2026-10-01", vendorId: "v1", grandTotal: 420, totalTax: 20, amountPaid: 420, paymentMethod: "cash" }],
  purchaseReturns: [{ id: "pr1", shopId: S, status: "confirmed", returnNo: "PR-1", returnDate: "2026-10-08", invoiceId: "pi1", partyId: "v1", total: 84, totalVat: 4, appliedToInvoice: 0, appliedAllocations: [], refundAmount: 84, refundMethod: "", refundMode: "advance" }],
});

test("an advance posts the return and VAT reversal but no cash; the credit stays on the party", () => {
  const { postings } = buildGlobalLedger(advanceData(), ledgerOpts);
  assert.equal(refundLines(postings), "");
  const b = balances(postings);
  assert.equal(b.get("c:c1"), -42); // shop owes the customer 42
  assert.equal(b.get("v:v1"), 84); // supplier owes the shop 84
  assert.equal(b.get("a:sales return"), 40);
  assert.equal(b.get("a:vat output"), -8); // 10 out on the sale, 2 back on the return
  assert.equal(b.get("a:purchase return"), -80);
  assert.equal(b.get("a:vat input"), 16);
  assert.equal(b.get("a:cash in hand"), 210 - 420);
});

test("paying out the advance later posts cash on the voucher date and clears the party", () => {
  const data = advanceData();
  data.salesReturns[0] = { ...data.salesReturns[0], refundMode: "paid", refundMethod: "cash", refundVoucherId: "rv1", refundVoucherCol: "salesReceipts" };
  data.receipts = [{ id: "rv1", shopId: S, status: "active", receiptNo: "RCT-9", receiptDate: "2026-10-20", customerId: "c1", method: "cash", totalAmount: 42, allocations: [], isRefund: true, returnId: "sr1" }];
  data.purchaseReturns[0] = { ...data.purchaseReturns[0], refundMode: "paid", refundMethod: "bank_transfer", refundVoucherId: "pv1", refundVoucherCol: "purchasePayments" };
  data.payments = [{ id: "pv1", shopId: S, status: "active", paymentNo: "PMT-9", paymentDate: "2026-10-21", vendorId: "v1", method: "bank_transfer", totalAmount: 84, allocations: [], isRefund: true, returnId: "pr1" }];
  const { postings } = buildGlobalLedger(data, ledgerOpts);
  assert.equal(refundLines(postings), "RCT-9:c:c1:42/0 RCT-9:a:cash in hand:0/42 PMT-9:a:bank:84/0 PMT-9:v:v1:0/84");
  assert.deepEqual(postings.filter((p) => p.no === "RCT-9").map((p) => p.date), ["2026-10-20", "2026-10-20"]);
  const b = balances(postings);
  assert.equal(b.get("c:c1"), 0);
  assert.equal(b.get("v:v1"), 0);
});

test("an advance used on the next purchase bill settles it with no cash", () => {
  const data = advanceData();
  // 84 advance applied to PI-2 (200): the bill shows 84 paid, 116 still due.
  data.purchaseInvoices.push({ id: "pi2", shopId: S, status: "partial", invoiceNo: "PI-2", invoiceDate: "2026-10-15", vendorId: "v1", grandTotal: 200, totalTax: 0, amountPaid: 84, advanceApplied: 84, paymentMethod: "credit" });
  data.purchaseReturns[0] = { ...data.purchaseReturns[0], appliedToInvoice: 84, appliedAllocations: [{ invoiceId: "pi2", invoiceNo: "PI-2", amount: 84 }], refundAmount: 0 };
  const { postings } = buildGlobalLedger(data, ledgerOpts);
  assert.equal(postings.filter((p) => p.no === "PI-2" && p.type === "purchasePayment").length, 0);
  const b = balances(postings);
  assert.equal(b.get("v:v1"), -116);
  assert.equal(b.get("a:cash in hand"), 210 - 420);
});

test("party statement rows: old returns unchanged, an advance carries its credit", () => {
  const old = returnsAsLedgerVouchers([
    { id: "a", status: "confirmed", returnNo: "SR-1", returnDate: "2026-10-05", invoiceId: "si1", partyId: "c1", total: 42, appliedToInvoice: 0, refundAmount: 42 },
    { id: "b", status: "confirmed", returnNo: "SR-2", returnDate: "2026-10-06", invoiceId: "si1", partyId: "c1", total: 30, appliedToInvoice: 12.345, refundAmount: 17.655 },
  ], "sales");
  assert.deepEqual(old.map((v) => [v.amount, v.typeLabel]), [[0, "Credit Note (Refunded)"], [12.345, "Credit Note"]]);

  const adv = returnsAsLedgerVouchers([
    { id: "c", status: "confirmed", returnNo: "PR-1", returnDate: "2026-10-08", invoiceId: "pi1", partyId: "v1", total: 84, appliedToInvoice: 20, refundAmount: 64, refundMode: "advance" },
  ], "purchase");
  assert.deepEqual(adv.map((v) => [v.amount, v.typeLabel, v.allocations[0].amount]), [[84, "Debit Note (Advance)", 20]]);
});

test("an advance saved in capitals (ADVANCE) posts no cash either, and the statement still shows it as an advance", () => {
  const data = advanceData();
  data.salesReturns[0] = { ...data.salesReturns[0], refundMode: "ADVANCE" };
  data.purchaseReturns[0] = { ...data.purchaseReturns[0], refundMode: "ADVANCE" };
  const caps = buildGlobalLedger(data, ledgerOpts).postings;
  assert.equal(refundLines(caps), "");
  assert.deepEqual(nonZero(caps), nonZero(buildGlobalLedger(advanceData(), ledgerOpts).postings));
  const adv = returnsAsLedgerVouchers([{ ...data.purchaseReturns[0], appliedToInvoice: 20, refundAmount: 64 }], "purchase");
  assert.deepEqual(adv.map((v) => [v.amount, v.typeLabel]), [[84, "Debit Note (Advance)"]]);
});
