// Month calendar for the Sales / Purchase Calendar views: one month as a grid of weeks with each day's bills, amount
// and returns, built from buildSalesAnalytics / buildPurchaseAnalytics `byDay` so every filter of the screen applies.
// A day's net after returns is the P&L figure, so the days of a month add up to the KPI when the range is that month.

const r2 = (v) => Math.round(((Number(v) || 0) + Number.EPSILON) * 100) / 100;
const n = (v) => Number(v) || 0;

/** Monday first (0 = Sunday ... 6 = Saturday). */
export const WEEK_START = 1;

const pad = (v) => String(v).padStart(2, "0");
/** The month after / before a "YYYY-MM" month. */
export const nextMonth = (m) => { const [y, mm] = m.split("-").map(Number); return mm === 12 ? `${y + 1}-01` : `${y}-${pad(mm + 1)}`; };
export const prevMonth = (m) => { const [y, mm] = m.split("-").map(Number); return mm === 1 ? `${y - 1}-12` : `${y}-${pad(mm - 1)}`; };

/** Days in a "YYYY-MM" month. */
export const daysIn = (month) => { const [y, mm] = month.split("-").map(Number); return new Date(Date.UTC(y, mm, 0)).getUTCDate(); };

/**
 * The months the range covers, oldest first: from `from` (else the first day with bills) to `to` (else today).
 * byDay: [{ period: "YYYY-MM-DD" }].
 */
export function calendarMonths(from = "", to = "", byDay = [], today = "") {
  const first = from || (byDay || [])[0]?.period || to || today;
  const last = to || today || first;
  if (!first || !last) return [];
  const start = first.slice(0, 7), end = last.slice(0, 7);
  if (start > end) return [end];
  const out = [];
  for (let m = start, guard = 0; m <= end && guard < 600; m = nextMonth(m), guard += 1) out.push(m);
  return out;
}

/**
 * month: "YYYY-MM". byDay: analytics `byDay` rows ({ period, count, amount, vat, net, returns, returnsVat, netSales | netPurchases }).
 * opts: { from, to, today, weekStart }.
 * -> { month, weeks: [[cell | null] x 7], days: [cell] (every day of the month), totals, max }
 * cell: { day, date, weekday, inRange, isToday, count, amount, vat, net, returns, returnsVat, after }
 * after = net after returns; totals add the days in range; max = the largest amount, for shading.
 */
export function monthGrid(month, byDay = [], { from = "", to = "", today = "", weekStart = WEEK_START } = {}) {
  const rows = new Map((byDay || []).map((r) => [r.period, r]));
  const [y, mm] = month.split("-").map(Number);
  const count = daysIn(month);
  const days = [];
  const totals = { count: 0, amount: 0, vat: 0, net: 0, returns: 0, returnsVat: 0, after: 0, activeDays: 0 };
  let max = 0;
  for (let d = 1; d <= count; d += 1) {
    const day = `${month}-${pad(d)}`;
    const r = rows.get(day);
    const weekday = new Date(Date.UTC(y, mm - 1, d)).getUTCDay();
    const inRange = (!from || day >= from) && (!to || day <= to);
    const cell = {
      day, date: d, weekday, inRange, isToday: day === today,
      count: n(r?.count), amount: r2(r?.amount), vat: r2(r?.vat), net: r2(r?.net), returns: r2(r?.returns), returnsVat: r2(r?.returnsVat),
      after: r2(r ? (r.netSales ?? r.netPurchases ?? n(r.net) - (n(r.returns) - n(r.returnsVat))) : 0),
    };
    days.push(cell);
    if (!inRange) continue;
    ["count", "amount", "vat", "net", "returns", "returnsVat", "after"].forEach((k) => { totals[k] = r2(totals[k] + cell[k]); });
    if (cell.count || cell.returns) totals.activeDays += 1;
    max = Math.max(max, cell.amount);
  }
  const lead = (days[0].weekday - weekStart + 7) % 7;
  const cells = [...Array(lead).fill(null), ...days];
  while (cells.length % 7) cells.push(null);
  const weeks = [];
  for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7));
  return { month, weeks, days, totals, max };
}
