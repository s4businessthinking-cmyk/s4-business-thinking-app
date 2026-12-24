import { useEffect } from "react";
import {
  isBillUiBlockingShortcuts,
  matchTradeasyMenuShortcut,
  writeBooksHubMode,
} from "./tradeasyShortcuts.js";

/**
 * One listener for all Tradeasy menu shortcuts.
 * allowedTabs: Set of tab keys from visibleTabs (permission-filtered).
 */
export function useTradeasyMenuShortcuts({
  allowedTabs,
  setTab,
  setTabState,
  tabRef,
  billLeaveGuard,
  onNewPurchase,
  onNewSales,
  onOpenPartyOver,
}) {
  useEffect(() => {
    const onKey = (event) => {
      const hit = matchTradeasyMenuShortcut(event);
      if (!hit) return;

      // Price list / employee expense share Ctrl+P / Ctrl+E with the bill windows (print / edit there).
      if ((isBillUiBlockingShortcuts() || billKeysBelongToBill(tabRef?.current, billLeaveGuard)) && (hit.id === "priceList" || hit.id === "employeeExpense")) return;

      if (!allowedTabs?.has(hit.tab)) return;

      event.preventDefault();
      if (hit.booksMode) writeBooksHubMode(hit.booksMode);

      // Inside an open bill: Customer / Vendor Master opens over the bill, so the bill stays as typed and
      // the party saved there comes straight back into it (instead of leaving the bill and losing it).
      const partyKind = partyOverKind(hit.id, tabRef?.current);
      if (partyKind && onOpenPartyOver && billLeaveGuard?.current) {
        onOpenPartyOver(partyKind);
        return;
      }

      const go = () => {
        if (hit.newBill === "purchase") {
          setTabState("purchase");
          onNewPurchase?.();
          return;
        }
        if (hit.newBill === "sales") {
          setTabState("sales");
          onNewSales?.();
          return;
        }
        setTab(hit.tab);
      };

      if (hit.newBill && tabRef?.current === hit.tab) {
        go();
        return;
      }
      if (hit.newBill) {
        const leave = billLeaveGuard?.current?.leave;
        if (!leave) {
          go();
          return;
        }
        const result = leave();
        if (result && typeof result.then === "function") result.then((ok) => { if (ok) go(); });
        else if (result) go();
        return;
      }
      go();
    };

    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [allowedTabs, setTab, setTabState, tabRef, billLeaveGuard, onNewPurchase, onNewSales, onOpenPartyOver]);
}

const SALES_BILL_TABS = ["sales", "quotation", "delivery", "salesOrder"];

const PURCHASE_BILL_TABS = ["purchase", "purchaseOrder", "goodsReceipt"];

/** A sales- or purchase-side bill (form or opened bill) is on screen: Ctrl+P prints it and Ctrl+E edits it. */
export function billKeysBelongToBill(tab, guard) {
  return !!guard?.current && (SALES_BILL_TABS.includes(tab) || PURCHASE_BILL_TABS.includes(tab));
}

/** "customer" for Ctrl+U on a sales-side bill, "vendor" for Ctrl+O on a purchase-side bill, else null. */
export function partyOverKind(shortcutId, tab) {
  if (shortcutId === "customers" && SALES_BILL_TABS.includes(tab)) return "customer";
  if (shortcutId === "vendors" && PURCHASE_BILL_TABS.includes(tab)) return "vendor";
  return null;
}
