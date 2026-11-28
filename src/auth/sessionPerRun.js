// A login lasts for one run of the software on desktop/website: closing the app / window / tab
// signs the user out, so the next start shows the login page. sessionStorage survives reloads
// (updates, F5) but not a close, so a run with no marker is a fresh start.
// On the mobile app this fresh-run wipe is skipped: login instead rides a 16-hour sliding session
// (see auth/authSession.js's SESSION_IDLE_MS / touchOfflineSession) that survives being fully closed.
//
// Capacitor may not expose isNativePlatform() yet when this file is imported first from main.jsx.
// Use URL/shell hints at import time; final offline wipe is decided later in takeFreshRunSignOut().
import { isNativeApp } from "../utils/mobileRuntime.js";

const RUN_KEY = "s4-run-active";
const SERVER_SESSION_KEY = "s4-erp-session-v1"; // src/backend/auth.js

function looksLikeNativeShellEarly() {
  try {
    if (typeof window !== "undefined" && window.Capacitor?.isNativePlatform?.() === true) return true;
  } catch {
    /* ignore */
  }
  try {
    const href = String(typeof window !== "undefined" ? window.location?.href || "" : "");
    if (/^capacitor:\/\//i.test(href)) return true;
    // Capacitor Android androidScheme is https → https://localhost/...
    if (/^https:\/\/localhost\b/i.test(href)) return true;
  } catch {
    /* ignore */
  }
  return false;
}

const freshRun = (() => {
  try {
    const fresh = !sessionStorage.getItem(RUN_KEY);
    sessionStorage.setItem(RUN_KEY, "1");
    // Wipe ERP token before backend/auth.js reads localStorage — but never on native shell.
    if (fresh && !looksLikeNativeShellEarly()) localStorage.removeItem(SERVER_SESSION_KEY);
    return fresh;
  } catch {
    return false;
  }
})();

let offlineSignOutPending = freshRun;

// True once per fresh desktop/web start: the caller then clears the offline (local) session.
// Mobile native returns false so the 16h sliding session can restore.
export function takeFreshRunSignOut() {
  const pending = offlineSignOutPending;
  offlineSignOutPending = false;
  if (!pending) return false;
  if (isNativeApp() || looksLikeNativeShellEarly()) return false;
  try {
    localStorage.removeItem(SERVER_SESSION_KEY);
  } catch {
    /* ignore */
  }
  return true;
}
