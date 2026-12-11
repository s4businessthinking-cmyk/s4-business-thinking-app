import test from "node:test";
import assert from "node:assert/strict";
import { POLICY_DEFAULTS, reorderPointOf } from "./replenish.js";
import { reorderPointForProduct } from "./reorderPoint.js";
import { stockBadgeParts } from "./stockBadgeParts.js";

const S = "shop1";
const TODAY = "2026-12-11";
const sale = (id, date, qty) => ({ id, shopId: S, status: "paid", invoiceNo: id, invoiceDate: date, items: [{ productId: "a", qty }] });
// 83 units sold over the 83 days since the first sale = exactly 1 per day.
const rows = { purchaseInvoices: [], salesInvoices: [sale("s1", "2026-09-20", 40), sale("s2", "2026-11-10", 43)], deliveryNotes: [], extras: {} };

test("reorderPointOf: a manual product uses the typed minimum only", () => {
  assert.equal(reorderPointOf({ id: "a", reorderMin: "12" }, 5, POLICY_DEFAULTS), 12);
  assert.equal(reorderPointOf({ id: "a" }, 5, POLICY_DEFAULTS), 0);
});

test("reorderPointOf: an automatic product uses daily sales x (lead + safety days), never below the typed minimum", () => {
  const auto = { id: "a", reorderMode: "auto" };
  assert.equal(reorderPointOf(auto, 1, POLICY_DEFAULTS), 10);
  assert.equal(reorderPointOf(auto, 1.1, POLICY_DEFAULTS), 11);
  assert.equal(reorderPointOf({ ...auto, reorderMin: "25" }, 1, POLICY_DEFAULTS), 25);
  assert.equal(reorderPointOf({ ...auto, leadTimeDays: "20", safetyDays: "5" }, 2, POLICY_DEFAULTS), 50);
  assert.equal(reorderPointOf(auto, 0, POLICY_DEFAULTS), 0, "no sales and no minimum: no level");
});

test("reorderPointForProduct: worked out from the product's own sales history", () => {
  assert.equal(reorderPointForProduct({ id: "a", reorderMode: "auto" }, rows, S, POLICY_DEFAULTS, TODAY), 10);
  assert.equal(reorderPointForProduct({ id: "a", reorderMode: "auto", reorderMin: "30" }, rows, S, POLICY_DEFAULTS, TODAY), 30);
  assert.equal(reorderPointForProduct({ id: "a", reorderMin: "4" }, rows, S, POLICY_DEFAULTS, TODAY), 4, "manual: typed value, history ignored");
  assert.equal(reorderPointForProduct({ id: "b", reorderMode: "auto" }, rows, S, POLICY_DEFAULTS, TODAY), 0, "a product that never sold has no automatic level");
});

test("the invoice badge turns amber for an automatic product with an empty Min Stock Level", () => {
  const level = reorderPointForProduct({ id: "a", reorderMode: "auto", reorderMin: "" }, rows, S, POLICY_DEFAULTS, TODAY);
  assert.equal(stockBadgeParts(8, 0, level).color, "#f59e0b");
  assert.equal(stockBadgeParts(11, 0, level).color, "#22c55e");
});
