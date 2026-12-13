import test from "node:test";
import assert from "node:assert/strict";
import { comboLineIn, comboParts, expandCombo, isComboProduct } from "./comboProduct.js";
import { billLineNotes } from "../settings/optionRules.js";

const products = [
  { id: "f", name: "Oil Filter", code: "OF", unit: "Pcs", vatExclusive: "10", salesVat: "5" },
  { id: "o", name: "Engine Oil", code: "EO", unit: "Ltr", vatExclusive: "20", salesVat: "5" },
  { id: "w", name: "Washer", code: "WS", unit: "Pcs" },
  { id: "old", name: "Old Part", status: "inactive", vatExclusive: "5" },
];
const combo = { id: "c", name: "Service Kit", isCombo: true, vatExclusive: "80", manufacturingBom: [{ productId: "f", qtyPer: 1 }, { productId: "o", qtyPer: 4 }] };
const productOf = (id) => [...products, combo].find((p) => p.id === id) || null;
const total = (lines) => Math.round(lines.reduce((t, l) => t + Number(l.qty) * Number(l.unitPrice), 0) * 100) / 100;

test("a combo is a product ticked as combo that has components; a plain parts list is not", () => {
  assert.equal(isComboProduct(combo), true);
  assert.equal(isComboProduct({ ...combo, isCombo: false }), false);
  assert.equal(isComboProduct({ id: "x", isCombo: true, manufacturingBom: [] }), false);
  assert.deepEqual(comboParts(combo).map((p) => [p.productId, p.qtyPer]), [["f", 1], ["o", 4]]);
});

test("a combo line becomes its components; the combo price is shared by their own value and adds up exactly", () => {
  const { lines } = expandCombo(combo, { qty: "2", unitPrice: "80", vatPerc: "5", discountPerc: "0" }, productOf);
  // own value per combo: filter 10, oil 4 x 20 = 80 -> 1/9 and 8/9 of 160.00
  assert.deepEqual(lines.map((l) => [l.productId, l.name, l.unit, l.qty, l.unitPrice, l.vatPerc, l.comboOf, l.comboName]), [
    ["f", "Oil Filter", "Pcs", "2", "8.89", "5", "c", "Service Kit"],
    ["o", "Engine Oil", "Ltr", "8", "17.7775", "5", "c", "Service Kit"],
  ]);
  assert.equal(total(lines), 160);
  // an awkward price still adds up to the cent
  const odd = expandCombo(combo, { qty: "3", unitPrice: "33.33" }, productOf).lines;
  assert.equal(total(odd), 99.99);
});

test("components without a price share by quantity; a combo that cannot be sold says why", () => {
  const plain = { id: "c2", name: "Washer Pack", isCombo: true, manufacturingBom: [{ productId: "w", qtyPer: 10 }] };
  assert.deepEqual(expandCombo(plain, { qty: 1, unitPrice: 5 }, productOf).lines.map((l) => [l.qty, l.unitPrice, l.vatPerc]), [["10", "0.5", "0"]]);
  const bad = (bom) => expandCombo({ id: "c3", name: "Kit", isCombo: true, manufacturingBom: bom }, { qty: 1, unitPrice: 5 }, productOf);
  assert.deepEqual(bad([{ productId: "gone", qtyPer: 1, name: "Gone" }]), { error: "missing", name: "Gone" });
  assert.deepEqual(bad([{ productId: "old", qtyPer: 1 }]), { error: "inactive", name: "Old Part" });
  assert.deepEqual(bad([{ productId: "c", qtyPer: 1 }]), { error: "nested", name: "Service Kit" });
  assert.equal(expandCombo(combo, { qty: "0", unitPrice: "80" }, productOf).error, "qty");
});

test("the combo name prints under each component line", () => {
  assert.deepEqual(billLineNotes({ name: "Oil Filter", comboName: "Service Kit" }, {}, {}), ["Combo: Service Kit"]);
  assert.deepEqual(billLineNotes({ name: "Oil Filter" }, {}, {}), []);
});

test("buying side: a purchase line of a combo product is found; component and free-text lines pass", () => {
  assert.equal(comboLineIn([{ productId: "f", name: "Oil Filter" }, { productId: "c", name: "Service Kit" }], productOf)?.name, "Service Kit");
  assert.equal(comboLineIn([{ productId: "f" }, { productId: null, name: "Typed" }, { productId: "gone" }], productOf), null);
  assert.equal(comboLineIn([], productOf), null);
});
