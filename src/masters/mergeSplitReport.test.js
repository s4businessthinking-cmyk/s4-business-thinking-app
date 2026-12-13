import test from "node:test";
import assert from "node:assert/strict";
import { mergeSplitReport, mergeSplitRows, parseMergeNote } from "./mergeSplitReport.js";

const S = "s1";
const log = (id, action, collection, docId, docNo, note, createdAt, more = {}) => ({ id, shopId: S, action, collection, docId, docNo, note, createdAt, byName: "ZZ Owner", ...more });
const auditLogs = [
  log("a1", "merge", "customers", "c2", "AL NOOR TRD", "MERGE -> AL NOOR · 3 DOCUMENT(S)", "2026-12-05T10:15:00"),
  log("a2", "split", "customers", "c1", "AL NOOR", "split -> Beta · 2 document(s)", "2026-12-07T09:05:00"),
  log("a3", "merge", "vendors", "v2", "GULF PARTS LLC", "merge -> Gulf Parts · 0 document(s)", "2026-11-20T16:40:00"),
  log("a4", "cancel", "salesInvoices", "si1", "SI-1", "", "2026-12-06T10:00:00"),
  log("a5", "merge", "customers", "cx", "Other shop", "merge -> X · 9 document(s)", "2026-12-06T10:00:00", { shopId: "other" }),
];
const masters = {
  customers: [
    { id: "c2", customerName: "AL NOOR TRD", mergedInto: "c1", mergedIntoName: "AL NOOR", mergedAt: "2026-12-05T10:15:00", mergedBy: "ZZ Owner" },
    // merged on another device: no audit row here
    { id: "c9", customerName: "OLD NAME", mergedInto: "c1", mergedIntoName: "AL NOOR", mergedAt: "2026-10-01T08:00:00", mergedBy: "Partner" },
    { id: "c1", customerName: "AL NOOR" },
  ],
  vendors: [{ id: "v2", vendorName: "GULF PARTS LLC", mergedInto: "v1", mergedIntoName: "Gulf Parts", mergedAt: "2026-11-20T16:40:00" }],
};

test("the note gives the kept party and the documents moved, in any case", () => {
  assert.deepEqual(parseMergeNote("merge -> Al Noor · 3 document(s)"), { to: "Al Noor", documents: 3 });
  assert.deepEqual(parseMergeNote("SPLIT -> A · B TRADING · 12 DOCUMENT(S)"), { to: "A · B TRADING", documents: 12 });
  assert.deepEqual(parseMergeNote("something else"), { to: "", documents: null });
});

test("merges and splits from the audit trail, newest first; a merge with no audit row comes from the master", () => {
  const rep = mergeSplitReport(auditLogs, masters, { shopId: S });
  assert.deepEqual(rep.rows.map((r) => [r.date, r.time, r.action, r.party, r.from, r.to, r.documents, r.by, r.source]), [
    ["2026-12-07", "09:05", "split", "customer", "AL NOOR", "Beta", 2, "ZZ Owner", "audit"],
    ["2026-12-05", "10:15", "merge", "customer", "AL NOOR TRD", "AL NOOR", 3, "ZZ Owner", "audit"],
    ["2026-11-20", "16:40", "merge", "vendor", "GULF PARTS LLC", "Gulf Parts", 0, "ZZ Owner", "audit"],
    ["2026-10-01", "08:00", "merge", "customer", "OLD NAME", "AL NOOR", null, "Partner", "master"],
  ]);
  assert.deepEqual(rep.totals, { merges: 3, splits: 1, documents: 5 });
});

test("filters: dates, action, party type; nothing is an empty report", () => {
  assert.deepEqual(mergeSplitReport(auditLogs, masters, { shopId: S, from: "2026-12-01", to: "2026-12-31" }).rows.map((r) => r.from), ["AL NOOR", "AL NOOR TRD"]);
  assert.deepEqual(mergeSplitReport(auditLogs, masters, { shopId: S, action: "split" }).totals, { merges: 0, splits: 1, documents: 2 });
  assert.deepEqual(mergeSplitReport(auditLogs, masters, { shopId: S, party: "vendor" }).rows.map((r) => r.from), ["GULF PARTS LLC"]);
  assert.deepEqual(mergeSplitReport(null), { rows: [], totals: { merges: 0, splits: 0, documents: 0 } });
});

test("rows for print and Excel", () => {
  const rows = mergeSplitRows(mergeSplitReport(auditLogs, masters, { shopId: S }));
  assert.deepEqual(rows[1], ["07/12/2026", "09:05", "Split", "Customer", "AL NOOR", "Beta", "2", "ZZ Owner"]);
  assert.deepEqual(rows[4], ["01/10/2026", "08:00", "Merge", "Customer", "OLD NAME", "AL NOOR", "", "Partner"]);
  assert.deepEqual(rows[5], ["Total", "", "3 merge(s), 1 split(s)", "", "", "", "5", ""]);
});
