// Debtors & creditors ageing as at a date. Each party's balance comes from the global ledger (so it agrees with the
// party ledger, Balance Sheet and trial balance) and is aged first-in-first-out: money received or paid clears the
// oldest bills first, so what is still due sits on the newest bills. Age = days from the bill date to the as-at date.
// A party in credit (advance) has nothing to age and is listed apart.

// Same buckets as the outstanding statement in the party ledger (vouchers/PartyLedgerWindow.jsx).
export const AGE_BUCKETS = [[0, 30, "0-30"], [31, 60, "31-60"], [61, 90, "61-90"], [91, Infinity, "90+"]];

const r2 = (v) => Math.round(((Number(v) || 0) + Number.EPSILON) * 100) / 100;
const daysBetween = (fromIso, toIso) => {
  const a = Date.parse(`${String(fromIso).slice(0, 10)}T00:00:00Z`);
  const b = Date.parse(`${String(toIso).slice(0, 10)}T00:00:00Z`);
  return Number.isFinite(a) && Number.isFinite(b) ? Math.max(0, Math.round((b - a) / 86400000)) : 0;
};
export const bucketOf = (days) => AGE_BUCKETS.findIndex(([lo, hi]) => days >= lo && days <= hi);
export { daysBetween };

/**
 * When a bill falls due: its own due date, else the bill date plus its credit days, else plus the party's payment
 * terms (Credit Days on the customer / supplier master); with none of these it is due on the bill date.
 */
export function billDueDate(bill, party = null) {
  const own = String(bill?.dueDate || "").slice(0, 10);
  if (/^\d{4}-\d{2}-\d{2}$/.test(own)) return own;
  const day = String(bill?.invoiceDate || "").slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return "";
  const terms = Math.max(0, Math.round(Number(bill?.creditDays) || Number(party?.paymentTerms) || 0));
  if (!terms) return day;
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + terms);
  return d.toISOString().slice(0, 10);
}

/**
 * side: "customer" (debtors, bills are debits) or "vendor" (creditors, bills are credits).
 * -> { rows: [{ key, name, partyId, due, buckets: [4], oldestDays, bills, open }], advances: [{ key, name, partyId, amount }],
 *      totals: { due, buckets: [4], advance, net } }
 * open: what is still due on each charge (newest first): [{ date, amount, col, docId, no, type }] - the same split as the buckets.
 */
export function buildAging(postings, accounts, { side = "customer", asOf = "" } = {}) {
  const sign = side === "vendor" ? -1 : 1;
  const byParty = new Map();
  (postings || []).forEach((p) => {
    if (accounts?.get(p.key)?.group !== side || (asOf && p.date > asOf)) return;
    let e = byParty.get(p.key);
    if (!e) { e = { balance: 0, charges: [] }; byParty.set(p.key, e); }
    const owed = sign * (p.dr - p.cr);
    e.balance = r2(e.balance + owed);
    const charge = side === "vendor" ? p.cr : p.dr;
    if (charge > 0) e.charges.push({ date: p.date, amount: charge, col: p.col || "", docId: p.docId || "", no: p.no || "", type: p.type || "" });
  });

  const rows = [], advances = [];
  byParty.forEach((e, key) => {
    const a = accounts.get(key);
    const base = { key, name: a?.name || key, partyId: a?.partyId || "" };
    if (e.balance < -0.005) { advances.push({ ...base, amount: r2(-e.balance) }); return; }
    if (e.balance < 0.005) return;
    const buckets = AGE_BUCKETS.map(() => 0);
    let left = e.balance, oldestDays = 0, bills = 0;
    const open = [];
    // newest charges carry what is still due
    [...e.charges].sort((x, y) => y.date.localeCompare(x.date)).some((c) => {
      const take = Math.min(left, c.amount);
      const days = daysBetween(c.date, asOf || c.date);
      buckets[bucketOf(days)] = r2(buckets[bucketOf(days)] + take);
      oldestDays = Math.max(oldestDays, days);
      open.push({ date: c.date, amount: r2(take), col: c.col, docId: c.docId, no: c.no, type: c.type });
      bills += 1;
      left = r2(left - take);
      return left < 0.005;
    });
    rows.push({ ...base, due: e.balance, buckets, oldestDays, bills, open });
  });
  rows.sort((x, y) => y.due - x.due || x.name.localeCompare(y.name));
  advances.sort((x, y) => y.amount - x.amount || x.name.localeCompare(y.name));

  const due = r2(rows.reduce((t, r) => t + r.due, 0));
  const advance = r2(advances.reduce((t, r) => t + r.amount, 0));
  const totals = { due, buckets: AGE_BUCKETS.map((_, i) => r2(rows.reduce((t, r) => t + r.buckets[i], 0))), advance, net: r2(due - advance) };
  return { rows, advances, totals };
}

/**
 * Plain balance list: every party with a balance as one line - no ageing. aging: buildAging result (already as at a
 * date). masters: the customers or suppliers, for code and mobile. side: "customer" | "vendor".
 * -> { rows: [{ key, name, partyId, code, mobile, balance, kind: "due" | "advance" }], totals: { count, due, advance, net } }
 * balance: positive = the party owes (customer) / is owed (supplier); negative = an advance the other way.
 * rows: by name.
 */
export function balanceList(aging, masters = [], side = "customer") {
  const codeKey = side === "vendor" ? "vendorCode" : "customerCode";
  const byId = new Map((masters || []).filter((m) => m?.id).map((m) => [m.id, m]));
  const line = (r, balance, kind) => { const m = byId.get(r.partyId); return { key: r.key, name: r.name, partyId: r.partyId, code: m?.[codeKey] || "", mobile: m?.mobileNumber || "", balance, kind }; };
  const rows = [...(aging?.rows || []).map((r) => line(r, r.due, "due")), ...(aging?.advances || []).map((r) => line(r, r2(-r.amount), "advance"))]
    .sort((a, b) => a.name.localeCompare(b.name) || a.key.localeCompare(b.key));
  const due = r2(rows.reduce((t, r) => t + (r.balance > 0 ? r.balance : 0), 0));
  const advance = r2(rows.reduce((t, r) => t + (r.balance < 0 ? -r.balance : 0), 0));
  return { rows, totals: { count: rows.length, due, advance, net: r2(due - advance) } };
}
