// Shop-wide serial / IMEI uniqueness for live purchase and sales invoice lines.
// Normalization matches the client registry (reports/serialRegistry.js): ignore spaces/dashes/case.
import { fail } from "./errors.js";

const LIVE_BILL = new Set(["confirmed", "paid", "partial"]);
const SERIAL_COLLECTIONS = new Set(["salesInvoices", "purchaseInvoices"]);

export function normSerial(v) {
  return String(v || "")
    .toUpperCase()
    .replace(/[^0-9A-Z]/g, "");
}

export function splitSerials(text) {
  return String(text ?? "")
    .split(/[,;\n\r]+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

function isLiveBill(doc) {
  if (!doc || doc.isDeleted === true) return false;
  if (doc.docKind === "quotation" || doc.invoiceType === "delivery") return false;
  if (doc.internalTransfer || doc.sourceType === "branch_transfer") return false;
  return LIVE_BILL.has(String(doc.status || ""));
}

/** Collect normalized serials from a document's items[].serialNo. */
export function serialsFromDoc(doc) {
  const out = new Set();
  if (!isLiveBill(doc)) return out;
  for (const it of doc.items || []) {
    for (const s of splitSerials(it?.serialNo)) {
      const key = normSerial(s);
      if (key) out.add(key);
    }
  }
  return out;
}

/**
 * Fail if any live serial on `after` already appears on another live bill of the **same**
 * collection in this shop. Purchase then sale of the same IMEI is allowed; two live purchases
 * (or two live sales) of the same serial are not.
 */
export async function assertShopSerialsUnique({ shopId, collection, id, after, listDocs, logicalId }) {
  if (!SERIAL_COLLECTIONS.has(collection) || !shopId || !after) return;
  const mine = serialsFromDoc(after);
  if (!mine.size) return;

  // Also reject duplicates inside the same document's own lines.
  if (mine.size < [...(after.items || [])].reduce((n, it) => n + splitSerials(it?.serialNo).length, 0)) {
    fail("failed-precondition", "Duplicate Serial / IMEI values on the same bill.");
  }

  const rows = (await listDocs(collection, shopId)) || [];
  for (const row of rows) {
    const docId = typeof logicalId === "function" ? logicalId(row) : String(row.id || "");
    if (docId === id) continue;
    if (!isLiveBill(row.data)) continue;
    for (const key of serialsFromDoc(row.data)) {
      if (mine.has(key)) {
        fail(
          "failed-precondition",
          `Serial / IMEI "${key}" is already used on ${collection}/${docId} in this shop.`
        );
      }
    }
  }
}
