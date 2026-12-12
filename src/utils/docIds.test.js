import test from "node:test";
import assert from "node:assert/strict";
import { hasId, mergeIds, sameId } from "./docIds.js";

test("ids saved in capitals still match", () => {
  assert.equal(sameId("5BD8D2FA-50D7", "5bd8d2fa-50d7"), true);
  assert.deepEqual([sameId("", ""), sameId(null, "a"), sameId("a", "b")], [false, false, false]);
  assert.equal(hasId(["R-1AB", "r-2"], "r-1ab"), true);
  assert.deepEqual([hasId(["r-2"], "r-1"), hasId(undefined, "r-1"), hasId(["r-1"], "")], [false, false, false]);
});

test("merging keeps one entry per id and puts the real case back", () => {
  assert.deepEqual(mergeIds(["P-1AB", "p-2"], "p-1ab"), ["p-2", "p-1ab"]);
  assert.deepEqual(mergeIds(["p-1", "P-1"], undefined, ""), ["P-1"]);
  assert.deepEqual(mergeIds(undefined, "p-3", "p-3"), ["p-3"]);
});
