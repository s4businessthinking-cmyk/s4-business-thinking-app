import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { lastPurchaseCostByProduct, lineNetCost } from "./lastPurchaseCost.js";

describe("lineNetCost", () => {
  it("is the bill line after discount with VAT left out (the saved landing cost)", () => {
    // PI-2113 style line: 60 x 9.21, 5% VAT
    assert.equal(lineNetCost({ qty: 60, unitCost: 9.21, lineTotal: 580.04, taxAmt: 27.62, unitFactor: 1 }), 9.207);
    // 5% discount: 100 x 10 -> 950 + 47.5 VAT
    assert.equal(lineNetCost({ qty: 100, unitCost: 10, lineTotal: 997.5, taxAmt: 47.5 }), 9.5);
  });

  it("divides by the unit factor and falls back to the typed unit cost", () => {
    assert.equal(lineNetCost({ qty: 2, unitCost: 120, lineTotal: 252, taxAmt: 12, unitFactor: 12 }), 10);
    assert.equal(lineNetCost({ unitCost: 8 }), 8);
    assert.equal(lineNetCost({}), 0);
  });
});

const bill = (no, date, unitCost, extra = {}) => ({
  id: no, invoiceNo: no, invoiceDate: date, status: "confirmed", shopId: "s1",
  items: [{ productId: "p1", unitCost }], ...extra,
});

describe("lastPurchaseCostByProduct", () => {
  it("takes the newest bill date, not the last one in the list", () => {
    const r = lastPurchaseCostByProduct([bill("PI-2", "2026-09-30", 9.21), bill("PI-1", "2026-08-01", 8)], null, "s1");
    // no lineTotal on these test bills, so the typed unit cost is the landing cost
    assert.deepEqual(r.p1, { cost: 9.21, date: "2026-09-30", invoiceNo: "PI-2" });
  });

  it("leaves out draft, cancelled, opening and other-shop bills", () => {
    const r = lastPurchaseCostByProduct([
      bill("PI-1", "2026-08-01", 8),
      bill("PI-D", "2026-10-01", 99, { status: "draft" }),
      bill("PI-C", "2026-10-02", 99, { status: "cancelled" }),
      bill("PI-O", "2026-10-03", 99, { source: "openingBalance" }),
      bill("PI-X", "2026-10-04", 99, { shopId: "other" }),
    ], null, "s1");
    assert.equal(r.p1.invoiceNo, "PI-1");
  });

  it("limits to the asked products and returns nothing for an unbought one", () => {
    const r = lastPurchaseCostByProduct([bill("PI-1", "2026-08-01", 8)], new Set(["p2"]), "s1");
    assert.equal(r.p1, undefined);
    assert.equal(r.p2, undefined);
  });

  it("accepts the asked products as a plain list as well as a Set", () => {
    const bills = [bill("PI-1", "2026-08-01", 8)];
    assert.equal(lastPurchaseCostByProduct(bills, ["p1"], "s1").p1.cost, 8);
    assert.equal(lastPurchaseCostByProduct(bills, new Set(["p1"]), "s1").p1.cost, 8);
    assert.equal(lastPurchaseCostByProduct(bills, ["p2"], "s1").p1, undefined);
  });
});
