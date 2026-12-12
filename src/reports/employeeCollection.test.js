import test from "node:test";
import assert from "node:assert/strict";
import { collectionEntries, collectorsOf, employeeCollection, methodGroup } from "./employeeCollection.js";
import { buildGlobalLedger } from "../ledger/globalLedger.js";

const S = "s1";
const bill = (id, extra) => ({ id, invoiceNo: id, shopId: S, status: "paid", invoiceDate: "2026-11-05", customerName: "Al Noor", customerMobile: "0501", grandTotal: 100, totalVat: 0, amountPaid: 100, balanceDue: 0, paymentMethod: "cash", salesmanName: "Rahim", ...extra });
const salesInvoices = [
  bill("SI-1"),
  // credit bill: 30 by receipt RCT-1, 20 off by return credit -> nothing taken with the bill
  bill("SI-2", { status: "partial", paymentMethod: "credit", amountPaid: 50, balanceDue: 50, salesmanName: "Karim" }),
  bill("SI-3", { paymentMethod: "card", grandTotal: 60, amountPaid: 60, salesmanName: "", createdByName: "Owner" }),
  bill("SI-4", { paymentMethod: "cheque", chequeStatus: "bounced", status: "partial" }),
  bill("SI-5", { paymentMethod: "cheque", chequeStatus: "pending", grandTotal: 40, amountPaid: 40, salesmanName: "Karim" }),
  bill("SI-X", { status: "cancelled" }),
  bill("SI-D", { status: "draft" }),
  bill("QT-1", { docKind: "quotation" }),
  bill("DN-1", { invoiceType: "delivery" }),
  bill("SI-O", { shopId: "s2" }),
  bill("SI-OLD", { invoiceDate: "2026-10-30" }),
];
const receipts = [
  { id: "r1", shopId: S, status: "active", receiptNo: "RCT-1", receiptDate: "2026-11-10", customerName: "Al Noor", method: "bank_transfer", totalAmount: 30, collectedByName: "Rahim", createdByName: "Owner", allocations: [{ invoiceId: "SI-2", amount: 30 }] },
  // settlement discount 2: 18 money + 2 discount
  { id: "r2", shopId: S, status: "active", receiptNo: "RCT-2", receiptDate: "2026-11-12", customerName: "Star", method: "cheque", chequeStatus: "cleared", totalAmount: 20, discountAmount: 2, createdByName: "Owner", allocations: [] },
  { id: "r3", shopId: S, status: "cancelled", chequeStatus: "bounced", receiptNo: "RCT-3", receiptDate: "2026-11-12", method: "cheque", totalAmount: 99, createdByName: "Owner", allocations: [] },
  { id: "r4", shopId: S, status: "active", isRefund: true, receiptNo: "RCT-4", receiptDate: "2026-11-15", customerName: "Al Noor", method: "cash", totalAmount: 15, createdByName: "Karim", returnId: "sr2" },
];
const salesReturns = [{ id: "sr1", shopId: S, status: "confirmed", invoiceId: "SI-2", returnDate: "2026-11-08", total: 20, settlement: "credit", appliedToInvoice: 20 }];
const NOV = { shopId: S, from: "2026-11-01", to: "2026-11-30" };
const data = { salesInvoices, receipts, salesReturns };

test("method groups: cash / bank (transfer, card) / cheque", () => {
  assert.deepEqual(["cash", "bank", "bank_transfer", "card", "cheque", "credit", ""].map(methodGroup), ["cash", "bank", "bank", "bank", "cheque", "cash", "cash"]);
});

test("entries: money with the bill, receipts and refunds, as the ledger counts them", () => {
  const e = collectionEntries(data, NOV);
  assert.deepEqual(e.map((x) => [x.no, x.kind, x.collector, x.group, x.amount, x.discount, x.chequePending]), [
    ["RCT-4", "refund", "Karim", "cash", -15, 0, false],
    ["RCT-2", "receipt", "Owner", "cheque", 18, 2, false],
    ["RCT-1", "receipt", "Rahim", "bank", 30, 0, false],
    ["SI-5", "bill", "Karim", "cheque", 40, 0, true],
    ["SI-3", "bill", "Owner", "bank", 60, 0, false],
    ["SI-1", "bill", "Rahim", "cash", 100, 0, false],
  ]);
});

test("per employee: cash + bank + cheque = net = with bills + receipts - refunds; totals agree with the ledger", () => {
  const { rows, totals } = employeeCollection(collectionEntries(data, NOV));
  assert.deepEqual(rows.map((r) => [r.name, r.cash, r.bank, r.cheque, r.net, r.atBill, r.byReceipt, r.refunds, r.discount, r.chequePending, r.entries]), [
    ["Rahim", 100, 30, 0, 130, 100, 30, 0, 0, 0, 2],
    ["Owner", 0, 60, 18, 78, 60, 18, 0, 2, 0, 2],
    ["Karim", -15, 0, 40, 25, 40, 0, 15, 0, 40, 2],
  ]);
  assert.deepEqual([totals.cash, totals.bank, totals.cheque, totals.net, totals.refunds], [85, 90, 58, 233, 15]);
  rows.forEach((r) => assert.equal(r2(r.cash + r.bank + r.cheque), r.net));
  // the ledger's money accounts over the same documents (all time, incl. SI-OLD's 100) move by the same net
  const all = employeeCollection(collectionEntries(data, { shopId: S })).totals.net;
  const { accounts, postings } = buildGlobalLedger({ salesInvoices, receipts, salesReturns }, { shopId: S });
  const moneyKeys = new Set([...accounts.values()].filter((a) => a.group === "money").map((a) => a.key));
  const ledgerNet = postings.filter((p) => moneyKeys.has(p.key)).reduce((t, p) => t + p.dr - p.cr, 0);
  assert.equal(Math.round(ledgerNet * 100) / 100, all);
});

test("filters: employee, customer, payment method; empty data", () => {
  const nos = (f) => collectionEntries(data, { ...NOV, ...f }).map((e) => e.no);
  assert.deepEqual(nos({ salesman: "Karim" }), ["RCT-4", "SI-5"]);
  assert.deepEqual(nos({ customer: "star" }), ["RCT-2"]);
  assert.deepEqual(nos({ method: "bank" }), ["RCT-1"]);
  assert.deepEqual(nos({ method: "card" }), ["SI-3"]);
  assert.deepEqual(collectorsOf(data, S), ["Karim", "Owner", "Rahim"]);
  assert.deepEqual(employeeCollection(collectionEntries({}, NOV)), employeeCollection([]));
  assert.deepEqual(employeeCollection([]).rows, []);
});

const r2 = (v) => Math.round(v * 100) / 100;
