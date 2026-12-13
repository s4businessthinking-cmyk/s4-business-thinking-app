import test from "node:test";
import assert from "node:assert/strict";
import { addressBookCounts, addressBookRows, addressBookTable, filterContacts, normalizeContacts, removeContact, upsertContact } from "./addressBook.js";

const customers = [
  { id: "c1", shopId: "s1", customerName: "Al Noor Garage", customerCode: "C-0001", contactPerson: "Salim", mobileNumber: "050 111 2233", email: "noor@x.test", address: "Shop 4", area: "Mussafah", city: "Abu Dhabi", trnNumber: "1000" },
  { id: "c2", shopId: "s1", customerName: "Deleted One", isDeleted: true },
  { id: "c3", shopId: "s2", customerName: "Other Shop" },
];
const vendors = [{ id: "v1", shopId: "s1", vendorName: "Gulf Parts", vendorCode: "V-0001", phoneNumber: "02-5550000" }];
const employees = [{ id: "e1", shopId: "s1", name: "Babu", code: "E-1", designation: "Helper", mobile: "0559998877", department: "Store" }];
const contacts = [{ id: "ab-1", name: " Rahim  Transport ", company: "RT", mobile: "0501234567", note: "Pickup" }, { name: "" }];

test("one list from the masters and the shop's own contacts, by name; deleted and other shops left out", () => {
  const rows = addressBookRows({ customers, vendors, employees, contacts, shopId: "s1" });
  assert.deepEqual(rows.map((r) => [r.kind, r.name, r.code, r.mobile || r.phone]), [
    ["customer", "Al Noor Garage", "C-0001", "050 111 2233"],
    ["employee", "Babu", "E-1", "0559998877"],
    ["vendor", "Gulf Parts", "V-0001", "02-5550000"],
    ["other", "Rahim Transport", "", "0501234567"],
  ]);
  assert.equal(rows[0].address, "Shop 4, Mussafah, Abu Dhabi");
  assert.deepEqual(addressBookCounts(rows), { customer: 1, vendor: 1, employee: 1, other: 1 });
  // a kind the user may not see is simply not passed
  assert.deepEqual(addressBookRows({ customers, vendors: null, employees: null, contacts: [], shopId: "s1" }).map((r) => r.kind), ["customer"]);
});

test("search matches every word in any column and a phone number typed without spaces; kind filter", () => {
  const rows = addressBookRows({ customers, vendors, employees, contacts, shopId: "s1" });
  assert.deepEqual(filterContacts(rows, "noor mussafah").map((r) => r.id), ["c1"]);
  assert.deepEqual(filterContacts(rows, "0501112233").map((r) => r.id), ["c1"]);
  assert.deepEqual(filterContacts(rows, "025550").map((r) => r.id), ["v1"]);
  assert.deepEqual(filterContacts(rows, "", "employee").map((r) => r.id), ["e1"]);
  assert.deepEqual(filterContacts(rows, "pickup", "customer"), []);
  assert.deepEqual(addressBookTable(filterContacts(rows, "rahim"))[1], ["Other", "Rahim Transport", "", "RT", "0501234567", "", "", "", "", "Pickup"]);
});

test("own contacts: add, change, remove; a name is required; saved list is cleaned", () => {
  assert.deepEqual(normalizeContacts(contacts).map((c) => [c.id, c.name]), [["ab-1", "Rahim Transport"]]);
  assert.deepEqual(upsertContact(contacts, { name: " " }), { error: "name" });
  const added = upsertContact(contacts, { name: "Bank Officer", mobile: "0507" }, "ab-2").list;
  assert.deepEqual(added.map((c) => [c.id, c.name, c.mobile]), [["ab-1", "Rahim Transport", "0501234567"], ["ab-2", "Bank Officer", "0507"]]);
  const changed = upsertContact(added, { id: "ab-2", name: "Bank Officer", mobile: "0508", note: "ADCB" }).list;
  assert.deepEqual([changed.length, changed[1].mobile, changed[1].note], [2, "0508", "ADCB"]);
  assert.deepEqual(removeContact(changed, "ab-1").map((c) => c.id), ["ab-2"]);
  assert.equal(upsertContact(Array.from({ length: 500 }, (_, i) => ({ id: `x${i}`, name: `N${i}` })), { name: "One more" }).error, "full");
});
