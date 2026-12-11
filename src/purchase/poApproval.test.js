import test from "node:test";
import assert from "node:assert/strict";
import { approvalLimitOf, approvalOf, approvalOnCreate, approvalOnEdit, decisionPatch, needsApproval, orderIsReleased, pendingApprovals, releaseBlockReason } from "./poApproval.js";

test("limit: only a positive number counts", () => {
  assert.equal(approvalLimitOf({ poApprovalLimit: "5000" }), 5000);
  for (const v of [0, "", null, undefined, -5, "abc"]) assert.equal(approvalLimitOf({ poApprovalLimit: v }), 0);
  assert.equal(approvalLimitOf(null), 0);
});

test("needs approval: above the limit and not the owner", () => {
  assert.equal(needsApproval(5000.01, 5000, false), true);
  assert.equal(needsApproval(5000, 5000, false), false, "equal to the limit is allowed");
  assert.equal(needsApproval(9999, 5000, true), false, "the owner approves their own");
  assert.equal(needsApproval(9999, 0, false), false, "no limit, no approval");
});

test("create and edit", () => {
  assert.deepEqual(approvalOnCreate(9000, 5000, { isOwner: false }), { approval: "pending" });
  assert.deepEqual(approvalOnCreate(9000, 5000, { isOwner: true }), { approval: "none" });
  const approved = { approval: "approved", approvedBy: "o1" };
  // a staff edit that is still above the limit goes back to pending, the old approval is wiped
  const again = approvalOnEdit(approved, 9500, 5000, { isOwner: false });
  assert.equal(again.approval, "pending");
  assert.equal(again.approvedBy, "");
  // already pending: nothing to change
  assert.deepEqual(approvalOnEdit({ approval: "pending" }, 9500, 5000, { isOwner: false }), {});
  // a rejected order edited down under the limit no longer needs approval
  assert.equal(approvalOnEdit({ approval: "rejected" }, 4000, 5000, { isOwner: false }).approval, "none");
  // an order that never needed approval stays as it is
  assert.deepEqual(approvalOnEdit({}, 4000, 5000, { isOwner: false }), {});
  // the owner's edit does not decide for themselves
  assert.deepEqual(approvalOnEdit({ approval: "pending" }, 9500, 5000, { isOwner: true }), {});
});

test("decision patch and release rule", () => {
  const ok = decisionPatch("approve", { uid: "o1", name: "Owner", nowIso: "2026-12-10T08:00:00Z", note: " ok " });
  assert.deepEqual([ok.approval, ok.approvedBy, ok.approvedAt, ok.approvalNote, ok.rejectedBy], ["approved", "o1", "2026-12-10T08:00:00Z", "ok", ""]);
  const no = decisionPatch("reject", { uid: "o1", name: "Owner", note: "too much" });
  assert.deepEqual([no.approval, no.rejectedBy, no.approvedBy, no.approvalNote], ["rejected", "o1", "", "too much"]);
  assert.throws(() => decisionPatch("maybe"));
  assert.equal(orderIsReleased({}), true);
  assert.equal(orderIsReleased({ approval: "approved" }), true);
  assert.equal(orderIsReleased({ approval: "pending" }), false);
  assert.equal(orderIsReleased({ approval: "rejected" }), false);
  assert.match(releaseBlockReason({ approval: "pending" }), /waiting/);
  assert.match(releaseBlockReason({ approval: "rejected", approvalNote: "too much" }), /too much/);
  assert.equal(releaseBlockReason({ approval: "approved" }), "");
  assert.equal(approvalOf({ approval: "weird" }), "none");
});

test("pending list leaves out cancelled, deleted and other shops", () => {
  const list = [
    { id: "1", shopId: "s", approval: "pending" }, { id: "2", shopId: "s", approval: "pending", status: "cancelled" },
    { id: "3", shopId: "s", approval: "pending", isDeleted: true }, { id: "4", shopId: "x", approval: "pending" }, { id: "5", shopId: "s", approval: "approved" },
  ];
  assert.deepEqual(pendingApprovals(list, "s").map((o) => o.id), ["1"]);
});
