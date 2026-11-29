import { isDocPayload } from "../utils/docFiles.js";

/** Single-slot legacy fields (first item mirrored for older builds). */
export const DOC_SINGLE_FIELDS = ["idFront", "idBack", "chequePhoto", "receiptFile", "signedReceiptCopy", "agreementFile", "returnEvidence"];

/** Multi-document lists (append many PDFs/images; each PDF keeps every page). */
export const DOC_LIST_FIELDS = ["receiptFiles", "signedReceiptCopies", "agreementFiles", "returnEvidenceFiles", "extraFiles"];

const LIST_TO_SINGLE = {
  receiptFiles: "receiptFile",
  signedReceiptCopies: "signedReceiptCopy",
  agreementFiles: "agreementFile",
  returnEvidenceFiles: "returnEvidence",
};

function asItem(raw, fileName = "") {
  if (!raw) return null;
  if (typeof raw === "object" && raw.file) {
    const file = String(raw.file || "");
    if (!isDocPayload(file)) return null;
    return { id: String(raw.id || `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`), file, fileName: String(raw.fileName || fileName || "") };
  }
  const file = String(raw);
  if (!isDocPayload(file)) return null;
  return { id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, file, fileName: String(fileName || "") };
}

/** Normalize docs so list fields are arrays and legacy singles stay filled from item[0]. */
export function normalizeSecurityChequeDocs(docs = {}, nameHints = {}) {
  const out = { ...(docs || {}) };
  for (const listKey of DOC_LIST_FIELDS) {
    const singleKey = LIST_TO_SINGLE[listKey];
    let list = Array.isArray(out[listKey]) ? out[listKey].map((x) => asItem(x)).filter(Boolean) : [];
    if (!list.length && singleKey && out[singleKey]) {
      const hint = nameHints[singleKey] || nameHints[`${singleKey}Name`] || "";
      const one = asItem(out[singleKey], hint);
      if (one) list = [one];
    }
    out[listKey] = list;
    if (singleKey) out[singleKey] = list[0]?.file || "";
  }
  for (const k of DOC_SINGLE_FIELDS) {
    if (Object.values(LIST_TO_SINGLE).includes(k)) continue;
    out[k] = isDocPayload(out[k]) ? out[k] : "";
  }
  return out;
}

export const hasSecurityChequeDocs = (docs = {}) => {
  const n = normalizeSecurityChequeDocs(docs);
  if (DOC_SINGLE_FIELDS.some((k) => !!n[k])) return true;
  return DOC_LIST_FIELDS.some((k) => Array.isArray(n[k]) && n[k].length > 0);
};
