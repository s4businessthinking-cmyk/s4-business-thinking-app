import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build } from "esbuild";

// authSession.js is a browser module (extensionless imports), so it is bundled as-is with the
// app's own esbuild and the real session table is tested. sqliteDb.js loads "./sql-wasm.wasm"
// from the working directory and keeps its bytes in IndexedDB; both are provided here.
const require = createRequire(import.meta.url);
process.chdir(dirname(require.resolve("sql.js/dist/sql-wasm.wasm")));
const outDir = mkdtempSync(join(tmpdir(), "s4-auth-session-"));
const outFile = join(outDir, "bundle.mjs");
await build({
  entryPoints: [fileURLToPath(new URL("./authSession.js", import.meta.url))],
  bundle: true, format: "esm", platform: "node", outfile: outFile, logLevel: "silent",
  banner: { js: `import { createRequire as __cr } from "node:module"; const require = __cr(${JSON.stringify(import.meta.url)}); const __dirname = ${JSON.stringify(process.cwd())};` },
});
test.after(() => rmSync(outDir, { recursive: true, force: true }));

const idbStore = new Map();
function idbRequest(run) {
  const req = {};
  queueMicrotask(() => { req.result = run(); req.onsuccess?.(); });
  return req;
}
globalThis.indexedDB = {
  open() {
    const database = {
      objectStoreNames: { contains: () => true },
      transaction: () => ({
        objectStore: () => ({
          get: (key) => idbRequest(() => idbStore.get(key)),
          put: (value, key) => idbRequest(() => { idbStore.set(key, value); return key; }),
        }),
      }),
      close() {},
    };
    return idbRequest(() => database);
  },
};

let nativeApp = false;
globalThis.document = {};
globalThis.window = { Capacitor: { isNativePlatform: () => nativeApp }, location: { href: "" }, addEventListener() {} };

const { createOfflineSession, getActiveOfflineSession, clearOfflineSessions, offlineSessionExpired } = await import(pathToFileURL(outFile).href);

const PAST = "2020-01-01T00:00:00.000Z";

test("expiry is ignored on mobile and kept on desktop", () => {
  assert.equal(offlineSessionExpired({ expiresAt: PAST }, true), false);
  assert.equal(offlineSessionExpired({ expiresAt: PAST }, false), true);
  assert.equal(offlineSessionExpired({ expiresAt: null }, false), false);
});

test("mobile session with an old expiresAt still restores, and Logout clears it", async () => {
  nativeApp = true;
  await createOfflineSession({ userId: "u1", role: "owner", expiresAt: PAST });
  const restored = await getActiveOfflineSession();
  assert.equal(restored?.userId, "u1");

  // Logout (localAuthBootstrap.js logoutLocalAuth) is clearOfflineSessions().
  await clearOfflineSessions();
  assert.equal(await getActiveOfflineSession(), null);
});

test("desktop session with a past expiresAt is still cleared", async () => {
  nativeApp = false;
  await createOfflineSession({ userId: "u2", role: "owner", expiresAt: PAST });
  assert.equal(await getActiveOfflineSession(), null);
});
