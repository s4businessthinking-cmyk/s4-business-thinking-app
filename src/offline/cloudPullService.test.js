import assert from "node:assert/strict";
import test from "node:test";
import { evaluateShopCloudPullPolicy, MAX_AUTO_HEAL_CLOUD_PULLS } from "./cloudPullPolicy.js";

test("cloud pull policy: full pull only when local shop cache is empty", () => {
  assert.deepEqual(
    evaluateShopCloudPullPolicy({ localRowCount: 0, hasPullMeta: false }),
    { needsFullPull: true, stampMetaOnly: false }
  );
  assert.deepEqual(
    evaluateShopCloudPullPolicy({ localRowCount: 0, hasPullMeta: true }),
    { needsFullPull: true, stampMetaOnly: false }
  );
});

test("cloud pull policy: local data present — stamp meta if missing, never auto full pull", () => {
  assert.deepEqual(
    evaluateShopCloudPullPolicy({ localRowCount: 1, hasPullMeta: false }),
    { needsFullPull: false, stampMetaOnly: true }
  );
  assert.deepEqual(
    evaluateShopCloudPullPolicy({ localRowCount: 1, hasPullMeta: true }),
    { needsFullPull: false, stampMetaOnly: false }
  );
});

test("cloud pull policy: zero products but other rows counts as cached (no repeat full pull)", () => {
  assert.deepEqual(
    evaluateShopCloudPullPolicy({
      localRowCount: 1,
      hasPullMeta: true,
      needsHealPartialPull: false,
    }),
    { needsFullPull: false, stampMetaOnly: false }
  );
});

test("heal pull attempts cap stops infinite auto full pull loops", () => {
  assert.equal(MAX_AUTO_HEAL_CLOUD_PULLS, 5);
});

test("cloud pull policy: partial download schedules one heal pull", () => {
  assert.deepEqual(
    evaluateShopCloudPullPolicy({
      localRowCount: 1,
      hasPullMeta: true,
      needsHealPartialPull: true,
    }),
    { needsFullPull: true, stampMetaOnly: false }
  );
  assert.deepEqual(
    evaluateShopCloudPullPolicy({
      localRowCount: 0,
      hasPullMeta: false,
      needsHealPartialPull: true,
    }),
    { needsFullPull: true, stampMetaOnly: false }
  );
});