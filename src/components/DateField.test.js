import assert from "node:assert/strict";
import test from "node:test";
import { formatDateDmY, isoDateOnly, parseDmYToIso } from "./dateFieldFormat.js";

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
  assert.equal(parseDmYToIso("31/02/2026"), "");
  assert.equal(parseDmYToIso("abc"), "");
  assert.equal(parseDmYToIso("26/11/2026 10:30"), "");
  assert.equal(parseDmYToIso("11/26/2026"), ""); // month 26 invalid under DD/MM
});
