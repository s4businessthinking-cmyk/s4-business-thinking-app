import { CASH_ACCOUNT } from "../vouchers/accountVoucherDomain.js";
import { n, dayOf, inRange, isLiveInList, r2 } from "./reportFilters.js";
import { DEPRECIATION, DISPOSAL_GAIN, DISPOSAL_LOSS, isFixedAssetAccount } from "../accounts/fixedAssets.js";
import { FX_GAIN, FX_LOSS } from "./forex.js";
import { INTEREST_PAID, INTEREST_RECEIVED } from "../accounts/overdueInterest.js";
import { isMoneyAccountName } from "../ledger/moneyAccounts.js";
import { FIXED } from "../ledger/globalLedger.js";

const lc = (s) => String(s || "").trim().toLowerCase();

// Already counted on the Accounts P&L from bills / returns — a journal to these must not double-count.
const BILL_PL = new Set([
  "sales", "purchase", "discount allowed", "discount received", "sales return", "purchase return",
  // Stock P&L already moves via accountsCalc.stockEffects / ledger stock entries — not journal lines.
  "stock adjustment", "warranty replacement stock",
].map(lc));

const FIXED_BY_LC = new Map(Object.entries(FIXED).map(([name, group]) => [lc(name), { name, group }]));

// a fixed asset register journal is P&L only on its depreciation and disposal gain / loss lines
const FA_PL = new Set([DEPRECIATION, DISPOSAL_GAIN, DISPOSAL_LOSS]);
// a forex journal is P&L only on its exchange gain / loss lines (the other side is the supplier)
const FX_PL = new Set([FX_GAIN, FX_LOSS]);
// an overdue interest journal is P&L only on its interest line (the other side is the customer / supplier)
const INTEREST_PL = new Set([INTEREST_RECEIVED, INTEREST_PAID]);

/** Lower-case party name set from customers / vendors (and any pre-built Set). */
export function partyNamesOf(customers = [], vendors = [], partyNames = null) {
  if (partyNames instanceof Set) return partyNames;
  const s = new Set();
  (customers || []).forEach((c) => { const n = lc(c?.customerName); if (n && !c?.isDeleted) s.add(n); });
  (vendors || []).forEach((v) => { const n = lc(v?.vendorName); if (n && !v?.isDeleted) s.add(n); });
  (Array.isArray(partyNames) ? partyNames : []).forEach((n) => { const k = lc(n); if (k) s.add(k); });
  return s.size ? s : null;
}

/**
 * Skip balance-sheet / tax / equity / money / bill-based accounts (case-insensitive).
 * Custom income/expense (Office Rent) and FIXED income/expense that are not bill-based (Bank Charges)
 * still hit P&L. partyNames (lower-case Set) skips customer/supplier ledger names.
 */
export function journalLineSkipsPl(account, natureOf = null, partyNames = null) {
  const ac = String(account || "").trim();
  if (!ac) return true;
  if (isMoneyAccountName(ac) || isFixedAssetAccount(ac)) return true;
  if (ac === CASH_ACCOUNT || BILL_PL.has(lc(ac))) return true;
  if (partyNames?.has?.(lc(ac))) return true;

  const fix = FIXED_BY_LC.get(lc(ac));
  if (fix) {
    if (fix.group === "income" || fix.group === "expense") return BILL_PL.has(lc(fix.name));
    return true; // tax, equity, money, other, asset, liability engine accounts
  }

  // Ungrouped custom accounts stay P&L-eligible (shops that never set coaGroups).
  // Grouped non-income/expense (asset / liability / equity / money / tax) are skipped.
  const nature = natureOf ? natureOf(ac) : "";
  if (nature && nature !== "income" && nature !== "expense") return true;
  return false;
}

/**
 * Journal lines on non–balance-sheet accounts hit P&L; contra vouchers do not.
 * natureOf(name): chart-of-accounts nature; partyNames: optional Set of lower-case party names to skip.
 */
export function journalPlByAccount(vouchers, shopId, from, to, natureOf = null, partyNames = null) {
  const map = new Map();
  (vouchers || []).forEach((v) => {
    // the year-end closing journal only moves the year's result into Capital - it is not income or expense
    if (v?.voucherType !== "journal" || v.status === "cancelled" || v.source === "yearEnd" || !isLiveInList(v, shopId, vouchers)) return;
    // an inter-company journal only moves stock sent to a branch from Goods in Transit to Due from <branch> - no P&L
    if (v.interCompanyOut === true) return;
    const d = dayOf(v.voucherDate || v.createdAt);
    if (!inRange(d, from, to)) return;
    (v.lines || []).forEach((l) => {
      const ac = String(l?.account || "").trim();
      if (journalLineSkipsPl(ac, natureOf, partyNames)) return;
      if (v.source === "fixedAsset" && !FA_PL.has(ac)) return;
      if (v.source === "forex" && !FX_PL.has(ac)) return;
      if (v.source === "overdueInterest" && !INTEREST_PL.has(ac)) return;
      const delta = r2(n(l.debit) - n(l.credit));
      if (!delta) return;
      map.set(ac, r2((map.get(ac) || 0) + delta));
    });
  });
  return map;
}

export function journalPlTotal(map) {
  let t = 0;
  map.forEach((amt) => { t = r2(t + amt); });
  return t;
}
