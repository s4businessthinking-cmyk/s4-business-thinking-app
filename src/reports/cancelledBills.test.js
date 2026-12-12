import test from "node:test";
import assert from "node:assert/strict";
import { cancelEntries, cancelledBills } from "./cancelledBills.js";

const S = "s1";
const si = (id, extra) => ({ id, shopId: S, status: "cancelled", invoiceNo: id, invoiceDate: "2026-11-01", customerName: "Al Noor", customerMobile: "0501112222", grandTotal: 105, totalVat: 5, amountPaid: 0, updatedAt: "2026-11-05T10:00:00.000Z", ...extra });
const log = (docId, at, by, extra = {}) => ({ id: `a-${docId}-${at}`, shopId: S, action: "cancel", collection: "salesInvoices", docId, createdAt: at, byName: by, byRole: "staff", ...extra });
const sales = [
  si("SI-1"),
  si("SI-2", { customerName: "Star Garage", customerMobile: "0559990000", grandTotal: 52.5, totalVat: 2.5, amountPaid: 52.5 }),
  si("SI-3", { cancelledAt: "2026-11-20T09:00:00.000Z", cancelledByName: "OWNER" }), // no log entry: what the bill carries
  si("SI-4", { status: "paid" }),
  si("SI-5", { docKind: "quotation" }),
  si("SI-6", { invoiceType: "delivery" }),
  si("SI-7", { source: "openingBalance" }),
  si("SI-8", { shopId: "other" }),
];
const logs = [
  log("SI-1", "2026-11-06T08:00:00.000Z", "Rafiq"),
  // logs saved in capitals by an older build still count; the latest cancel wins
  log("SI-2", "2026-11-07T08:00:00.000Z", "Karim", { action: "CANCEL", collection: "SALESINVOICES" }),
  log("SI-2", "2026-11-08T08:00:00.000Z", "Owner"),
  log("SI-1", "2026-11-09T08:00:00.000Z", "Rafiq", { action: "edit" }),
  log("PI-1", "2026-11-09T08:00:00.000Z", "Rafiq", { collection: "purchaseInvoices" }),
];

test("who and when come from the audit log's latest cancel; a bill without one uses its own fields", () => {
  assert.deepEqual([...cancelEntries(logs, "salesInvoices", S).entries()].map(([id, e]) => [id, e.by, e.at.slice(0, 10)]), [["SI-1", "Rafiq", "2026-11-06"], ["SI-2", "Owner", "2026-11-08"]]);
  const r = cancelledBills(sales, logs, { kind: "sales", shopId: S });
  assert.deepEqual(r.rows.map((x) => [x.no, x.party, x.by, x.fromAudit, x.cancelledDay, x.total, x.vat, x.net, x.paid]), [
    ["SI-3", "Al Noor", "OWNER", false, "2026-11-20", 105, 5, 100, 0],
    ["SI-2", "Star Garage", "Owner", true, "2026-11-08", 52.5, 2.5, 50, 52.5],
    ["SI-1", "Al Noor", "Rafiq", true, "2026-11-06", 105, 5, 100, 0],
  ]);
  assert.deepEqual(r.totals, { count: 3, total: 262.5, vat: 12.5, net: 250, paid: 52.5, withoutAudit: 1 });
  assert.deepEqual(r.byUser.map((u) => [u.by, u.count, u.total]), [["OWNER", 2, 157.5], ["Rafiq", 1, 105]]);
  assert.deepEqual(r.users, ["OWNER", "Rafiq"]);
});

test("the period is the day the bill was cancelled; party and user filters", () => {
  assert.deepEqual(cancelledBills(sales, logs, { kind: "sales", shopId: S, from: "2026-11-07", to: "2026-11-10" }).rows.map((x) => x.no), ["SI-2"]);
  assert.deepEqual(cancelledBills(sales, logs, { kind: "sales", shopId: S, party: "0501112222" }).rows.map((x) => x.no), ["SI-3", "SI-1"]);
  assert.deepEqual(cancelledBills(sales, logs, { kind: "sales", shopId: S, by: "owner" }).totals.count, 2);
  // a bill with neither a log entry nor cancel fields falls back to its last update
  assert.equal(cancelledBills([si("SI-9")], [], { kind: "sales", shopId: S }).rows[0].cancelledDay, "2026-11-05");
});

test("purchase bills: VAT from totalTax, supplier bill no searchable, branch-transfer bills left out", () => {
  const pi = (id, extra) => ({ id, shopId: S, status: "cancelled", invoiceNo: id, supplierInvoiceNo: "GULF-9", invoiceDate: "2026-11-02", vendorName: "Gulf Parts", grandTotal: 63, totalTax: 3, amountPaid: 63, ...extra });
  const r = cancelledBills([pi("PI-1"), pi("PI-2", { internalTransfer: true }), pi("PI-3", { sourceType: "branch_transfer" })], logs, { kind: "purchase", shopId: S, party: "gulf-9" });
  assert.deepEqual(r.rows.map((x) => [x.no, x.supplierNo, x.party, x.by, x.vat, x.net]), [["PI-1", "GULF-9", "Gulf Parts", "Rafiq", 3, 60]]);
});
