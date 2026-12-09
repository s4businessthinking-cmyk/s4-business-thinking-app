import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  allowUntaggedShopRows,
  isLive,
  isLiveInList,
  livePurchasesOf,
  liveReturnsOf,
  liveSalesOf,
  taggedShopIdsIn,
} from "./reportFilters.js";

describe("taggedShopIdsIn / allowUntaggedShopRows", () => {
  it("treats empty and blank-only lists as single-shop safe", () => {
    assert.equal(taggedShopIdsIn([{ shopId: "" }, {}]).size, 0);
    assert.equal(allowUntaggedShopRows([{ id: 1 }], "shop-a"), true);
  });

  it("blocks untagged rows when two shops are tagged in the same list", () => {
    const list = [{ shopId: "shop-a" }, { shopId: "shop-b" }, { shopId: "" }];
    assert.equal(allowUntaggedShopRows(list, "shop-a"), false);
    assert.equal(allowUntaggedShopRows(list, "shop-b"), false);
  });

  it("blocks untagged when the only tagged shop is not the filter shop", () => {
    assert.equal(allowUntaggedShopRows([{ shopId: "shop-b" }], "shop-a"), false);
  });

  it("allows untagged when only the active shop is tagged", () => {
    assert.equal(allowUntaggedShopRows([{ shopId: "shop-a" }, { shopId: "" }], "shop-a"), true);
  });
});

describe("isLive / isLiveInList (P-OFF-01)", () => {
  it("keeps legacy blank shopId when list is single-shop", () => {
    const blank = { status: "confirmed", shopId: "" };
    assert.equal(isLive(blank, "shop-a"), true);
    assert.equal(isLiveInList(blank, "shop-a", [blank, { shopId: "shop-a", status: "confirmed" }]), true);
  });

  it("excludes blank shopId from shop-a when shop-b rows share the list", () => {
    const blank = { status: "confirmed", shopId: "" };
    const list = [blank, { shopId: "shop-a", status: "confirmed" }, { shopId: "shop-b", status: "confirmed" }];
    assert.equal(isLiveInList(blank, "shop-a", list), false);
    assert.equal(isLiveInList(list[1], "shop-a", list), true);
    assert.equal(isLiveInList(list[2], "shop-a", list), false);
  });

  it("never includes another shop's tagged row", () => {
    assert.equal(isLive({ shopId: "shop-b" }, "shop-a"), false);
  });

  it("drops deleted docs", () => {
    assert.equal(isLive({ shopId: "shop-a", isDeleted: true }, "shop-a"), false);
    assert.equal(isLive({ shopId: "shop-a", deleted: true }, "shop-a"), false);
  });
});

describe("liveSalesOf / livePurchasesOf / liveReturnsOf", () => {
  it("does not mix blank rows into shop-a when shop-b is also present", () => {
    const list = [
      { id: "blank", shopId: "", status: "confirmed" },
      { id: "a1", shopId: "shop-a", status: "confirmed" },
      { id: "b1", shopId: "shop-b", status: "confirmed" },
      { id: "a-q", shopId: "shop-a", status: "confirmed", docKind: "quotation" },
    ];
    assert.deepEqual(
      liveSalesOf(list, "shop-a").map((d) => d.id),
      ["a1"]
    );
  });

  it("still includes blank sales on a single-shop device", () => {
    const list = [
      { id: "blank", shopId: "", status: "confirmed" },
      { id: "a1", shopId: "shop-a", status: "paid" },
    ];
    assert.deepEqual(
      liveSalesOf(list, "shop-a").map((d) => d.id),
      ["blank", "a1"]
    );
  });

  it("applies the same multi-shop rule to purchases and returns", () => {
    const purchases = [
      { id: "blank", shopId: "", status: "confirmed" },
      { id: "a1", shopId: "shop-a", status: "confirmed" },
      { id: "b1", shopId: "shop-b", status: "confirmed" },
    ];
    const returns = [
      { id: "blank", shopId: "", status: "posted" },
      { id: "a1", shopId: "shop-a", status: "posted" },
      { id: "b1", shopId: "shop-b", status: "posted" },
    ];
    assert.deepEqual(
      livePurchasesOf(purchases, "shop-a").map((d) => d.id),
      ["a1"]
    );
    assert.deepEqual(
      liveReturnsOf(returns, "shop-a").map((d) => d.id),
      ["a1"]
    );
  });
});
