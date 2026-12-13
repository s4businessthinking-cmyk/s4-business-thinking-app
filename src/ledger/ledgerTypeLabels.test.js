import test from "node:test";
import assert from "node:assert/strict";
import { TYPE_LABEL, ledgerTypeLabel } from "./ledgerTypeLabels.js";

test("ledger posting types have a readable name in both languages; an unnamed type is spelled out, never shown raw", () => {
  assert.deepEqual(["sale", "saleReceipt", "purchase", "purchasePayment", "salesReturn", "expense"].map((t) => ledgerTypeLabel(t)),
    ["Sales", "Received on sales bill", "Purchase", "Paid on purchase bill", "Sales return", "Expense"]);
  assert.equal(ledgerTypeLabel("purchase", true), TYPE_LABEL.purchase[0]);
  assert.notEqual(ledgerTypeLabel("purchase", true), "purchase");
  assert.deepEqual([ledgerTypeLabel("interCompanyIn"), ledgerTypeLabel("someNewType"), ledgerTypeLabel("stock_count"), ledgerTypeLabel("")],
    ["Inter-company in", "Some new type", "Stock count", ""]);
  Object.values(TYPE_LABEL).forEach((pair) => assert.ok(Array.isArray(pair) && pair.length === 2 && pair[0] && pair[1]));
});
