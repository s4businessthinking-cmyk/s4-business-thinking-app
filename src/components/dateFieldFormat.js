/** ISO YYYY-MM-DD from value; empty if not a date-like string. */
export function isoDateOnly(v) {
  const m = String(v || "").match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? `${m[1]}-${m[2]}-${m[3]}` : "";
}

/** Closed-field display: always day/month/year (DD/MM/YYYY). */
export function formatDateDmY(iso) {
  const m = String(iso || "").match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : "";
}

export function daysInMonth(year, month) {
  const y = Number(year);
  const m = Number(month);
  if (!y || m < 1 || m > 12) return 31;
  return new Date(y, m, 0).getDate();
}

/** Clamp day to last valid day of month (e.g. 31 Apr → 30). */
export function clampDay(day, month, year) {
  const d = Number(day);
  const m = Number(month);
  const y = Number(year);
  if (!d || d < 1) return d || 0;
  if (!m || m < 1 || m > 12) return Math.min(d, 31);
  const max = daysInMonth(y || 2000, m);
  return Math.min(d, max);
}

export function partsFromIso(iso) {
  const m = String(iso || "").match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return { d: "", m: "", y: "" };
  return { d: m[3], m: m[2], y: m[1] };
}

/** Fixed-width DD/MM/YYYY while editing (spaces keep segment caret ranges stable). */
export function formatPartsDmY({ d = "", m = "", y = "" } = {}) {
  if (!d && !m && !y) return "";
  const dd = String(d || "").slice(0, 2).padEnd(2, " ");
  const mm = String(m || "").slice(0, 2).padEnd(2, " ");
  const yy = String(y || "").slice(0, 4).padEnd(4, " ");
  return `${dd}/${mm}/${yy}`;
}

/** Caret / click → which segment (day 0-1, month 3-4, year 6-9). */
export function segmentFromCaret(pos) {
  const p = Math.max(0, Number(pos) || 0);
  if (p <= 2) return "d";
  if (p <= 5) return "m";
  return "y";
}

export function segmentRange(seg) {
  if (seg === "d") return [0, 2];
  if (seg === "m") return [3, 5];
  return [6, 10];
}

export function nextSegment(seg) {
  if (seg === "d") return "m";
  if (seg === "m") return "y";
  return "y";
}

export function prevSegment(seg) {
  if (seg === "y") return "m";
  if (seg === "m") return "d";
  return "d";
}

/**
 * Build ISO from parts; clamps day to month length.
 * Incomplete parts → "".
 */
export function partsToIso({ d = "", m = "", y = "" } = {}) {
  if (String(d).length < 1 || String(m).length < 1 || String(y).length < 4) return "";
  let year = Number(y);
  let month = Number(m);
  let day = Number(d);
  if (!year || month < 1 || month > 12 || day < 1) return "";
  if (year < 1000 || year > 9999) return "";
  day = clampDay(day, month, year);
  if (!day) return "";
  return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

/** Parse typed day/month/year (or ISO) into YYYY-MM-DD. Empty string if blank/invalid. */
export function parseDmYToIso(raw) {
  const s = String(raw || "").trim();
  if (!s) return "";
  const iso = isoDateOnly(s);
  if (iso) return iso;
  const m = s.match(/^(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{2}|\d{4})$/);
  if (!m) return "";
  let y = Number(m[3]);
  if (m[3].length === 2) y += y >= 70 ? 1900 : 2000;
  const mo = Number(m[2]);
  let d = Number(m[1]);
  if (mo < 1 || mo > 12 || d < 1 || d > 31 || y < 1000 || y > 9999) return "";
  d = clampDay(d, mo, y);
  const dt = new Date(y, mo - 1, d);
  if (dt.getFullYear() !== y || dt.getMonth() !== mo - 1 || dt.getDate() !== d) return "";
  return `${String(y).padStart(4, "0")}-${String(mo).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}
