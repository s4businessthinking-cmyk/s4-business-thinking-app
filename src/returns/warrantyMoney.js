// Money on a company guarantee claim goes through the standard returns (returnsPost.js), never by writing a bill's amountPaid.
// - customer gets money back -> Sales Return on the claim's linked sales bill (the unit comes back into stock)
// - company takes the unit back and pays -> Purchase Return on a purchase bill of that company that holds the product
//   (the unit goes out of stock again, so a claim with both nets to zero)
// A replacement with no money stays a stock movement on the claim itself (stockMovements.js addWarrantyClaims).
import { RETURNABLE_STATUSES, returnedQtyByLine } from "./returnsDomain.js";
import { isBranchTransferBill } from "../branch-transfer/branchTransferDomain.js";
import { lineValue } from "./returnsPost.js";
import { offlineGetById, offlinePatch } from "../offline/offlineRepository";

const n2 = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const r2 = (v) => Math.round((n2(v) + Number.EPSILON) * 100) / 100;
const lc = (v) => String(v || "").trim().toLowerCase();
const VAT_KEY = { sales: "vatAmt", purchase: "taxAmt" };

const liveDoc = (d) => !!d && !d.isDeleted && !d.deleted && d.status !== "cancelled";

/** The live return already made for this claim on that side (sales | purchase), or null. */
export function claimLinkedReturn(returns, claim) {
  if (!claim?.id) return null;
  return (returns || []).find((r) => liveDoc(r) && r.warrantyClaimId === claim.id) || null;
}

/**
 * Return lines for the claim's product and qty on one bill: oldest lines first, each capped at what is still
 * returnable. -> { picked, total, totalVat } or { error: NO_BILL | BILL_NOT_RETURNABLE | NO_LINE | OVER_QTY, returnable }
 */
export function warrantyReturnLines({ kind, claim, invoice, returns = [] }) {
  if (!invoice) return { error: "NO_BILL" };
  if (invoice.isDeleted || invoice.deleted || !RETURNABLE_STATUSES.includes(invoice.status) || isBranchTransferBill(invoice)) return { error: "BILL_NOT_RETURNABLE" };
  const want = n2(claim?.qty);
  const already = returnedQtyByLine(returns, invoice.id);
  const lines = (invoice.items || [])
    .map((it, idx) => ({ it, idx, returnable: Math.max(0, r2(n2(it.qty) - (already.get(idx) || 0))) }))
    .filter((l) => l.it.productId && l.it.productId === claim?.productId);
  if (!lines.length) return { error: "NO_LINE" };
  const returnable = r2(lines.reduce((t, l) => t + l.returnable, 0));
  if (!(want > 0) || want > returnable + 1e-9) return { error: "OVER_QTY", returnable };
  let left = want;
  const picked = [];
  for (const l of lines) {
    if (left <= 1e-9) break;
    const qty = Math.min(left, l.returnable);
    if (!(qty > 0)) continue;
    picked.push({ it: l.it, idx: l.idx, qty, ...lineValue(invoice, l.idx, qty, VAT_KEY[kind]) });
    left = r2(left - qty);
  }
  return {
    picked,
    total: r2(picked.reduce((t, l) => t + l.amount, 0)),
    totalVat: r2(picked.reduce((t, l) => t + l.vat, 0)),
  };
}

/** Purchase bills of the claim's company that still hold the claim's product with enough returnable qty, newest first. */
export function warrantyVendorBills({ claim, invoices = [], returns = [] }) {
  const name = lc(claim?.vendorName);
  return (invoices || [])
    .filter((inv) => (claim?.vendorId ? inv?.vendorId === claim.vendorId : !!name && lc(inv?.vendorName) === name))
    .map((invoice) => ({ invoice, lines: warrantyReturnLines({ kind: "purchase", claim, invoice, returns }) }))
    .filter((x) => !x.lines.error)
    .sort((a, b) => String(b.invoice.invoiceDate || "").localeCompare(String(a.invoice.invoiceDate || "")))
    .map(({ invoice, lines }) => ({ invoice, total: lines.total }));
}

/** Fields that tie a return to its claim (stored on the return). */
export const warrantyReturnLink = (claim) => ({ warrantyClaimId: claim.id, warrantyClaimNo: claim.claimNo || "" });

/**
 * A claim must not both take the customer's unit back into stock (Sales Return) and bring in the company's new unit
 * (replaced), unless the old unit is recorded as leaving to the company (Purchase Return of the same claim) - else stock
 * ends one too high. action: "replace" | "salesReturn". -> "" when allowed, else
 * CUSTOMER_REFUNDED (replace blocked) | ALREADY_REPLACED (sales return blocked).
 */
export function claimStockConflict({ action, claim, salesReturns = [], purchaseReturns = [] }) {
  if (claimLinkedReturn(purchaseReturns, claim)) return "";
  if (action === "replace" && claimLinkedReturn(salesReturns, claim)) return "CUSTOMER_REFUNDED";
  if (action === "salesReturn" && (claim?.status === "replaced" || claim?.status === "delivered")) return "ALREADY_REPLACED";
  return "";
}

/**
 * After a claim's Sales / Purchase Return is cancelled: clears salesReturnId/No or purchaseReturnId/No on its claim when
 * they still point at that return (null, not removed, so the cloud copy clears too). -> the updated claim, or null.
 */
export async function clearClaimReturnLink(kind, ret, { user = null } = {}) {
  if (!ret?.warrantyClaimId) return null;
  const idKey = kind === "sales" ? "salesReturnId" : "purchaseReturnId";
  const noKey = kind === "sales" ? "salesReturnNo" : "purchaseReturnNo";
  const stored = await offlineGetById("warrantyClaims", ret.warrantyClaimId).catch(() => null);
  const claim = stored?.data ? { ...stored.data, id: ret.warrantyClaimId } : null;
  if (!claim || claim[idKey] !== ret.id) return null;
  const nowIso = new Date().toISOString();
  const patch = { [idKey]: null, [noKey]: "", updatedAt: nowIso, updatedBy: user?.uid || "" };
  await offlinePatch("warrantyClaims", claim.id, patch, claim);
  return { ...claim, ...patch };
}
