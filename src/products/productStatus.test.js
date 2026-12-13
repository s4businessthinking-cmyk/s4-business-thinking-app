import test from "node:test";
import assert from "node:assert/strict";
import { deactivatePatch, deactivatedItems, isInactiveProduct, reactivatePatch } from "./productStatus.js";

const NOW = "2026-12-13T10:00:00.000Z";

test("a product is inactive only by its status, in any case", () => {
  assert.deepEqual([isInactiveProduct({ status: "inactive" }), isInactiveProduct({ status: "INACTIVE" }), isInactiveProduct({ status: "active" }), isInactiveProduct({}), isInactiveProduct(null)], [true, true, false, false, false]);
});

test("switching off keeps who, when and why; switching on again keeps that history", () => {
  const off = deactivatePatch({ by: "u1", byName: "ZZ Owner", reason: "  Discontinued ", now: NOW });
  assert.deepEqual(off, { status: "inactive", deactivatedAt: NOW, deactivatedBy: "u1", deactivatedByName: "ZZ Owner", deactivateReason: "Discontinued", updatedAt: NOW, updatedBy: "u1" });
  const product = { id: "p1", name: "Oil Filter", ...off };
  const on = { ...product, ...reactivatePatch({ by: "u1", byName: "ZZ Owner", now: "2026-12-14T08:00:00.000Z" }) };
  assert.deepEqual([isInactiveProduct(product), isInactiveProduct(on), on.deactivateReason, on.reactivatedAt], [true, false, "Discontinued", "2026-12-14T08:00:00.000Z"]);
});

test("the list: inactive products only, latest first, with the stock still on hand", () => {
  const products = [
    { id: "p1", code: "OF", name: "Oil Filter", unit: "Pcs", status: "inactive", deactivatedAt: "2026-12-10T09:00:00.000Z", deactivatedByName: "ZZ Owner", deactivateReason: "Discontinued" },
    { id: "p2", barcode: "777", name: "Air Filter", status: "INACTIVE", deactivatedAt: "2026-12-12T09:00:00.000Z" },
    { id: "p3", name: "Active", status: "active" },
    { id: "p4", name: "Deleted", status: "inactive", isDeleted: true },
    // switched off before the date was kept
    { id: "p5", name: "Old", status: "inactive" },
  ];
  const list = deactivatedItems(products, new Map([["p1", 6], ["p2", 0], ["p5", -1]]));
  assert.deepEqual(list.rows.map((r) => [r.name, r.code, r.qty, r.date, r.by, r.reason]), [
    ["Air Filter", "777", 0, "2026-12-12", "", ""],
    ["Oil Filter", "OF", 6, "2026-12-10", "ZZ Owner", "Discontinued"],
    ["Old", "", -1, "", "", ""],
  ]);
  assert.deepEqual(list.totals, { count: 3, withStock: 2, qty: 5 });
  assert.deepEqual(deactivatedItems(null), { rows: [], totals: { count: 0, withStock: 0, qty: 0 } });
});
