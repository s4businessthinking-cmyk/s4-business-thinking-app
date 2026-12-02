import test from "node:test";
import assert from "node:assert/strict";

const SERVER_SESSION_KEY = "s4-erp-session-v1";

function memoryStorage() {
  const data = new Map();
  return {
    getItem: (k) => (data.has(k) ? data.get(k) : null),
    setItem: (k, v) => data.set(k, String(v)),
    removeItem: (k) => data.delete(k),
  };
}

// Each import (distinct query) is one fresh run of the app with an empty sessionStorage.
async function freshRun(nativeApp) {
  const local = memoryStorage();
  local.setItem(SERVER_SESSION_KEY, "token");
  for (const [name, value] of Object.entries({ localStorage: local, sessionStorage: memoryStorage() })) {
    Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
  }
  globalThis.window = { Capacitor: { isNativePlatform: () => nativeApp }, location: { href: "" } };
  const mod = await import(`./sessionPerRun.js?run=${nativeApp ? "mobile" : "desktop"}`);
  return { signOut: mod.takeFreshRunSignOut(), token: local.getItem(SERVER_SESSION_KEY) };
}

test("desktop fresh run signs out and drops the server token", async () => {
  assert.deepEqual(await freshRun(false), { signOut: true, token: null });
});

test("mobile fresh run keeps the login and the server token", async () => {
  assert.deepEqual(await freshRun(true), { signOut: false, token: "token" });
});
