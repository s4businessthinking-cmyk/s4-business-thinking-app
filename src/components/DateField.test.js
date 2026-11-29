import assert from "node:assert/strict";
import test from "node:test";
import {
  clampDay,
  formatDateDmY,
  formatPartsDmY,
  isoDateOnly,
  parseDmYToIso,
  partsToIso,
  segmentFromCaret,
  segmentRange,
} from "./dateFieldFormat.js";

test("DateField helpers: ISO stays ISO, display is day/month/year", () => {
  assert.equal(isoDateOnly("2026-11-26"), "2026-11-26");
  assert.equal(isoDateOnly("2026-11-26T10:00:00.000Z"), "2026-11-26");
  assert.equal(formatDateDmY("2026-11-26"), "26/11/2026");
  assert.equal(formatDateDmY("2026-01-05"), "05/01/2026");
  assert.notEqual(formatDateDmY("2026-11-26"), "11/26/2026");
  assert.equal(formatDateDmY(""), "");
});

test("DateField helpers: typed DD/MM/YYYY parses to ISO date-only (no time)", () => {
  assert.equal(parseDmYToIso("26/11/2026"), "2026-11-26");
  assert.equal(parseDmYToIso("5/1/26"), "2026-01-05");
  assert.equal(parseDmYToIso("05-01-2026"), "2026-01-05");
  assert.equal(parseDmYToIso("2026-11-26"), "2026-11-26");
  assert.equal(parseDmYToIso(""), "");
  assert.equal(parseDmYToIso("  "), "");
  assert.equal(parseDmYToIso("31/02/2026"), "2026-02-28");
  assert.equal(parseDmYToIso("abc"), "");
  assert.equal(parseDmYToIso("26/11/2026 10:30"), "");
  assert.equal(parseDmYToIso("11/26/2026"), ""); // month 26 invalid under DD/MM
});

test("DateField segment mask: caret maps to day/month/year", () => {
  assert.equal(segmentFromCaret(0), "d");
  assert.equal(segmentFromCaret(2), "d");
  assert.equal(segmentFromCaret(3), "m");
  assert.equal(segmentFromCaret(5), "m");
  assert.equal(segmentFromCaret(6), "y");
  assert.equal(segmentFromCaret(9), "y");
  assert.deepEqual(segmentRange("d"), [0, 2]);
  assert.deepEqual(segmentRange("m"), [3, 5]);
  assert.deepEqual(segmentRange("y"), [6, 10]);
});

test("DateField segment mask: clamp day to month length", () => {
  assert.equal(clampDay(31, 4, 2026), 30);
  assert.equal(clampDay(31, 2, 2026), 28);
  assert.equal(clampDay(31, 2, 2024), 29);
  assert.equal(clampDay(15, 1, 2026), 15);
  assert.equal(partsToIso({ d: "31", m: "04", y: "2026" }), "2026-04-30");
  assert.equal(formatPartsDmY({ d: "22", m: "11", y: "2026" }), "22/11/2026");
});
