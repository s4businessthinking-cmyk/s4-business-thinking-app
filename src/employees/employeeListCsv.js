// Employee list for Excel: one row per employee of the master, every column a plain value so the file can be sorted
// and filtered. Headers are fixed English. The screen passes the list it is showing, so its search and the
// 'employees who left' switch apply. Salary columns only for a user allowed to see salaries.

const txt = (v) => String(v ?? "").replace(/\s+/g, " ").trim();
const day = (v) => txt(v).slice(0, 10);
const amt = (v) => { const n = parseFloat(String(v ?? "").replace(/,/g, "")) || 0; return n ? n.toFixed(2) : ""; };

const COLS = [
  ["Code", (e) => txt(e.code)], ["Name", (e) => txt(e.name)], ["Designation", (e) => txt(e.designation)], ["Department", (e) => txt(e.department)],
  ["Status", (e) => (e.status === "inactive" ? "Left" : "Working")], ["Mobile", (e) => txt(e.mobile)], ["Email", (e) => txt(e.email)],
  ["Nationality", (e) => txt(e.nationality || e.nationalityCode)], ["Gender", (e) => txt(e.gender)], ["Date of birth", (e) => day(e.dob)],
  ["Joined", (e) => day(e.joinDate)], ["Left", (e) => day(e.leftDate)], ["Contract type", (e) => txt(e.contractType)], ["Contract end", (e) => day(e.contractEnd)],
  ["Passport No", (e) => txt(e.passportNo)], ["Passport expiry", (e) => day(e.passportExpiry)], ["Visa No", (e) => txt(e.visaNo)], ["Visa expiry", (e) => day(e.visaExpiry)],
  ["Resident ID No", (e) => txt(e.residentIdNo)], ["Resident ID expiry", (e) => day(e.residentIdExpiry)], ["Local ID No", (e) => txt(e.localIdNo)],
  ["Work permit No", (e) => txt(e.workPermitNo)], ["Work permit expiry", (e) => day(e.workPermitExpiry)],
  ["Present address", (e) => txt(e.presentAddress)], ["Emergency contact", (e) => txt(e.emergencyName)], ["Emergency mobile", (e) => txt(e.emergencyPhone)],
  ["Note", (e) => txt(e.note)],
];
const PAY_COLS = [["Pay method", (e) => txt(e.payMethod)], ["Bank", (e) => txt(e.bankName)], ["Bank account", (e) => txt(e.bankAccount)]];

/**
 * employees: the rows to export. grossOf(e): the gross monthly salary, used only with canSeeSalary.
 * -> [header, ...rows], by name; deleted rows left out.
 */
export function employeeListRows(employees, { canSeeSalary = false, grossOf = null } = {}) {
  const cols = [...COLS, ...(canSeeSalary ? [["Gross monthly salary", (e) => amt(grossOf ? grossOf(e) : 0)], ...PAY_COLS] : [])];
  const list = (employees || []).filter((e) => e && !e.isDeleted && !e.deleted && txt(e.name))
    .sort((a, b) => txt(a.name).localeCompare(txt(b.name), undefined, { sensitivity: "base" }));
  return [cols.map(([label]) => label), ...list.map((e) => cols.map(([, get]) => get(e)))];
}

const cell = (v) => { const s = String(v ?? ""); return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
/** The CSV text (UTF-8 with BOM, CRLF) Excel opens directly. */
export const employeeListCsv = (employees, opts) => "﻿" + employeeListRows(employees, opts).map((r) => r.map(cell).join(",")).join("\r\n");
export const employeeListFileName = (dayIso = "") => `employees${dayIso ? `-${dayIso}` : ""}.csv`;
