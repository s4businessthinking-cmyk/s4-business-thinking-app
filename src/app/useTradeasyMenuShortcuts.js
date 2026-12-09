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
}) {
  useEffect(() => {
    const onKey = (event) => {
      const hit = matchTradeasyMenuShortcut(event);
      if (!hit) return;

      if (isBillUiBlockingShortcuts()) {
        // Price list / employee expense share Ctrl+P / Ctrl+E with bill forms.
        if (hit.id === "priceList" || hit.id === "employeeExpense") return;
      }

      if (!allowedTabs?.has(hit.tab)) return;

      event.preventDefault();
      if (hit.booksMode) writeBooksHubMode(hit.booksMode);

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
  }, [allowedTabs, setTab, setTabState, tabRef, billLeaveGuard, onNewPurchase, onNewSales]);
}
