import test from "node:test";
import assert from "node:assert/strict";
import { billKeysBelongToBill, partyOverKind } from "./useTradeasyMenuShortcuts.js";

test("Ctrl+U on a sales-side bill opens Customer Master over it", () => {
  for (const tab of ["sales", "quotation", "delivery", "salesOrder"]) {
    assert.equal(partyOverKind("customers", tab), "customer");
  }
});

test("Ctrl+O on the purchase bill opens Vendor Master over it", () => {
  assert.equal(partyOverKind("vendors", "purchase"), "vendor");
  assert.equal(partyOverKind("vendors", "purchaseOrder"), "vendor");
  assert.equal(partyOverKind("vendors", "goodsReceipt"), "vendor");
});

test("everywhere else the shortcut keeps switching tabs", () => {
  assert.equal(partyOverKind("vendors", "sales"), null);
  assert.equal(partyOverKind("customers", "purchase"), null);
  assert.equal(partyOverKind("customers", "dashboard"), null);
  assert.equal(partyOverKind("products", "sales"), null);
});

test("Ctrl+P / Ctrl+E stay with an open bill instead of opening Price List / Employee Expense", () => {
  const open = { current: { leave: () => true } };
  for (const tab of ["sales", "quotation", "delivery", "salesOrder", "purchase", "purchaseOrder", "goodsReceipt"]) assert.equal(billKeysBelongToBill(tab, open), true, tab);
  assert.equal(billKeysBelongToBill("salesOrder", { current: null }), false, "bill list: the menu shortcut works");
  assert.equal(billKeysBelongToBill("dashboard", open), false);
});
