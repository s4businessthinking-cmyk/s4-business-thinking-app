import { useEffect, useState } from "react";

// P1-13: DN / GRN stay reachable as list filters on Sales / Purchase, not as separate menu tabs.
export const MENU_TAB_ALIASES = { delivery: "sales", goodsReceipt: "purchase" };
export const menuHighlightKey = (tab) => MENU_TAB_ALIASES[tab] || tab;

// Same sections as classic desktop accounting software: Masters / Transaction / Accounts / Reports / Utilities.
export const MENU_GROUPS = [
  { key: "home", bn: "", en: "", tabs: ["dashboard", "owner", "shop"] },
  { key: "masters", icon: "", bn: "মাস্টার (Masters)", en: "Masters", tabs: ["products", "priceList", "vendors", "customers", "employees", "addressBook", "mergeMasters"] },
  { key: "transaction", icon: "", bn: "লেনদেন (Transaction)", en: "Transaction", tabs: ["purchaseOrder", "salesOrder", "branchTransfer", "stockAdjust", "productExchange", "warrantyClaim", "loosen", "bundle", "purchase", "sales", "counter", "purchaseReturn", "salesReturn", "employeeExpense", "attendance", "quotation", "jobCard"] },
  { key: "accounts", icon: "", bn: "হিসাব (Accounts)", en: "Accounts", tabs: ["globalLedger", "chartOfAccounts", "openingBalances", "vouchers", "expenses", "cheque", "pdc", "securityCheque", "bankRec", "partners"] },
  { key: "reports", icon: "", bn: "রিপোর্ট (Reports)", en: "Reports", tabs: ["accounts", "balanceSheet", "trialBalance", "companyConsolidated", "booksHub", "cashFlow", "fundsSummary", "ratioAnalysis", "statistics", "costCentres", "budget", "tallyExport", "partyAging", "overdueInterest", "stockHub", "reorderAlerts", "salesAnalytics", "purchaseAnalytics", "serialRegistry", "tax", "auditLog"] },
  { key: "utilities", icon: "", bn: "ইউটিলিটি (Utilities)", en: "Utilities", tabs: ["labels", "reminders", "bulkMessage", "overdueReminders", "calculator", "settings"] },
];

// items: [[tabKey, label], …] already filtered by permission; empty groups are dropped, unknown tabs go to Utilities.
const isBranchSalesKey = (key) => String(key || "").startsWith("sales@branch:");

export function groupMenuItems(items, lang) {
  const bn = lang === "bn";
  const known = new Set(MENU_GROUPS.flatMap((g) => g.tabs));
  const branchSalesRows = items.filter(([key]) => isBranchSalesKey(key));
  return MENU_GROUPS.map((g) => ({
    key: g.key, icon: g.icon || "", label: bn ? g.bn : g.en,
    items: [
      ...g.tabs.flatMap((k) => {
        const row = items.find(([key]) => key === k);
        if (!row) return [];
        return k === "sales" ? [row, ...branchSalesRows] : [row];
      }),
      ...(g.key === "utilities" ? items.filter(([key]) => !known.has(key) && !isBranchSalesKey(key)) : []),
    ],
  })).filter((g) => g.items.length);
}

const STORE_KEY = "s4_menu_closed_groups";
const readClosed = () => { try { return new Set(JSON.parse(localStorage.getItem(STORE_KEY) || "[]")); } catch { return new Set(); } };

// Which sections are folded; remembered per device. The section holding the open page always unfolds.
export function useMenuGroups(activeKey) {
  const [closed, setClosed] = useState(readClosed);
  useEffect(() => {
    const key = menuHighlightKey(activeKey);
    const g = MENU_GROUPS.find((x) => x.tabs.includes(key) || x.tabs.includes(activeKey));
    if (g && closed.has(g.key)) setClosed((prev) => { const next = new Set(prev); next.delete(g.key); return next; });
  }, [activeKey]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { try { localStorage.setItem(STORE_KEY, JSON.stringify([...closed])); } catch { /* storage full or blocked */ } }, [closed]);
  const toggle = (key) => setClosed((prev) => { const next = new Set(prev); if (next.has(key)) next.delete(key); else next.add(key); return next; });
  return { isOpen: (key) => key === "home" || !closed.has(key), toggle };
}
