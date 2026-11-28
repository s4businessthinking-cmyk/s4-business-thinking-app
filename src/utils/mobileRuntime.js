/** True when running inside Capacitor native shell (Android/iOS app). */
export function isNativeApp() {
  if (typeof window === "undefined") return false;
  try {
    if (window.Capacitor?.isNativePlatform?.() === true) return true;
  } catch {
    /* ignore */
  }
  // sessionPerRun imports before the Capacitor bridge may exist; still detect the shell.
  try {
    const href = String(window.location?.href || "");
    if (/^capacitor:\/\//i.test(href)) return true;
    if (/^https?:\/\/localhost\b/i.test(href)) return true;
    if (/^https?:\/\/127\.0\.0\.1\b/i.test(href) && /; wv\)/i.test(navigator.userAgent || "")) return true;
  } catch {
    /* ignore */
  }
  try {
    const ua = String(navigator.userAgent || "");
    if (/\bCapacitorAndroid\b/i.test(ua) || /\bCapacitor\b/i.test(ua)) return true;
  } catch {
    /* ignore */
  }
  return false;
}

/** True for native app or coarse-pointer / narrow phone UI. */
export function isMobileUi() {
  if (typeof window === "undefined") return false;
  if (isNativeApp()) return true;
  try {
    if (window.matchMedia?.("(pointer: coarse)").matches) return true;
    if (window.matchMedia?.("(max-width: 900px)").matches) return true;
  } catch { /* ignore */ }
  return false;
}
