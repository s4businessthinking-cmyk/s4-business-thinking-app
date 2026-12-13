// Customer loyalty: earn from live sales bills; redeem points on a sales bill for money off.
// A customer is a member when the customer master has loyaltyMember ticked; loyaltyNo is the card /
// member number and loyaltySince the day earning starts.
// Shop rule (loyaltySettings, owner only):
//   earn: points on a bill = floor(net sales / amount per point)
//   redeem: optional redeemValue (shop currency per 1 point); 0 = redeem off
// net sales = bill total less VAT, less sales returns on that bill. Only confirmed / paid / partial
// sales bills count (no drafts, cancelled, quotations, delivery notes or opening-balance bills).
// Amount per point is kept with the day it starts (rates). Points are derived from saved bills each
// time: earned minus loyaltyRedeemPoints on those bills — cancel/return restores earn; cancel clears redeem.
import { dayOf, liveReturnsOf, liveSalesOf, n, r2 } from "../reports/reportFilters.js";

const isOpeningBill = (inv) => inv?.source === "openingBalance";
const lc = (v) => String(v || "").trim().toLowerCase();
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const ptsOf = (v) => Math.max(0, Math.floor(n(v)));

/** Saved settings -> { enabled, rates: [{ from, per }], redeemValue }. */
export function normalizeLoyalty(saved) {
  const rates = (Array.isArray(saved?.rates) ? saved.rates : [])
    .map((r) => ({ from: dayOf(r?.from), per: r2(r?.per) }))
    .filter((r) => DAY.test(r.from) && r.per > 0)
    .sort((a, b) => a.from.localeCompare(b.from));
  const redeemValue = r2(saved?.redeemValue);
  return { enabled: !!saved?.enabled && rates.length > 0, rates, redeemValue: redeemValue > 0 ? redeemValue : 0 };
}

/** Amount per point in force on a day (0 = no rate yet). */
export function rateOn(settings, day) {
  let per = 0;
  (settings?.rates || []).forEach((r) => { if (r.from <= dayOf(day)) per = r.per; });
  return per;
}

/** Settings with a new amount per point from `from` (a rate already starting that day is replaced). */
export function withRate(saved, per, from, enabled = true) {
  const amount = Number(String(per ?? "").replace(/,/g, ""));
  if (!Number.isFinite(amount) || amount <= 0) return { error: "rate" };
  if (!DAY.test(dayOf(from))) return { error: "date" };
  const cur = normalizeLoyalty({ ...saved, enabled: true });
  const rates = [...cur.rates.filter((r) => r.from !== dayOf(from)), { from: dayOf(from), per: r2(amount) }].sort((a, b) => a.from.localeCompare(b.from));
  return { ok: true, settings: { enabled: !!enabled, rates, redeemValue: cur.redeemValue } };
}

/** Owner sets how much one point is worth when redeeming (0 turns redeem off). */
export function withRedeemValue(saved, value) {
  const amount = Number(String(value ?? "").replace(/,/g, ""));
  if (!Number.isFinite(amount) || amount < 0) return { error: "redeem" };
  const cur = normalizeLoyalty(saved);
  return { ok: true, settings: { enabled: cur.enabled, rates: cur.rates, redeemValue: amount > 0 ? r2(amount) : 0 } };
}

export const redeemAmountOf = (points, settings) => {
  const pts = ptsOf(points);
  const val = r2(settings?.redeemValue);
  return pts && val > 0 ? r2(pts * val) : 0;
};

/** Max whole points that fit available balance and the bill money cap. */
export function maxRedeemPoints({ available = 0, redeemValue = 0, billCap = 0 } = {}) {
  const val = r2(redeemValue);
  if (!(val > 0)) return 0;
  const byMoney = Math.floor((Math.max(0, n(billCap)) + 1e-9) / val);
  return Math.max(0, Math.min(ptsOf(available), byMoney));
}

export const isMember = (c) => !!c && !c.isDeleted && c.loyaltyMember === true;

const redeemPtsOn = (inv) => ptsOf(inv?.loyaltyRedeemPoints ?? inv?.loyaltyRedeemPts);

/**
 * Points per member customer.
 * -> Map(customerId -> { points, earned, redeemed, bills, net, lastDay })
 */
export function loyaltyBalances({ customers = [], salesInvoices = [], salesReturns = [], settings, shopId = "" }) {
  const cfg = settings?.rates ? settings : normalizeLoyalty(settings);
  const out = new Map();
  if (!cfg.enabled) return out;
  const members = new Map(customers.filter(isMember).map((c) => [c.id, c]));
  const returned = new Map();
  liveReturnsOf(salesReturns, shopId).forEach((r) => {
    if (r.invoiceId) returned.set(r.invoiceId, (returned.get(r.invoiceId) || 0) + n(r.total) - n(r.totalVat));
  });
  members.forEach((c, id) => out.set(id, { points: 0, earned: 0, redeemed: 0, bills: 0, net: 0, lastDay: "" }));
  liveSalesOf(salesInvoices, shopId).forEach((inv) => {
    const c = members.get(inv.customerId);
    const day = dayOf(inv.invoiceDate || inv.createdAt);
    if (!c || isOpeningBill(inv) || (c.loyaltySince && day < dayOf(c.loyaltySince))) return;
    const row = out.get(inv.customerId);
    const redeemed = redeemPtsOn(inv);
    if (redeemed) row.redeemed += redeemed;
    const per = rateOn(cfg, day);
    if (per) {
      const net = Math.max(0, n(inv.grandTotal) - n(inv.totalVat) - (returned.get(inv.id) || 0));
      const earned = Math.floor((net + 1e-9) / per);
      row.earned += earned;
      row.bills += 1;
      row.net = r2(row.net + net);
      if (day > row.lastDay) row.lastDay = day;
    } else if (redeemed) {
      // redeem-only bill still counted for lastDay
      if (day > row.lastDay) row.lastDay = day;
    }
  });
  out.forEach((row) => { row.points = Math.max(0, row.earned - row.redeemed); });
  return out;
}

/** Member number check: "" (fine) | "required" | "duplicate" (another customer has it). */
export function memberNoIssue(no, customers, selfId = "") {
  if (!String(no || "").trim()) return "required";
  return (customers || []).some((c) => c && !c.isDeleted && c.id !== selfId && lc(c.loyaltyNo) === lc(no)) ? "duplicate" : "";
}

/** Options "customer code same as card number": a member's card number is the customer code once the code exists. */
export const cardNoFor = (customer, codeIsCardNo) => (codeIsCardNo && customer?.loyaltyMember && String(customer?.customerCode || "").trim() ? String(customer.customerCode).trim() : String(customer?.loyaltyNo || "").trim());

export const MEMBER_COLS = ["Member No", "Customer", "Mobile", "Since", "Bills", "Net sales", "Earned", "Redeemed", "Points", "Last bill"];
export const memberCsvRows = (customers, balances) => [
  MEMBER_COLS,
  ...(customers || []).filter(isMember).map((c) => ({ c, b: balances.get(c.id) || { points: 0, earned: 0, redeemed: 0, bills: 0, net: 0, lastDay: "" } }))
    .sort((a, b) => b.b.points - a.b.points || String(a.c.customerName || "").localeCompare(String(b.c.customerName || "")))
    .map(({ c, b }) => [c.loyaltyNo || "", c.customerName || "", c.mobileNumber || "", dayOf(c.loyaltySince), String(b.bills), r2(b.net).toFixed(2), String(b.earned || b.points), String(b.redeemed || 0), String(b.points), b.lastDay]),
];
