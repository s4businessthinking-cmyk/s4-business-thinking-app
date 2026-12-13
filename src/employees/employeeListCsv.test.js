import test from "node:test";
import assert from "node:assert/strict";
import { employeeListCsv, employeeListFileName, employeeListRows } from "./employeeListCsv.js";

const employees = [
  { id: "e2", name: "Rahim", code: "EMP-002", designation: "Helper", status: "inactive", leftDate: "2026-10-31T00:00:00Z", mobile: "0551", payMethod: "bank", bankName: "ADCB" },
  { id: "e1", name: "babu  Mia", code: "EMP-001", designation: "Sales, counter", department: "Shop", mobile: "0559998877", nationalityCode: "BD", joinDate: "2025-01-15", passportNo: "A123", visaExpiry: "2027-03-01", note: 'Says "hi"' },
  { id: "e3", name: "Gone", isDeleted: true },
  { id: "e4", name: "" },
];

test("employee list for Excel: by name, plain values, left / working, deleted and unnamed rows out", () => {
  const rows = employeeListRows(employees);
  assert.deepEqual(rows[0].slice(0, 7), ["Code", "Name", "Designation", "Department", "Status", "Mobile", "Email"]);
  assert.deepEqual(rows.slice(1).map((r) => [r[0], r[1], r[4]]), [["EMP-001", "babu Mia", "Working"], ["EMP-002", "Rahim", "Left"]]);
  const col = (label) => rows[0].indexOf(label);
  assert.deepEqual([rows[1][col("Nationality")], rows[1][col("Joined")], rows[1][col("Visa expiry")], rows[2][col("Left")]], ["BD", "2025-01-15", "2027-03-01", "2026-10-31"]);
  // no salary or bank columns without the permission
  assert.equal(rows[0].includes("Gross monthly salary") || rows[0].includes("Bank account"), false);
});

test("salary and bank columns only with the permission; CSV quotes commas and quotes", () => {
  const rows = employeeListRows(employees, { canSeeSalary: true, grossOf: (e) => (e.id === "e1" ? 2500 : 0) });
  const col = (label) => rows[0].indexOf(label);
  assert.deepEqual([rows[1][col("Gross monthly salary")], rows[2][col("Gross monthly salary")], rows[2][col("Bank")]], ["2500.00", "", "ADCB"]);
  const csv = employeeListCsv(employees);
  assert.ok(csv.startsWith("﻿Code,Name,"));
  assert.ok(csv.includes('"Sales, counter"') && csv.includes('"Says ""hi"""') && csv.includes("\r\n"));
  assert.equal(employeeListFileName("2026-12-13"), "employees-2026-12-13.csv");
});
