import test from "node:test";
import assert from "node:assert/strict";
import { freeLinePriced, freePrintName, isFreeLine, withFree } from "./freeLine.js";

test("a free sales line has no price, discount or VAT; its quantity stays", () => {
  const line = { productId: "p1", qty: "3", unitPrice: "10", discountPerc: "5", discountFlat: "2", vatPerc: "5", free: true };
  assert.deepEqual(freeLinePriced(line), { ...line, unitPrice: "0", discountPerc: "0", discountFlat: "", vatPerc: "0" });
  // an ordinary line comes back as it is
  const paid = { ...line, free: false };
  assert.equal(freeLinePriced(paid), paid);
  assert.equal(isFreeLine(line), true);
  assert.equal(isFreeLine({ free: "true" }), false);
});

test("a free purchase line has no cost, discount or VAT", () => {
  const line = { productId: "p1", qty: "10", unitCost: "4", discountPerc: "10", taxPerc: "5", free: true };
  assert.deepEqual(freeLinePriced(line, "purchase"), { ...line, unitCost: "0", discountPerc: "0", discountFlat: "", taxPerc: "0" });
});

test("ticking Free clears the price; clearing it drops the mark and leaves the price to be filled again", () => {
  const entry = { productId: "p1", qty: "2", unitPrice: "10", vatPerc: "5", discountPerc: "0" };
  const on = withFree(entry, true);
  assert.deepEqual([on.free, on.unitPrice, on.vatPerc], [true, "0", "0"]);
  const off = withFree(on, false);
  assert.equal("free" in off, false);
  assert.equal(off.unitPrice, "");
  assert.equal(withFree({ unitCost: "4", free: true }, false, "purchase").unitCost, "");
});

test("a free line prints with (FREE) after its name; others print as they are", () => {
  assert.equal(freePrintName({ name: "Oil Filter", free: true }).name, "Oil Filter (FREE)");
  const paid = { name: "Oil Filter" };
  assert.equal(freePrintName(paid), paid);
});
