// Which named accounts count as Cash & Bank in the ledger / Balance Sheet / journal P&L.
// Bills often stamp paymentBank as a bare UAE bank name ("ADCB", "RAKBANK") or a card rail ("VISA"),
// not only the CoA form "Bank - ADCB". Those must still be money — not "Other".

import { UAE_BANKS } from "../cheque/chequeConfig.js";
import { CASH_ACCOUNT } from "../vouchers/accountVoucherDomain.js";

const CARD_RAILS = ["visa", "mastercard", "amex", "american express"];

const KNOWN = new Set([
  ...UAE_BANKS.flatMap((b) => [b.name, b.short].filter(Boolean)),
  ...CARD_RAILS,
].map((s) => String(s).trim().toLowerCase()).filter(Boolean));

/**
 * True for Cash in Hand, Bank / Bank - …, known UAE bank names/shorts, and common card rails.
 * Does not invent money for random custom accounts (Furniture, Loan - X stay other/asset/liability).
 */
export function isMoneyAccountName(name) {
  const n = String(name || "").trim();
  if (!n) return false;
  if (n === CASH_ACCOUNT || /^cash in hand\b/i.test(n)) return true;
  // Exact "Bank" or "Bank - …" / "Bank – …" only — not Bank Charges / Bank Interest / Bank Adjustment.
  if (/^bank$/i.test(n) || /^bank\s*[-–]/i.test(n)) return true;
  const key = n.toLowerCase();
  if (KNOWN.has(key)) return true;
  // "ADCB - Current", "RAKBANK USD" — first segment before dash/space run
  const head = key.split(/\s*[-–]\s*/)[0].trim();
  return KNOWN.has(head);
}
