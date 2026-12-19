import { countryKey, TAX_PRESETS } from "../reports/taxDomain.js";

// Sign-up stores phone-list codes ("AE", "BD"). Shop Info and the tax presets use lowercase keys ("ae", "bd").
const PRESET_BY_NAME = {
  uae: "ae",
  "united arab emirates": "ae",
  "united arab emirates (uae)": "ae",
  bangladesh: "bd",
  india: "in",
  "saudi arabia": "sa",
  oman: "om",
  bahrain: "bh",
  qatar: "qa",
  kuwait: "kw",
};

export const SHOP_COUNTRY_NAMES = {
  ae: "UAE",
  sa: "Saudi Arabia",
  om: "Oman",
  bh: "Bahrain",
  qa: "Qatar",
  kw: "Kuwait",
  bd: "Bangladesh",
  in: "India",
  custom: "Other",
};

/** Shop Info / print country key: "AE" and "UAE" become "ae", "BD" becomes "bd". */
export function shopCountryKey(v) {
  const folded = countryKey(v);
  if (!folded) return "";
  const lower = folded.toLowerCase();
  if (TAX_PRESETS[lower]) return lower;
  return PRESET_BY_NAME[lower] || folded;
}

/**
 * Country name printed after the shop address. The current Country choice wins, so a leftover
 * sign-up name (for example Bangladesh on a UAE shop) is not printed.
 */
export function shopCountryName(shop) {
  const key = shopCountryKey(shop?.country) || shopCountryKey(shop?.taxSettings?.country);
  if (key && key !== "custom" && SHOP_COUNTRY_NAMES[key]) return SHOP_COUNTRY_NAMES[key];
  const named = shopCountryKey(shop?.countryName);
  if (named && named !== "custom" && SHOP_COUNTRY_NAMES[named]) return SHOP_COUNTRY_NAMES[named];
  return String(shop?.countryName || "").trim();
}

/** Address line for invoices, vouchers and cheques: area, then country, without repeating a country already in the area. */
export function shopAddressLine(shop) {
  const area = String(shop?.area || shop?.address || "").replace(/\s+/g, " ").trim();
  const country = shopCountryName(shop);
  if (!country) return area;
  if (!area) return country;
  const hay = area.toLowerCase();
  const needles = [country.toLowerCase()];
  if (country === "UAE") needles.push("u.a.e", "u.a.e.", "united arab emirates");
  if (needles.some((n) => hay.includes(n))) return area;
  return `${area}, ${country}`;
}
