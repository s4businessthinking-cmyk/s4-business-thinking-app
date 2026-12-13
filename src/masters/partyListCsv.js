// Customer / Supplier list for Excel: one row per party of the master, every column a plain value so the file can
// be sorted, filtered and brought back in. Headers are fixed English; amounts are plain numbers (no thousands commas).
// The screen passes the list it is showing, so its search and status filters apply.

const n = (v) => parseFloat(String(v ?? "").replace(/,/g, "")) || 0;
const amt = (v) => (n(v) ? n(v).toFixed(2) : "");
const txt = (v) => String(v ?? "").replace(/\s+/g, " ").trim();

const COMMON_TAIL = [
  ["Contact Person", (p) => txt(p.contactPerson)], ["Mobile", (p) => txt(p.mobileNumber)], ["Phone", (p) => txt(p.phoneNumber)],
  ["WhatsApp", (p) => txt(p.whatsappNumber)], ["Email", (p) => txt(p.email)], ["Address", (p) => txt(p.address)], ["Area", (p) => txt(p.area)],
  ["City", (p) => txt(p.city)], ["Emirate", (p) => txt(p.emirate)], ["Country", (p) => txt(p.country)], ["TRN", (p) => txt(p.trnNumber)],
  ["Trade License", (p) => txt(p.tradeLicenseNumber)], ["Payment Type", (p) => txt(p.paymentType)], ["Credit Limit", (p) => amt(p.creditLimit)],
  ["Credit Days", (p) => (n(p.paymentTerms) ? String(n(p.paymentTerms)) : "")], ["Opening Balance", (p) => amt(p.openingBalance)],
];
const COLS = {
  customer: [["Code", (p) => txt(p.customerCode)], ["Customer Name", (p) => txt(p.customerName)], ["Customer Type", (p) => txt(p.customerType)], ["Status", (p) => txt(p.status || "active")],
    ...COMMON_TAIL, ["Discount %", (p) => (n(p.discountPerc) ? String(n(p.discountPerc)) : "")], ["Loyalty No", (p) => txt(p.loyaltyNo)], ["Notes", (p) => txt(p.notes)]],
  vendor: [["Code", (p) => txt(p.vendorCode)], ["Supplier Name", (p) => txt(p.vendorName)], ["Category", (p) => txt(p.category)], ["Status", (p) => txt(p.status || "active")],
    ...COMMON_TAIL, ["Notes", (p) => txt(p.notes)]],
};

/** kind: "customer" | "vendor". parties: the master rows to export. -> [header, ...rows], by name; deleted rows left out. */
export function partyListRows(kind, parties) {
  const cols = COLS[kind === "vendor" ? "vendor" : "customer"];
  const nameKey = kind === "vendor" ? "vendorName" : "customerName";
  const list = (parties || []).filter((p) => p && !p.isDeleted && !p.deleted)
    .sort((a, b) => String(a[nameKey] || "").localeCompare(String(b[nameKey] || "")));
  return [cols.map(([label]) => label), ...list.map((p) => cols.map(([, get]) => get(p)))];
}

const cell = (v) => { const s = String(v ?? ""); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
/** The CSV text (with a BOM so Excel reads Bangla / Arabic). */
export const partyListCsv = (kind, parties) => "﻿" + partyListRows(kind, parties).map((r) => r.map(cell).join(",")).join("\r\n");
export const partyListFileName = (kind, day = "") => `${kind === "vendor" ? "supplier" : "customer"}-list${day ? `-${day}` : ""}.csv`;
