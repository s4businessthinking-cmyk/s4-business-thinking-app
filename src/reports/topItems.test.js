import test from "node:test";
import assert from "node:assert/strict";
import { topItems } from "./topItems.js";

const products = [
  { key: "a", code: "A", name: "Filter", qty: 10, net: 100, cost: 60 },
  { key: "b", code: "B", name: "Pad", qty: 2, net: 300, cost: 200 },
  { key: "c", code: "C", name: "Bulb", qty: 40, net: 80, cost: 40 },
  { key: "d", code: "D", name: "Belt", qty: 10, net: 20, cost: 10 },
  { key: "z", code: "Z", name: "Nothing", qty: 0, net: 0 },
];

test("top by value: rank, share and running share, the rest in one others row", () => {
  const t = topItems(products, { by: "value", n: 2 });
  assert.deepEqual(t.rows.map((r) => [r.rank, r.code, r.share, r.cumShare]), [[1, "B", 60, 60], [2, "A", 20, 80]]);
  assert.deepEqual(t.others, { count: 2, qty: 50, net: 100, cost: 50 });
  assert.deepEqual(t.totals, { count: 4, qty: 62, net: 500, cost: 310 });
  assert.equal(t.rows.reduce((s, r) => s + r.net, 0) + t.others.net, t.totals.net);
});

test("top by quantity; ties go to the bigger value, then the name", () => {
  const t = topItems(products, { by: "qty", n: 3 });
  assert.deepEqual(t.rows.map((r) => r.code), ["C", "A", "D"]);
  assert.equal(t.rows[0].share, 64.52);
  assert.deepEqual(t.others, { count: 1, qty: 2, net: 300, cost: 200 });
  assert.equal(topItems(products, { n: 10 }).others, null);
  assert.deepEqual(topItems([], {}), { rows: [], others: null, totals: { count: 0, qty: 0, net: 0, cost: 0 } });
});
