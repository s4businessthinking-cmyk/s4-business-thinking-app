import test from "node:test";
import assert from "node:assert/strict";
import { orderLines, orderProgress, billOfReceipt, docTotals, shortageAfterBill, applyBackorderToOrder, pendingProductCount, orderDifferences, differenceLines } from "./purchaseDocs.js";

const po = { id: "po1", status: "open", items: [{ productId: "a", unit: "Pcs", qty: 10, unitCost: 5 }, { productId: "b", unit: "Box", qty: 2, unitCost: 100 }] };

test("an order with nothing received is open", () => {
  assert.equal(orderProgress(po, [], []), "open");
  assert.deepEqual(orderLines(po, [], []).map((l) => l.remaining), [10, 2]);
});

test("goods received notes and direct bills count, bills made from a received note do not count twice", () => {
  const grns = [{ id: "g1", purchaseOrderId: "po1", status: "confirmed", items: [{ productId: "a", unit: "Pcs", qty: 4 }] }];
  const pis = [
    { id: "p1", purchaseOrderId: "po1", goodsReceiptId: "g1", status: "confirmed", items: [{ productId: "a", unit: "Pcs", qty: 4 }] },
    { id: "p2", purchaseOrderId: "po1", status: "paid", items: [{ productId: "b", unit: "Box", qty: 2 }] },
    { id: "p3", purchaseOrderId: "po1", status: "cancelled", items: [{ productId: "a", unit: "Pcs", qty: 6 }] },
  ];
  assert.deepEqual(orderLines(po, pis, grns).map((l) => [l.received, l.remaining]), [[4, 6], [2, 0]]);
  assert.equal(orderProgress(po, pis, grns), "partial");
  grns.push({ id: "g2", purchaseOrderId: "po1", status: "confirmed", items: [{ productId: "a", unit: "Pcs", qty: 6 }] });
  assert.equal(orderProgress(po, pis, grns), "received");
});

test("closing and cancelling", () => {
  assert.equal(orderProgress({ ...po, status: "closed" }, [], []), "closed");
  assert.equal(orderProgress({ ...po, status: "cancelled" }, [], []), "cancelled");
});

test("a full-order bill that drops missing products returns those as shortage", () => {
  const billed = [{ productId: "a", unit: "Pcs", qty: 10 }];
  const miss = shortageAfterBill(po, billed, [], []);
  assert.deepEqual(miss.map((l) => [l.productId, l.shortage]), [["b", 2]]);
  assert.equal(pendingProductCount(po, [], []), 2);
});

test("missing products move to a new order and the original counts as invoiced", () => {
  const miss = shortageAfterBill(po, [{ productId: "a", unit: "Pcs", qty: 10 }], [], []);
  const items = applyBackorderToOrder(po, miss);
  const split = { ...po, items };
  const bill = { id: "p1", purchaseOrderId: "po1", status: "confirmed", items: [{ productId: "a", unit: "Pcs", qty: 10 }] };
  assert.equal(orderProgress(split, [bill], []), "invoiced");
  assert.deepEqual(orderLines(split, [bill], []).map((l) => l.remaining), [0, 0]);
  assert.equal(pendingProductCount(split, [bill], []), 0);
});

test("a received note knows its bill; totals add VAT", () => {
  const pis = [{ id: "x", goodsReceiptId: "g1", status: "cancelled" }, { id: "y", goodsReceiptId: "g1", status: "confirmed", invoiceNo: "PI-9" }];
  assert.equal(billOfReceipt({ id: "g1" }, pis).invoiceNo, "PI-9");
  assert.equal(billOfReceipt({ id: "g2" }, pis), null);
  assert.deepEqual(docTotals([{ qty: 2, unitCost: 50, taxPerc: 5 }]), { sub: 100, tax: 5, grand: 105 });
});
test("differences from the order: more than due, not ordered, other rate or unit, and a normal part-delivery", () => {
  const earlier = [{ id: "g0", purchaseOrderId: "po1", status: "confirmed", items: [{ productId: "a", unit: "Pcs", qty: 4 }] }]; // 6 of a still due
  const incoming = [
    { productId: "a", unit: "Pcs", qty: 9, unitCost: 5 }, // 3 more than the 6 still due
    { productId: "b", unit: "Box", qty: 1, unitCost: 112 }, // 1 of 2 (short, info) at +12%
    { productId: "z", unit: "Pcs", qty: 2, name: "Gasket", unitCost: 1 }, // not on the order
  ];
  const d = orderDifferences(po, incoming, { goodsReceipts: earlier });
  const by = (k) => d.filter((x) => x.kind === k);
  assert.deepEqual([by("over")[0].excess, by("over")[0].remaining], [3, 6]);
  assert.deepEqual([by("short")[0].name, by("short")[0].missing, by("short")[0].level], [undefined, 1, "info"]);
  assert.deepEqual([by("price")[0].pct, by("price")[0].orderedRate], [12, 100]);
  assert.equal(by("extra")[0].name, "Gasket");
  assert.equal(differenceLines(d, false).length, d.length);
});

test("differences: an exact receipt, or the document being checked itself, is clean", () => {
  assert.deepEqual(orderDifferences(po, [{ productId: "a", unit: "Pcs", qty: 10, unitCost: 5 }, { productId: "b", unit: "Box", qty: 2, unitCost: 100 }], {}), []);
  // the saved note is already counted in the order's progress: leave it out and it compares like a new one
  const saved = { id: "g9", purchaseOrderId: "po1", status: "confirmed", items: [{ productId: "a", unit: "Pcs", qty: 10 }, { productId: "b", unit: "Box", qty: 2 }] };
  assert.deepEqual(orderDifferences(po, saved.items, { goodsReceipts: [saved], excludeGrnId: "g9" }), []);
  assert.equal(orderDifferences(po, saved.items, { goodsReceipts: [saved] }).some((x) => x.kind === "over"), true, "counted twice if not excluded");
  assert.deepEqual(orderDifferences(null, [{ productId: "a", qty: 1 }]), []);
});

test("differences: the same product in another unit is its own warning", () => {
  const d = orderDifferences(po, [{ productId: "b", unit: "Pcs", qty: 24, name: "Brake Pad", unitCost: 8 }]);
  const u = d.find((x) => x.kind === "unit");
  assert.deepEqual([u.orderedUnit, u.unit, u.level], ["Box", "Pcs", "warn"]);
});

test("a bill whose goodsReceiptIds an earlier build saved in capitals still belongs to its notes", () => {
  const pi = { id: "p9", status: "confirmed", goodsReceiptId: "5bd8d2fa-50d7", goodsReceiptIds: ["5BD8D2FA-50D7", "03685121-9A58"], items: [] };
  assert.equal(billOfReceipt({ id: "03685121-9a58" }, [pi])?.id, "p9");
  assert.equal(billOfReceipt({ id: "5bd8d2fa-50d7" }, [pi])?.id, "p9");
  assert.equal(billOfReceipt({ id: "other" }, [pi]), null);
  assert.equal(billOfReceipt({ id: "03685121-9a58" }, [{ ...pi, status: "cancelled" }]), null);
});
