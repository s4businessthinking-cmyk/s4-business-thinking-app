// Receiving into a branch company file also writes that file's purchase invoice and the inter-company journals.
// Only the owner may write those (the branch file's own documents, and journals need accountVouchers on the server),
// so a staff receiver's receipt is kept pending and the owner's device posts it when Branch Transfer opens.

/**
 * What a receipt does about the branch company file: "none" (no accepted goods, company files off, or the branch has
 * no file of its own), "post" now (the owner), or "defer" to the owner (staff).
 */
export function interCompanyPostStep({ childShopId = "", hqShopId = "", acceptedTotal = 0, companyFileOn = true, isOwner = false } = {}) {
  if (!(Number(acceptedTotal) > 0) || !companyFileOn) return "none";
  const child = String(childShopId || "").trim();
  if (!child || child === hqShopId) return "none";
  return isOwner ? "post" : "defer";
}

/** The receipts still waiting for the owner to post them into a branch company file: [{ transfer, receipt }]. */
export function pendingInterCompanyReceipts(transfers = []) {
  const out = [];
  (transfers || []).forEach((transfer) => {
    if (!transfer?.id || transfer.isDeleted) return;
    (transfer.receipts || []).forEach((receipt) => {
      if (receipt?.interCompanyPending === true && String(receipt.interCompanyChildShopId || "").trim()) {
        out.push({ transfer, receipt });
      }
    });
  });
  return out;
}

/** The receipt once posted: no longer pending, with the ids of what was written. */
export function markInterCompanyPosted(receipt, { invoiceId = null, hqJournalId = null, senderJournalId = null } = {}, at = "") {
  return {
    ...receipt,
    interCompanyPending: false,
    interCompanyPostedAt: at,
    interCompanyPurchaseInvoiceId: invoiceId || receipt?.interCompanyPurchaseInvoiceId || null,
    interCompanyJournalId: hqJournalId || receipt?.interCompanyJournalId || null,
    senderInterCompanyJournalId: senderJournalId || receipt?.senderInterCompanyJournalId || null,
  };
}

/**
 * The patch that marks a posted receipt on its receipt record, or null when this device does not hold that record
 * (with its shop) yet: a patch then would reach the server as a record without a shop, which is refused. The
 * transfer's own copy of the receipt is what the owner's pass reads, so it carries the posted state either way.
 */
export function receiptRecordPatch(record, posted) {
  if (!record || !String(record.shopId || "").trim() || !posted) return null;
  return {
    interCompanyPending: false,
    interCompanyPostedAt: posted.interCompanyPostedAt,
    interCompanyPurchaseInvoiceId: posted.interCompanyPurchaseInvoiceId,
    interCompanyJournalId: posted.interCompanyJournalId,
    senderInterCompanyJournalId: posted.senderInterCompanyJournalId,
  };
}
