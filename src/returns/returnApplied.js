// How much of a return's credit settled a given invoice — same rule for ledger, P&L money-in/out, and bank rec.
// Prefer appliedAllocations (cross-bill credit). Fallback: source-invoice appliedToInvoice.

const n = (v) => parseFloat(String(v ?? "").replace(/,/g, "")) || 0;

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
