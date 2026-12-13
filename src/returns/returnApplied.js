// How much of a return's credit settled a given invoice — same rule for ledger, P&L money-in/out, and bank rec.
// Prefer appliedAllocations (cross-bill credit). Fallback: source-invoice appliedToInvoice.

const n = (v) => parseFloat(String(v ?? "").replace(/,/g, "")) || 0;

/** A refund kept on the party as an advance (not paid yet). Compared without case: an earlier build saved "ADVANCE". */
export const isAdvanceRefund = (r) => String(r?.refundMode || "").toLowerCase() === "advance";

/** A credit / debit note for money only, no goods. Compared without case: an earlier build saved "VALUE". */
export const isValueNote = (r) => String(r?.noteType || "").toLowerCase() === "value";

/**
 * Sum of return credit applied to invoice `id`.
 * When appliedAllocations is set, only those lines count (may target a different bill than invoiceId).
 */
export function sumApplied(rets, id) {
  return (rets || []).reduce((t, r) => {
    if (Array.isArray(r.appliedAllocations) && r.appliedAllocations.length) {
      return t + r.appliedAllocations.reduce((s, a) => (a?.invoiceId === id ? s + n(a.amount) : s), 0);
    }
    return r.invoiceId === id ? t + n(r.appliedToInvoice) : t;
  }, 0);
}

const r2 = (v) => Math.round((n(v) + Number.EPSILON) * 100) / 100;

/**
 * Money on a sales bill split the way the books see it: amountPaid also holds return credit set off against the bill
 * (sumApplied - own or another bill's return, the advance a party used) and an exchange difference written off
 * (fxSettledAed); neither is money received. -> { paid (real money), credit, balance }, so grandTotal = paid +
 * credit + balance. rets: the shop's live sales returns (cancelled / deleted left out), any date.
 */
export function billMoney(inv, rets) {
  const credit = r2(Math.min(n(inv?.amountPaid), sumApplied(rets, inv?.id) + Math.max(0, n(inv?.fxSettledAed))));
  return { paid: r2(Math.max(0, n(inv?.amountPaid) - credit)), credit, balance: r2(Math.max(0, n(inv?.balanceDue))) };
}
