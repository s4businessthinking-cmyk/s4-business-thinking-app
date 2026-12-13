// Address Book: one list of everyone the shop deals with - customers, suppliers and employees from their masters,
// plus the shop's own other contacts (bank officer, transport, landlord ...), kept on the shop record as
// shop.addressBook: [{ id, name, company, mobile, phone, email, address, note }].
// The masters stay the place to change a customer / supplier / employee; only other contacts are edited here.

const txt = (v) => String(v ?? "").replace(/\s+/g, " ").trim();
const live = (r) => r && !r.isDeleted && !r.deleted;
const place = (...parts) => parts.map(txt).filter(Boolean).join(", ");

export const CONTACT_KINDS = ["customer", "vendor", "employee", "other"];
export const MAX_CONTACTS = 500;

/** Saved other contacts cleaned: named rows only, trimmed, an id each, at most 500. */
export function normalizeContacts(list) {
  const out = [];
  const seen = new Set();
  (Array.isArray(list) ? list : []).forEach((c, i) => {
    const name = txt(c?.name).slice(0, 80);
    if (!name || out.length >= MAX_CONTACTS) return;
    let id = txt(c?.id) || `ab-${i + 1}`;
    while (seen.has(id)) id = `${id}-x`;
    seen.add(id);
    out.push({ id, name, company: txt(c?.company).slice(0, 80), mobile: txt(c?.mobile).slice(0, 30), phone: txt(c?.phone).slice(0, 30),
      email: txt(c?.email).slice(0, 80), address: txt(c?.address).slice(0, 200), note: txt(c?.note).slice(0, 200) });
  });
  return out;
}

/** A contact added or changed in the saved list -> { list } or { error: "name" | "full" }. */
export function upsertContact(list, contact, newId = "") {
  const cur = normalizeContacts(list);
  if (!txt(contact?.name)) return { error: "name" };
  const id = txt(contact?.id);
  if (id && cur.some((c) => c.id === id)) return { list: normalizeContacts(cur.map((c) => (c.id === id ? { ...c, ...contact, id } : c))) };
  if (cur.length >= MAX_CONTACTS) return { error: "full" };
  return { list: normalizeContacts([...cur, { ...contact, id: newId || `ab-${Date.now().toString(36)}` }]) };
}
export const removeContact = (list, id) => normalizeContacts(list).filter((c) => c.id !== id);

/**
 * Every contact as one row, by name: { kind, id, name, code, company, mobile, phone, email, address, trn, note }.
 * A list left out (null) is a kind the user may not see.
 */
export function addressBookRows({ customers = null, vendors = null, employees = null, contacts = [], shopId = "" } = {}) {
  const mine = (r) => live(r) && (!shopId || !r.shopId || r.shopId === shopId);
  const party = (kind, nameKey, codeKey) => (p) => ({
    kind, id: p.id, name: txt(p[nameKey]), code: txt(p[codeKey]), company: txt(p.contactPerson),
    mobile: txt(p.mobileNumber || p.whatsappNumber), phone: txt(p.phoneNumber), email: txt(p.email),
    address: place(p.address, p.area, p.city, p.emirate, p.country), trn: txt(p.trnNumber), note: txt(p.notes),
  });
  const rows = [
    ...(customers || []).filter(mine).map(party("customer", "customerName", "customerCode")),
    ...(vendors || []).filter(mine).map(party("vendor", "vendorName", "vendorCode")),
    ...(employees || []).filter(mine).map((e) => ({ kind: "employee", id: e.id, name: txt(e.name), code: txt(e.code), company: txt(e.designation),
      mobile: txt(e.mobile), phone: txt(e.emergencyPhone), email: txt(e.email), address: place(e.address, e.city), trn: "", note: txt(e.department) })),
    ...normalizeContacts(contacts).map((c) => ({ kind: "other", id: c.id, name: c.name, code: "", company: c.company, mobile: c.mobile, phone: c.phone,
      email: c.email, address: c.address, trn: "", note: c.note })),
  ].filter((r) => r.name);
  return rows.sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: "base" }) || CONTACT_KINDS.indexOf(a.kind) - CONTACT_KINDS.indexOf(b.kind));
}

/** Rows of a kind ("" = all) matching every word typed, in any of the columns; digits also match a number written with spaces or dashes. */
export function filterContacts(rows, query = "", kind = "") {
  const words = txt(query).toLowerCase().split(" ").filter(Boolean);
  return (rows || []).filter((r) => {
    if (kind && r.kind !== kind) return false;
    if (!words.length) return true;
    const hay = [r.name, r.code, r.company, r.mobile, r.phone, r.email, r.address, r.trn, r.note].join(" ").toLowerCase();
    const digits = `${r.mobile} ${r.phone}`.replace(/[^\d ]/g, "");
    return words.every((w) => hay.includes(w) || (/^\d+$/.test(w) && digits.replace(/ /g, "").includes(w)));
  });
}

export const KIND_LABEL = { customer: "Customer", vendor: "Supplier", employee: "Employee", other: "Other" };
export const ADDRESS_BOOK_COLS = ["Type", "Name", "Code", "Company / Contact", "Mobile", "Phone", "Email", "Address", "TRN", "Note"];
/** [header, ...rows] of plain values for print and Excel. */
export const addressBookTable = (rows) => [ADDRESS_BOOK_COLS, ...(rows || []).map((r) => [KIND_LABEL[r.kind] || r.kind, r.name, r.code, r.company, r.mobile, r.phone, r.email, r.address, r.trn, r.note])];
export const addressBookCounts = (rows) => Object.fromEntries(CONTACT_KINDS.map((k) => [k, (rows || []).filter((r) => r.kind === k).length]));
