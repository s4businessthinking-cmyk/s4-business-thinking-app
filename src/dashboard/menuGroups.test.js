import test from "node:test";
import assert from "node:assert/strict";
import { MENU_GROUPS, MENU_TAB_ALIASES, groupMenuItems, menuHighlightKey } from "./menuGroups.js";

test("P1-13: delivery and goodsReceipt are not separate menu tabs", () => {
  const tabs = MENU_GROUPS.flatMap((g) => g.tabs);
  assert.equal(tabs.includes("delivery"), false);
  assert.equal(tabs.includes("goodsReceipt"), false);
  assert.equal(tabs.includes("sales"), true);
  assert.equal(tabs.includes("purchase"), true);
});

test("P1-13: DN/GRN highlight under Sales/Purchase", () => {
  assert.equal(menuHighlightKey("delivery"), "sales");
  assert.equal(menuHighlightKey("goodsReceipt"), "purchase");
  assert.equal(menuHighlightKey("sales"), "sales");
  assert.equal(MENU_TAB_ALIASES.delivery, "sales");
});

test("P1-13: groupMenuItems keeps sales/purchase without inventing DN/GRN", () => {
  const groups = groupMenuItems([["sales", "Sales"], ["purchase", "Purchase"]], "en");
  const tx = groups.find((g) => g.key === "transaction");
  assert.ok(tx);
  assert.deepEqual(tx.items.map(([k]) => k), ["purchase", "sales"]);
});

test("F9: the HQ consolidated report sits in Reports (shown only when the tab is visible)", () => {
  const groups = groupMenuItems([["trialBalance", "Trial Balance"], ["companyConsolidated", "All branches (HQ)"], ["labels", "Barcode Labels"]], "en");
  assert.deepEqual(groups.find((g) => g.key === "reports").items.map(([k]) => k), ["trialBalance", "companyConsolidated"]);
  assert.equal(groups.find((g) => g.key === "utilities").items.some(([k]) => k === "companyConsolidated"), false);
  assert.equal(groupMenuItems([["trialBalance", "Trial Balance"]], "en").find((g) => g.key === "reports").items.length, 1);
});
