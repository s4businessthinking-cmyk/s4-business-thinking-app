import test from "node:test";
import assert from "node:assert/strict";
import { normalizeSpecialPrices, specialPriceOf, withSpecialPrice } from "./customerPrices.js";
import { customerRates } from "./priceList.js";

const oil = { id: "p1", name: "Oil", unit: "Pcs", vatExclusive: "10", salesVat: "5" };

test("own price: per product and unit, cleaned, set and removed", () => {
  assert.deepEqual(normalizeSpecialPrices([{ productId: "p1", unit: "Pcs", price: "8.5" }, { productId: "p1", unit: "pcs", price: 9 }, { productId: "", price: 1 }, { productId: "p2", unit: "Box", price: 0 }]),
    [{ productId: "p1", unit: "Pcs", price: 8.5 }]);
  const cust = { id: "c1", specialPrices: [{ productId: "p1", unit: "Pcs", price: 8.5 }] };
  assert.equal(specialPriceOf(cust, oil, "PCS"), 8.5);
  assert.equal(specialPriceOf(cust, oil, "Box"), 0);
  assert.equal(specialPriceOf(null, oil, "Pcs"), 0);
  assert.equal(specialPriceOf({ specialPrices: [{ productId: "p1", unit: "", price: 7 }] }, oil, ""), 7);
  assert.deepEqual(withSpecialPrice(cust.specialPrices, "p1", "Box", "80"), [{ productId: "p1", unit: "Pcs", price: 8.5 }, { productId: "p1", unit: "Box", price: 80 }]);
  assert.deepEqual(withSpecialPrice(cust.specialPrices, "p1", "pcs", ""), []);
});

test("customer price list: the own price comes before the type / default rate; other customers are priced as before", () => {
  const rates = { resolve: (p) => ({ unitPrice: p.vatExclusive }), rows: () => [], normType: (v) => String(v || "").toLowerCase(), normUnit: (v) => String(v || "").toLowerCase(), own: specialPriceOf };
  const withOwn = customerRates([oil], { id: "c1", discountPerc: "0", specialPrices: [{ productId: "p1", unit: "Pcs", price: 8.5 }] }, rates)[0];
  assert.deepEqual([withOwn.list, withOwn.source, withOwn.net, withOwn.own], [8.5, "own", 8.5, 8.5]);
  const plain = customerRates([oil], { id: "c2" }, rates)[0];
  assert.deepEqual([plain.list, plain.source, plain.own], [10, "base", 0]);
});
