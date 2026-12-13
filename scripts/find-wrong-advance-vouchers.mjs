// Read-only: lists refund vouchers that were created for returns kept as an advance (fault fixed in b4e89e5).
// It only reads the file given and prints; it does not connect to a shop and writes nothing.
//
//   node scripts/find-wrong-advance-vouchers.mjs <export.json>
//
// <export.json>: a JSON export / backup of the shop that holds salesReturns, purchaseReturns, salesReceipts and
// purchasePayments (arrays or id maps, at any depth). Cancel the listed vouchers by hand in the app after checking.
import { readFileSync } from "node:fs";
import { collectionsFrom, wrongAdvanceVouchers } from "../src/returns/advanceRefundAudit.js";

const file = process.argv[2];
if (!file) {
  console.error("Usage: node scripts/find-wrong-advance-vouchers.mjs <export.json>");
  process.exit(2);
}
let root;
try {
  root = JSON.parse(readFileSync(file, "utf8"));
} catch (error) {
  console.error(`Cannot read ${file} as JSON: ${error.message}`);
  process.exit(2);
}
const data = collectionsFrom(root);
const missing = ["salesReturns", "purchaseReturns", "salesReceipts", "purchasePayments"].filter((name) => !data[name]);
if (missing.length === 4) {
  console.error("None of salesReturns / purchaseReturns / salesReceipts / purchasePayments found in this file.");
  process.exit(2);
}
if (missing.length) console.log(`Not in the file (treated as empty): ${missing.join(", ")}`);
const rows = wrongAdvanceVouchers(data);
console.log(`Returns read: ${(data.salesReturns || []).length} sales, ${(data.purchaseReturns || []).length} purchase`);
if (!rows.length) {
  console.log("No refund voucher found on a return kept as advance.");
} else {
  console.log(`${rows.length} refund voucher(s) on returns kept as advance:`);
  rows.forEach((r) => console.log(`  ${r.returnDate}  ${r.kind.padEnd(8)}  ${String(r.returnNo).padEnd(10)}  ${String(r.voucherNo).padEnd(10)}  ${r.voucherAmount.toFixed(2).padStart(12)}  ${r.party}`));
}
