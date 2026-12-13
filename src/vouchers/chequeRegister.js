// Cheque Register and PDC Calendar: every cheque of the shop in one list - received (customer receipts) and issued
// (supplier payments and expenses paid by cheque) - whatever its state: pending, cleared or bounced. The PDC screen
// posts one kind at a time; this is the read-only register over all of them, and the same rows laid on a month.
// A cheque belongs to the day written on it (chequeDate; the voucher date when none). A cancelled voucher is left
// out unless the cancel was the bounce itself, as the PDC screen does.

const n = (v) => parseFloat(String(v ?? "").replace(/,/g, "")) || 0;
const r2 = (v) => Math.round((n(v) + Number.EPSILON) * 100) / 100;
const pad = (v) => String(v).padStart(2, "0");

// Full timestamps are shown on the local calendar day; "YYYY-MM-DDT00:00:00.000Z" values already carry the chosen day.
const day = (v) => {
  const str = String(v || "");
  if (str.length <= 10 || str.endsWith("T00:00:00.000Z")) return str.slice(0, 10);
  const d = new Date(str);
  if (Number.isNaN(d.getTime())) return str.slice(0, 10);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};
const stateOf = (v) => { const s = String(v?.chequeStatus || "pending").toLowerCase(); return s === "cleared" || s === "bounced" ? s : "pending"; };
const isCheque = (v) => String(v?.method || "").toLowerCase() === "cheque";
const mine = (v, shopId) => v && !v.isDeleted && (!shopId || v.shopId === shopId);
// a voucher: live, or cancelled by its own bounce
const voucherCounts = (v) => !v.status || v.status === "active" || stateOf(v) === "bounced";

/**
 * data: { receipts (salesReceipts), payments (purchasePayments), expenses }.
 * -> [{ id, dir: "received" | "issued", source: "receipt" | "payment" | "expense", no, date, party, bank, chequeNo,
 *       chequeDate, amount, status: "pending" | "cleared" | "bounced", postDate }]
 */
export function chequeRows(data, shopId = "") {
  const out = [];
  (data?.receipts || []).forEach((v) => {
    if (!mine(v, shopId) || !isCheque(v) || !voucherCounts(v)) return;
    out.push({ id: `receipt:${v.id}`, dir: "received", source: "receipt", no: v.receiptNo || "", date: day(v.receiptDate || v.createdAt), party: v.customerName || "",
      bank: v.chequeBank || "", chequeNo: v.chequeNo || "", chequeDate: day(v.chequeDate) || day(v.receiptDate || v.createdAt), amount: r2(v.chequeAmount ?? v.totalAmount),
      status: stateOf(v), postDate: day(v.clearedAt || v.bouncedAt) });
  });
  (data?.payments || []).forEach((v) => {
    if (!mine(v, shopId) || !isCheque(v) || !voucherCounts(v)) return;
    out.push({ id: `payment:${v.id}`, dir: "issued", source: "payment", no: v.paymentNo || "", date: day(v.paymentDate || v.createdAt), party: v.vendorName || "",
      bank: v.chequeBank || "", chequeNo: v.chequeNo || "", chequeDate: day(v.chequeDate) || day(v.paymentDate || v.createdAt), amount: r2(v.chequeAmount ?? v.totalAmount),
      status: stateOf(v), postDate: day(v.clearedAt || v.bouncedAt) });
  });
  (data?.expenses || []).forEach((v) => {
    if (!mine(v, shopId) || !isCheque(v) || v.status === "cancelled") return;
    out.push({ id: `expense:${v.id}`, dir: "issued", source: "expense", no: v.expenseNo || "", date: day(v.expenseDate || v.createdAt), party: v.employeeName || v.paidTo || "",
      bank: v.chequeBank || "", chequeNo: v.chequeNo || "", chequeDate: day(v.chequeDate) || day(v.expenseDate || v.createdAt), amount: r2(v.amount),
      status: stateOf(v), postDate: day(v.clearedAt || v.bouncedAt) });
  });
  return out;
}

const blank = () => ({ count: 0, amount: 0, pending: 0, pendingCount: 0, cleared: 0, clearedCount: 0, bounced: 0, bouncedCount: 0, overdue: 0, overdueCount: 0 });

/**
 * rows: chequeRows. opts: { from, to (cheque date), bank, dir ("" | "received" | "issued"), status ("" | "pending" |
 * "cleared" | "bounced"), today }.
 * -> { rows: [row + { overdue }], totals: { received, issued }, banks }
 * rows: by cheque date, then voucher no. overdue: still pending on or after its date. totals per side: count, amount
 * and the same per state; a bounced cheque is in count and `bounced`, never in `amount` (no money moved).
 * banks: every bank on a cheque, before the filters.
 */
export function chequeRegister(rows, { from = "", to = "", bank = "", dir = "", status = "", today = "" } = {}) {
  const all = rows || [];
  const banks = [...new Set(all.map((r) => r.bank).filter(Boolean))].sort((a, b) => a.localeCompare(b));
  const list = all
    .filter((r) => (!dir || r.dir === dir) && (!status || r.status === status) && (!bank || r.bank === bank))
    .filter((r) => (!from || r.chequeDate >= from) && (!to || r.chequeDate <= to))
    .map((r) => ({ ...r, overdue: r.status === "pending" && !!today && !!r.chequeDate && r.chequeDate <= today }))
    .sort((a, b) => String(a.chequeDate).localeCompare(String(b.chequeDate)) || String(a.no).localeCompare(String(b.no), undefined, { numeric: true }) || a.id.localeCompare(b.id));
  const totals = { received: blank(), issued: blank() };
  list.forEach((r) => {
    const t = totals[r.dir];
    t.count += 1;
    t[`${r.status}Count`] += 1; t[r.status] = r2(t[r.status] + r.amount);
    if (r.status !== "bounced") t.amount = r2(t.amount + r.amount);
    if (r.overdue) { t.overdueCount += 1; t.overdue = r2(t.overdue + r.amount); }
  });
  return { rows: list, totals, banks };
}

const daysIn = (month) => { const [y, mm] = month.split("-").map(Number); return new Date(Date.UTC(y, mm, 0)).getUTCDate(); };

/**
 * One month ("YYYY-MM") of cheques by cheque date. rows: the register's rows (already filtered). weekStart: 1 = Monday.
 * -> { month, weeks: [[cell | null] x 7], days, totals: { inCount, inAmount, outCount, outAmount, overdueCount }, max }
 * cell: { day, date, weekday, isToday, isPast, inCount, inAmount, outCount, outAmount, pendingCount, overdueCount, rows }
 * in / out: cheques to bank and cheques that will be drawn that day; bounced ones are listed in rows, not in the money.
 */
export function chequeCalendar(rows, month, { today = "", weekStart = 1 } = {}) {
  const byDay = new Map();
  (rows || []).forEach((r) => { if (String(r.chequeDate).slice(0, 7) === month) byDay.set(r.chequeDate, [...(byDay.get(r.chequeDate) || []), r]); });
  const [y, mm] = month.split("-").map(Number);
  const days = [];
  const totals = { inCount: 0, inAmount: 0, outCount: 0, outAmount: 0, overdueCount: 0 };
  let max = 0;
  for (let d = 1; d <= daysIn(month); d += 1) {
    const key = `${month}-${pad(d)}`;
    const list = byDay.get(key) || [];
    const cell = { day: key, date: d, weekday: new Date(Date.UTC(y, mm - 1, d)).getUTCDay(), isToday: key === today, isPast: !!today && key < today,
      inCount: 0, inAmount: 0, outCount: 0, outAmount: 0, pendingCount: 0, overdueCount: 0, rows: list };
    list.forEach((r) => {
      if (r.status === "pending") cell.pendingCount += 1;
      if (r.overdue) cell.overdueCount += 1;
      if (r.status === "bounced") return;
      if (r.dir === "received") { cell.inCount += 1; cell.inAmount = r2(cell.inAmount + r.amount); }
      else { cell.outCount += 1; cell.outAmount = r2(cell.outAmount + r.amount); }
    });
    ["inCount", "inAmount", "outCount", "outAmount", "overdueCount"].forEach((k) => { totals[k] = r2(totals[k] + cell[k]); });
    max = Math.max(max, cell.inAmount, cell.outAmount);
    days.push(cell);
  }
  const lead = (days[0].weekday - weekStart + 7) % 7;
  const cells = [...Array(lead).fill(null), ...days];
  while (cells.length % 7) cells.push(null);
  const weeks = [];
  for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7));
  return { month, weeks, days, totals, max };
}

export const CHEQUE_REGISTER_COLS = ["Cheque Date", "Side", "Voucher No", "Voucher Date", "Party", "Bank", "Cheque No", "Amount", "Status", "Post Date"];
const SIDE = { received: "Received", issued: "Issued" };
const SOURCE = { receipt: "", payment: "", expense: " (expense)" };
const STATE = { pending: "Pending", cleared: "Cleared", bounced: "Bounced" };
const dmy = (d) => (d ? String(d).slice(0, 10).split("-").reverse().join("/") : "");

/** CSV / print rows: header, one line per cheque, a total line per side. */
export function chequeRegisterRows(reg) {
  const line = (label, t) => [label, "", `${t.count} cheque(s)`, "", `Pending ${t.pending.toFixed(2)} · Cleared ${t.cleared.toFixed(2)} · Bounced ${t.bounced.toFixed(2)}`, "", "", t.amount.toFixed(2), "", ""];
  return [
    CHEQUE_REGISTER_COLS,
    ...reg.rows.map((r) => [dmy(r.chequeDate), `${SIDE[r.dir]}${SOURCE[r.source]}`, r.no, dmy(r.date), r.party, r.bank, r.chequeNo, r.amount.toFixed(2), r.overdue ? "Due" : STATE[r.status], dmy(r.postDate)]),
    line("Total received", reg.totals.received),
    line("Total issued", reg.totals.issued),
  ];
}

export const chequeRegisterFileName = (from, to) => `cheque-register-${from || "start"}-${to || "all"}.csv`;
