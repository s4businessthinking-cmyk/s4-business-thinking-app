import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { listMoreBarcodes, productScanCodes, filterProducts, findExactProductMatch } from "./productSearch.js";

describe("more barcode search", () => {
  it("splits string moreBarcodes the same as arrays", () => {
    assert.deepEqual(listMoreBarcodes("M1;M2|M3"), ["M1", "M2", "M3"]);
    assert.deepEqual(listMoreBarcodes(["M1", "M2"]), ["M1", "M2"]);
  });

  it("includes more barcodes and unit barcodes in scan codes", () => {
    const p = {
      code: "X", barcode: "B1", ean: "E1",
      moreBarcodes: "M1;M2",
      unitPrices: [{ barcode: "U1" }],
    };
    assert.deepEqual(productScanCodes(p), ["X", "B1", "E1", "M1", "M2", "U1"]);
  });

  it("finds every brand row that shares a more barcode", () => {
    const rows = [
      { id: "a", name: "Pad A", code: "X", brand: "Bosch", moreBarcodes: ["ME013343"] },
      { id: "b", name: "Pad B", code: "Y", brand: "TRW", moreBarcodes: "ME013343;Z9" },
      { id: "c", name: "Other", code: "Z", moreBarcodes: ["NOPE"] },
    ];
    assert.deepEqual(filterProducts(rows, "ME013343", { limit: 10 }).map((p) => p.id), ["a", "b"]);
    assert.equal(findExactProductMatch(rows, { code: "ME013343" }), null);
    assert.equal(findExactProductMatch(rows, { code: "Z9" })?.id, "b");
  });

  it("does not offer a deactivated product by search or exact code unless asked for", () => {
    const rows = [
      { id: "a", name: "Oil Filter", code: "OF-1", status: "active" },
      { id: "b", name: "Oil Filter Old", code: "OF-0", status: "inactive" },
      { id: "c", name: "Oil Seal", code: "OS-1" },
    ];
    assert.deepEqual(filterProducts(rows, "oil", { limit: 10 }).map((p) => p.id).sort(), ["a", "c"]);
    assert.deepEqual(filterProducts(rows, "oil", { limit: 10, includeInactive: true }).map((p) => p.id).sort(), ["a", "b", "c"]);
    assert.equal(findExactProductMatch(rows, { code: "OF-0" }), null);
    assert.equal(findExactProductMatch(rows, { code: "OF-0", includeInactive: true })?.id, "b");
    assert.equal(findExactProductMatch(rows, { code: "OF-1" })?.id, "a");
  });
});
