import test from "node:test";
import assert from "node:assert/strict";
import { HELP_TOPICS, searchHelp, shortcutList } from "./helpContent.js";
import { REPORT_HUBS, defaultReportRange, reportPeriodOf } from "./reportSettings.js";
import { vatChangePlan } from "./changeTax.js";
import { loadWallpaper, saveWallpaper, wallpaperStyle } from "./wallpaper.js";
import { TAB_SHORTCUT_KEYS } from "../app/tradeasyShortcuts.js";

test("help: every menu shortcut the app listens to is on the page; topics have steps in both languages; search finds both", () => {
  const list = shortcutList();
  Object.values(TAB_SHORTCUT_KEYS).forEach((keys) => assert.ok(list.some((s) => s.keys === keys), keys));
  assert.ok(list.some((s) => s.keys === "Ctrl+S" && s.group === "form"));
  HELP_TOPICS.forEach((t) => assert.ok(t.bn && t.en && t.tab && t.stepsBn.length === t.stepsEn.length && t.stepsEn.length >= 2, t.id));
  assert.equal(new Set(HELP_TOPICS.map((t) => t.id)).size, HELP_TOPICS.length);
  assert.deepEqual(searchHelp("vat return").topics.map((t) => t.id), ["vat"]);
  assert.ok(searchHelp("f4").shortcuts.some((s) => s.keys === "F4"));
  assert.equal(searchHelp("").topics.length, HELP_TOPICS.length);
});

test("report settings: default period of the shop and its date range; every hub names a screen", () => {
  assert.deepEqual([reportPeriodOf({}), reportPeriodOf({ reportDefaultPeriod: "YEAR" }), reportPeriodOf({ reportDefaultPeriod: "x" })], ["month", "year", "month"]);
  const day = new Date(2026, 11, 13);
  assert.deepEqual(defaultReportRange({}, day), { from: "2026-12-01", to: "2026-12-13" });
  assert.deepEqual(defaultReportRange({ reportDefaultPeriod: "today" }, day), { from: "2026-12-13", to: "2026-12-13" });
  assert.deepEqual(defaultReportRange({ reportDefaultPeriod: "year" }, day), { from: "2026-01-01", to: "2026-12-13" });
  assert.deepEqual(defaultReportRange({ reportDefaultPeriod: "all" }, day), { from: "", to: "" });
  REPORT_HUBS.forEach((h) => assert.ok(h.tab && h.bn && h.en && h.noteEn && h.out.length, h.tab));
  assert.equal(new Set(REPORT_HUBS.map((h) => h.tab)).size, REPORT_HUBS.length);
});

test("change tax: every active product to the new %, VAT-inclusive price reworked, MRP untouched; 'from' limits it; bad input refused", () => {
  const products = [
    { id: "a", name: "A", salesVat: "0", purchaseVat: "0", vatExclusive: "10", vatInclusive: "10", mrp: "12" },
    { id: "b", name: "B", salesVat: "5", purchaseVat: "5", vatExclusive: "20", vatInclusive: "21" },
    { id: "c", name: "C", salesVat: "0", status: "inactive" },
    { id: "d", name: "D", salesVat: "0", isDeleted: true },
    { id: "e", name: "E" },
  ];
  const plan = vatChangePlan(products, { to: "5" });
  assert.deepEqual(plan.changes.map((c) => [c.id, c.patch]), [
    ["a", { salesVat: "5", purchaseVat: "5", vatInclusive: "10.5" }],
    ["e", { salesVat: "5", purchaseVat: "5" }],
  ]);
  assert.equal(plan.skipped, 1);
  assert.equal(plan.changes[0].patch.mrp, undefined);
  // only products now at 5% -> 15%, sales side only
  assert.deepEqual(vatChangePlan(products, { to: 15, from: "5", side: "sales" }).changes.map((c) => [c.id, c.patch]), [["b", { salesVat: "15", vatInclusive: "23" }]]);
  assert.deepEqual(vatChangePlan(products, { to: 5, side: "purchase" }).changes.map((c) => c.id), ["a", "e"]);
  assert.deepEqual([vatChangePlan(products, { to: "" }).error, vatChangePlan(products, { to: "101" }).error, vatChangePlan(products, { to: "5", from: "x" }).error], ["to", "to", "from"]);
});

test("wallpaper: kept per shop on the device, only pictures, drawn under a wash on the dashboard only", () => {
  const mem = new Map();
  globalThis.localStorage = { getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k) };
  assert.equal(loadWallpaper("s1"), "");
  assert.deepEqual(saveWallpaper("s1", "https://x/y.png"), { ok: false, why: "type" });
  assert.deepEqual(saveWallpaper("s1", "data:image/jpeg;base64,AAAA"), { ok: true });
  assert.deepEqual([loadWallpaper("s1"), loadWallpaper("s2")], ["data:image/jpeg;base64,AAAA", ""]);
  const base = { padding: 4 };
  assert.equal(wallpaperStyle(base, { url: "", on: true }), base);
  assert.equal(wallpaperStyle(base, { url: "data:image/jpeg;base64,AAAA", on: false }), base);
  const st = wallpaperStyle(base, { url: "data:image/jpeg;base64,AAAA", dark: true });
  assert.ok(st.backgroundImage.includes("rgba(15,23,42,0.72)") && st.backgroundImage.includes("data:image/jpeg") && st.padding === 4);
  assert.deepEqual(saveWallpaper("s1", ""), { ok: true });
  assert.equal(loadWallpaper("s1"), "");
});
