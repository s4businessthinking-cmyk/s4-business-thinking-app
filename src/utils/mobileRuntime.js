/**
 * Pure detector for tests and boot-time decisions (Capacitor may not be ready yet).
 * Mobile APK + PWA + phone browsers keep the login across closes until Logout.
 * Desktop website / Electron EXE still signs out when the window is closed.
 */
export function keepsSlidingSessionFromEnv({
  capacitorNative = false,
  href = "",
  userAgent = "",
  standaloneDisplay = false,
  iosStandalone = false,
  electronDesktop = false,
} = {}) {
  // Packaged EXE / Electron: always one-run session (close = logout).
  if (electronDesktop) return false;
  if (capacitorNative) return true;

  const h = String(href || "");
  const ua = String(userAgent || "");

  if (/^capacitor:\/\//i.test(h)) return true;
  // Capacitor Android androidScheme is https → https://localhost/...
  // Do NOT treat http://localhost (Vite / Electron dev) as native.
  if (/^https:\/\/localhost\b/i.test(h)) return true;
  if (/^https?:\/\/127\.0\.0\.1\b/i.test(h) && (/; wv\)/i.test(ua) || /\bCapacitor/i.test(ua))) return true;
  if (/\bCapacitorAndroid\b/i.test(ua) || /\bCapacitor\b/i.test(ua)) return true;

  // Installed PWA (Android/iOS home-screen)
  if (standaloneDisplay || iosStandalone) return true;

  // Phone / tablet browser (PWA before install, or Safari/Chrome on phone)
  if (/Android|iPhone|iPad|iPod/i.test(ua)) return true;

  return false;
}

function readSlidingEnv() {
  if (typeof window === "undefined") {
    return {
      capacitorNative: false,
      href: "",
      userAgent: "",
      standaloneDisplay: false,
      iosStandalone: false,
      electronDesktop: false,
    };
  }
  let capacitorNative = false;
  try {
    capacitorNative = window.Capacitor?.isNativePlatform?.() === true;
  } catch {
    capacitorNative = false;
  }
  let standaloneDisplay = false;
  try {
    standaloneDisplay = !!(
      window.matchMedia?.("(display-mode: standalone)")?.matches
      || window.matchMedia?.("(display-mode: fullscreen)")?.matches
      || window.matchMedia?.("(display-mode: minimal-ui)")?.matches
    );
  } catch {
    standaloneDisplay = false;
  }
  let iosStandalone = false;
  try {
    iosStandalone = window.navigator?.standalone === true;
  } catch {
    iosStandalone = false;
  }
  let electronDesktop = false;
  try {
    electronDesktop = !!(window.S4Desktop)
      || /\bElectron\b/i.test(String(navigator.userAgent || ""));
  } catch {
    electronDesktop = false;
  }
  return {
    capacitorNative,
    href: String(window.location?.href || ""),
    userAgent: String(navigator.userAgent || ""),
    standaloneDisplay,
    iosStandalone,
    electronDesktop,
  };
}

/** True when running inside Capacitor native shell (Android/iOS app). */
export function isNativeApp() {
  if (typeof window === "undefined") return false;
  try {
    if (window.Capacitor?.isNativePlatform?.() === true) return true;
  } catch {
    /* ignore */
  }
  try {
    const href = String(window.location?.href || "");
    const ua = String(navigator.userAgent || "");
    if (/^capacitor:\/\//i.test(href)) return true;
    // Capacitor androidScheme only (https). http://localhost is Vite/Electron — not native.
    if (/^https:\/\/localhost\b/i.test(href)) return true;
    if (/^https?:\/\/127\.0\.0\.1\b/i.test(href) && (/; wv\)/i.test(ua) || /\bCapacitor/i.test(ua))) return true;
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

/**
 * APK + PWA + mobile browsers: login survives app/tab close until the user taps Logout.
 * Desktop website / Electron EXE: false (one-run session via sessionPerRun).
 */
export function keepsSlidingSession() {
  return keepsSlidingSessionFromEnv(readSlidingEnv());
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
