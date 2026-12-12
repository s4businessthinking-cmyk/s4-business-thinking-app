import test from "node:test";
import assert from "node:assert/strict";
import { autoSourceQty, buildConvertItems, conversionPer, lastRecipe, previewConvertNo } from "./stockConvert.js";
const box = { productId: "box", name: "Bulb Box", unit: "Box" };
const pcs = { productId: "pcs", name: "Bulb", unit: "Pcs" };

test("loosening takes the box out and puts pieces in", () => {
  const stockMap = new Map([["box", 5], ["pcs", 2]]);
  const r = buildConvertItems("loosen", box, "2", [{ ...pcs, per: "10" }], stockMap);
  assert.deepEqual(r.items.map((it) => [it.productId, it.direction, it.qty]), [["box", "out", 2], ["pcs", "in", 20]]);
  assert.equal(r.items[0].stockBefore, 5);
  assert.equal(r.items[1].perUnit, 10);
});

test("bundling takes parts out and puts the kit in", () => {
  const r = buildConvertItems("bundle", { productId: "kit", name: "Kit" }, 3, [{ productId: "f", name: "Filter", per: 1 }, { productId: "o", name: "Oil", per: 4 }], null);
  assert.deepEqual(r.items.map((it) => [it.productId, it.direction, it.qty]), [["kit", "in", 3], ["f", "out", 3], ["o", "out", 12]]);
});

test("bad input is refused", () => {
  assert.equal(buildConvertItems("loosen", null, 1, [pcs], null).error, "noSingle");
  assert.equal(buildConvertItems("loosen", box, 0, [{ ...pcs, per: 1 }], null).error, "noQty");
  assert.equal(buildConvertItems("loosen", box, 1, [], null).error, "noLines");
  assert.equal(buildConvertItems("loosen", box, 1, [{ ...box, per: 1 }], null).error, "same");
});

test("the last conversion of a product is remembered per unit", () => {
  const rows = [
    { kind: "loosen", status: "confirmed", singleProductId: "box", singleQty: 2, createdAt: "2026-10-01", items: [{ role: "single", productId: "box", qty: 2 }, { role: "part", productId: "pcs", qty: 20, perUnit: 10 }] },
    { kind: "loosen", status: "cancelled", singleProductId: "box", singleQty: 1, createdAt: "2026-10-05", items: [{ role: "part", productId: "pcs", qty: 99 }] },
  ];
  assert.deepEqual(lastRecipe(rows, "loosen", "box"), [{ productId: "pcs", per: 10 }]);
  assert.deepEqual(lastRecipe(rows, "bundle", "box"), []);
});

test("a line without a quantity is named in the error", () => {
  const r = buildConvertItems("loosen", box, 1, [{ ...pcs, per: "24" }, { productId: "cap", name: "Cap", per: "" }], null);
  assert.equal(r.error, "lineQty");
  assert.equal(r.line.name, "Cap");
  assert.equal(buildConvertItems("loosen", box, 1, [{ ...pcs, per: "-2" }], null).error, "lineQty");
});

test("loosening spreads the box cost over the pieces it gives", () => {
  const cost = { box: 120, pcs: 7 };
  const r = buildConvertItems("loosen", box, "2", [{ ...pcs, per: "24" }], null, (id) => cost[id]);
  assert.deepEqual(r.items.map((it) => [it.productId, it.qty, it.unitCost]), [["box", 2, 120], ["pcs", 48, 5]]);
  const out = r.items.filter((it) => it.direction === "out").reduce((t, it) => t + it.qty * it.unitCost, 0);
  const into = r.items.filter((it) => it.direction === "in").reduce((t, it) => t + it.qty * it.unitCost, 0);
  assert.equal(out, into);
});

test("no cost split without a box cost or a cost lookup", () => {
  const line = [{ ...pcs, per: "24" }];
  assert.ok(buildConvertItems("loosen", box, 1, line, null).items.every((it) => !("unitCost" in it)));
  assert.ok(buildConvertItems("loosen", box, 1, line, null, () => 0).items.every((it) => !("unitCost" in it)));
  assert.ok(buildConvertItems("bundle", box, 1, line, null).items.every((it) => !("unitCost" in it)));
});

test("bundling costs the kit what its parts cost; no cost when a part has none", () => {
  const kit = { productId: "kit", name: "Kit" };
  const parts = [{ productId: "f", name: "Filter", per: 1 }, { productId: "o", name: "Oil", per: 4 }];
  const cost = { f: 30, o: 2.5, kit: 999 };
  const r = buildConvertItems("bundle", kit, 3, parts, null, (id) => cost[id]);
  assert.deepEqual(r.items.map((it) => [it.productId, it.direction, it.qty, it.unitCost]), [["kit", "in", 3, 40], ["f", "out", 3, 30], ["o", "out", 12, 2.5]]);
  const out = r.items.filter((it) => it.direction === "out").reduce((t, it) => t + it.qty * it.unitCost, 0);
  const into = r.items.filter((it) => it.direction === "in").reduce((t, it) => t + it.qty * it.unitCost, 0);
  assert.equal(out, into);
  assert.ok(buildConvertItems("bundle", kit, 3, parts, null, (id) => (id === "o" ? 0 : cost[id])).items.every((it) => !("unitCost" in it)));
});

test("per is read from a Selling Rates conversion on either product", () => {
  const boxBase = { id: "box", unit: "Box", unitPrices: [{ unit: "Pcs", factor: 1 / 24 }] };
  const pcsBase = { id: "pcs", unit: "Pcs" };
  assert.equal(conversionPer(boxBase, pcsBase), 24);
  const plainBox = { id: "box", unit: "Box" };
  const pcsWithBox = { id: "pcs", unit: "Pcs", unitPrices: [{ unit: "Box", factor: 24 }] };
  assert.equal(conversionPer(plainBox, pcsWithBox), 24);
  assert.equal(conversionPer(plainBox, pcsBase), null);
  assert.equal(conversionPer({ id: "a", unit: "Pcs" }, pcsWithBox), null);
});

test("a line total sets the quantity directly and per follows from it", () => {
  const r = buildConvertItems("loosen", box, "2.5", [{ ...pcs, per: "10", total: "25" }], null);
  assert.deepEqual(r.items.map((it) => [it.productId, it.qty]), [["box", 2.5], ["pcs", 25]]);
  assert.equal(r.items[1].perUnit, 10);
  const uneven = buildConvertItems("loosen", box, "3", [{ ...pcs, per: "10", total: "25" }], null);
  assert.equal(uneven.items[1].qty, 25);
  assert.equal(uneven.items[1].perUnit, 8.3333);
  assert.equal(buildConvertItems("loosen", box, 1, [{ ...pcs, per: "10", total: "0" }], null).error, "lineQty");
});

test("lines without a total behave as before", () => {
  const r = buildConvertItems("loosen", box, 2, [{ ...pcs, per: "10", total: "" }], null);
  assert.equal(r.items[1].qty, 20);
});

test("the opened quantity is worked out from what is wanted", () => {
  assert.deepEqual(autoSourceQty([{ per: 10, get: 25 }]), { singleQty: 2.5 });
  assert.deepEqual(autoSourceQty([{ per: 10, get: 30 }, { per: 5, get: 15 }]), { singleQty: 3 });
  assert.deepEqual(autoSourceQty([{ per: 10, get: 30 }, { per: 5, get: 20 }]), { singleQty: 4 });
  assert.deepEqual(autoSourceQty([{ per: 10, get: "" }]), { singleQty: 0 });
  assert.deepEqual(autoSourceQty([]), { singleQty: 0 });
  const bad = autoSourceQty([{ per: "", get: 5, name: "Cap" }]);
  assert.equal(bad.error, "lineQty");
  assert.equal(bad.line.name, "Cap");
});

test("the next number follows the highest used and the shop counter", () => {
  assert.equal(previewConvertNo("loosen", []), "PL-0001");
  assert.equal(previewConvertNo("loosen", ["PL-0003", "PL-0007", "PB-0099", ""]), "PL-0008");
  assert.equal(previewConvertNo("bundle", ["PB-0002-AB"], 5), "PB-0006");
  assert.equal(previewConvertNo("nope", []), "");
});
