import test from "node:test";
import assert from "node:assert/strict";
import { productUnitCost, stampSaleCosts, lineCostOf, soldCostFields, belowCostLines, belowCostAction } from "./saleCost.js";
import { shopOptionsOf, SHOP_OPTION_DEFAULTS } from "../settings/shopOptions.js";

const products = [
  { id: "p1", averageCost: "12.345678", landingCost: 15, unit: "Pcs", unitPrices: [{ unit: "Box", factor: 10 }] },
  { id: "p2", averageCost: "", landingCost: "8.5" },
  { id: "p3" },
];
const byId = (id) => products.find((p) => p.id === id) || null;

test("productUnitCost: saved average first, landing cost next, 0 when unknown", () => {
  assert.equal(productUnitCost(products[0]), 12.3457);
  assert.equal(productUnitCost(products[1]), 8.5);
  assert.equal(productUnitCost(products[2]), 0);
  assert.equal(productUnitCost(null), 0);
  assert.equal(productUnitCost({ averageCost: "1,250.5" }), 1250.5);
});

test("stampSaleCosts: stock lines get the cost per base unit, services and loose lines untouched", () => {
  const out = stampSaleCosts([
    { productId: "p1", qty: 2, unit: "Box", unitFactor: 10 },
    { productId: "p2", qty: 1 },
    { productId: null, name: "Labour", isService: true },
    { productId: "p3", qty: 1 },
    { productId: "gone", qty: 1 },
  ], byId);
  assert.equal(out[0].costAtSale, 12.3457);
  assert.equal(out[1].costAtSale, 8.5);
  assert.equal("costAtSale" in out[2], false);
  assert.equal("costAtSale" in out[3], false);
  assert.equal("costAtSale" in out[4], false);
});

test("stampSaleCosts: an edited bill keeps the cost its products were sold at; new products take today's cost", () => {
  const prior = [{ productId: "p1", costAtSale: 9 }, { productId: "p2" }];
  const out = stampSaleCosts([{ productId: "p1", qty: 5 }, { productId: "p2", qty: 1 }], byId, prior);
  assert.equal(out[0].costAtSale, 9);
  assert.equal(out[1].costAtSale, 8.5);
});

test("stampSaleCosts: a stale cost on a product that no longer has one is dropped, empty input is safe", () => {
  const out = stampSaleCosts([{ productId: "p3", qty: 1, costAtSale: 0 }], byId);
  assert.equal("costAtSale" in out[0], false);
  assert.deepEqual(stampSaleCosts(null, byId), []);
  assert.deepEqual(stampSaleCosts([], byId, null), []);
});

test("lineCostOf: saved cost x base qty; old line estimated at today's cost; unknown flagged", () => {
  const saved = lineCostOf({ productId: "p1", qty: 2, unit: "Box", unitFactor: 10, costAtSale: 3 }, byId("p1"));
  assert.deepEqual(saved, { qty: 20, cost: 60, estimated: false, unknown: false });
  const old = lineCostOf({ productId: "p2", qty: 4 }, byId("p2"));
  assert.deepEqual(old, { qty: 4, cost: 34, estimated: true, unknown: false });
  const none = lineCostOf({ productId: "p3", qty: 1 }, byId("p3"));
  assert.equal(none.unknown, true);
  assert.equal(none.cost, 0);
  const zero = lineCostOf({ productId: "p1", qty: 0, costAtSale: 5 }, byId("p1"));
  assert.equal(zero.cost, 0);
});

test("soldCostFields: a return line carries the sold cost; purchase / old lines add nothing", () => {
  assert.deepEqual(soldCostFields({ productId: "p1", costAtSale: 7.25 }), { costAtSale: 7.25 });
  assert.deepEqual(soldCostFields({ productId: "p1" }), {});
  assert.deepEqual(soldCostFields({ costAtSale: "0" }), {});
  assert.deepEqual(soldCostFields(null), {});
});

test("belowCostLines: price per base unit after bill discount against saved or current cost", () => {
  // p1 costs 12.3457 a piece; a Box of 10 at 130 is 13 a piece - fine; a 10% bill discount brings it to 11.70 - below
  const box = { productId: "p1", name: "Oil Filter", code: "F-1", qty: 1, unit: "Box", unitFactor: 10, unitPrice: 130, lineTotal: 130, vatAmt: 0 };
  assert.deepEqual(belowCostLines([box], byId), []);
  assert.deepEqual(belowCostLines([box], byId, { billNet: 117 }), [{ productId: "p1", name: "Oil Filter", code: "F-1", price: 11.7, cost: 12.35 }]);
  // VAT is not part of the price: 8.5 + 5% VAT on a cost of 8.5 is not below cost
  assert.deepEqual(belowCostLines([{ productId: "p2", qty: 1, unitPrice: 8.5, lineTotal: 8.93, vatAmt: 0.43 }], byId), []);
  // the saved cost on the line wins over the product's cost now
  assert.equal(belowCostLines([{ productId: "p2", qty: 1, unitPrice: 9, lineTotal: 9, vatAmt: 0, costAtSale: 10 }], byId).length, 1);
  // unknown cost, service, zero qty, missing product: never flagged
  assert.deepEqual(belowCostLines([
    { productId: "p3", qty: 1, lineTotal: 1, vatAmt: 0 },
    { name: "Labour", isService: true, qty: 1, lineTotal: 0, vatAmt: 0 },
    { productId: "p2", qty: 0, lineTotal: 0, vatAmt: 0 },
    { productId: "gone", qty: 1, lineTotal: 0, vatAmt: 0 },
  ], byId), []);
  // bill discount is shared by line net: 50 / 50 lines, bill net 80 -> 40 each; p2 8.00 a piece (cost 8.50), p1 20.00 (cost 12.35)
  const two = [{ productId: "p2", qty: 5, unitPrice: 10, lineTotal: 50, vatAmt: 0 }, { productId: "p1", qty: 2, unitPrice: 25, lineTotal: 50, vatAmt: 0 }];
  assert.deepEqual(belowCostLines(two, byId, { billNet: 80 }).map((x) => [x.productId, x.price, x.cost]), [["p2", 8, 8.5]]);
  assert.deepEqual(belowCostLines([], byId), []);
  assert.deepEqual(belowCostLines(null, byId), []);
});

test("belowCostLines: on an edit a product kept at the accepted rate is not asked again", () => {
  const line = { productId: "p2", qty: 1, unit: "Pcs", unitPrice: 7, lineTotal: 7, vatAmt: 0 };
  assert.equal(belowCostLines([line], byId, { priorItems: [{ productId: "p2", unit: "Pcs", unitPrice: 7 }] }).length, 0);
  assert.equal(belowCostLines([line], byId, { priorItems: [{ productId: "p2", unit: "Pcs", unitPrice: 8 }] }).length, 1);
  assert.equal(belowCostLines([line], byId, { priorItems: [{ productId: "p2", unit: "Box", unitPrice: 7 }] }).length, 1);
});

test("belowCostAction: switch off or nothing below cost is ok; allowed users confirm; others are stopped", () => {
  const lines = [{ productId: "p2" }];
  assert.equal(belowCostAction({ enabled: false, lines, canAllow: false }), "ok");
  assert.equal(belowCostAction({ enabled: true, lines: [], canAllow: false }), "ok");
  assert.equal(belowCostAction({ enabled: true, lines, canAllow: true }), "confirm");
  assert.equal(belowCostAction({ enabled: true, lines, canAllow: false }), "block");
  assert.equal(belowCostAction(), "ok");
});

test("shopOptionsOf: defaults keep today's behaviour; saved values are read and typed", () => {
  assert.deepEqual(shopOptionsOf(null), { ...SHOP_OPTION_DEFAULTS });
  assert.equal(shopOptionsOf({}).warnBelowCost, false);
  assert.equal(shopOptionsOf({ shopOptions: { warnBelowCost: true } }).warnBelowCost, true);
  assert.equal(shopOptionsOf({ shopOptions: { warnBelowCost: "true" } }).warnBelowCost, true);
  assert.equal(shopOptionsOf({ shopOptions: { warnBelowCost: "TRUE", stray: 1 } }).warnBelowCost, false);
  assert.equal("stray" in shopOptionsOf({ shopOptions: { stray: 1 } }), false);
});

test("F10: a free line is not 'sold below cost' and still carries its cost for the margin", () => {
  const products = [{ id: "p1", name: "Filter", code: "F-1", averageCost: 4 }];
  const byId = (id) => products.find((p) => p.id === id);
  const free = { productId: "p1", name: "Filter", qty: 2, unitPrice: 0, lineTotal: 0, vatAmt: 0, free: true };
  const paid = { productId: "p1", name: "Filter", qty: 1, unitPrice: 3, lineTotal: 3, vatAmt: 0 };
  assert.deepEqual(belowCostLines([free], byId), []);
  assert.deepEqual(belowCostLines([free, paid], byId).map((x) => x.price), [3]);
  const stamped = stampSaleCosts([free], byId);
  assert.equal(stamped[0].costAtSale, 4);
  assert.deepEqual(lineCostOf(stamped[0], byId("p1")).cost, 8);
});
