import test from "node:test";
import assert from "node:assert/strict";
import { collectionsFrom, wrongAdvanceVouchers } from "./advanceRefundAudit.js";

test("wrong advance vouchers: an advance return that still has a live refund voucher is listed; the rest are not", () => {
  const data = {
    salesReturns: [
      { id: "r1", returnNo: "SR-0003", returnDate: "2026-11-02", customerName: "Al Noor", grandTotal: 42, refundMode: "ADVANCE", refundVoucherId: "v1", refundVoucherNo: "RCT-0002" },
      { id: "r2", returnNo: "SR-0004", returnDate: "2026-11-03", refundMode: "advance", refundVoucherId: null },
      { id: "r3", returnNo: "SR-0005", returnDate: "2026-11-04", refundMode: "refund", refundVoucherId: "v2" },
      { id: "r4", returnNo: "SR-0006", returnDate: "2026-11-05", refundMode: "advance", refundVoucherId: "v3" },
      { id: "r5", returnNo: "SR-0007", returnDate: "2026-11-06", refundMode: "advance", refundVoucherId: "v1", status: "cancelled" },
    ],
    salesReceipts: [
      { id: "v1", receiptNo: "RCT-0002", totalAmount: 42, status: "active" }, { id: "v2", receiptNo: "RCT-0003", totalAmount: 10 },
      { id: "v3", receiptNo: "RCT-0004", totalAmount: 5, status: "cancelled" },
    ],
    purchaseReturns: [{ id: "p1", returnNo: "PR-0001", returnDate: "2026-11-01", vendorName: "Gulf", totalAmount: 7, refundMode: "Advance", refundVoucherId: "pv1" }],
    purchasePayments: [{ id: "pv1", paymentNo: "PMT-0009", totalAmount: 7 }],
  };
  assert.deepEqual(wrongAdvanceVouchers(data).map((x) => [x.kind, x.returnNo, x.voucherNo, x.voucherAmount, x.party]), [
    ["purchase", "PR-0001", "PMT-0009", 7, "Gulf"],
    ["sales", "SR-0003", "RCT-0002", 42, "Al Noor"],
  ]);
  assert.deepEqual(wrongAdvanceVouchers({}), []);
});

test("collections are found inside a nested export, as arrays or as id maps", () => {
  const found = collectionsFrom({ meta: 1, data: { collections: { salesReturns: { r1: { returnNo: "SR-1" } }, salesReceipts: [{ id: "v1" }] } } });
  assert.deepEqual(found.salesReturns, [{ id: "r1", returnNo: "SR-1" }]);
  assert.deepEqual(found.salesReceipts, [{ id: "v1" }]);
  assert.equal(found.purchaseReturns, undefined);
});
