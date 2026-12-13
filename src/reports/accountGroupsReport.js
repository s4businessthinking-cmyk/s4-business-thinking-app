// Account Groups report: the groups of the books without their accounts - the ledger's own sides (Customers,
// Suppliers, Cash & Bank, Income ...) and under each the shop's chart-of-accounts groups and sub-groups (coaGroups.js),
// with how many accounts each holds in the period and the group's opening, debits, credits and closing.
// Built on a trial balance (trialBalance.js), so every figure is the sum of that report's accounts. A shop group
// with nothing in it is still listed (it is part of the chart); a side with no account and no group is not.

import { GROUPS } from "../ledger/globalLedger.js";
import { normalizeGroups, groupTree, groupName } from "../ledger/coaGroups.js";
import { r2 } from "./reportFilters.js";

const emptyTotals = () => ({ opening: 0, dr: 0, cr: 0, closing: 0 });
const sum = (t, a) => { t.opening = r2(t.opening + a.opening); t.dr = r2(t.dr + a.dr); t.cr = r2(t.cr + a.cr); t.closing = r2(t.closing + a.closing); };
const countAccounts = (nodes) => (nodes || []).reduce((t, n) => t + (n.type === "account" ? 1 : countAccounts(n.nodes)), 0);

/**
 * tb: buildTrialBalance result. coaGroups: the shop's saved groups. bn: Bangla names.
 * -> { rows, totals: { accounts, opening, dr, cr, closing }, groups (shop groups listed), empty (of them, with no account) }
 * row: { kind: "section" | "group" | "ungrouped", id, level, name, code, active, accounts, opening, dr, cr, closing }
 *   section: a ledger side; group: a shop group (accounts and figures include its sub-groups);
 *   ungrouped: the side's accounts that are in no shop group (only when the side has shop groups).
 */
export function accountGroupsReport(tb, coaGroups = [], bn = false) {
  const groups = normalizeGroups(coaGroups);
  const secOf = new Map((tb?.sections || []).map((s) => [s.id, s]));
  const rows = [];
  const totals = { accounts: 0, ...emptyTotals() };
  let listed = 0, empty = 0;
  GROUPS.forEach((g) => {
    const sec = secOf.get(g.id);
    const tree = groupTree(groups, g.id);
    if (!sec && !tree.length) return;
    const t = sec?.totals || emptyTotals();
    const accounts = countAccounts(sec?.nodes);
    rows.push({ kind: "section", id: `s:${g.id}`, level: 0, name: bn ? g.bn : g.en, code: "", active: true, accounts, opening: t.opening, dr: t.dr, cr: t.cr, closing: t.closing });
    totals.accounts += accounts; sum(totals, t);
    // the trial balance keeps only groups that hold an account: find each by id
    const nodeOf = new Map();
    const walk = (nodes) => (nodes || []).forEach((n) => { if (n.type === "group") { nodeOf.set(n.id, n); walk(n.nodes); } });
    walk(sec?.nodes);
    tree.forEach(({ group, depth }) => {
      const n = nodeOf.get(group.id);
      const gt = n?.totals || emptyTotals();
      const count = countAccounts(n?.nodes);
      listed += 1; if (!count) empty += 1;
      rows.push({ kind: "group", id: `g:${group.id}`, level: depth + 1, name: groupName(group, bn), code: group.code || "", active: group.active, accounts: count, opening: gt.opening, dr: gt.dr, cr: gt.cr, closing: gt.closing });
    });
    const loose = (sec?.nodes || []).filter((n) => n.type === "account");
    if (tree.length && loose.length) {
      const lt = emptyTotals();
      loose.forEach((a) => sum(lt, a));
      rows.push({ kind: "ungrouped", id: `u:${g.id}`, level: 1, name: bn ? "কোনো গ্রুপে নেই" : "Not in a group", code: "", active: true, accounts: loose.length, ...lt });
    }
  });
  return { rows, totals, groups: listed, empty };
}

const side = (v) => (Math.abs(v) < 0.005 ? "" : `${Math.abs(v).toFixed(2)} ${v > 0 ? "Dr" : "Cr"}`);
const num = (v) => (Math.abs(v) < 0.005 ? "" : v.toFixed(2));
export const ACCOUNT_GROUP_COLS = ["Level", "Group", "Code", "Accounts", "Opening", "Debit", "Credit", "Closing"];

/** CSV / print rows: header, one line per group (indented by level), total. */
export function accountGroupsRows(rep) {
  return [
    ACCOUNT_GROUP_COLS,
    ...rep.rows.map((r) => [String(r.level), `${"  ".repeat(r.level)}${r.name}${r.active ? "" : " (inactive)"}`, r.code, String(r.accounts), side(r.opening), num(r.dr), num(r.cr), side(r.closing)]),
    ["", "Total", "", String(rep.totals.accounts), side(rep.totals.opening), num(rep.totals.dr), num(rep.totals.cr), side(rep.totals.closing)],
  ];
}

export const accountGroupsFileName = (from, to) => `account-groups-${from || "start"}-${to || "today"}.csv`;
