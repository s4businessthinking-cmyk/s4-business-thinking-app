import test from "node:test";
import assert from "node:assert/strict";
import { partyListCsv, partyListFileName, partyListRows } from "./partyListCsv.js";

const customers = [
  { id: "c2", customerName: "Beta, Trading", customerCode: "C-0002", status: "inactive", mobileNumber: "0502", creditLimit: "1,500", paymentTerms: "30", openingBalance: 250.5, discountPerc: "5" },
  { id: "c1", customerName: "Al Noor", customerCode: "C-0001", customerType: "Garage", mobileNumber: "0501", address: "Shop 4\nAl Quoz", trnNumber: "100123", paymentType: "credit" },
  { id: "c3", customerName: "Gone", isDeleted: true },
];

test("customer list: one row per customer by name, plain values, deleted left out", () => {
  const rows = partyListRows("customer", customers);
  assert.deepEqual(rows[0].slice(0, 6), ["Code", "Customer Name", "Customer Type", "Status", "Contact Person", "Mobile"]);
  assert.equal(rows.length, 3);
  const col = (r, name) => r[rows[0].indexOf(name)];
  assert.deepEqual([col(rows[1], "Customer Name"), col(rows[1], "Status"), col(rows[1], "Address"), col(rows[1], "TRN"), col(rows[1], "Credit Limit")], ["Al Noor", "active", "Shop 4 Al Quoz", "100123", ""]);
  assert.deepEqual([col(rows[2], "Code"), col(rows[2], "Status"), col(rows[2], "Credit Limit"), col(rows[2], "Credit Days"), col(rows[2], "Opening Balance"), col(rows[2], "Discount %")], ["C-0002", "inactive", "1500.00", "30", "250.50", "5"]);
});

test("supplier list has its own columns; the CSV quotes a comma and starts with a BOM", () => {
  const rows = partyListRows("vendor", [{ id: "v1", vendorName: "Gulf Parts", vendorCode: "V-0001", category: "Filters", openingBalance: "80" }]);
  assert.deepEqual(rows[0].slice(0, 4), ["Code", "Supplier Name", "Category", "Status"]);
  assert.equal(rows[0].includes("Discount %"), false);
  assert.deepEqual(rows[1].slice(0, 4), ["V-0001", "Gulf Parts", "Filters", "active"]);
  const csv = partyListCsv("customer", customers);
  assert.equal(csv.charCodeAt(0), 0xfeff);
  assert.equal(csv.includes('"Beta, Trading"'), true);
  assert.equal(csv.split("\r\n").length, 3);
  assert.deepEqual([partyListFileName("customer", "2026-12-13"), partyListFileName("vendor")], ["customer-list-2026-12-13.csv", "supplier-list.csv"]);
  assert.deepEqual(partyListRows("customer", null).length, 1);
});
