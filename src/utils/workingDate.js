// Working date (Settings -> Options, owner only): the date new entries start with instead of today, for an owner
// entering yesterday's or last week's papers. It lives in this browser session of the owner only - never on the shop
// record - so other devices and the staff keep today, and closing the app goes back to today.
// Only the default date of a new entry follows it (entryDay); reports, reminders, ageing and "today" filters keep
// the real day, and the period lock still checks every save.
import { localIsoDate } from "./localIsoDate.js";

const KEY = "s4.workingDate";
const DAY = /^\d{4}-\d{2}-\d{2}$/;
let working = "";
const listeners = new Set();

// a real calendar day of this century: a slip of the keys (year 1220, 2206) must not date a day's entries
const validDay = (day) => DAY.test(String(day || "")) && Number(String(day).slice(0, 4)) >= 2000 && Number(String(day).slice(0, 4)) <= 2099 && !Number.isNaN(new Date(`${day}T00:00:00Z`).getTime()) && new Date(`${day}T00:00:00Z`).toISOString().slice(0, 10) === day;
const store = () => { try { return globalThis.sessionStorage || null; } catch { return null; } };
const emit = () => listeners.forEach((fn) => { try { fn(working); } catch { /* a listener must not stop the others */ } });

/** The working date in force ("" = today). */
export const workingDay = () => working;
/** The date a new entry starts with: the working date when one is set, else today. */
export const entryDay = (today = localIsoDate()) => (working && working !== today ? working : today);

/**
 * Set (a yyyy-mm-dd day) or clear ("" / today) the working date for this session.
 * -> { ok, day } - day "" when it is back to today; ok false for a date that is not a real day.
 */
export function setWorkingDay(day, { shopId = "", today = localIsoDate() } = {}) {
  const next = String(day || "").trim();
  if (next && !validDay(next)) return { ok: false, day: working };
  working = next && next !== today ? next : "";
  const s = store();
  try {
    if (working) s?.setItem(KEY, JSON.stringify({ shopId, day: working }));
    else s?.removeItem(KEY);
  } catch { /* storage blocked: the date still holds until the page is closed */ }
  emit();
  return { ok: true, day: working };
}

/** Bring back this session's working date after a reload - only for the owner of the same shop. */
export function loadWorkingDay({ shopId = "", isOwner = false, today = localIsoDate() } = {}) {
  let saved = null;
  try { saved = JSON.parse(store()?.getItem(KEY) || "null"); } catch { saved = null; }
  const day = isOwner && saved && saved.shopId === shopId && validDay(saved.day) && saved.day !== today ? saved.day : "";
  if (day !== working) { working = day; emit(); }
  return working;
}

/** Call fn(day) on every change; returns the unsubscribe. */
export function onWorkingDayChange(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/**
 * A timestamp for "now" on the entry day: the real moment when no working date is set, else the working date with the
 * current time of day - for documents dated by a timestamp (branch transfer dispatch) instead of a date box.
 */
export function entryStamp(now = new Date()) {
  const day = entryDay(localIsoDate(now));
  if (day === localIsoDate(now)) return now.toISOString();
  const [y, m, d] = day.split("-").map(Number);
  return new Date(y, m - 1, d, now.getHours(), now.getMinutes(), now.getSeconds(), now.getMilliseconds()).toISOString();
}
