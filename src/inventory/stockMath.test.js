import test from "node:test";
import assert from "node:assert/strict";
import { computeStockMap } from "./stockMath.js";

const products = [{ id: "p1", openingStock: 10 }, { id: "p2", openingStock: 4 }];
const sold = (id, qty, extra = {}) => ({ id, shopId: "s1", status: "confirmed", items: [{ productId: "p1", qty }], ...extra });

test("without server balances the count comes from the documents", () => {
  const map = computeStockMap(products, [], [sold("si1", 3)], "s1", [], {});
  assert.equal(map.get("p1"), 7);
  assert.equal(map.get("p2"), 4);
});

test("server balance replaces the local count; unsent documents are added on top", () => {
  // The device holds only its own bill (si1, already counted by the server) and one unsent bill (si2).
  const serverStock = new Map([["s1", new Map([["p1", 25]])]]);
  const map = computeStockMap(products, [], [sold("si1", 3), sold("si2", 2)], "s1", [], {
    serverStock,
    pending: { salesInvoices: [sold("si2", 2)] },
  });
  assert.equal(map.get("p1"), 23);
  assert.equal(map.get("p2"), 4, "a product with no server balance falls back to the local count");
});

test("server balances of another shop are not used", () => {
  const serverStock = new Map([["s2", new Map([["p1", 99]])]]);
  const map = computeStockMap(products, [], [sold("si1", 3)], "s1", [], { serverStock, pending: {} });
  assert.equal(map.get("p1"), 7);
});

test("an unsent bill linked to a synced delivery note only moves the difference", () => {
  const dn = { id: "dn1", shopId: "s1", status: "confirmed", items: [{ productId: "p1", qty: 5 }] };
  const bill = sold("si3", 6, { deliveryNoteId: "dn1" });
  const serverStock = new Map([["s1", new Map([["p1", 5]])]]);
  const map = computeStockMap(products, [], [bill], "s1", [dn], { serverStock, pending: { salesInvoices: [bill] } });
  assert.equal(map.get("p1"), 4);
});
