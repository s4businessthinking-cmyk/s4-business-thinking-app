// Dashboard background picture (Settings -> Theme, owner): an optional picture behind the dashboard, in light and dark.
// It is kept on this device only (localStorage, one per shop) - a picture is too heavy for the shop record every
// device syncs - and it is drawn under a wash of the theme's own background so the tiles stay readable.

const KEY = (shopId) => `s4.wallpaper.${shopId || "shop"}`;
export const WALLPAPER_MAX_BYTES = 900 * 1024;
const cache = new Map();

const store = () => { try { return globalThis.localStorage || null; } catch { return null; } };

/** The saved picture (a data URL) of a shop on this device, or "". */
export function loadWallpaper(shopId) {
  const k = KEY(shopId);
  if (!cache.has(k)) { let v = ""; try { v = store()?.getItem(k) || ""; } catch { v = ""; } cache.set(k, v.startsWith("data:image/") ? v : ""); }
  return cache.get(k);
}

/** Save (a data URL) or clear ("") the picture. -> { ok } | { ok: false, why: "type" | "size" | "storage" } */
export function saveWallpaper(shopId, dataUrl) {
  const k = KEY(shopId);
  const v = String(dataUrl || "");
  if (v && !v.startsWith("data:image/")) return { ok: false, why: "type" };
  if (v.length > WALLPAPER_MAX_BYTES * 1.4) return { ok: false, why: "size" };
  try {
    if (v) store()?.setItem(k, v); else store()?.removeItem(k);
  } catch { return { ok: false, why: "storage" }; }
  cache.set(k, v);
  return { ok: true };
}

/**
 * The style of the dashboard area: the base style, with the picture under a wash when there is one.
 * dark: the theme; on: only the dashboard shows it (bills and reports keep a plain background).
 */
export function wallpaperStyle(base, { url = "", dark = false, on = true } = {}) {
  if (!on || !url) return base;
  const wash = dark ? "rgba(15,23,42,0.72)" : "rgba(255,255,255,0.78)";
  return { ...base, backgroundImage: `linear-gradient(${wash}, ${wash}), url("${url}")`, backgroundSize: "cover", backgroundPosition: "center", backgroundAttachment: "local" };
}
