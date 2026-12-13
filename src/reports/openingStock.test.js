import test from "node:test";
import assert from "node:assert/strict";
import { openingStockRegister } from "./openingStock.js";
import { openingStockValue } from "./balanceSheet.js";

const products = [
  { id: "p1", code: "OF-1", name: "Oil Filter", brand: "Bosch", category: "Filters", unit: "Pcs", openingStock: "10", openingRate: "4.5", landingCost: "5", openingWarehouse: "Main", rackLocation: "A-1" },
  // no opening rate: the landing cost is used
  { id: "p2", code: "AF-1", name: "Air Filter", unit: "Pcs", openingStock: 3, landingCost: 7 },
  // in stock with no cost at all
  { id: "p3", barcode: "999", name: "Wiper", openingStock: "2.5" },
  { id: "p4", code: "X", name: "Zero", openingStock: "" },
  { id: "p5", code: "N", name: "Negative", openingStock: -4, openingRate: 3 },
  { id: "p6", code: "B", name: "Big", openingStock: "1,000", openingRate: "0.105" },
];

test("products with an opening quantity, by name, at the opening rate or the landing cost", () => {
  const reg = openingStockRegister(products);
  assert.deepEqual(reg.rows.map((r) => [r.name, r.code, r.qty, r.rate, r.rateFrom, r.value, r.warehouse, r.rack]), [
    ["Air Filter", "AF-1", 3, 7, "landing", 21, "", ""],
    ["Big", "B", 1000, 0.105, "opening", 105, "", ""],
    ["Negative", "N", -4, 3, "opening", 0, "", ""],
    ["Oil Filter", "OF-1", 10, 4.5, "opening", 45, "Main", "A-1"],
    ["Wiper", "999", 2.5, 0, "", 0, "", ""],
  ]);
  assert.deepEqual(reg.totals, { count: 5, qty: 1011.5, value: 171, unpriced: 1, negative: 1 });
});

test("the register's value is the Balance Sheet's opening stock", () => {
  assert.equal(openingStockRegister(products).totals.value, openingStockValue(products));
  assert.deepEqual(openingStockRegister(null), { rows: [], totals: { count: 0, qty: 0, value: 0, unpriced: 0, negative: 0 } });
});
