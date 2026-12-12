import test from "node:test";
import assert from "node:assert/strict";
import { convertByProduct, convertCsvRows, convertFileName, convertRow, convertTotals } from "./convertList.js";

// PL-1: 2 Box opened (cost 24 a box) -> 48 Pcs at 1 each; PL-2: 1 Box -> 20 Pcs + 4 Caps; PL-3 an old one without costs;
// PL-4 cancelled
const single = (qty, unitCost) => ({ role: "single", productId: "box", name: "Bolt Box", unit: "Box", direction: "out", qty, ...(unitCost != null ? { unitCost } : {}) });
const part = (productId, name, qty, unitCost) => ({ role: "part", productId, name, unit: "Pcs", direction: "in", qty, ...(unitCost != null ? { unitCost } : {}) });
const doc = (no, items, extra = {}) => ({ id: no, adjustNo: no, kind: "loosen", adjustDate: "2026-12-05", status: "confirmed", items, ...extra });
const docs = [
  doc("PL-1", [single(2, 24), part("pc", "Bolt", 48, 1)], { employeeName: "Rahim" }),
  doc("PL-2", [single(1, 24), part("pc", "Bolt", 20, 1), part("cap", "Cap", 4, 1)]),
  doc("PL-3", [single(1), part("pc", "Bolt", 24)]),
  doc("PL-4", [single(1, 24), part("pc", "Bolt", 24, 1)], { status: "cancelled" }),
];
const rows = docs.map((d) => ({ doc: d, ...convertRow(d) }));

test("per entry: the single side, the other side and the cost moved", () => {
  assert.deepEqual(convertRow(docs[0]), { state: "live", single: { productId: "box", name: "Bolt Box", unit: "Box", qty: 2 },
    parts: [{ productId: "pc", name: "Bolt", unit: "Pcs", qty: 48 }], partsQty: 48, value: 48 });
  assert.deepEqual([rows[1].partsQty, rows[1].value], [24, 24]);
  assert.deepEqual([rows[2].value, rows[3].state, rows[3].value], [null, "cancelled", null]);
});

test("totals and by product leave cancelled entries out; an entry without cost is counted apart", () => {
  assert.deepEqual(convertTotals(rows), { count: 4, liveCount: 3, singleQty: 4, partsQty: 96, value: 72, uncosted: 1 });
  assert.deepEqual(convertByProduct(rows), [{ productId: "box", name: "Bolt Box", unit: "Box", times: 3, singleQty: 4, partsQty: 96, value: 72,
    parts: [{ name: "Bolt", unit: "Pcs", qty: 92 }, { name: "Cap", unit: "Pcs", qty: 4 }] }]);
});

test("CSV rows for loosening and bundling, with and without cost", () => {
  const csv = convertCsvRows(rows, { kind: "loosen" });
  assert.equal(csv[0].join("|"), "Date|No|Opened Product|Opened Qty|Unit|Pieces Got|Pieces Qty|Cost Moved|Employee|Godown|Note|Status");
  assert.deepEqual(csv[1], ["2026-12-05", "PL-1", "Bolt Box", "2", "Box", "Bolt 48 Pcs", "48", "48.00", "Rahim", "", "", "Active"]);
  assert.deepEqual([csv[3][7], csv[4][11]], ["", "Cancelled"]);
  assert.deepEqual(csv[5], ["Total", "3 loosening(s)", "", "4", "", "", "96", "72.00", "", "", "1 without cost", ""]);
  assert.deepEqual(csv.slice(6), [[], ["By product", "Times", "Opened Qty", "Pieces Qty", "Cost Moved", "Pieces Got"], ["Bolt Box", "3", "4 Box", "96", "72.00", "Bolt 92 Pcs + Cap 4 Pcs"]]);
  const kit = convertCsvRows(rows, { kind: "bundle", withValue: false });
  assert.equal(kit[0].join("|"), "Date|No|Kit Made|Kit Qty|Unit|Parts Used|Parts Qty|Employee|Godown|Note|Status");
  assert.equal(kit[5][1], "3 bundle(s)");
  assert.equal(convertFileName("bundle", "2026-12-01", ""), "product-bundling-2026-12-01_today.csv");
});

test("a bundle: the kit is the single side and its cost is what the parts cost", () => {
  const b = { id: "PB-1", adjustNo: "PB-1", kind: "bundle", adjustDate: "2026-12-06", status: "confirmed", items: [
    { role: "single", productId: "kit", name: "Service Kit", unit: "Set", direction: "in", qty: 3, unitCost: 40 },
    { role: "part", productId: "f", name: "Filter", unit: "Pcs", direction: "out", qty: 3, unitCost: 30 },
    { role: "part", productId: "o", name: "Oil", unit: "Ltr", direction: "out", qty: 12, unitCost: 2.5 }] };
  const r = [{ doc: b, ...convertRow(b) }];
  assert.deepEqual([r[0].single.name, r[0].single.qty, r[0].partsQty, r[0].value], ["Service Kit", 3, 15, 120]);
  assert.deepEqual(convertCsvRows(r, { kind: "bundle" })[1], ["2026-12-06", "PB-1", "Service Kit", "3", "Set", "Filter 3 Pcs + Oil 12 Ltr", "15", "120.00", "", "", "", "Active"]);
});
