import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { grnLabel, invoiceAfterAdvanceShortfall, partyReturnCredit, planApplyReturnCreditToInvoice, planPartyReturnSettlement, planSettleLeftoverReturnCredits, poGrnFieldsFromInvoice, returnsAsLedgerVouchers, returnedQtyByLine, validateReturnItems, vendorReturnCredit } from "./returnsDomain.js";

describe("returns ledger + qty", () => {
  it("shows refund-only credit notes without settling AR", () => {
    const rows = returnsAsLedgerVouchers([
      { id: "1", returnNo: "SR0001", returnDate: "2026-11-01", status: "confirmed", partyName: "A", invoiceId: "i1", invoiceNo: "SI1", appliedToInvoice: 0, refundAmount: 50, total: 50 },
    ], "sales");
    assert.equal(rows.length, 1);
    assert.equal(rows[0].amount, 0);
    assert.equal(rows[0].allocations[0].amount, 0);
    assert.match(rows[0].typeLabel, /Refunded/);
  });

  it("caps returned qty by line index", () => {
    const map = returnedQtyByLine([
      { id: "r1", invoiceId: "i1", status: "confirmed", items: [{ lineIndex: 0, qty: 2 }, { lineIndex: 1, qty: 1 }] },
      { id: "r2", invoiceId: "i1", status: "cancelled", items: [{ lineIndex: 0, qty: 9 }] },
    ], "i1");
    assert.equal(map.get(0), 2);
    assert.equal(map.get(1), 1);
  });

  it("validateReturnItems blocks over-qty and copies PO/GRN fields", () => {
    const inv = { id: "i1", status: "confirmed", items: [{ qty: 5 }], purchaseOrderId: "po1", purchaseOrderNo: "PO-1", goodsReceiptId: "g1", goodsReceiptNo: "GRN-1" };
    assert.equal(validateReturnItems(inv, [{ lineIndex: 0, qty: 2 }], []), null);
    assert.equal(validateReturnItems(inv, [{ lineIndex: 0, qty: 6 }], []), "OVER_QTY");
    assert.equal(validateReturnItems(inv, [{ lineIndex: 0, qty: 2 }], [{ id: "r1", invoiceId: "i1", status: "confirmed", items: [{ lineIndex: 0, qty: 4 }] }]), "OVER_QTY");
    assert.deepEqual(poGrnFieldsFromInvoice(inv), {
      purchaseOrderId: "po1", purchaseOrderNo: "PO-1", goodsReceiptId: "g1", goodsReceiptNo: "GRN-1",
    });
    const multi = { ...inv, goodsReceiptIds: ["g1", "g2"], goodsReceiptNos: ["GRN-1", "GRN-2"] };
    assert.deepEqual(poGrnFieldsFromInvoice(multi).goodsReceiptNos, ["GRN-1", "GRN-2"]);
    assert.equal(grnLabel(multi), "GRN-1, GRN-2");
    assert.equal(grnLabel(inv), "GRN-1");
  });
});

describe("party return settlement → cheque/last balance", () => {
  it("applies leftover return credit to other open bills of the same vendor (oldest first)", () => {
    const source = { id: "paid1", vendorId: "v1", vendorName: "V", status: "paid", grandTotal: 100, amountPaid: 100, invoiceDate: "2026-01-01" };
    const openOld = { id: "open1", vendorId: "v1", vendorName: "V", status: "confirmed", grandTotal: 80, amountPaid: 0, invoiceDate: "2026-01-05" };
    const openNew = { id: "open2", vendorId: "v1", vendorName: "V", status: "confirmed", grandTotal: 50, amountPaid: 0, invoiceDate: "2026-02-01" };
    const other = { id: "x", vendorId: "v2", vendorName: "X", status: "confirmed", grandTotal: 99, amountPaid: 0, invoiceDate: "2026-01-01" };
    const plan = planPartyReturnSettlement({
      sourceInvoice: source,
      returnTotal: 100,
      invoices: [source, openOld, openNew, other],
      partyIdKey: "vendorId",
      partyNameKey: "vendorName",
    });
    assert.equal(plan.appliedToInvoice, 100);
    assert.equal(plan.refundAmount, 0);
    assert.deepEqual(plan.appliedAllocations.map((a) => [a.invoiceId, a.amount]), [["open1", 80], ["open2", 20]]);
  });

  it("leaves cash refund only after all same-party open dues are covered", () => {
    const source = { id: "s", vendorId: "v1", vendorName: "V", status: "partial", grandTotal: 40, amountPaid: 30, invoiceDate: "2026-01-01" };
    const open = { id: "o", vendorId: "v1", vendorName: "V", status: "confirmed", grandTotal: 20, amountPaid: 0, invoiceDate: "2026-01-02" };
    const plan = planPartyReturnSettlement({
      sourceInvoice: source,
      returnTotal: 50,
      invoices: [source, open],
      partyIdKey: "vendorId",
      partyNameKey: "vendorName",
    });
    assert.equal(plan.appliedToInvoice, 30); // 10 source due + 20 other
    assert.equal(plan.refundAmount, 20);
  });

  it("planSettleLeftoverReturnCredits moves an advance onto open bills", () => {
    const invoices = [
      { id: "paid", vendorId: "v1", vendorName: "V", status: "paid", grandTotal: 100, amountPaid: 100, balanceDue: 0, invoiceDate: "2026-01-01" },
      { id: "due", vendorId: "v1", vendorName: "V", status: "confirmed", grandTotal: 60, amountPaid: 0, balanceDue: 60, invoiceDate: "2026-01-10" },
    ];
    const returns = [
      { id: "pr1", status: "confirmed", partyId: "v1", partyName: "V", invoiceId: "paid", invoiceNo: "PI1", appliedToInvoice: 0, refundAmount: 40, returnDate: "2026-01-15", refundMode: "advance" },
    ];
    assert.equal(vendorReturnCredit(returns, "v1", "V"), 40);
    const plan = planSettleLeftoverReturnCredits({ returns, invoices, vendorId: "v1", vendorName: "V" });
    assert.equal(plan.invoicePatches.length, 1);
    assert.equal(plan.invoicePatches[0].id, "due");
    assert.equal(plan.invoicePatches[0].amountPaid, 40);
    assert.equal(plan.invoicePatches[0].balanceDue, 20);
    assert.equal(plan.invoicePatches[0].settleKind, "");
    assert.equal(plan.returnPatches[0].refundAmount, 0);
    assert.equal(plan.returnPatches[0].appliedToInvoice, 40);
    assert.equal(plan.returnPatches[0].clearRefundVoucher, true);
  });

  it("purchase return that clears a PI marks settleKind return (not cash Paid)", () => {
    const source = { id: "pi1", vendorId: "v1", vendorName: "V", status: "confirmed", grandTotal: 100, amountPaid: 0, invoiceDate: "2026-01-01" };
    const plan = planPartyReturnSettlement({
      sourceInvoice: source,
      returnTotal: 100,
      invoices: [source],
      partyIdKey: "vendorId",
      partyNameKey: "vendorName",
    });
    assert.equal(plan.appliedToInvoice, 100);
    assert.equal(plan.refundAmount, 0);

    const invoices = [
      { id: "paid", vendorId: "v1", vendorName: "V", status: "paid", grandTotal: 50, amountPaid: 50, balanceDue: 0, invoiceDate: "2026-01-01" },
      { id: "due", vendorId: "v1", vendorName: "V", status: "confirmed", grandTotal: 40, amountPaid: 0, balanceDue: 40, invoiceDate: "2026-01-10" },
    ];
    const returns = [
      { id: "pr1", status: "confirmed", partyId: "v1", partyName: "V", invoiceId: "paid", invoiceNo: "PI1", appliedToInvoice: 0, refundAmount: 40, returnDate: "2026-01-15", refundMode: "advance" },
    ];
    const leftover = planSettleLeftoverReturnCredits({ returns, invoices, vendorId: "v1", vendorName: "V" });
    assert.equal(leftover.invoicePatches[0].id, "due");
    assert.equal(leftover.invoicePatches[0].balanceDue, 0);
    assert.equal(leftover.invoicePatches[0].status, "paid");
    assert.equal(leftover.invoicePatches[0].settleKind, "return");
  });

  it("planSettleLeftoverReturnCredits never touches a refund already paid in cash", () => {
    const invoices = [
      { id: "paid", vendorId: "v1", vendorName: "V", status: "paid", grandTotal: 100, amountPaid: 100, balanceDue: 0, invoiceDate: "2026-01-01" },
      { id: "due", vendorId: "v1", vendorName: "V", status: "confirmed", grandTotal: 60, amountPaid: 0, balanceDue: 60, invoiceDate: "2026-01-10" },
    ];
    const returns = [
      // old shape: no refundMode = paid (live voucher or not); a paid-out advance; a cancelled advance
      { id: "old1", status: "confirmed", partyId: "v1", partyName: "V", invoiceId: "paid", appliedToInvoice: 0, refundAmount: 40, refundVoucherId: "pv1", refundVoucherCol: "purchasePayments", returnDate: "2026-01-15" },
      { id: "old2", status: "confirmed", partyId: "v1", partyName: "V", invoiceId: "paid", appliedToInvoice: 0, refundAmount: 15, returnDate: "2026-01-16" },
      { id: "paidOut", status: "confirmed", partyId: "v1", partyName: "V", invoiceId: "paid", appliedToInvoice: 0, refundAmount: 20, refundMode: "paid", refundPaidDate: "2026-01-20", refundVoucherId: "pv2", returnDate: "2026-01-17" },
      { id: "gone", status: "cancelled", partyId: "v1", partyName: "V", invoiceId: "paid", appliedToInvoice: 0, refundAmount: 30, refundMode: "advance", returnDate: "2026-01-18" },
    ];
    assert.equal(vendorReturnCredit(returns, "v1", "V"), 0);
    const plan = planSettleLeftoverReturnCredits({ returns, invoices, vendorId: "v1", vendorName: "V" });
    assert.deepEqual(plan, { invoicePatches: [], returnPatches: [] });
  });
});

describe("apply leftover return credit onto next SI/PI", () => {
  it("partyReturnCredit sums unpaid advances for the party only", () => {
    const returns = [
      { id: "a", status: "confirmed", partyId: "c1", partyName: "A", refundAmount: 30, refundMode: "advance" },
      { id: "b", status: "confirmed", partyId: "c1", partyName: "A", refundAmount: 20, refundMode: "advance" },
      { id: "c", status: "cancelled", partyId: "c1", partyName: "A", refundAmount: 99, refundMode: "advance" },
      { id: "d", status: "confirmed", partyId: "c2", partyName: "B", refundAmount: 40, refundMode: "advance" },
      { id: "e", status: "confirmed", partyId: "c1", partyName: "A", refundAmount: 70 },
      { id: "f", status: "confirmed", partyId: "c1", partyName: "A", refundAmount: 10, refundMode: "paid" },
      { id: "g", status: "confirmed", partyId: "c1", partyName: "A", refundAmount: 0, refundMode: "advance" },
    ];
    assert.equal(partyReturnCredit(returns, "c1", "A"), 50);
    assert.equal(partyReturnCredit(returns, null, "A"), 50);
    assert.equal(partyReturnCredit(returns, "c2", "B"), 40);
  });

  it("planApplyReturnCreditToInvoice oldest-first and keeps appliedAllocations for ledger sumApplied", () => {
    const returns = [
      { id: "r2", status: "confirmed", partyId: "c1", partyName: "A", invoiceId: "old", invoiceNo: "SI-OLD",
        appliedToInvoice: 10, refundAmount: 25, returnDate: "2026-02-01", refundMode: "advance",
        appliedAllocations: [{ invoiceId: "old", invoiceNo: "SI-OLD", amount: 10 }] },
      { id: "r1", status: "confirmed", partyId: "c1", partyName: "A", invoiceId: "src", invoiceNo: "SI-SRC",
        appliedToInvoice: 0, refundAmount: 40, returnDate: "2026-01-01", refundMode: "advance" },
      { id: "r0", status: "confirmed", partyId: "c1", partyName: "A", invoiceId: "src", invoiceNo: "SI-SRC",
        appliedToInvoice: 0, refundAmount: 90, returnDate: "2025-12-01", refundVoucherId: "rv0" },
    ];
    const plan = planApplyReturnCreditToInvoice({
      returns, partyId: "c1", partyName: "A",
      invoiceId: "new1", invoiceNo: "SI-NEW", amount: 50,
    });
    assert.equal(plan.applied, 50);
    assert.equal(plan.returnPatches.length, 2);
    assert.equal(plan.returnPatches[0].id, "r1");
    assert.equal(plan.returnPatches[0].refundAmount, 0);
    assert.equal(plan.returnPatches[0].appliedToInvoice, 40);
    assert.deepEqual(plan.returnPatches[0].appliedAllocations.map((a) => [a.invoiceId, a.amount]), [["new1", 40]]);
    assert.equal(plan.returnPatches[1].id, "r2");
    assert.equal(plan.returnPatches[1].refundAmount, 15);
    assert.equal(plan.returnPatches[1].appliedToInvoice, 20);
    assert.deepEqual(
      plan.returnPatches[1].appliedAllocations.map((a) => [a.invoiceId, a.amount]).sort(),
      [["new1", 10], ["old", 10]],
    );
  });

  it("invoiceAfterAdvanceShortfall strips unapplied advance from paid bill", () => {
    const fix = invoiceAfterAdvanceShortfall({
      grandTotal: 100, amountPaid: 100, balanceDue: 0, status: "paid",
      advanceApplied: 40, settleKind: "return",
    }, 40);
    assert.equal(fix.amountPaid, 60);
    assert.equal(fix.advanceApplied, 0);
    assert.equal(fix.balanceDue, 40);
    assert.equal(fix.status, "partial");
    assert.equal(fix.settleKind, "");
  });
});
