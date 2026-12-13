import assert from "node:assert/strict";
import test from "node:test";
import { BRANCH_OWN_PRODUCT_FIELDS, changedFieldsPatch, childCopyId, childPartyLinks, childPartySyncPlan, childProductSyncPlan, companyFileStep, newChildProductCopy, offlineRows, partyCopyCreates, productSeedPlan, refreshedChildProduct, rowsById, sourceIdIn } from "./branchCompanyFileIds.js";
import { mergeSharedParties } from "./companyPartyScope.js";
import { buildChildCompanyReceiptInvoice } from "./interCompanyReceiptInvoice.js";
import { stockMapInFile } from "./crossBranchStockQuery.js";
import { computeStockMap } from "../inventory/stockMath.js";

test("a branch file copy never reuses the HQ id", () => {
  assert.equal(childCopyId("hq-bf-b1", "p1"), "hq-bf-b1__p1");
  assert.notEqual(childCopyId("hq-bf-b1", "p1"), "p1");
  assert.equal(sourceIdIn("hq-bf-b1__p1", "hq-bf-b1"), "p1");
  assert.equal(sourceIdIn("p1", "hq-bf-b1"), "p1");
  assert.equal(sourceIdIn("p1", ""), "p1");
});

test("a child's copy of an HQ party replaces the HQ row in the merged list", () => {
  const parent = [{ id: "c1", customerName: "ALI" }, { id: "c2", customerName: "BADR" }];
  const child = [{ id: "hq-bf-b1__c1", sourcePartyId: "c1", customerName: "ALI" }];
  const merged = mergeSharedParties(child, parent, "customerName");
  assert.deepEqual(merged.map((r) => [r.id, r.sharedFromHq]), [["hq-bf-b1__c1", false], ["c2", true]]);
});

test("receipt into a branch file lands on the branch copy of the product", () => {
  const receipt = { id: "r1", lines: [{ productId: "p1", acceptedQty: 2, unitCost: 10 }] };
  const fromHq = buildChildCompanyReceiptInvoice({ transfer: { shopId: "hq", transferNo: "T1" }, receipt, childShopId: "hq-bf-b1", actor: {} });
  assert.equal(fromHq.items[0].productId, "hq-bf-b1__p1");
  const peer = { shopId: "hq", transferNo: "T2", transferKind: "peer", sourceBranchId: "b2", sourceLedgerShopId: "hq-bf-b2" };
  const peerReceipt = { id: "r2", lines: [{ productId: "hq-bf-b2__p1", acceptedQty: 1, unitCost: 10 }] };
  const fromPeer = buildChildCompanyReceiptInvoice({ transfer: peer, receipt: peerReceipt, childShopId: "hq-bf-b1", actor: {} });
  assert.equal(fromPeer.items[0].productId, "hq-bf-b1__p1");
});

test("cross-file stock counts each file's own copy and answers under the open file's ids", () => {
  const rows = {
    purchaseInvoices: [
      { id: "a", shopId: "hq", status: "confirmed", items: [{ productId: "p1", qty: 5 }] },
      { id: "b", shopId: "hq-bf-b1", status: "confirmed", items: [{ productId: "hq-bf-b1__p1", qty: 7 }] },
    ],
    salesInvoices: [], deliveryNotes: [], extras: {},
  };
  const count = (shopId) => (list) => computeStockMap(list, rows.purchaseInvoices, rows.salesInvoices, shopId, rows.deliveryNotes, rows.extras);
  const atHq = [{ id: "p1" }];
  assert.equal(stockMapInFile(atHq, "hq", "hq", count("hq")).get("p1"), 5);
  assert.equal(stockMapInFile(atHq, "hq-bf-b1", "hq", count("hq-bf-b1")).get("p1"), 7);
  const inBranch = [{ id: "hq-bf-b1__p1", sourceProductId: "p1" }];
  assert.equal(stockMapInFile(inBranch, "hq", "hq", count("hq")).get("hq-bf-b1__p1"), 5);
  assert.equal(stockMapInFile(inBranch, "hq-bf-b1", "hq", count("hq-bf-b1")).get("hq-bf-b1__p1"), 7);
});

test("a new branch-file product copy starts with no opening stock; the HQ row is unchanged", () => {
  const hq = { id: "p1", shopId: "hq", name: "Filter", salePrice: 120, openingStock: "40", openingStockPosted: 40, openingRate: "90", openingWarehouse: "Main", rack: "A-1" };
  const before = { ...hq };
  const copy = newChildProductCopy(hq, "hq-bf-b1", { seededFromParentShopId: "hq" });
  assert.deepEqual(hq, before);
  assert.equal(copy.id, "hq-bf-b1__p1");
  assert.equal(copy.shopId, "hq-bf-b1");
  assert.equal(copy.sourceProductId, "p1");
  assert.equal(copy.openingStock, "");
  assert.equal(copy.openingStockPosted, 0);
  assert.equal(copy.openingRate, "");
  assert.equal(copy.openingWarehouse, "");
  assert.equal(copy.rack, "A-1");
  assert.equal(copy.salePrice, 120);
  const none = { purchaseInvoices: [], salesInvoices: [], deliveryNotes: [], extras: {} };
  const stockOf = (list, shopId) => computeStockMap(list, none.purchaseInvoices, none.salesInvoices, shopId, none.deliveryNotes, none.extras);
  assert.equal(stockOf([hq], "hq").get("p1"), 40);
  assert.equal(stockOf([copy], "hq-bf-b1").get("hq-bf-b1__p1"), 0);
});

test("an HQ catalog sync refreshes a branch copy but keeps the branch's opening stock and rack", () => {
  const hq = { id: "p1", shopId: "hq", name: "Filter XL", salePrice: 150, openingStock: "40", openingStockPosted: 40, openingRate: "90", rack: "A-1" };
  const onChild = { id: "hq-bf-b1__p1", shopId: "hq-bf-b1", sourceProductId: "p1", name: "Filter", salePrice: 120, openingStock: "6", openingStockPosted: 6, rack: "B-3", localNote: "kept" };
  const next = refreshedChildProduct(onChild, hq, "hq-bf-b1", { syncedFromParentShopId: "hq" });
  assert.equal(next.id, "hq-bf-b1__p1");
  assert.equal(next.shopId, "hq-bf-b1");
  assert.equal(next.name, "Filter XL");
  assert.equal(next.salePrice, 150);
  assert.equal(next.openingStock, "6");
  assert.equal(next.openingStockPosted, 6);
  assert.equal(next.rack, "B-3");
  assert.equal("openingRate" in next, false);
  assert.equal(next.localNote, "kept");
  assert.equal(next.syncedFromParentShopId, "hq");
  assert.equal(hq.openingStock, "40");
});

test("an HQ catalog sync keeps the branch copy's own average cost and last purchase", () => {
  const hq = {
    id: "p1", shopId: "hq", name: "Filter XL", salePrice: 150, landingCost: "100",
    averageCost: "95", lastPurchaseCost: "100", lastPurchaseDate: "2026-11-20",
    lastPurchaseVendorId: "v-hq", lastPurchaseVendorName: "HQ Supplier", lastPurchaseInvoiceNo: "PI-HQ-9",
  };
  const before = { ...hq };
  const onChild = {
    id: "hq-bf-b1__p1", shopId: "hq-bf-b1", sourceProductId: "p1", name: "Filter", salePrice: 120,
    averageCost: "88", lastPurchaseCost: "90", lastPurchaseDate: "2026-11-25",
    lastPurchaseVendorId: "v-b1", lastPurchaseVendorName: "Branch Supplier", lastPurchaseInvoiceNo: "PI-B1-3",
  };
  const next = refreshedChildProduct(onChild, hq, "hq-bf-b1", { syncedFromParentShopId: "hq" });
  assert.deepEqual(hq, before);
  assert.equal(next.name, "Filter XL");
  assert.equal(next.salePrice, 150);
  assert.equal(next.landingCost, "100");
  assert.equal(next.averageCost, "88");
  assert.equal(next.lastPurchaseCost, "90");
  assert.equal(next.lastPurchaseDate, "2026-11-25");
  assert.equal(next.lastPurchaseVendorId, "v-b1");
  assert.equal(next.lastPurchaseVendorName, "Branch Supplier");
  assert.equal(next.lastPurchaseInvoiceNo, "PI-B1-3");

  const noHistory = refreshedChildProduct({ id: "hq-bf-b1__p1", shopId: "hq-bf-b1", name: "Filter" }, hq, "hq-bf-b1");
  assert.equal(noHistory.averageCost, "95");
  assert.equal(noHistory.lastPurchaseInvoiceNo, "PI-HQ-9");
  assert.equal("openingStock" in noHistory, false);
});

test("rowsById indexes one file's rows; the first row of an id wins, as a linear find would", () => {
  const rows = [
    { id: "a", shopId: "f1", n: 1 },
    { id: "a", shopId: "f1", n: 2 },
    { id: "a", shopId: "f2", n: 3 },
    { shopId: "f1", n: 4 },
    null,
  ];
  const idx = rowsById(rows, "f1");
  assert.equal(idx.size, 1);
  assert.equal(idx.get("a").n, 1);
});

// The per-product linear search the catalog sync used before the index: the full document each copy should end up as.
function linearSyncWrites(products, parentRows, childShopId, { fields = null, stamp = {} } = {}) {
  const existing = new Set(products.filter((p) => p.shopId === childShopId).map((p) => p.id));
  const writes = [];
  for (const p of parentRows) {
    if (!p.id) continue;
    const id = childCopyId(childShopId, p.id);
    const onChild = products.find((x) => x.id === id && x.shopId === childShopId);
    if (!existing.has(id)) {
      writes.push([id, newChildProductCopy(p, childShopId, stamp)]);
      continue;
    }
    if (!onChild) continue;
    writes.push([id, fields
      ? { ...onChild, ...fields.reduce((o, k) => ({ ...o, [k]: p[k] }), stamp) }
      : refreshedChildProduct(onChild, p, childShopId, stamp)]);
  }
  return writes;
}

// A copy after its step is applied: what the device (and the server merge) holds once a patch lands.
const applied = (step) => (step.op === "create" ? step.doc : { ...step.base, ...step.patch });

test("catalog sync plan: on a large catalog, every copy ends up as the linear search wrote it, minus branch fields", () => {
  const child = "hq-bf-b1";
  const parentRows = [];
  const products = [];
  for (let i = 0; i < 4000; i += 1) {
    const hq = { id: `p${i}`, shopId: "hq", name: `Item ${i}`, salePrice: 100 + i, landingCost: String(80 + i), openingStock: "9", averageCost: "70", rack: "H" };
    parentRows.push(hq);
    products.push(hq);
    if (i % 3 !== 0) {
      products.push({ id: childCopyId(child, hq.id), shopId: child, sourceProductId: hq.id, name: `Old ${i}`, salePrice: 1, openingStock: "2", averageCost: "55", rack: "B" });
    }
  }
  parentRows.push({ shopId: "hq", name: "no id" });
  products.push({ id: "other-shop-row", shopId: "hq-bf-b2", name: "elsewhere" });
  const stamp = { syncedFromParentShopId: "hq", syncedAt: "2026-11-30T00:00:00.000Z", updatedAt: "2026-11-30T00:00:00.000Z" };
  const priceFields = ["salePrice", "landingCost", "mrp", "wsPrice", "rate", "taxPerc", "updatedAt"];

  for (const fields of [null, priceFields]) {
    const plan = childProductSyncPlan(products, parentRows, child, { fields, stamp });
    const linear = linearSyncWrites(products, parentRows, child, { fields, stamp });
    assert.equal(plan.length, 4000);
    assert.deepEqual(plan.map((step) => step.id), linear.map(([id]) => id));
    plan.forEach((step, i) => {
      const want = linear[i][1];
      const got = applied(step);
      if (step.op === "create") {
        assert.deepEqual(got, want);
        return;
      }
      Object.keys(want).forEach((k) => {
        if (!BRANCH_OWN_PRODUCT_FIELDS.includes(k)) assert.deepEqual(got[k], want[k], `${step.id}.${k}`);
      });
    });
  }

  const full = new Map(childProductSyncPlan(products, parentRows, child, { stamp }).map((step) => [step.id, step]));
  const fresh = full.get(childCopyId(child, "p0"));
  assert.equal(fresh.op, "create");
  assert.equal(fresh.doc.openingStock, "");
  assert.equal(fresh.doc.averageCost, "70");
  const kept = applied(full.get(childCopyId(child, "p1")));
  assert.equal(kept.name, "Item 1");
  assert.equal(kept.openingStock, "2");
  assert.equal(kept.averageCost, "55");
  assert.equal(kept.rack, "B");
  const priced = applied(childProductSyncPlan(products, parentRows, child, { fields: priceFields, stamp }).find((step) => step.id === childCopyId(child, "p1")));
  assert.equal(priced.salePrice, 101);
  assert.equal(priced.name, "Old 1");
  assert.equal(parentRows[1].salePrice, 101);
  assert.equal(parentRows[1].openingStock, "9");
});

test("catalog sync: an existing copy gets a patch of the changed HQ fields only, never the branch's own fields", () => {
  const child = "hq-bf-b1";
  const hq = { id: "p1", shopId: "hq", name: "Filter XL", salePrice: 150, unitPrices: [{ unit: "Box", price: 900 }], openingStock: "40", openingStockPosted: 40, averageCost: "95", lastPurchaseInvoiceNo: "PI-HQ-9", rack: "A-1" };
  // This device's copy of the branch row is old: the branch has since set opening stock 12 and cost 88 on the server.
  const staleOnChild = { id: childCopyId(child, "p1"), shopId: child, sourceProductId: "p1", name: "Filter", salePrice: 120, unitPrices: [{ unit: "Box", price: 900 }], openingStock: "", openingStockPosted: 0, averageCost: "70", rack: "" };
  const stamp = { syncedFromParentShopId: "hq", syncedAt: "2026-11-30T01:00:00.000Z", updatedAt: "2026-11-30T01:00:00.000Z" };
  const [step] = childProductSyncPlan([hq, staleOnChild], [hq], child, { stamp });
  assert.equal(step.op, "patch");
  assert.deepEqual(step.patch, { name: "Filter XL", salePrice: 150, ...stamp });
  BRANCH_OWN_PRODUCT_FIELDS.forEach((k) => assert.equal(k in step.patch, false, k));

  const server = { ...staleOnChild, openingStock: "12", openingStockPosted: 12, averageCost: "88" };
  const merged = { ...server, ...step.patch };
  assert.equal(merged.openingStock, "12");
  assert.equal(merged.openingStockPosted, 12);
  assert.equal(merged.averageCost, "88");
  assert.equal(merged.name, "Filter XL");
});

test("catalog sync: nothing HQ owns changed -> skip (no write, no stamp churn); prices-only patches prices only", () => {
  const child = "hq-bf-b1";
  const hq = { id: "p1", shopId: "hq", name: "Filter", salePrice: 150, landingCost: "100", updatedAt: "2026-11-01", _offline_updated_at: "2026-11-29", averageCost: "95", openingStock: "40" };
  const onChild = { ...newChildProductCopy(hq, child, { syncedAt: "2026-11-02", updatedAt: "2026-11-02" }), averageCost: "88", openingStock: "3" };
  const later = { syncedFromParentShopId: "hq", syncedAt: "2026-11-30", updatedAt: "2026-11-30" };
  assert.deepEqual(childProductSyncPlan([hq, onChild], [hq], child, { stamp: later }), [{ op: "skip", id: onChild.id }]);

  const priceFields = ["salePrice", "landingCost", "mrp", "wsPrice", "rate", "taxPerc", "updatedAt"];
  assert.equal(childProductSyncPlan([hq, onChild], [hq], child, { fields: priceFields, stamp: later })[0].op, "skip");
  const repriced = { ...hq, salePrice: 160, name: "Renamed", updatedAt: "2026-11-30" };
  const [step] = childProductSyncPlan([repriced, onChild], [repriced], child, { fields: priceFields, stamp: later });
  assert.equal(step.op, "patch");
  assert.deepEqual(step.patch, { salePrice: 160, syncedFromParentShopId: "hq", syncedAt: "2026-11-30", updatedAt: "2026-11-30" });

  const [created] = childProductSyncPlan([hq], [hq], child, { stamp: later });
  assert.equal(created.op, "create");
  assert.equal(created.doc.openingStock, "");
  assert.equal(created.doc.openingStockPosted, 0);
});

test("changedFieldsPatch: a party refresh sends only the changed HQ fields; unchanged -> null", () => {
  const local = { id: "f__c1", shopId: "f", sourcePartyId: "c1", customerName: "Rahim", phone: "017", branchNote: "kept", syncedAt: "old", updatedAt: "old" };
  const doc = { id: "f__c1", shopId: "f", sourcePartyId: "c1", customerName: "Rahim", phone: "017", sharedFromHq: undefined, syncedAt: "new", updatedAt: "new" };
  assert.equal(changedFieldsPatch(local, { ...local, ...doc }), null);
  assert.deepEqual(changedFieldsPatch(local, { ...local, ...doc, phone: "018" }), { phone: "018", syncedAt: "new", updatedAt: "new" });
});

test("party sync: an HQ edit reaches the branch's existing copy as a patch; unchanged skips; a new HQ party is created", () => {
  const child = "hq-bf-b1";
  const stamp = { syncedFromParentShopId: "hq", syncedAt: "2026-11-30", updatedAt: "2026-11-30" };
  const hqRahim = { id: "c1", shopId: "hq", customerName: "Rahim Traders", phone: "018", updatedAt: "2026-11-29" };
  const hqKarim = { id: "c2", shopId: "hq", customerName: "Karim", phone: "019", updatedAt: "2026-11-01" };
  const hqNew = { id: "c3", shopId: "hq", customerName: "Nadia", phone: "015" };
  const copyRahim = { id: childCopyId(child, "c1"), shopId: child, sourcePartyId: "c1", customerName: "Rahim", phone: "017", creditLimit: 5000, syncedAt: "2026-11-02", updatedAt: "2026-11-02" };
  const copyKarim = { ...hqKarim, id: childCopyId(child, "c2"), shopId: child, sourcePartyId: "c2", syncedAt: "2026-11-02", updatedAt: "2026-11-02" };
  const plan = childPartySyncPlan([copyRahim, copyKarim], [hqRahim, hqKarim, hqNew], child, stamp);
  const byId = new Map(plan.map((step) => [step.id, step]));

  const edit = byId.get(childCopyId(child, "c1"));
  assert.equal(edit.op, "patch");
  assert.deepEqual(edit.patch, { customerName: "Rahim Traders", phone: "018", ...stamp });
  assert.equal(edit.base, copyRahim);
  assert.equal({ ...copyRahim, ...edit.patch }.creditLimit, 5000);

  assert.deepEqual(byId.get(childCopyId(child, "c2")), { op: "skip", id: childCopyId(child, "c2") });

  const created = byId.get(childCopyId(child, "c3"));
  assert.equal(created.op, "create");
  assert.deepEqual(created.doc, { ...hqNew, id: childCopyId(child, "c3"), shopId: child, sourcePartyId: "c3", ...stamp });

  // The screens still list each party once.
  const listed = mergeSharedParties([copyRahim, copyKarim], [hqRahim, hqKarim, hqNew]);
  assert.deepEqual(listed.map((r) => r.id).sort(), [childCopyId(child, "c1"), childCopyId(child, "c2"), "c3"].sort());
});

test("party sync: no second copy beside an older same-id row or a linked row; a branch-deleted copy is left alone", () => {
  const child = "hq-bf-b1";
  const hq = [
    { id: "c1", shopId: "hq", customerName: "Old Same Id", phone: "1" },
    { id: "c2", shopId: "hq", customerName: "Linked", phone: "2" },
    { id: "c3", shopId: "hq", customerName: "Deleted There", phone: "3-new" },
    { id: "c4", shopId: "hq", customerName: "Gone at HQ", isDeleted: true },
  ];
  const childRows = [
    { id: "c1", shopId: child, customerName: "Old Same Id", phone: "1" },
    { id: "legacy-row", shopId: child, sourcePartyId: "c2", customerName: "Linked" },
    { id: childCopyId(child, "c3"), shopId: child, sourcePartyId: "c3", customerName: "Deleted There", phone: "3", isDeleted: true },
    { id: "c1", shopId: "hq-bf-b2", customerName: "other file" },
  ];
  const plan = childPartySyncPlan(childRows, hq, child, { syncedAt: "now" });
  assert.deepEqual(plan.map((step) => step.op), ["skip", "skip", "skip"]);
});

test("party copies link to the branch file's own other side, never to the HQ party", () => {
  const child = "hq-bf-b1";
  const stamp = { syncedAt: "2026-11-30", updatedAt: "2026-11-30" };
  assert.deepEqual(childPartyLinks({ linkedVendorId: "v1" }, child), { linkedVendorId: childCopyId(child, "v1") });
  assert.deepEqual(childPartyLinks({ linkedCustomerId: `${child}__c1` }, child), { linkedCustomerId: `${child}__c1` });
  assert.deepEqual(childPartyLinks({ linkedVendorId: "" }, child), { linkedVendorId: "" });
  assert.deepEqual(childPartyLinks({ customerName: "No link" }, child), {});

  const hqCustomer = { id: "c1", shopId: "hq", customerName: "Rahim", linkedVendorId: "v1" };
  const hqVendor = { id: "v1", shopId: "hq", vendorName: "Rahim", linkedCustomerId: "c1" };
  const [cust] = childPartySyncPlan([], [hqCustomer], child, stamp);
  const [vend] = childPartySyncPlan([], [hqVendor], child, stamp);
  assert.equal(cust.op, "create");
  assert.equal(cust.doc.linkedVendorId, childCopyId(child, "v1"));
  assert.equal(vend.doc.linkedCustomerId, childCopyId(child, "c1"));
  assert.equal(cust.doc.linkedVendorId, vend.id);
  assert.equal(vend.doc.linkedCustomerId, cust.id);
  assert.equal(hqCustomer.linkedVendorId, "v1");

  // A copy saved earlier with the HQ link id is put right by the next sync (a patch of just that link).
  const oldCopy = { id: cust.id, shopId: child, sourcePartyId: "c1", customerName: "Rahim", linkedVendorId: "v1" };
  const [fix] = childPartySyncPlan([oldCopy], [hqCustomer], child, stamp);
  assert.equal(fix.op, "patch");
  assert.deepEqual(fix.patch, { linkedVendorId: childCopyId(child, "v1"), ...stamp });
  const [again] = childPartySyncPlan([{ ...oldCopy, ...fix.patch }], [hqCustomer], child, stamp);
  assert.equal(again.op, "skip");
});

test("branch file party list: once the missing copies are made, no HQ party is listed under its HQ id", () => {
  const child = "hq-bf-b1";
  const stamp = { syncedFromParentShopId: "hq", syncedAt: "2026-11-30", updatedAt: "2026-11-30" };
  const hq = [
    { id: "c1", shopId: "hq", customerName: "Rahim", linkedVendorId: "v1" },
    { id: "c2", shopId: "hq", customerName: "Karim" },
    { id: "c3", shopId: "hq", customerName: "Added at HQ later" },
    { id: "c4", shopId: "hq", customerName: "Removed at HQ", isDeleted: true },
  ];
  const branch = [
    { id: childCopyId(child, "c1"), shopId: child, sourcePartyId: "c1", customerName: "Rahim", linkedVendorId: childCopyId(child, "v1") },
    { id: "c2", shopId: child, customerName: "Karim (older same-id row)" },
    { id: "walkin", shopId: child, customerName: "Branch own" },
  ];

  // Before: the HQ party added later is listed under its HQ id, editable from the branch file.
  const before = mergeSharedParties(branch, hq.filter((r) => !r.isDeleted), "customerName");
  assert.deepEqual(before.filter((r) => r.sharedFromHq).map((r) => r.id), ["c3"]);

  // Only the missing copy is made (no second copy beside the older same-id row, none for the HQ-deleted party).
  const plan = childPartySyncPlan(branch, hq, child, stamp);
  const creates = plan.filter((step) => step.op === "create");
  assert.deepEqual(creates.map((step) => step.id), [childCopyId(child, "c3")]);
  assert.equal(creates[0].doc.sourcePartyId, "c3");
  assert.equal(creates[0].doc.shopId, child);
  const [linkedCreate] = childPartySyncPlan([], [hq[0]], child, stamp);
  assert.equal(linkedCreate.doc.linkedVendorId, childCopyId(child, "v1"));

  const after = [...branch, ...creates.map((step) => step.doc)];
  const listed = mergeSharedParties(after, hq.filter((r) => !r.isDeleted), "customerName");
  assert.equal(listed.some((r) => r.sharedFromHq), false);
  assert.equal(listed.some((r) => r.shopId === "hq"), false);
  assert.deepEqual(listed.map((r) => r.id).sort(), [childCopyId(child, "c1"), "c2", childCopyId(child, "c3"), "walkin"].sort());

  // Loading again makes nothing more.
  assert.equal(childPartySyncPlan(after, hq, child, stamp).some((step) => step.op === "create"), false);
  assert.equal(hq[2].shopId, "hq");
});

test("branch party copies are made only by a user who may save that collection", () => {
  const child = "hq-bf-b1";
  const rows = [
    { id: "c1", shopId: "hq", customerName: "Rahim" },
    { id: "v1", shopId: "hq", vendorName: "Parts Co" },
  ];
  const customers = rows.filter((r) => r.customerName);
  const vendors = rows.filter((r) => r.vendorName);
  const counter = (key) => ({ manageCustomers: true, manageSales: true })[key] === true;
  const owner = () => true;

  // A branch counter on a device still holding HQ rows: customer copies yes, vendor copies none.
  assert.deepEqual(partyCopyCreates("customers", customers, child, "hq", { can: counter }).map((s) => s.id), [childCopyId(child, "c1")]);
  assert.deepEqual(partyCopyCreates("vendors", vendors, child, "hq", { can: counter }), []);

  // The owner makes both, as NEW-23 needs; no permission check given -> nothing is made.
  assert.equal(partyCopyCreates("vendors", vendors, child, "hq", { can: owner })[0].doc.sourcePartyId, "v1");
  assert.equal(partyCopyCreates("customers", customers, child, "hq", { can: owner })[0].op, "create");
  assert.deepEqual(partyCopyCreates("vendors", vendors, child, "hq"), []);
  assert.deepEqual(partyCopyCreates("products", vendors, child, "hq", { can: owner }), []);
});

test("only the owner creates a branch company file; staff use one the branch already names", () => {
  // Staff, no file yet: refused before anything is written.
  assert.equal(companyFileStep({ isOwner: false }), "refuse");
  assert.equal(companyFileStep({ linkedId: "  ", isOwner: false }), "refuse");
  // Owner, no file yet: created and seeded as before.
  assert.equal(companyFileStep({ isOwner: true }), "create");
  // The file exists (the branch names it, or this device holds its record): used, never re-created.
  assert.equal(companyFileStep({ linkedId: "hq-bf-b1", isOwner: false }), "use");
  assert.equal(companyFileStep({ hasRecord: true, isOwner: false }), "use");
  assert.equal(companyFileStep({ hasRecord: true, isOwner: true }), "use");
});

test("offlineRows reads the offlineList answer ({ records }) and the older plain array", () => {
  const rec = (data) => ({ id: `products:${data.id}`, document_id: data.id, data });
  assert.deepEqual(offlineRows({ ok: true, records: [rec({ id: "a" }), rec({ id: "b" })] }).map((r) => r.id), ["a", "b"]);
  assert.deepEqual(offlineRows([{ id: "c" }]).map((r) => r.id), ["c"]);
  assert.deepEqual(offlineRows(null), []);
});

test("a new branch file is seeded with every live HQ product from the offlineList answer, once", () => {
  const hq = "hq", child = "hq-bf-br1";
  const rec = (data) => ({ id: `products:${data.id}`, document_id: data.id, data });
  const answer = { ok: true, records: [
    rec({ id: "p1", shopId: hq, name: "Filter", openingStock: 9, averageCost: 4 }),
    rec({ id: "p2", shopId: hq, name: "Pad" }),
    rec({ id: "p3", shopId: hq, name: "Old", isDeleted: true }),
    rec({ id: "x1", shopId: "other", name: "Other shop" }),
    // p2 already copied on an earlier run
    rec({ id: childCopyId(child, "p2"), shopId: child, name: "Pad", sourceProductId: "p2" }),
  ] };
  const plan = productSeedPlan(answer, hq, child, { stamp: { seededFromParentShopId: hq } });
  assert.deepEqual(plan.map((x) => x.id), [childCopyId(child, "p1")]);
  const doc = plan[0].doc;
  assert.deepEqual([doc.shopId, doc.sourceProductId, doc.name, doc.openingStock, doc.averageCost, doc.seededFromParentShopId], [child, "p1", "Filter", "", 4, hq]);
  // the caller's live test (blank products) applies; same file or no ids seeds nothing
  assert.deepEqual(productSeedPlan(answer, hq, child, { isActive: (p) => p.name !== "Filter" && !p.isDeleted }).map((x) => x.id), []);
  assert.deepEqual(productSeedPlan(answer, hq, hq), []);
  assert.deepEqual(productSeedPlan(answer, "", child), []);
});
