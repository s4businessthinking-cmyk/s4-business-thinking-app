import test from "node:test";
import assert from "node:assert/strict";
import { createOrders, planOrders, vendorKeyOf } from "./poFromReorder.js";

const products = [
  { id: "a", name: "Air Filter", purchaseVat: "5" },
  { id: "b", name: "Brake Pad", purchaseVat: "0" },
  { id: "c", name: "Coolant" },
];
const vendors = [{ id: "v1", vendorName: "Gulf Auto", mobile: "0501" }, { id: "v2", vendorName: "Noor Parts" }];
const row = (id, over = {}) => ({ id, name: `P-${id}`, code: `C-${id}`, brand: "", unit: "Pcs", leadDays: 7, ...over });

test("one order per supplier; a typed name that matches a master joins the same order", () => {
  const picks = [
    { row: row("a"), qty: "10", vendorId: "v1", vendorName: "Gulf Auto", unitCost: "5" },
    { row: row("b"), qty: 4, vendorId: "", vendorName: " gulf auto ", unitCost: 20 },
    { row: row("c", { leadDays: 14 }), qty: 3, vendorId: "v2", vendorName: "Noor Parts", unitCost: 7 },
  ];
  const { groups, problems } = planOrders(picks, { products, vendors, today: "2026-12-10" });
  assert.deepEqual(problems, []);
  assert.equal(groups.length, 2);
  const gulf = groups.find((g) => g.vendorId === "v1");
  assert.deepEqual(gulf.items.map((i) => i.productId), ["a", "b"]);
  assert.equal(gulf.vendorMobile, "0501");
  // a: 10 x 5 + 5% VAT = 52.5; b: 4 x 20, no VAT = 80
  assert.deepEqual([gulf.items[0].lineTotal, gulf.items[1].lineTotal], [52.5, 80]);
  assert.deepEqual([gulf.totals.sub, gulf.totals.tax, gulf.totals.grand], [130, 2.5, 132.5]);
  assert.equal(gulf.expectedDate, "2026-12-17", "today + the lead days");
  assert.equal(groups.find((g) => g.vendorId === "v2").expectedDate, "2026-12-24");
  assert.equal(gulf.items[0].unitFactor, 1);
});

test("a supplier that is not in the masters is kept by its typed name", () => {
  const { groups } = planOrders([{ row: row("a"), qty: 2, vendorName: "New Trader", unitCost: 3 }, { row: row("b"), qty: 1, vendorName: "new trader ", unitCost: 3 }], { products, vendors, today: "2026-12-10" });
  assert.equal(groups.length, 1);
  assert.deepEqual([groups[0].vendorId, groups[0].vendorName, groups[0].items.length], ["", "New Trader", 2]);
  assert.notEqual(vendorKeyOf("v1", "x"), vendorKeyOf("", "x"));
});

test("rows without quantity, supplier or with a negative rate are reported and left out", () => {
  const picks = [
    { row: row("a"), qty: "0", vendorName: "Gulf Auto", unitCost: 5 },
    { row: row("b"), qty: 3, vendorName: "", unitCost: 5 },
    { row: row("c"), qty: 3, vendorName: "Gulf Auto", unitCost: -1 },
    { row: row("a", { name: "Ok" }), qty: 3, vendorName: "Gulf Auto", unitCost: 0 },
  ];
  const { groups, problems } = planOrders(picks, { products, vendors, today: "2026-12-10" });
  assert.deepEqual(problems.map((p) => p.reason), ["qty", "supplier", "cost"]);
  assert.equal(groups.length, 1);
  assert.equal(groups[0].items.length, 1, "a zero rate is allowed (the buyer fills it on the order)");
});

const baseDeps = (over = {}) => {
  const saved = [];
  return {
    saved,
    deps: {
      shopId: "s1", user: { uid: "u1" }, profile: { personName: "Rafi" }, today: "2026-12-10", existingNos: ["PO-0001"], note: "Reorder list",
      makeNo: async (_f, _p, nos) => `PO-${String(nos.length + 1).padStart(4, "0")}`,
      create: async (col, doc) => { saved.push([col, doc]); return { data: doc, documentId: `id${saved.length}` }; },
      audit: () => {},
      ...over,
    },
  };
};

test("create: numbers follow each other, fields match the Purchase Order screen, approval follows the limit", async () => {
  const { groups } = planOrders([
    { row: row("a"), qty: 100, vendorId: "v1", vendorName: "Gulf Auto", unitCost: 50 },
    { row: row("c"), qty: 1, vendorId: "v2", vendorName: "Noor Parts", unitCost: 2 },
  ], { products, vendors, today: "2026-12-10" });
  const { saved, deps } = baseDeps({ approvalLimit: 1000, isOwner: false });
  const res = await createOrders(groups, deps);
  assert.equal(res.failed.length, 0);
  assert.deepEqual(res.created.map((o) => o.orderNo), ["PO-0002", "PO-0003"]);
  const [col, doc] = saved[0];
  assert.equal(col, "purchaseOrders");
  assert.deepEqual([doc.status, doc.approval, doc.source, doc.vendorId, doc.createdBy, doc.orderDate], ["open", "pending", "reorder", "v1", "u1", "2026-12-10"]);
  assert.equal(doc.grandTotal, 5250);
  assert.equal(saved[1][1].approval, "none", "below the limit");
  assert.equal(res.created[0].id, "id1");
  // the owner is never held up by their own limit
  const owner = baseDeps({ approvalLimit: 1000, isOwner: true });
  await createOrders(groups, owner.deps);
  assert.equal(owner.saved[0][1].approval, "none");
});

test("create: one failure does not lose the others", async () => {
  const { groups } = planOrders([
    { row: row("a"), qty: 1, vendorId: "v1", vendorName: "Gulf Auto", unitCost: 5 },
    { row: row("c"), qty: 1, vendorId: "v2", vendorName: "Noor Parts", unitCost: 2 },
  ], { products, vendors, today: "2026-12-10" });
  let n = 0;
  const { deps } = baseDeps({ create: async (_c, doc) => { if (++n === 1) throw new Error("disk full"); return { data: doc, documentId: "ok" }; } });
  const res = await createOrders(groups, deps);
  assert.deepEqual([res.created.length, res.failed.length, res.failed[0].error, res.failed[0].group.vendorName], [1, 1, "disk full", "Gulf Auto"]);
});
