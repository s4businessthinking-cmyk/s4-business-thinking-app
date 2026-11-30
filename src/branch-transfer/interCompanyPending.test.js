import assert from "node:assert/strict";
import test from "node:test";
import { interCompanyPostStep, markInterCompanyPosted, pendingInterCompanyReceipts, receiptRecordPatch } from "./interCompanyPending.js";

test("staff receiving into a branch company file defer; the owner posts now; no file, nothing to post", () => {
  const base = { childShopId: "hq-bf-b1", hqShopId: "hq", acceptedTotal: 5 };
  assert.equal(interCompanyPostStep({ ...base, isOwner: false }), "defer");
  assert.equal(interCompanyPostStep({ ...base, isOwner: true }), "post");
  // HQ-only branch stock (no company file of its own), company files off, or nothing accepted: unchanged, no posting.
  assert.equal(interCompanyPostStep({ ...base, childShopId: "", isOwner: false }), "none");
  assert.equal(interCompanyPostStep({ ...base, childShopId: "hq", isOwner: false }), "none");
  assert.equal(interCompanyPostStep({ ...base, companyFileOn: false, isOwner: false }), "none");
  assert.equal(interCompanyPostStep({ ...base, acceptedTotal: 0, isOwner: true }), "none");
});

test("the owner's pass finds pending receipts once; posted ones are not posted again", () => {
  const pending = { id: "r1", interCompanyPending: true, interCompanyChildShopId: "hq-bf-b1", lines: [] };
  const done = { id: "r0", interCompanyPurchaseInvoiceId: "pi-ic-r0" };
  const transfers = [
    { id: "t1", receipts: [done, pending] },
    { id: "t2", receipts: [{ id: "r2", interCompanyPending: true, interCompanyChildShopId: "" }] },
    { id: "t3", isDeleted: true, receipts: [{ ...pending, id: "r3" }] },
    { id: "t4" },
  ];
  const found = pendingInterCompanyReceipts(transfers);
  assert.deepEqual(found.map(({ transfer, receipt }) => `${transfer.id}/${receipt.id}`), ["t1/r1"]);

  const posted = markInterCompanyPosted(pending, { invoiceId: "pi-ic-r1", hqJournalId: "jv-hq-r1", senderJournalId: null }, "2026-11-30T10:00:00.000Z");
  assert.equal(posted.interCompanyPending, false);
  assert.equal(posted.interCompanyPostedAt, "2026-11-30T10:00:00.000Z");
  assert.equal(posted.interCompanyPurchaseInvoiceId, "pi-ic-r1");
  assert.equal(posted.interCompanyJournalId, "jv-hq-r1");
  assert.equal(posted.senderInterCompanyJournalId, null);
  assert.equal(pending.interCompanyPending, true);

  // A second pass over the updated transfer finds nothing to post.
  const after = [{ id: "t1", receipts: [done, posted] }];
  assert.deepEqual(pendingInterCompanyReceipts(after), []);
});

test("the owner's pass patches the receipt record only when this device holds it", () => {
  const posted = markInterCompanyPosted(
    { id: "r1", interCompanyPending: true, interCompanyChildShopId: "hq-bf-b1" },
    { invoiceId: "pi-ic-r1", hqJournalId: "jv-hq-r1" },
    "2026-11-30T10:00:00.000Z",
  );
  // Not on this device yet (or a partial row with no shop): no patch is queued.
  assert.equal(receiptRecordPatch(null, posted), null);
  assert.equal(receiptRecordPatch({ id: "r1" }, posted), null);
  // On the device: the posted state, nothing else.
  assert.deepEqual(receiptRecordPatch({ id: "r1", shopId: "hq", createdBy: "staff-1", interCompanyPending: true }, posted), {
    interCompanyPending: false,
    interCompanyPostedAt: "2026-11-30T10:00:00.000Z",
    interCompanyPurchaseInvoiceId: "pi-ic-r1",
    interCompanyJournalId: "jv-hq-r1",
    senderInterCompanyJournalId: null,
  });
});
