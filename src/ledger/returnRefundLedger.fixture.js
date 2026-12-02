// Old-shaped returns (no refundMode) covering every refund path the ledger posts: refund on a live voucher, refund with no
// voucher (fallback), refund whose voucher was cancelled (fallback), applied-only, and a bank refund. Used by
// returnRefundLedger.test.js to prove these records keep the exact balances they had before refundMode existed.
export const S = "s1";

export const oldShapeData = {
  salesInvoices: [
    { id: "si1", shopId: S, status: "paid", invoiceNo: "SI-1", invoiceDate: "2026-10-01", customerId: "c1", customerName: "Al Noor", grandTotal: 210, totalVat: 10, amountPaid: 210, paymentMethod: "cash" },
    { id: "si2", shopId: S, status: "paid", invoiceNo: "SI-2", invoiceDate: "2026-10-02", customerId: "c2", customerName: "Star", grandTotal: 105, totalVat: 5, amountPaid: 105, paymentMethod: "bank_transfer", paymentBank: "ADCB" },
    { id: "si3", shopId: S, status: "paid", invoiceNo: "SI-3", invoiceDate: "2026-10-03", customerId: "c1", customerName: "Al Noor", grandTotal: 63, totalVat: 3, amountPaid: 63, paymentMethod: "credit", settleKind: "return" },
  ],
  receipts: [
    { id: "rv1", shopId: S, status: "active", receiptNo: "RCT-1", receiptDate: "2026-10-05", customerId: "c1", customerName: "Al Noor", method: "cash", totalAmount: 42, allocations: [], isRefund: true, returnId: "sr1", returnNo: "SR-1" },
    { id: "rv2", shopId: S, status: "cancelled", receiptNo: "RCT-2", receiptDate: "2026-10-06", customerId: "c2", customerName: "Star", method: "cash", totalAmount: 21, allocations: [], isRefund: true, returnId: "sr3", returnNo: "SR-3" },
  ],
  salesReturns: [
    { id: "sr1", shopId: S, status: "confirmed", returnNo: "SR-1", returnDate: "2026-10-05", invoiceId: "si1", partyId: "c1", partyName: "Al Noor", total: 42, totalVat: 2, appliedToInvoice: 0, appliedAllocations: [], refundAmount: 42, refundMethod: "cash", refundVoucherId: "rv1", refundVoucherCol: "salesReceipts" },
    { id: "sr2", shopId: S, status: "confirmed", returnNo: "SR-2", returnDate: "2026-10-06", invoiceId: "si2", partyId: "c2", partyName: "Star", total: 21, totalVat: 1, appliedToInvoice: 0, appliedAllocations: [], refundAmount: 21, refundMethod: "bank_transfer" },
    { id: "sr3", shopId: S, status: "confirmed", returnNo: "SR-3", returnDate: "2026-10-06", invoiceId: "si2", partyId: "c2", partyName: "Star", total: 21, totalVat: 1, appliedToInvoice: 0, appliedAllocations: [], refundAmount: 21, refundMethod: "cash", refundVoucherId: "rv2", refundVoucherCol: "salesReceipts" },
    { id: "sr4", shopId: S, status: "confirmed", returnNo: "SR-4", returnDate: "2026-10-07", invoiceId: "si3", partyId: "c1", partyName: "Al Noor", total: 63, totalVat: 3, appliedToInvoice: 63, appliedAllocations: [{ invoiceId: "si3", amount: 63 }], refundAmount: 0, refundMethod: "" },
  ],
  purchaseInvoices: [
    { id: "pi1", shopId: S, status: "paid", invoiceNo: "PI-1", invoiceDate: "2026-10-01", vendorId: "v1", vendorName: "Gulf", grandTotal: 420, totalTax: 20, amountPaid: 420, paymentMethod: "cash" },
    { id: "pi2", shopId: S, status: "partial", invoiceNo: "PI-2", invoiceDate: "2026-10-02", vendorId: "v2", vendorName: "Delta", grandTotal: 315, totalTax: 15, amountPaid: 100, paymentMethod: "credit" },
  ],
  payments: [
    { id: "pv1", shopId: S, status: "active", paymentNo: "PMT-1", paymentDate: "2026-10-08", vendorId: "v1", vendorName: "Gulf", method: "cash", totalAmount: 84, allocations: [], isRefund: true, returnId: "pr1", returnNo: "PR-1" },
  ],
  purchaseReturns: [
    { id: "pr1", shopId: S, status: "confirmed", returnNo: "PR-1", returnDate: "2026-10-08", invoiceId: "pi1", partyId: "v1", partyName: "Gulf", total: 84, totalVat: 4, appliedToInvoice: 0, appliedAllocations: [], refundAmount: 84, refundMethod: "cash", refundVoucherId: "pv1", refundVoucherCol: "purchasePayments" },
    { id: "pr2", shopId: S, status: "confirmed", returnNo: "PR-2", returnDate: "2026-10-09", invoiceId: "pi1", partyId: "v1", partyName: "Gulf", total: 42, totalVat: 2, appliedToInvoice: 0, appliedAllocations: [], refundAmount: 42, refundMethod: "cheque" },
    { id: "pr3", shopId: S, status: "confirmed", returnNo: "PR-3", returnDate: "2026-10-09", invoiceId: "pi2", partyId: "v2", partyName: "Delta", total: 105, totalVat: 5, appliedToInvoice: 105, appliedAllocations: [{ invoiceId: "pi2", amount: 105 }], refundAmount: 0, refundMethod: "" },
  ],
};

export const ledgerOpts = {
  shopId: S,
  customers: [{ id: "c1", customerName: "Al Noor" }, { id: "c2", customerName: "Star" }],
  vendors: [{ id: "v1", vendorName: "Gulf" }, { id: "v2", vendorName: "Delta" }],
};
