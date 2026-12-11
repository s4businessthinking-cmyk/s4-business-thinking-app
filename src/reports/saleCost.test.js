import test from "node:test";
import assert from "node:assert/strict";
import { productUnitCost, stampSaleCosts, lineCostOf, soldCostFields } from "./saleCost.js";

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
