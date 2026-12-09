import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build } from "esbuild";

// localAuthBootstrap.js runs as shipped on the real sql.js session / user tables (IndexedDB is an in-memory map).
// Only the server client is swapped: getDoc never answers, like a stalled mobile network, and the signed-in server
// user is present, so the full restore waits on the network exactly as on a phone.
const require = createRequire(import.meta.url);
process.chdir(dirname(require.resolve("sql.js/dist/sql-wasm.wasm")));
const STUBS = {
  firestore: `
    globalThis.__getDocCalls = 0;
    export const doc = (...parts) => ({ path: parts.slice(1).join("/") });
    export const getDoc = () => { globalThis.__getDocCalls += 1; return new Promise(() => {}); };
    export const updateDoc = async () => {};
    export const setDoc = async () => {};
    export const getDocs = () => new Promise(() => {});
    export const collection = (...parts) => ({ path: parts.slice(1).join("/") });
    export const query = (...a) => a;
    export const where = (...a) => a;
    export const limit = (n) => n;
    export const serverTimestamp = () => new Date().toISOString();
    export const runTransaction = () => new Promise(() => {});
    export const writeBatch = () => ({ set() {}, update() {}, delete() {}, commit: async () => {} });
    export const deleteDoc = async () => {};
    export const onSnapshot = () => () => {};
    export const getFirestore = () => ({});
  `,
  auth: `
    export const defaultAuth = globalThis.__auth;
    export const signInWithEmailAndPassword = () => new Promise(() => {});
    export const createUserWithEmailAndPassword = () => new Promise(() => {});
    export const signOut = async () => {};
    export const onAuthStateChanged = () => () => {};
    export const getAuth = () => globalThis.__auth;
    export const sendPasswordResetEmail = async () => {};
    export const sendEmailVerification = async () => {};
    export const updatePassword = async () => {};
    export const setPersistence = async () => {};
    export const getSecondaryAuth = () => globalThis.__auth;
    export const requestSignupCode = async () => ({});
    export const changePassword = async () => {};
  `,
  config: `
    export const auth = globalThis.__auth;
    export const db = {};
    export const generateInviteCode = () => "CODE";
    export const INVITE_CODE_TTL_MS = 7 * 24 * 60 * 60 * 1000;
    export const FIREBASE_READY = true;
  `,
};
const outDir = mkdtempSync(join(tmpdir(), "s4-restore-local-"));
const outFile = join(outDir, "bundle.mjs");
await build({
  stdin: {
    contents: [
      'export { restoreLocalAuthSession } from "./localAuthBootstrap.js";',
      'export { createLocalUser } from "./localAuthService.js";',
      'export { createOfflineSession, getActiveOfflineSession } from "./authSession.js";',
      'export { offlineCreate } from "../offline/offlineRepository.js";',
    ].join("\n"),
    resolveDir: fileURLToPath(new URL(".", import.meta.url)), loader: "js",
  },
  bundle: true, format: "esm", platform: "node", outfile: outFile, logLevel: "error", loader: { ".js": "jsx", ".jsx": "jsx", ".png": "dataurl" }, jsx: "automatic",
  banner: { js: `import { createRequire as __cr } from "node:module"; const require = __cr(${JSON.stringify(import.meta.url)}); const __dirname = ${JSON.stringify(process.cwd())};` },
  plugins: [{
    name: "stub-server",
    setup(b) {
      b.onResolve({ filter: /backend\/firestore(\.js)?$|backend\/auth(\.js)?$|firebase-config(\.js)?$/ }, (a) => ({
        path: a.path.includes("firestore") ? "firestore" : a.path.includes("firebase-config") ? "config" : "auth", namespace: "stub",
      }));
      b.onLoad({ filter: /.*/, namespace: "stub" }, (a) => ({ contents: STUBS[a.path], loader: "js" }));
    },
  }],
});
test.after(() => rmSync(outDir, { recursive: true, force: true }));

const idbStore = new Map();
const idbRequest = (run) => { const req = {}; queueMicrotask(() => { req.result = run(); req.onsuccess?.(); }); return req; };
globalThis.indexedDB = {
  open() {
    const database = {
      objectStoreNames: { contains: () => true },
      transaction: () => ({ objectStore: () => ({ get: (k) => idbRequest(() => idbStore.get(k)), put: (v, k) => idbRequest(() => { idbStore.set(k, v); return k; }) }) }),
      close() {},
    };
    return idbRequest(() => database);
  },
};
globalThis.__auth = { currentUser: { uid: "fb-owner", getIdToken: () => new Promise(() => {}) } };
globalThis.document = {};
globalThis.window = { Capacitor: { isNativePlatform: () => true }, location: { href: "https://localhost/" }, addEventListener() {}, dispatchEvent() { return true; } };
globalThis.CustomEvent ??= class CustomEvent { constructor(type, init) { this.type = type; this.detail = init?.detail; } };
Object.defineProperty(globalThis, "navigator", { value: { onLine: true, userAgent: "Mozilla/5.0 (Linux; Android 14) Capacitor" }, configurable: true });
const store = new Map();
for (const name of ["localStorage", "sessionStorage"]) {
  Object.defineProperty(globalThis, name, { value: { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) }, configurable: true });
}

const M = await import(pathToFileURL(outFile).href);
const timeout = (ms) => new Promise((resolve) => setTimeout(() => resolve("TIMEOUT"), ms));

const owner = await M.createLocalUser({ username: "owner1", password: "secret-1", role: "owner", personName: "Owner", email: "owner@shop.test", firebaseUid: "fb-owner", shopId: "shop1" });
await M.createOfflineSession({ userId: owner.id, role: "owner", email: owner.email });

test("on a stalled network the full restore never finishes (what the 12s boot watchdog runs into)", async () => {
  const result = await Promise.race([M.restoreLocalAuthSession(), timeout(1500)]);
  assert.equal(result, "TIMEOUT");
  assert.ok(globalThis.__getDocCalls > 0);
});

test("the local-only restore signs the owner back in from this device without any server call", async () => {
  globalThis.__getDocCalls = 0;
  const result = await Promise.race([M.restoreLocalAuthSession({ localOnly: true }), timeout(1500)]);
  assert.notEqual(result, "TIMEOUT");
  assert.equal(result.localUser.id, owner.id);
  assert.equal(result.profile.shopId, "shop1");
  assert.equal(globalThis.__getDocCalls, 0);
  assert.equal((await M.getActiveOfflineSession())?.userId, owner.id); // session kept
});

test("local-only restore keeps the local safety checks: a staff member disabled in the local copy is signed out", async () => {
  globalThis.__auth.currentUser = null; // staff profile is looked up by the local user id
  const staff = await M.createLocalUser({ username: "staff1", password: "secret-2", role: "staff", personName: "Staff", shopId: "shop1" });
  await M.createOfflineSession({ userId: staff.id, role: "staff" });
  assert.equal((await M.restoreLocalAuthSession({ localOnly: true }))?.localUser?.id, staff.id);
  await M.offlineCreate("users", { id: staff.id, status: "disabled", shopId: "shop1" });
  assert.equal(await M.restoreLocalAuthSession({ localOnly: true }), null);
  assert.equal(await M.getActiveOfflineSession(), null);
});
