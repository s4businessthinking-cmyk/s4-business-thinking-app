import test from "node:test";
import assert from "node:assert/strict";
import { transferCsvRows, transferDay, transferFileName, transferListTotals, transferRow, transfersByBranch } from "./transferList.js";

const line = (lineId, name, quantity, unitCost) => ({ lineId, productId: lineId, name, quantity, unitCost });
const receipt = (lines) => ({ lines: lines.map(([lineId, receivedQty, damagedQty]) => ({ lineId, receivedQty, acceptedQty: receivedQty - damagedQty, damagedQty })) });
const tr = (transferNo, extra) => ({ id: transferNo, transferNo, branchName: "Dubai", sourceShopName: "Main Shop", receiverName: "Rahim", dispatchedAt: "2026-12-05T08:00:00.000Z", status: "dispatched", receipts: [], ...extra });
// BT-1 fully received (1 damaged); BT-2 half received to Sharjah, from another branch; BT-3 not received; BT-4 cancelled
const docs = [
  tr("BT-1", { status: "received", items: [line("a", "Filter", 10, 3)], receipts: [receipt([["a", 10, 1]])] }),
  tr("BT-2", { status: "partially_received", branchName: "Sharjah", sourceBranchName: "Dubai", items: [line("a", "Filter", 4, 3), line("b", "Oil", 6, 2.5)], receipts: [receipt([["a", 4, 0], ["b", 2, 0]])] }),
  tr("BT-3", { items: [line("b", "Oil", 8, 2.5)], createdAt: "2026-12-07T08:00:00.000Z", dispatchedAt: "" }),
  tr("BT-4", { status: "cancelled", items: [line("a", "Filter", 5, 3)] }),
];
const rows = docs.map((d) => ({ doc: d, ...transferRow(d) }));

test("per transfer: sent, accepted, damaged, still to come and value sent", () => {
  assert.deepEqual(transferRow(docs[0]), { state: "live", from: "Main Shop", to: "Dubai", lines: 1, sent: 10, accepted: 9, damaged: 1, remaining: 0, value: 30 });
  assert.deepEqual([rows[1].from, rows[1].sent, rows[1].accepted, rows[1].remaining, rows[1].value], ["Dubai", 10, 6, 4, 27]);
  assert.deepEqual([rows[2].remaining, transferDay(docs[2]), transferDay(docs[0])], [8, "2026-12-07", "2026-12-05"]);
  assert.deepEqual([rows[3].state, rows[3].remaining], ["cancelled", 5]);
});

test("totals and by branch leave cancelled transfers out", () => {
  assert.deepEqual(transferListTotals(rows), { listed: 4, liveCount: 3, open: 2, sent: 28, accepted: 15, damaged: 1, remaining: 12, value: 77 });
  assert.deepEqual(transfersByBranch(rows), [
    { branch: "Dubai", count: 2, open: 1, sent: 18, accepted: 9, damaged: 1, remaining: 8, value: 50 },
    { branch: "Sharjah", count: 1, open: 1, sent: 10, accepted: 6, damaged: 0, remaining: 4, value: 27 },
  ]);
});

test("CSV rows with and without value", () => {
  const csv = transferCsvRows(rows, { statusName: (s) => s.toUpperCase() });
  assert.equal(csv[0].join("|"), "Date|Transfer No|From|To Branch|Receiver|Items|Sent|Accepted|Damaged|Remaining|Value|Status|Note");
  assert.deepEqual(csv[2], ["2026-12-05", "BT-2", "Dubai", "Sharjah", "Rahim", "Filter x4 + Oil x6", "10", "6", "0", "4", "27.00", "PARTIALLY_RECEIVED", ""]);
  assert.deepEqual(csv[5], ["Total", "3 transfer(s)", "", "", "", "2 still open", "28", "15", "1", "12", "77.00", "", ""]);
  assert.deepEqual(csv.slice(6, 8), [[], ["By branch", "Transfers", "Open", "Sent", "Accepted", "Damaged", "Remaining", "Value"]]);
  const plain = transferCsvRows(rows, { withValue: false });
  assert.equal(plain[0].includes("Value"), false);
  assert.deepEqual(plain[8], ["Dubai", "2", "1", "18", "9", "1", "8"]);
  assert.equal(transferFileName("2026-12-01", ""), "branch-transfers-2026-12-01_today.csv");
});
