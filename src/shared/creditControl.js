// Credit control on a bill given on credit: over the party's credit limit, or the party already has unpaid bills past
// their due date. Staff without the overrideCreditLimit permission are stopped; the owner and staff with it confirm.

const LIVE = (b) => b && !["cancelled", "draft"].includes(b.status) && !b.isDeleted;

/** Live bills still owing money whose due date is before `asOf` (YYYY-MM-DD). */
export function overdueBills(bills = [], asOf = "") {
  const day = String(asOf || "").slice(0, 10);
  if (!day) return [];
  return (bills || []).filter((b) => LIVE(b) && (Number(b.balanceDue) || 0) > 0.01
    && b.dueDate && String(b.dueDate).slice(0, 10) < day);
}

/** What still owes on live bills. */
export function outstandingOf(bills = []) {
  return (bills || []).filter(LIVE).reduce((sum, b) => sum + Math.max(0, Number(b.balanceDue) || 0), 0);
}

/**
 * -> { overLimit, after, overdue, action: "ok" | "confirm" | "block" }.
 * A limit of 0 (or none) means no limit. `overdue` is the list from overdueBills(), or [] when not checked.
 */
export function creditControlCheck({ limit = 0, outstanding = 0, billDue = 0, overdue = [], canOverride = false }) {
  const lim = Number(limit) || 0;
  const after = (Number(outstanding) || 0) + (Number(billDue) || 0);
  const overLimit = lim > 0 && after > lim + 0.01;
  const late = overdue || [];
  const action = !overLimit && !late.length ? "ok" : canOverride ? "confirm" : "block";
  return { overLimit, after, overdue: late, action };
}

/**
 * How much new credit an edit adds: the bill's due after the edit minus what the saved bill already owed (a draft,
 * cancelled or deleted bill owed nothing). A new bill passes no prior bill. Zero or less means no new credit.
 */
export function creditIncrease(priorBill, billDue) {
  const priorDue = LIVE(priorBill) ? Math.max(0, Number(priorBill.balanceDue) || 0) : 0;
  return (Number(billDue) || 0) - priorDue;
}
