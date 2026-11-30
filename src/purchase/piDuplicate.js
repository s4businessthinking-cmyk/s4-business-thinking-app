// Duplicate supplier bill: the same supplier, the same supplier invoice no and the same date is one bill, entered once.
// Shared by the early warning (as soon as the bill header is filled in) and the save check, so both match alike.

export const piDupKey = (v) => String(v || "").trim().toLowerCase().replace(/\s+/g, " ");

/** The header the warning is about, or "" until supplier, supplier invoice no and date are all filled in. */
export function piDuplicateHeaderKey(form) {
  const supNo = piDupKey(form?.supplierInvoiceNo);
  const vendor = form?.vendorId || piDupKey(form?.vendorName);
  const day = String(form?.invoiceDate || "").slice(0, 10);
  return supNo && vendor && day ? `${vendor}|${supNo}|${day}` : "";
}

/**
 * Live bills (not cancelled or deleted, other than `exceptId`) of the same supplier with the same supplier invoice no.
 * -> { sameDay: the one on the same date (cannot be saved again) or null, other: one on another date or null }.
 */
export function findPiDuplicates(form, invoices = [], exceptId = null) {
  const supNo = piDupKey(form?.supplierInvoiceNo);
  if (!supNo) return { sameDay: null, other: null };
  const day = String(form?.invoiceDate || "").slice(0, 10);
  const vendorName = piDupKey(form?.vendorName);
  const sameVendor = (inv) => (form?.vendorId && inv.vendorId === form.vendorId) || (!!vendorName && piDupKey(inv.vendorName) === vendorName);
  const same = (invoices || []).filter((inv) => inv && inv.id !== exceptId && inv.status !== "cancelled" && !inv.isDeleted && !inv.deleted
    && sameVendor(inv) && piDupKey(inv.supplierInvoiceNo) === supNo);
  const sameDay = same.find((inv) => String(inv.invoiceDate || "").slice(0, 10) === day) || null;
  return { sameDay, other: sameDay ? null : same[0] || null };
}

/**
 * Save check: a bill that matches one already entered is never saved.
 * -> { kind: "sameDay" | "otherDay" (same supplier + supplier invoice no) | "lookalike" (no supplier invoice no,
 *    same supplier + date + amount), match } or null.
 */
export function piSaveDuplicate(form, invoices = [], exceptId = null) {
  if (piDupKey(form?.supplierInvoiceNo)) {
    const { sameDay, other } = findPiDuplicates(form, invoices, exceptId);
    if (sameDay) return { kind: "sameDay", match: sameDay };
    if (other) return { kind: "otherDay", match: other };
    return null;
  }
  const day = String(form?.invoiceDate || "").slice(0, 10);
  const vendorName = piDupKey(form?.vendorName);
  const total = Number(form?.grandTotal) || 0;
  const match = (invoices || []).find((inv) => inv && inv.id !== exceptId && inv.status !== "cancelled" && !inv.isDeleted && !inv.deleted
    && ((form?.vendorId && inv.vendorId === form.vendorId) || (!!vendorName && piDupKey(inv.vendorName) === vendorName))
    && String(inv.invoiceDate || "").slice(0, 10) === day
    && Math.abs((Number(inv.grandTotal) || 0) - total) < 0.01) || null;
  return match ? { kind: "lookalike", match } : null;
}
