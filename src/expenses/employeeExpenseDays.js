// Employee Expenses day wise: the employee expenses of a period grouped by day, and inside a day by employee, with
// the amount under each expense type (salary, advance, overtime ...), the day's total and the grand total.
// rows: live employee expenses already filtered by the screen (period, type, employee); cancelled ones are skipped.

const n = (v) => parseFloat(String(v ?? "").replace(/,/g, "")) || 0;
const r2 = (v) => Math.round((n(v) + Number.EPSILON) * 100) / 100;

const blank = () => ({ count: 0, amount: 0, byType: {} });
const add = (t, type, amt) => { t.count += 1; t.amount = r2(t.amount + amt); t.byType[type] = r2((t.byType[type] || 0) + amt); };

/**
 * opts: { types: ordered type keys (unknown ones fall under "other"), nameOf(employeeId, fallback) }.
 * -> { days: [{ date, count, amount, byType, rows: [{ employeeId, name, count, amount, byType }] }],
 *      types: the type keys used, in the given order, totals: { days, count, amount, byType } }
 * days: oldest first; employees inside a day by name.
 */
export function employeeExpenseDays(rows, { types = [], nameOf = (id, fallback) => fallback || id } = {}) {
  const known = new Set(types);
  const byDay = new Map();
  const totals = { days: 0, ...blank() };
  (rows || []).forEach((r) => {
    if (!r || !r.employeeId || r.status === "cancelled" || r.isDeleted) return;
    const date = String(r.expenseDate || "").slice(0, 10);
    if (!date) return;
    const type = known.has(r.category) ? r.category : "other";
    const amt = n(r.amount);
    let day = byDay.get(date);
    if (!day) { day = { date, ...blank(), emp: new Map() }; byDay.set(date, day); }
    let e = day.emp.get(r.employeeId);
    if (!e) { e = { employeeId: r.employeeId, name: nameOf(r.employeeId, r.employeeName || "") || "", ...blank() }; day.emp.set(r.employeeId, e); }
    add(e, type, amt); add(day, type, amt); add(totals, type, amt);
  });
  const days = [...byDay.values()].sort((a, b) => a.date.localeCompare(b.date)).map(({ emp, ...d }) => ({
    ...d, rows: [...emp.values()].sort((a, b) => String(a.name).localeCompare(String(b.name)) || String(a.employeeId).localeCompare(String(b.employeeId))),
  }));
  totals.days = days.length;
  const order = types.includes("other") ? types : [...types, "other"];
  return { days, types: order.filter((k) => totals.byType[k] !== undefined), totals };
}
