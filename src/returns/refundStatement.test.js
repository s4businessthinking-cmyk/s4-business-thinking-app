import test from "node:test";
import assert from "node:assert/strict";
import { refundVoucherStatementFields, returnsAsLedgerVouchers } from "./returnsDomain.js";
import { buildGlobalLedger, balances } from "../ledger/globalLedger.js";

// Statement arithmetic of vouchers/PartyLedgerWindow.jsx (entriesByParty + sumFiltered): a bill adds its total, the part
// of its paid amount not covered by a live voucher's allocations is a direct settlement, and every live voucher row
// settles its amount. closing = bills - settlements.
function statementClosing(invoices, vouchers) {
  const live = vouchers.filter((v) => v.status !== "cancelled");
  const allocByInv = new Map();
  live.forEach((v) => (v.allocations || []).forEach((a) => allocByInv.set(a.invoiceId, (allocByInv.get(a.invoiceId) || 0) + (parseFloat(a.amount) || 0))));
  let bill = 0, settle = 0;
  invoices.forEach((inv) => {
    bill += inv.total;
    const direct = inv.paid - (allocByInv.get(inv.id) || 0);
    if (direct > 0.01) settle += direct;
  });
  live.forEach((v) => { settle += parseFloat(v.amount) || 0; });
  return Math.round((bill - settle) * 100) / 100;
}

// The two feeds as siReceiptActions.jsx:305 builds them, before and after the fix.
const feedBefore = (r) => ({ id: r.id, method: r.isRefund ? (r.method ? `${r.method} · Refund` : "Refund") : r.method, amount: r.totalAmount, status: r.status, allocations: r.isRefund ? [] : (r.allocations || []) });
const feedAfter = (r) => ({ id: r.id, method: r.method, amount: r.totalAmount, ...(r.isRefund ? refundVoucherStatementFields(r) : {}), status: r.status, allocations: r.isRefund ? [] : (r.allocations || []) });

const S = "s1";
const sale = { id: "si1", shopId: S, status: "paid", invoiceNo: "SI-1", invoiceDate: "2026-10-01", customerId: "c1", customerName: "Al Noor", grandTotal: 100, totalVat: 0, amountPaid: 100, paymentMethod: "cash" };
const saleRow = { id: "si1", total: 100, paid: 100 };
const sr = { id: "sr1", shopId: S, status: "confirmed", returnNo: "SR-1", returnDate: "2026-10-05", invoiceId: "si1", invoiceNo: "SI-1", partyId: "c1", partyName: "Al Noor", total: 100, totalVat: 0, appliedToInvoice: 0, appliedAllocations: [], refundAmount: 100, refundMethod: "cash", refundVoucherId: "rv1", refundVoucherCol: "salesReceipts" };
const rv = { id: "rv1", shopId: S, status: "active", receiptNo: "RCT-1", receiptDate: "2026-10-05", customerId: "c1", customerName: "Al Noor", method: "cash", totalAmount: 100, allocations: [], isRefund: true, returnId: "sr1", returnNo: "SR-1" };
const ledgerOpts = { shopId: S, customers: [{ id: "c1", customerName: "Al Noor" }], vendors: [{ id: "v1", vendorName: "Gulf" }] };

test("cash sale, goods returned, cash refunded: statement closes at 0 like the ledger (was -100)", () => {
  const credit = returnsAsLedgerVouchers([sr], "sales");
  assert.equal(statementClosing([saleRow], [feedBefore(rv), ...credit]), -100);
  assert.equal(statementClosing([saleRow], [feedAfter(rv), ...credit]), 0);
  const { postings } = buildGlobalLedger({ salesInvoices: [sale], salesReturns: [sr], receipts: [rv] }, ledgerOpts);
  assert.equal(balances(postings).get("c:c1"), 0);
});

test("the refund row stays on the statement for the record, with its amount in the label", () => {
  assert.deepEqual(refundVoucherStatementFields(rv), { method: "cash · Refund 100.00 (SR-1)", amount: 0 });
});

test("supplier side: paid purchase, goods returned, cash received back closes at 0", () => {
  const pr = { ...sr, id: "pr1", returnNo: "PR-1", invoiceId: "pi1", partyId: "v1", partyName: "Gulf", refundVoucherId: "pv1", refundVoucherCol: "purchasePayments" };
  const pv = { id: "pv1", status: "active", paymentNo: "PMT-1", method: "bank_transfer", totalAmount: 100, allocations: [], isRefund: true, returnId: "pr1", returnNo: "PR-1" };
  const rows = [{ id: "pi1", total: 100, paid: 100 }];
  assert.equal(statementClosing(rows, [feedBefore(pv), ...returnsAsLedgerVouchers([pr], "purchase")]), -100);
  assert.equal(statementClosing(rows, [feedAfter(pv), ...returnsAsLedgerVouchers([pr], "purchase")]), 0);
});

test("an unpaid advance shows as credit; once paid out the statement closes at 0", () => {
  const adv = { ...sr, refundMode: "advance", refundMethod: "", refundVoucherId: null, refundVoucherCol: "" };
  assert.equal(statementClosing([saleRow], returnsAsLedgerVouchers([adv], "sales")), -100);
  const paid = { ...adv, refundMode: "paid", refundMethod: "cash", refundPaidDate: "2026-10-20", refundVoucherId: "rv1", refundVoucherCol: "salesReceipts" };
  assert.equal(statementClosing([saleRow], [feedAfter(rv), ...returnsAsLedgerVouchers([paid], "sales")]), 0);
});

test("receipts and refund vouchers with no return keep their old statement amount", () => {
  const receipt = { id: "r9", status: "active", method: "cheque", totalAmount: 40, allocations: [{ invoiceId: "si1", amount: 40 }] };
  const looseRefund = { id: "r8", status: "active", method: "cash", totalAmount: 25, allocations: [], isRefund: true, warrantyClaimNo: "WC-1" };
  assert.deepEqual(feedAfter(receipt), feedBefore(receipt));
  assert.deepEqual(feedAfter(looseRefund), feedBefore(looseRefund));
});
