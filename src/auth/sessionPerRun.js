// A login lasts for one run of the software on desktop/website: closing the app / window / tab
// signs the user out, so the next start shows the login page. sessionStorage survives reloads
// (updates, F5) but not a close, so a run with no marker is a fresh start.
// On mobile APK + PWA + phone browsers this wipe is skipped: login rides a 16-hour sliding idle
// session (auth/authSession.js SESSION_IDLE_MS / touchOfflineSession) that survives close.
//
// Capacitor / PWA display-mode may not be fully ready when this file is imported from main.jsx —
// keepsSlidingSession() uses URL / UA / standalone hints that work at import time.
import { keepsSlidingSession } from "../utils/mobileRuntime.js";

const RUN_KEY = "s4-run-active";
const SERVER_SESSION_KEY = "s4-erp-session-v1"; // src/backend/auth.js

const freshRun = (() => {
  try {
    const fresh = !sessionStorage.getItem(RUN_KEY);
    sessionStorage.setItem(RUN_KEY, "1");
    // Wipe ERP token before backend/auth.js reads localStorage — never on mobile/PWA/APK.
    if (fresh && !keepsSlidingSession()) localStorage.removeItem(SERVER_SESSION_KEY);
    return fresh;
  } catch {
    return false;
  }
})();

let offlineSignOutPending = freshRun;

// True once per fresh desktop/web start: the caller then clears the offline (local) session.
// Mobile APK/PWA/phone returns false so the 16h sliding session can restore.
export function takeFreshRunSignOut() {
  const pending = offlineSignOutPending;
  offlineSignOutPending = false;
  if (!pending) return false;
  if (keepsSlidingSession()) return false;
  try {
    localStorage.removeItem(SERVER_SESSION_KEY);
  } catch {
    /* ignore */
  }
  return true;
}
