// Negative Ledgers: accounts whose balance sits on the wrong side - a customer in credit (advance / overpaid), a
// supplier in debit, cash or a bank below zero, an income account in debit, an expense in credit, and so on.
// Every ledger group has a normal side; a few accounts inside a group are contra accounts with the other side
// (Sales Return is an income-group account that is normally in debit), and some have no normal side at all (they
// can rightly go either way) and are never listed.

import { GROUPS } from "./globalLedger.js";
import { GOODS_IN_TRANSIT_ACCOUNT, STOCK_ADJUSTMENT_ACCOUNT, WARRANTY_STOCK_ACCOUNT } from "./stockLedger.js";

const lc = (v) => String(v ?? "").trim().toLowerCase();

/** Normal side of each ledger group ("dr" / "cr"); "tax" and "other" depend on the account. */
export const GROUP_SIDE = { customer: "dr", vendor: "cr", money: "dr", income: "cr", expense: "dr", equity: "cr", asset: "dr", liability: "cr" };

// contra accounts: the other side from their group
const SIDE_BY_NAME = new Map(Object.entries({
  "sales return": "dr", "purchase return": "cr", drawings: "dr", "profit distribution": "dr", "vat output": "cr", "vat input": "dr",
}));
// no normal side: they net either way by design (opening equity, stock written off or found, goods on the way to a branch)
const EITHER = new Set(["Opening Balance", STOCK_ADJUSTMENT_ACCOUNT, WARRANTY_STOCK_ACCOUNT, GOODS_IN_TRANSIT_ACCOUNT, "Bank Adjustment", "Bounced Cheques (unpaid)"].map(lc));

/** "dr", "cr" or null (no normal side) for a ledger account { name, group }. */
export function normalSideOf(account) {
  const name = lc(account?.name);
  if (EITHER.has(name)) return null;
  return SIDE_BY_NAME.get(name) || GROUP_SIDE[account?.group] || null;
}

/**
 * accounts: the ledger's accounts (Map or array of { key, name, group }). bal: Map key -> balance (debit positive),
 * as globalLedger.js balances() gives it for a date.
 * -> { rows: [{ key, name, group, normal, balance, amount }], count, byGroup: [{ group, count, amount }] }
 * rows: only accounts on the wrong side (0.005 or more), in ledger group order, largest first; amount = |balance|.
 */
export function negativeLedgers(accounts, bal) {
  const list = [...(accounts instanceof Map ? accounts.values() : accounts || [])];
  const order = new Map(GROUPS.map((g, i) => [g.id, i]));
  const rows = list.map((a) => {
    const normal = normalSideOf(a);
    const balance = Math.round((Number(bal?.get(a.key)) || 0) * 100) / 100;
    const wrong = normal === "dr" ? balance <= -0.005 : normal === "cr" ? balance >= 0.005 : false;
    return wrong ? { key: a.key, name: a.name, group: a.group, normal, balance, amount: Math.abs(balance) } : null;
  }).filter(Boolean)
    .sort((x, y) => (order.get(x.group) ?? 99) - (order.get(y.group) ?? 99) || y.amount - x.amount || String(x.name).localeCompare(String(y.name)));
  const groups = new Map();
  rows.forEach((r) => {
    const g = groups.get(r.group) || { group: r.group, count: 0, amount: 0 };
    g.count += 1; g.amount = Math.round((g.amount + r.amount) * 100) / 100;
    groups.set(r.group, g);
  });
  return { rows, count: rows.length, byGroup: [...groups.values()] };
}
