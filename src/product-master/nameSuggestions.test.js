import test from "node:test";
import assert from "node:assert/strict";
import { nameSuggestions, sameNameProduct } from "./nameSuggestions.js";

const products = [
  { id: "a", name: "Oil Filter" }, { id: "b", name: "Engine Oil" }, { id: "c", name: "OIL" },
  { id: "d", name: "Oil Seal", isDeleted: true }, { id: "e", name: "Brake Pad" },
];

test("hints: products containing the typed text, exact name first, then prefix; the open product and deleted ones are left out", () => {
  assert.deepEqual(nameSuggestions(products, "oil").map((p) => p.id), ["c", "a", "b"]);
  assert.deepEqual(nameSuggestions(products, "oil", "c").map((p) => p.id), ["a", "b"]);
  assert.deepEqual(nameSuggestions(products, " Oil F ").map((p) => p.id), ["a"]);
  assert.deepEqual([nameSuggestions(products, ""), nameSuggestions(null, "oil")], [[], []]);
  assert.equal(nameSuggestions(products, "o", "", 2).length, 2);
});

test("a new name that is the start of an old one is not the old product: only an exact name counts as the same", () => {
  assert.equal(sameNameProduct(products, "Oil Fil"), null);
  assert.equal(sameNameProduct(products, "oil filter")?.id, "a");
  assert.equal(sameNameProduct(products, "Oil Filter", "a"), null);
  assert.equal(sameNameProduct(products, "Oil Seal"), null);
});
