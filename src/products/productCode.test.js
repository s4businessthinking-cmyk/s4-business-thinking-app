import test from "node:test";
import assert from "node:assert/strict";
import { duplicateCodeProduct } from "./productCode.js";

const products = [{ id: "a", name: "Oil Filter", code: "OF-12" }, { id: "b", name: "Gone", code: "X1", isDeleted: true }, { id: "c", name: "No code" }];

test("duplicate code: case and separators ignored; the product itself, deleted ones and an empty code never clash", () => {
  assert.equal(duplicateCodeProduct(products, "of 12")?.id, "a");
  assert.equal(duplicateCodeProduct(products, "OF-12", "a"), null);
  assert.equal(duplicateCodeProduct(products, "X1"), null);
  assert.equal(duplicateCodeProduct(products, ""), null);
  assert.equal(duplicateCodeProduct(products, "OF-13"), null);
  assert.equal(duplicateCodeProduct(null, "OF-12"), null);
});
