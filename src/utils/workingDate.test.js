import test from "node:test";
import assert from "node:assert/strict";
import { entryDay, loadWorkingDay, onWorkingDayChange, setWorkingDay, workingDay } from "./workingDate.js";
import { cardNoFor } from "../counter/loyalty.js";
import { shopOptionsOf } from "../settings/shopOptions.js";

const TODAY = "2026-12-13";
const mem = new Map();
globalThis.sessionStorage = { getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k) };

test("working date: new entries start with it; today or empty clears it; a bad date is refused", () => {
  assert.equal(entryDay(TODAY), TODAY);
  const seen = [];
  const off = onWorkingDayChange((d) => seen.push(d));
  assert.deepEqual(setWorkingDay("2026-12-10", { shopId: "s1", today: TODAY }), { ok: true, day: "2026-12-10" });
  assert.deepEqual([workingDay(), entryDay(TODAY)], ["2026-12-10", "2026-12-10"]);
  // another real day: the working date still holds
  assert.equal(entryDay("2026-12-14"), "2026-12-10");
  assert.deepEqual(setWorkingDay("2026-02-30", { shopId: "s1", today: TODAY }), { ok: false, day: "2026-12-10" });
  assert.deepEqual(setWorkingDay("13/12/2026", { shopId: "s1", today: TODAY }).ok, false);
  assert.deepEqual(setWorkingDay(TODAY, { shopId: "s1", today: TODAY }), { ok: true, day: "" });
  assert.equal(entryDay(TODAY), TODAY);
  off();
  setWorkingDay("2026-12-01", { shopId: "s1", today: TODAY });
  assert.deepEqual(seen, ["2026-12-10", ""]);
  setWorkingDay("", { shopId: "s1", today: TODAY });
});

test("working date: comes back after a reload only for the owner of the same shop, never when it is today", () => {
  setWorkingDay("2026-12-10", { shopId: "s1", today: TODAY });
  assert.equal(loadWorkingDay({ shopId: "s1", isOwner: false, today: TODAY }), "");
  assert.equal(loadWorkingDay({ shopId: "s2", isOwner: true, today: TODAY }), "");
  assert.equal(loadWorkingDay({ shopId: "s1", isOwner: true, today: TODAY }), "2026-12-10");
  // the next day: yesterday's working date equal to that day is dropped
  assert.equal(loadWorkingDay({ shopId: "s1", isOwner: true, today: "2026-12-10" }), "");
  setWorkingDay("", { shopId: "s1", today: TODAY });
  assert.equal(loadWorkingDay({ shopId: "s1", isOwner: true, today: TODAY }), "");
});

test("customer code as card number: a member's card number is the customer code only with the switch", () => {
  assert.equal(shopOptionsOf({}).customerCodeIsCardNo, false);
  const c = { loyaltyMember: true, loyaltyNo: "M-77", customerCode: "C-0005" };
  assert.equal(cardNoFor(c, false), "M-77");
  assert.equal(cardNoFor(c, true), "C-0005");
  // not a member: nothing; a member with no code yet keeps what was typed
  assert.equal(cardNoFor({ ...c, loyaltyMember: false }, true), "M-77");
  assert.equal(cardNoFor({ loyaltyMember: true, loyaltyNo: "M-1", customerCode: "" }, true), "M-1");
});

test("timestamps: the day of a saved stamp is the local day; a stamp for a working-date entry keeps the time of day", async () => {
  const { localDayOf, localIsoDate } = await import("./localIsoDate.js");
  const { entryStamp } = await import("./workingDate.js");
  const late = new Date(2026, 11, 13, 1, 30, 0); // 01:30 local on 13 Dec - the UTC day can be the 12th
  assert.equal(localDayOf(late.toISOString()), "2026-12-13");
  assert.equal(localDayOf(late), "2026-12-13");
  assert.deepEqual([localDayOf("2026-12-01"), localDayOf(""), localDayOf("not a date")], ["2026-12-01", "", "not a date"]);
  assert.equal(localDayOf({ toDate: () => late }), "2026-12-13");
  // no working date: the real moment
  assert.equal(entryStamp(late), late.toISOString());
  setWorkingDay("2026-12-10", { shopId: "s1", today: localIsoDate(late) });
  const stamped = new Date(entryStamp(late));
  assert.deepEqual([localIsoDate(stamped), stamped.getHours(), stamped.getMinutes()], ["2026-12-10", 1, 30]);
  setWorkingDay("", { shopId: "s1" });
});

test("working date: a year outside this century is refused", async () => {
  const { setWorkingDay, workingDay } = await import("./workingDate.js");
  setWorkingDay("");
  assert.equal(setWorkingDay("1220-12-10", { today: "2026-12-13" }).ok, false);
  assert.equal(setWorkingDay("2206-12-10", { today: "2026-12-13" }).ok, false);
  assert.equal(workingDay(), "");
  assert.deepEqual(setWorkingDay("2026-12-10", { today: "2026-12-13" }), { ok: true, day: "2026-12-10" });
  setWorkingDay("");
});
