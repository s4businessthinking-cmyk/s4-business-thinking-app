import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  TAB_SHORTCUT_KEYS,
  TRADEASY_MENU_SHORTCUTS,
  matchTradeasyMenuShortcut,
} from "./tradeasyShortcuts.js";

function keyEvent(partial) {
  return {
    key: "a",
    ctrlKey: false,
    metaKey: false,
    altKey: false,
    shiftKey: false,
    isComposing: false,
    keyCode: 0,
    ...partial,
  };
}

describe("Tradeasy menu shortcuts", () => {
  it("keeps classic Tradeasy keys on the matching tabs", () => {
    assert.equal(TAB_SHORTCUT_KEYS.products, "F2");
    assert.equal(TAB_SHORTCUT_KEYS.purchase, "F3");
    assert.equal(TAB_SHORTCUT_KEYS.sales, "F4");
    assert.equal(TAB_SHORTCUT_KEYS.vouchers, "F5");
    assert.equal(TAB_SHORTCUT_KEYS.settings, "F6");
    assert.equal(TAB_SHORTCUT_KEYS.vendors, "Ctrl+O");
    assert.equal(TAB_SHORTCUT_KEYS.customers, "Ctrl+U");
    assert.equal(TAB_SHORTCUT_KEYS.globalLedger, "Ctrl+L");
    assert.equal(TAB_SHORTCUT_KEYS.quotation, "Ctrl+Q");
    assert.equal(TAB_SHORTCUT_KEYS.employeeExpense, "Ctrl+E");
    assert.equal(TAB_SHORTCUT_KEYS.priceList, "Ctrl+P");
    assert.equal(TAB_SHORTCUT_KEYS.booksHub, "Ctrl+D");
    assert.equal(TAB_SHORTCUT_KEYS.stockHub, "Ctrl+F1");
    assert.equal(TAB_SHORTCUT_KEYS.calculator, "Ctrl+F12");
  });

  it("matches F3/F4 as new-bill shortcuts", () => {
    assert.deepEqual(matchTradeasyMenuShortcut(keyEvent({ key: "F3" })), {
      id: "purchase",
      tab: "purchase",
      booksMode: undefined,
      newBill: "purchase",
    });
    assert.deepEqual(matchTradeasyMenuShortcut(keyEvent({ key: "F4" })), {
      id: "sales",
      tab: "sales",
      booksMode: undefined,
      newBill: "sales",
    });
  });

  it("maps Day/Cash/Bank books to booksHub modes", () => {
    assert.equal(matchTradeasyMenuShortcut(keyEvent({ key: "d", ctrlKey: true })).booksMode, "day");
    assert.equal(matchTradeasyMenuShortcut(keyEvent({ key: "k", ctrlKey: true })).booksMode, "cash");
    assert.equal(matchTradeasyMenuShortcut(keyEvent({ key: "b", ctrlKey: true })).booksMode, "bank");
  });

  it("does not invent bare letter shortcuts without Ctrl", () => {
    assert.equal(matchTradeasyMenuShortcut(keyEvent({ key: "o" })), null);
    assert.equal(matchTradeasyMenuShortcut(keyEvent({ key: "u" })), null);
  });

  it("registers every sidebar shortcut id in the match table", () => {
    const tabs = new Set(TRADEASY_MENU_SHORTCUTS.map((r) => r.tab));
    for (const tab of Object.keys(TAB_SHORTCUT_KEYS)) {
      assert.equal(tabs.has(tab), true, `missing match row for ${tab}`);
    }
  });
});
