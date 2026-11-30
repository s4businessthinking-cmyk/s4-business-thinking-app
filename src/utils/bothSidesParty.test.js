import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { buildCustomerFromVendor, buildVendorFromCustomer, clearLinkOnOtherSide, findLinkedOther, linkedRowInShop, resolveOtherParty, samePartyHint } from "./bothSidesParty.js";

describe("bothSidesParty", () => {
  it("copies shared profile fields both ways and keeps side-only names", () => {
    const vendor = buildVendorFromCustomer({
      customerName: "RAHIM STORES", customerType: "Wholesale", assignedSalesman: "Ali",
      mobileNumber: "050111", city: "Dubai", paymentType: "credit", openingBalance: 90,
    });
    assert.equal(vendor.vendorName, "RAHIM STORES");
    assert.equal(vendor.mobileNumber, "050111");
    assert.equal(vendor.city, "Dubai");
    assert.equal(vendor.paymentType, "credit");
    assert.equal(vendor.openingBalance, undefined);
    assert.equal(vendor.assignedSalesman, undefined);

    const customer = buildCustomerFromVendor({ vendorName: "RAHIM STORES", category: "Parts", mobileNumber: "050111" });
    assert.equal(customer.customerName, "RAHIM STORES");
    assert.equal(customer.customerType, undefined);
    assert.equal(customer.mobileNumber, "050111");
    assert.equal(customer.category, undefined);
  });

  it("matches the same person by name and mobile, and skips a party already linked elsewhere", () => {
    assert.equal(samePartyHint("Rahim Stores", "050-111", "RAHIM STORES", "050111"), true);
    assert.equal(samePartyHint("Rahim", "050111", "Karim", "050111"), false);
    const list = [
      { id: "v1", vendorName: "RAHIM STORES", mobileNumber: "050111", linkedCustomerId: "other" },
      { id: "v2", vendorName: "RAHIM STORES", mobileNumber: "050111" },
    ];
    assert.equal(findLinkedOther(list, { sourceId: "c1", name: "Rahim Stores", mobile: "050111", nameKey: "vendorName", linkKey: "linkedCustomerId" })?.id, "v2");
    assert.equal(findLinkedOther(list, { sourceId: "c1", linkedId: "v1", name: "x", mobile: "1", nameKey: "vendorName", linkKey: "linkedCustomerId" })?.id, "v1");
    assert.equal(resolveOtherParty({ wantBoth: false, sourceId: "c1", name: "Rahim Stores", mobile: "050111", list, nameKey: "vendorName", linkKey: "linkedCustomerId" }), null);
    assert.equal(resolveOtherParty({ wantBoth: true, sourceId: "c1", name: "Rahim Stores", mobile: "050111", list, nameKey: "vendorName", linkKey: "linkedCustomerId" })?.id, "v2");
  });

  it("the by-id fallback only returns a linked party of this shop, never another company file's", () => {
    // Same shop (a normal shop): the linked row is used, as before.
    assert.deepEqual(linkedRowInShop({ vendorName: "Rahim", shopId: "shop1" }, "v1", "shop1"), { vendorName: "Rahim", shopId: "shop1", id: "v1" });
    // A legacy row with no shop tag still counts as this shop's.
    assert.equal(linkedRowInShop({ vendorName: "Old" }, "v9", "shop1")?.id, "v9");
    // In a branch file, an HQ vendor loaded by an HQ link id is not touched (no update, no remove).
    assert.equal(linkedRowInShop({ vendorName: "Rahim", shopId: "hq" }, "v1", "hq-bf-b1"), null);
    assert.equal(linkedRowInShop(null, "v1", "shop1"), null);
    assert.equal(linkedRowInShop({ shopId: "shop1" }, "", "shop1"), null);
  });

  it("deleting a party clears the link on its other side only when that side is this shop's", async () => {
    const rows = {
      "vendors/v1": { id: "v1", shopId: "shop1", vendorName: "Rahim", linkedCustomerId: "c1" },
      "vendors/hq-v1": { id: "hq-v1", shopId: "hq", vendorName: "HQ Rahim", linkedCustomerId: "hq-c1" },
      "customers/c7": { id: "c7", shopId: "shop1", customerName: "Karim", linkedVendorId: "v7" },
    };
    const updates = [];
    const repo = {
      offlineGetById: async (kind, id) => (rows[`${kind}/${id}`] ? { data: rows[`${kind}/${id}`] } : null),
      offlineUpdate: async (kind, id, patch) => { updates.push([kind, id, patch]); return { data: { ...rows[`${kind}/${id}`], ...patch } }; },
    };
    const user = { uid: "u1" };

    assert.equal(await clearLinkOnOtherSide({ otherKind: "vendors", linkedId: "v1", shopId: "shop1", user, repo }), true);
    assert.equal(updates.length, 1);
    assert.equal(updates[0][0], "vendors");
    assert.equal(updates[0][1], "v1");
    assert.equal(updates[0][2].linkedCustomerId, "");
    assert.equal(updates[0][2].updatedBy, "u1");

    assert.equal(await clearLinkOnOtherSide({ otherKind: "customers", linkedId: "c7", shopId: "shop1", user, repo }), true);
    assert.equal(updates[1][2].linkedVendorId, "");

    // A branch file copy still naming an HQ party: the HQ party is not touched.
    assert.equal(await clearLinkOnOtherSide({ otherKind: "vendors", linkedId: "hq-v1", shopId: "hq-bf-b1", user, repo }), false);
    // Missing peer or no link: nothing is written.
    assert.equal(await clearLinkOnOtherSide({ otherKind: "vendors", linkedId: "gone", shopId: "shop1", user, repo }), false);
    assert.equal(await clearLinkOnOtherSide({ otherKind: "vendors", linkedId: "", shopId: "shop1", user, repo }), false);
    assert.equal(updates.length, 2);
  });
});
