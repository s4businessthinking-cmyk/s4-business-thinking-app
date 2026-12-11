import { offlineCreate } from "../offline/offlineRepository";

export const AUDIT_ACTIONS = {
  create: { bn: "তৈরি", en: "Created", color: "#16a34a" },
  edit: { bn: "এডিট", en: "Edited", color: "#2563eb" },
  cancel: { bn: "বাতিল", en: "Cancelled", color: "#f59e0b" },
  delete: { bn: "মুছে ফেলা", en: "Deleted", color: "#dc2626" },
  receive: { bn: "রিসিভ", en: "Received", color: "#0e7490" },
  opening: { bn: "ওপেনিং", en: "Opening", color: "#7c3aed" },
  import: { bn: "ইমপোর্ট", en: "Imported", color: "#0891b2" },
  docsAttached: { bn: "ডকুমেন্ট লাগানো", en: "Docs attached", color: "#4f46e5" },
  closureRequested: { bn: "বন্ধের অনুরোধ", en: "Closure requested", color: "#d97706" },
  closureApproved: { bn: "বন্ধ অনুমোদিত", en: "Closure approved", color: "#059669" },
  returned: { bn: "ফেরত", en: "Returned", color: "#db2777" },
  presented: { bn: "প্রেজেন্ট", en: "Presented", color: "#0f766e" },
  yearEnd: { bn: "বছর শেষ", en: "Year end", color: "#6d28d9" },
  yearReopen: { bn: "বছর খোলা", en: "Year reopen", color: "#9333ea" },
  approved: { bn: "অনুমোদিত", en: "Approved", color: "#15803d" },
  rejected: { bn: "অনুমোদন হয়নি", en: "Rejected", color: "#b91c1c" },
};

export const AUDIT_COLLECTION_LABELS = {
  salesInvoices: { bn: "সেলস ইনভয়েস", en: "Sales Invoice" },
  quotations: { bn: "কোটেশন", en: "Quotation" },
  deliveryNotes: { bn: "ডেলিভারি নোট", en: "Delivery Note" },
  purchaseInvoices: { bn: "পারচেজ ইনভয়েস", en: "Purchase Invoice" },
  salesReceipts: { bn: "রিসিট", en: "Receipt" },
  purchasePayments: { bn: "পেমেন্ট ভাউচার", en: "Payment Voucher" },
  salesReturns: { bn: "সেলস রিটার্ন", en: "Sales Return" },
  purchaseReturns: { bn: "পারচেজ রিটার্ন", en: "Purchase Return" },
  stockAdjustments: { bn: "স্টক সমন্বয়", en: "Stock Adjustment" },
  locationMoves: { bn: "লোকেশন ট্রান্সফার", en: "Location Transfer" },
  accountVouchers: { bn: "জার্নাল / কন্ট্রা", en: "Journal / Contra" },
  purchaseOrders: { bn: "পারচেজ অর্ডার", en: "Purchase Order" },
  salesOrders: { bn: "সেলস অর্ডার", en: "Sales Order" },
  goodsReceipts: { bn: "মাল গ্রহণ (DN Received)", en: "Delivery Note (Received)" },
  warrantyClaims: { bn: "ওয়ারেন্টি ক্লেইম", en: "Warranty Claim" },
  employees: { bn: "কর্মচারী", en: "Employee" },
  employeeDocs: { bn: "কর্মচারীর ডকুমেন্ট", en: "Employee Document" },
  attendance: { bn: "হাজিরা", en: "Attendance" },
  bankReconciliations: { bn: "ব্যাংক মেলানো", en: "Bank Reconciliation" },
  jobOrders: { bn: "জব অর্ডার", en: "Job Order" },
  partners: { bn: "পার্টনার", en: "Partner" },
  partnerEntries: { bn: "পার্টনারের লেনদেন", en: "Partner Entry" },
  partnerDocs: { bn: "পার্টনারের ডকুমেন্ট", en: "Partner Document" },
  reminders: { bn: "রিমাইন্ডার", en: "Reminder" },
  expenses: { bn: "খরচ", en: "Expense" },
  branchTransfers: { bn: "ব্রাঞ্চ ট্রান্সফার", en: "Branch Transfer" },
  products: { bn: "পণ্য", en: "Product" },
  vendors: { bn: "ভেন্ডর", en: "Vendor" },
  customers: { bn: "কাস্টমার", en: "Customer" },
  shops: { bn: "দোকানের সেটিং", en: "Shop settings" },
  securityCheques: { bn: "সিকিউরিটি চেক", en: "Security Cheque" },
};

// Logs saved before "collection" was kept as-is hold it in capitals (PURCHASEPAYMENTS); map back to the key.
const AUDIT_COLLECTION_BY_UPPER = new Map(Object.keys(AUDIT_COLLECTION_LABELS).map((k) => [k.toUpperCase(), k]));
export function auditCollectionKey(value) {
  const raw = String(value || "");
  return AUDIT_COLLECTION_BY_UPPER.get(raw.toUpperCase()) || raw;
}

// capsSavedText used to uppercase action (EDIT / DOCSATTACHED); some writers also used "update".
const AUDIT_ACTION_BY_LOWER = new Map(
  Object.keys(AUDIT_ACTIONS).map((k) => [k.toLowerCase(), k])
);
export function auditActionKey(value) {
  const raw = String(value || "").trim().toLowerCase();
  if (raw === "update") return "edit";
  return AUDIT_ACTION_BY_LOWER.get(raw) || raw;
}

// Never throws: a failed log must not block the action it records.
export async function logAudit({ shopId, user, profile, action, collection, docId = "", docNo = "", amount = null, note = "" }) {
  if (!shopId || !user?.uid) return;
  try {
    await offlineCreate("auditLogs", {
      shopId,
      action,
      collection,
      docId: String(docId || ""),
      docNo: String(docNo || ""),
      amount: amount == null || amount === "" ? null : Number(amount) || 0,
      note: String(note || ""),
      byUid: user.uid,
      byName: profile?.personName || profile?.name || user?.displayName || "",
      byRole: profile?.role || "",
      createdAt: new Date().toISOString(),
    });
  } catch (err) {
    console.warn("[S4 Audit] log failed", err);
  }
}
