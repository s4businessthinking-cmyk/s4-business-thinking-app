import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { pmOverBillTab } from "./pmOverBillTabs.js";

describe("Product Master over an open bill (F9)", () => {
  it("opens over every bill form: sales side with the sales order, purchase side with the order and goods received note", () => {
    for (const tab of ["sales", "quotation", "delivery", "salesOrder", "purchase", "purchaseOrder", "goodsReceipt", "loosen", "bundle"]) assert.equal(pmOverBillTab(tab), true, tab);
  });
  it("not over other screens", () => {
    for (const tab of ["products", "dashboard", "customers", "vouchers"]) assert.equal(pmOverBillTab(tab), false, tab);
  });
});
