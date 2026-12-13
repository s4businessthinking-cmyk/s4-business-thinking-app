// Group Vouchers: the account groups a statement can be drawn for - every voucher line of all the accounts in one
// group together (globalLedger.js combinedStatement does the statement). Two kinds of group:
//   the ledger's own groups (Customers, Suppliers, Cash & Bank, Income, ...), as the Global Ledger lists them, and
//   the shop's chart-of-accounts groups (coaGroups.js), each with the accounts put in it or in any of its sub-groups.
// Only groups that have at least one account in the ledger are offered.

import { GROUPS } from "./globalLedger.js";
import { groupPath, normalizeGroups } from "./coaGroups.js";

const lc = (v) => String(v ?? "").trim().toLowerCase();

/**
 * accounts: the ledger's accounts (Map or array of { key, name, group }). chart: chart of accounts ([{ name, groupId }]).
 * coaGroups: the shop's saved groups. bn: Bangla labels.
 * -> [{ id, kind: "ledger" | "coa", label, keys }] - ledger groups first (in ledger order), then the shop's groups by path;
 *    keys = the group's account keys, by account name.
 */
export function accountGroupChoices(accounts, chart = [], coaGroups = [], bn = false) {
  const list = [...(accounts instanceof Map ? accounts.values() : accounts || [])].sort((a, b) => String(a.name).localeCompare(String(b.name)));
  const out = GROUPS.map((g) => ({ id: `ledger:${g.id}`, kind: "ledger", label: bn ? g.bn : g.en, keys: list.filter((a) => a.group === g.id).map((a) => a.key) }));

  const groups = normalizeGroups(coaGroups);
  const childrenOf = new Map();
  groups.forEach((g) => { if (g.parentId) childrenOf.set(g.parentId, [...(childrenOf.get(g.parentId) || []), g.id]); });
  // a group and every sub-group under it
  const family = (id, seen = new Set()) => {
    if (seen.has(id)) return seen;
    seen.add(id);
    (childrenOf.get(id) || []).forEach((c) => family(c, seen));
    return seen;
  };
  const groupOfName = new Map((Array.isArray(chart) ? chart : []).filter((a) => a?.name && a?.groupId).map((a) => [lc(a.name), a.groupId]));
  const coa = groups.map((g) => {
    const ids = family(g.id);
    return { id: `coa:${g.id}`, kind: "coa", label: groupPath(groups, g.id, bn), keys: list.filter((a) => ids.has(groupOfName.get(lc(a.name)))).map((a) => a.key) };
  }).sort((a, b) => a.label.localeCompare(b.label));

  return [...out, ...coa].filter((c) => c.keys.length);
}
