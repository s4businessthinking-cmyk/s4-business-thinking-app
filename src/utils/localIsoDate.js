export const localIsoDate = (d = new Date()) => new Date(d.getTime() - d.getTimezoneOffset()*60000).toISOString().split("T")[0];

/**
 * The local calendar day (yyyy-mm-dd) of a saved value: a timestamp (ISO text, Date, Firestore Timestamp) is read in
 * the device's time zone, so a transfer sent at 01:30 local time is not dated the day before (its UTC day); a plain
 * yyyy-mm-dd stays as it is. "" for nothing.
 */
export function localDayOf(value) {
  if (!value) return "";
  const raw = value?.toDate?.() || value;
  if (typeof raw === "string" && /^\d{4}-\d{2}-\d{2}$/.test(raw.trim())) return raw.trim();
  const parsed = raw instanceof Date ? raw : new Date(raw);
  return Number.isNaN(parsed.getTime()) ? String(value).slice(0, 10) : localIsoDate(parsed);
}
