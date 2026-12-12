import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build } from "esbuild";

// accountsCalc.js is a browser module (extensionless imports), so both reports are bundled with the app's own esbuild,
// the same way reports/accountsCalc.test.js does it.
const here = fileURLToPath(new URL(".", import.meta.url));
const outDir = mkdtempSync(join(tmpdir(), "s4-refund-reports-"));
const outFile = join(outDir, "bundle.mjs");
await build({
  stdin: {
    contents: [
      'export { computeAccounts } from "../reports/accountsCalc.js";',
      'export { collectBankTransactions } from "../accounts/bankRec.js";',
      'export * from "./returnRefundLedger.fixture.js";',
    ].join("\n"),
    resolveDir: here, loader: "js",
  },
  bundle: true, format: "esm", platform: "node", outfile: outFile, logLevel: "silent", loader: { ".js": "jsx", ".jsx": "jsx" }, jsx: "automatic",
});
const { computeAccounts, collectBankTransactions, oldShapeData, S } = await import(pathToFileURL(outFile).href);
test.after(() => rmSync(outDir, { recursive: true, force: true }));

// Recorded from accountsCalc.js / bankRec.js before refundMode existed (same fixture, unchanged code).
const BEFORE = JSON.parse(readFileSync(join(here, "returnRefundReports.baseline.json"), "utf8"));

const MONEY_KEYS = ["moneyIn", "moneyOut", "cashOnSales", "receiptsIn", "refundsReceived", "cashOnPurch", "paymentsOut", "refundsPaid", "expensePaid"];
const asReportData = (d) => ({
  ...d, deliveryNotes: [], expenses: [], accountVouchers: [],
  extras: { salesReturns: d.salesReturns || [], purchaseReturns: d.purchaseReturns || [], stockAdjustments: [], goodsReceipts: [], warrantyClaims: [] },
});
const money = (d, from, to) => {
  const r = computeAccounts(asReportData(d), { products: [], shopId: S, from, to, bn: false });
  return Object.fromEntries(MONEY_KEYS.map((k) => [k, r[k]]));
};
const bank = (d) => collectBankTransactions(d, S).map((t) => `${t.key}:${t.dir}:${t.method}:${t.amount}:${t.date}`);

test("old-shaped returns give the same money in/out and bank lines as before refundMode", () => {
  assert.deepEqual(money(oldShapeData, "2026-10-01", "2026-10-31"), BEFORE.month);
  assert.deepEqual(money(oldShapeData, "2026-10-06", "2026-10-06"), BEFORE.day6);
  assert.deepEqual(bank(oldShapeData), BEFORE.bank);
});

const base = () => ({
  salesInvoices: [{ id: "si1", shopId: S, status: "paid", invoiceNo: "SI-1", invoiceDate: "2026-10-01", customerId: "c1", grandTotal: 210, totalVat: 10, amountPaid: 210, paymentMethod: "cash" }],
  purchaseInvoices: [{ id: "pi1", shopId: S, status: "paid", invoiceNo: "PI-1", invoiceDate: "2026-10-01", vendorId: "v1", grandTotal: 420, totalTax: 20, amountPaid: 420, paymentMethod: "cash" }],
  receipts: [], payments: [],
});
// Advance returns as returnsPost.js writes them carry no method; a bank method is set here as well so the bank
// reconciliation guard is actually exercised (without it a bank-method return row would be listed).
const advance = () => ({
  ...base(),
  salesReturns: [{ id: "sr1", shopId: S, status: "confirmed", returnNo: "SR-1", returnDate: "2026-10-05", invoiceId: "si1", partyId: "c1", total: 42, totalVat: 2, appliedToInvoice: 0, appliedAllocations: [], refundAmount: 42, refundMethod: "bank_transfer", refundMode: "advance" }],
  purchaseReturns: [{ id: "pr1", shopId: S, status: "confirmed", returnNo: "PR-1", returnDate: "2026-10-08", invoiceId: "pi1", partyId: "v1", total: 84, totalVat: 4, appliedToInvoice: 0, appliedAllocations: [], refundAmount: 84, refundMethod: "cheque", refundMode: "advance" }],
});
const paidOut = () => {
  const d = advance();
  d.salesReturns[0] = { ...d.salesReturns[0], refundMode: "paid", refundMethod: "cash", refundPaidDate: "2026-10-20", refundVoucherId: "rv1", refundVoucherCol: "salesReceipts" };
  d.receipts = [{ id: "rv1", shopId: S, status: "active", receiptNo: "RCT-9", receiptDate: "2026-10-20", customerId: "c1", method: "cash", totalAmount: 42, allocations: [], isRefund: true, returnId: "sr1" }];
  d.purchaseReturns[0] = { ...d.purchaseReturns[0], refundMode: "paid", refundMethod: "bank_transfer", refundPaidDate: "2026-10-21", refundVoucherId: "pv1", refundVoucherCol: "purchasePayments" };
  d.payments = [{ id: "pv1", shopId: S, status: "active", paymentNo: "PMT-9", paymentDate: "2026-10-21", vendorId: "v1", method: "bank_transfer", totalAmount: 84, allocations: [], isRefund: true, returnId: "pr1" }];
  return d;
};

test("an advance return counts 0 in money in/out and is not a bank line", () => {
  const m = money(advance(), "2026-10-01", "2026-10-31");
  assert.equal(m.refundsPaid, 0);
  assert.equal(m.refundsReceived, 0);
  assert.equal(m.moneyIn, 210);
  assert.equal(m.moneyOut, 420);
  assert.deepEqual(bank(advance()), []);
});

test("a paid-out advance counts once, on the payout date", () => {
  const d = paidOut();
  const returnDays = money(d, "2026-10-01", "2026-10-10");
  assert.deepEqual([returnDays.refundsPaid, returnDays.refundsReceived], [0, 0]);
  const payoutDays = money(d, "2026-10-15", "2026-10-31");
  assert.deepEqual([payoutDays.refundsPaid, payoutDays.refundsReceived], [42, 84]);
  const month = money(d, "2026-10-01", "2026-10-31");
  assert.deepEqual([month.refundsPaid, month.refundsReceived, month.moneyIn, month.moneyOut], [42, 84, 210 + 84, 420 + 42]);
  // Bank: only the supplier's bank refund voucher, on its own date; no second line from the return.
  assert.deepEqual(bank(d), ["purchasePayments:pv1:in:bank_transfer:84:2026-10-21"]);
});

test("the payout voucher's date wins; without a live voucher the payout date is used", () => {
  const d = paidOut();
  d.receipts[0] = { ...d.receipts[0], receiptDate: "2026-10-25" };
  assert.equal(money(d, "2026-10-25", "2026-10-25").refundsPaid, 42);
  assert.equal(money(d, "2026-10-20", "2026-10-20").refundsPaid, 0);
  d.receipts[0] = { ...d.receipts[0], status: "cancelled" };
  assert.equal(money(d, "2026-10-20", "2026-10-20").refundsPaid, 42);
});

test("cross-bill appliedAllocations do not count as cash on the settled bill (same as ledger)", () => {
  // Return on PI-1 credit applied to PI-2: amountPaid on PI-2 includes 84 with no cash / payment voucher.
  const d = {
    salesInvoices: [], receipts: [], payments: [],
    purchaseInvoices: [
      { id: "pi1", shopId: S, status: "paid", invoiceNo: "PI-1", invoiceDate: "2026-10-01", vendorId: "v1", grandTotal: 420, totalTax: 20, amountPaid: 420, paymentMethod: "cash" },
      { id: "pi2", shopId: S, status: "partial", invoiceNo: "PI-2", invoiceDate: "2026-10-15", vendorId: "v1", grandTotal: 200, totalTax: 0, amountPaid: 84, paymentMethod: "credit" },
    ],
    purchaseReturns: [{
      id: "pr1", shopId: S, status: "confirmed", returnNo: "PR-1", returnDate: "2026-10-08", invoiceId: "pi1", partyId: "v1",
      total: 84, totalVat: 4, appliedToInvoice: 84, appliedAllocations: [{ invoiceId: "pi2", invoiceNo: "PI-2", amount: 84 }], refundAmount: 0,
    }],
  };
  const m = money(d, "2026-10-01", "2026-10-31");
  // PI-1 cash 420; PI-2's 84 is return credit, not cash — cashOnPurch must stay 420.
  assert.equal(m.cashOnPurch, 420);
  assert.equal(m.paymentsOut, 0);
});

test("an advance saved in capitals (ADVANCE) also counts 0 in money in/out and is not a bank line", () => {
  const d = advance();
  d.salesReturns[0] = { ...d.salesReturns[0], refundMode: "ADVANCE" };
  d.purchaseReturns[0] = { ...d.purchaseReturns[0], refundMode: "ADVANCE" };
  const m = money(d, "2026-10-01", "2026-10-31");
  assert.deepEqual([m.refundsPaid, m.refundsReceived, m.moneyIn, m.moneyOut], [0, 0, 210, 420]);
  assert.deepEqual(bank(d), []);
});
