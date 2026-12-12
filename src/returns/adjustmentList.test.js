import test from "node:test";
import assert from "node:assert/strict";
import { adjustmentCsvRows, adjustmentFileName, adjustmentRow, adjustmentTotals, adjustmentValues, adjustmentsByReason } from "./adjustmentList.js";

const adj = (id, reason, items, extra = {}) => ({ id, adjustNo: id, adjustDate: "2026-12-05", reason, note: "", status: "confirmed", items, ...extra });
const out = (qty) => ({ productId: "a", direction: "out", qty });
const inn = (qty) => ({ productId: "a", direction: "in", qty });
const docs = [
  adj("SA-1", "damaged", [out(2), out(1)]),
  adj("SA-2", "count", [out(4), inn(1)]),
  adj("SA-3", "found", [inn(5)]),
  adj("SA-4", "damaged", [out(1)], { status: "cancelled" }),
  adj("SA-5", "lost", [out(1)]),
];
// as stockLedgerEntries gives them: a loss is positive, stock found negative; SA-5 had no cost (value 0, not posted)
const entries = [
  { kind: "stockAdjust", id: "SA-1", value: 18 }, { kind: "stockAdjust", id: "SA-2", value: 18 }, { kind: "stockAdjust", id: "SA-3", value: -30 },
  { kind: "warrantyStock", id: "SA-1", value: 99 },
];
const values = adjustmentValues(entries);
const rows = docs.map((a) => ({ adj: a, ...adjustmentRow(a, values) }));
const KEYS = ["count", "damaged", "lost", "expired", "found", "sample", "other"];

test("per adjustment: quantity out / in and the ledger's value; cancelled carries none", () => {
  assert.deepEqual(values.get("SA-1"), 18);
  assert.deepEqual(rows.map((r) => [r.lines, r.qtyOut, r.qtyIn, r.value, r.state]), [
    [2, 3, 0, 18, "live"], [2, 4, 1, 18, "live"], [1, 0, 5, -30, "live"], [1, 1, 0, 0, "cancelled"], [1, 1, 0, 0, "live"]]);
});

test("totals split loss and gain; by reason in the listed order", () => {
  assert.deepEqual(adjustmentTotals(rows), { count: 5, liveCount: 4, qtyOut: 8, qtyIn: 6, loss: 36, gain: 30, value: 6 });
  assert.deepEqual(adjustmentsByReason(rows, KEYS), [
    { reason: "count", count: 1, qtyOut: 4, qtyIn: 1, value: 18 },
    { reason: "damaged", count: 1, qtyOut: 3, qtyIn: 0, value: 18 },
    { reason: "lost", count: 1, qtyOut: 1, qtyIn: 0, value: 0 },
    { reason: "found", count: 1, qtyOut: 0, qtyIn: 5, value: -30 },
  ]);
});

test("CSV rows with and without the value columns", () => {
  const name = (k) => ({ damaged: "Damaged", count: "Stock count difference", found: "Found", lost: "Lost / Stolen" })[k] || k;
  const csv = adjustmentCsvRows(rows, { reasonName: name, reasonKeys: KEYS });
  assert.equal(csv[0].join("|"), "Date|Adjustment No|Reason|Note|Lines|Qty Out|Qty In|Value (loss +)|Status");
  assert.deepEqual(csv[1], ["2026-12-05", "SA-1", "Damaged", "", "2", "3", "0", "18.00", "Active"]);
  assert.deepEqual(csv[6], ["Total", "4 adjustment(s)", "", "", "", "8", "6", "6.00", ""]);
  assert.deepEqual(csv.slice(7, 10), [[], ["By reason", "Adjustments", "Qty Out", "Qty In", "Value (loss +)"], ["Stock count difference", "1", "4", "1", "18.00"]]);
  const plain = adjustmentCsvRows(rows, { reasonName: name, reasonKeys: KEYS, withValue: false });
  assert.equal(plain[0].join("|"), "Date|Adjustment No|Reason|Note|Lines|Qty Out|Qty In|Status");
  assert.deepEqual(plain[9], ["Stock count difference", "1", "4", "1"]);
  assert.equal(adjustmentFileName("", ""), "stock-adjustments-start_today.csv");
});
