import test from "node:test";
import assert from "node:assert/strict";
import { partyOverKind } from "./useTradeasyMenuShortcuts.js";

test("Ctrl+U on a sales-side bill opens Customer Master over it", () => {
  for (const tab of ["sales", "quotation", "delivery", "salesOrder"]) {
    assert.equal(partyOverKind("customers", tab), "customer");
  }
});

test("Ctrl+O on the purchase bill opens Vendor Master over it", () => {
  assert.equal(partyOverKind("vendors", "purchase"), "vendor");
});

test("everywhere else the shortcut keeps switching tabs", () => {
  assert.equal(partyOverKind("vendors", "sales"), null);
  assert.equal(partyOverKind("customers", "purchase"), null);
  assert.equal(partyOverKind("customers", "dashboard"), null);
  assert.equal(partyOverKind("products", "sales"), null);
});
