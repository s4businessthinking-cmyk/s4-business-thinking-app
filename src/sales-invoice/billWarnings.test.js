import test from "node:test";
import assert from "node:assert/strict";
import { aboveMrpLines, belowReorderLines, duplicateProductLines } from "./billWarnings.js";
import { shopOptionsOf, SHOP_OPTION_DEFAULTS } from "../settings/shopOptions.js";

const products = new Map([
  ["p1", { id: "p1", name: "Oil Filter", code: "OF", unit: "Pcs", mrp: "12", reorderMin: "5" }],
  // the MRP already includes VAT
  ["p2", { id: "p2", name: "Air Filter", code: "AF", unit: "Pcs", mrp: 21, vatOnMrp: false }],
  ["p3", { id: "p3", name: "No MRP", unit: "Pcs" }],
]);
const of = (id) => products.get(id);
const line = (productId, qty, lineTotal, vatAmt = 0, more = {}) => ({ productId, name: of(productId).name, qty, unit: "Pcs", lineTotal, vatAmt, ...more });

test("above MRP: per base unit after discount; without VAT when VAT is on top of the MRP, with VAT when it is inside", () => {
  // p1: 13.00 before VAT > 12; p2: 20 + 1 VAT = 21 is exactly the MRP
  assert.deepEqual(aboveMrpLines([line("p1", 2, 27.3, 1.3), line("p2", 1, 21, 1), line("p3", 1, 999)], of), [{ productId: "p1", name: "Oil Filter", code: "OF", price: 13, mrp: 12 }]);
  // p1 at 12.00 + VAT is fine; p2 at 21 + VAT is above
  assert.deepEqual(aboveMrpLines([line("p1", 2, 25.2, 1.2), line("p2", 1, 22.05, 1.05)], of).map((x) => [x.productId, x.price]), [["p2", 22.05]]);
  // a free line and a line with no quantity are never flagged
  assert.deepEqual(aboveMrpLines([line("p1", 1, 50, 0, { free: true }), line("p1", 0, 50)], of), []);
});

test("same product twice: priced lines of one product and batch; a free line or another batch does not count", () => {
  const lines = [line("p1", 1, 10), line("p1", 2, 20), line("p2", 1, 5), line("p2", 1, 5, 0, { batchNo: "B1" }), line("p3", 1, 1)];
  assert.deepEqual(duplicateProductLines(lines), [{ productId: "p1", name: "Oil Filter", count: 2 }]);
  assert.deepEqual(duplicateProductLines([line("p3", 1, 1)]), []);
  assert.deepEqual(duplicateProductLines(null), []);
});

test("below reorder level: what is left after the bill is under the level; an oversold product is left to the stock warning", () => {
  const needed = new Map([["p1", 4], ["p2", 1], ["p3", 1]]);
  // p1: 8 - 4 = 4 < 5; p2 and p3 have no level
  assert.deepEqual(belowReorderLines(needed, new Map([["p1", 8], ["p2", 1], ["p3", 1]]), of), [{ productId: "p1", name: "Oil Filter", left: 4, level: 5 }]);
  assert.deepEqual(belowReorderLines(needed, new Map([["p1", 9]]), of), []);
  assert.deepEqual(belowReorderLines(needed, new Map([["p1", 3]]), of), []);
});

test("options: defaults are today's behaviour, saved values are read, unknown keys dropped", () => {
  assert.deepEqual([SHOP_OPTION_DEFAULTS.warnNegativeStock, SHOP_OPTION_DEFAULTS.warnCreditLimit, SHOP_OPTION_DEFAULTS.warnAboveMrp, SHOP_OPTION_DEFAULTS.warnBelowReorder, SHOP_OPTION_DEFAULTS.warnDuplicateLine, SHOP_OPTION_DEFAULTS.blockDuplicateCode, SHOP_OPTION_DEFAULTS.warnBelowCost],
    [true, true, false, false, false, false, false]);
  assert.deepEqual(shopOptionsOf(null), { ...SHOP_OPTION_DEFAULTS });
  const o = shopOptionsOf({ shopOptions: { warnNegativeStock: false, warnAboveMrp: "true", junk: 1 } });
  assert.deepEqual([o.warnNegativeStock, o.warnAboveMrp, o.warnCreditLimit, "junk" in o], [false, true, true, false]);
});
