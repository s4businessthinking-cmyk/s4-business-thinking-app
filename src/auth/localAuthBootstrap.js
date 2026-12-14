import { signInWithEmailAndPassword, signOut } from "../backend/auth";
import { doc, getDoc, updateDoc } from "../backend/firestore";
import { bootOfflineSqlite, dropSyncQueueForShop } from "../offline/sqliteDb";
import { auth, db, generateInviteCode, INVITE_CODE_TTL_MS } from "../firebase-config";
import { computeAuthDiagnostics, logAuthDiagnostic, summarizeDiagnostic } from "./authDiagnostics";
import {
  assertFirebaseReady,
  buildLocalAuthEmail,
  createFirebaseAccount,
  isRealAuthEmail,
  lookupStaffLoginIndex,
  resolveLocalUserAuthEmail,
  sendVerificationEmailIfNeeded,
  writeCloudInviteCode,
  writeCloudShop,
  writeCloudUserProfile,
  writeStaffLoginIndex,
} from "./firebaseAuthBridge";
import {
  countLocalUsers,
  createLocalUser,
  getLocalUserById,
  getLocalUserByEmail,
  getLocalUserByFirebaseUid,
  updateLocalUserProfile,
  updateLocalUserPassword,
  verifyLocalUserPassword,
} from "./localAuthService";
import {
  getActiveOfflineSession,
  clearOfflineSessions,
} from "./authSession";
import { loadShopRecord, saveShopRecord } from "../offline/shopService";
import { offlineGetById } from "../offline/offlineRepository";
import { isCloudAccessAllowedSync } from "../offline/cloudAccessPolicy.js";

function isDisabledMember(data = {}) {
  const status = String(data.status || "active").toLowerCase();
  return status === "disabled" || status === "closed" || data.isDeleted === true;
}

// localOnly: read this device only - no server call (see restoreLocalAuthSession).
async function resolveShopForLogin(shopId, { localOnly = false } = {}) {
  if (!shopId) return null;

  const cached = readLegacyCachedShop(shopId);
  if (cached) return cached;

  try {
    const localShop = await loadShopRecord(shopId);
    if (localShop) return localShop;
  } catch (error) {
    console.warn("[S4 Auth] local shop load failed", error);
  }

  if (!localOnly && isOnline() && db) {
    try {
      const shopSnap = await getDoc(doc(db, "shops", shopId));
      if (shopSnap.exists()) {
        return { id: shopSnap.id, ...shopSnap.data() };
      }
    } catch (error) {
      console.warn("[S4 Auth] cloud shop load failed", error);
    }
  }

  return null;
}

// A local user created by an older install can still point at a shop that the
// server account no longer belongs to; the server profile decides the shop.
async function syncOwnerShopFromServer(localUser, { localOnly = false } = {}) {
  const uid = auth?.currentUser?.uid;
  if (localOnly || !isOnline() || !db || !uid) return localUser;
  try {
    const snap = await getDoc(doc(db, "users", uid));
    const serverShopId = String(snap.exists() ? snap.data()?.shopId || "" : "").trim();
    const localShopId = String(localUser.shopId || "").trim();
    if (!serverShopId || serverShopId === localShopId) return localUser;
    await updateLocalUserProfile(localUser.id, { shopId: serverShopId, firebaseUid: uid });
    if (localShopId) {
      const dropped = await dropSyncQueueForShop(localShopId);
      console.warn(`[S4 Auth] shop changed ${localShopId} -> ${serverShopId}; dropped ${dropped} stale sync item(s)`);
    }
    return (await getLocalUserById(localUser.id)) || localUser;
  } catch (error) {
    console.warn("[S4 Auth] server shop check failed", error);
    return localUser;
  }
}

async function finalizeStaffLocalLogin(localUser, { localOnly = false } = {}) {
  if (!localUser) {
    return { ok: true, localUser, profileExtras: {} };
  }
  if (localUser.role === "owner") {
    return { ok: true, localUser: await syncOwnerShopFromServer(localUser, { localOnly }), profileExtras: {} };
  }

  const cloudUid =
    auth?.currentUser?.uid ||
    localUser.firebaseUid ||
    "";
  const offlineLookupId = cloudUid || localUser.id;
  let memberData = null;

  try {
    const row = await offlineGetById("users", offlineLookupId);
    memberData = row?.data || null;
  } catch (error) {
    console.warn("[S4 Auth] offline member profile read failed", error);
  }

  if (!localOnly && isOnline() && db && cloudUid) {
    try {
      const snap = await getDoc(doc(db, "users", cloudUid));
      if (snap.exists()) {
        memberData = { ...(memberData || {}), ...snap.data() };
      }
    } catch (error) {
      console.warn("[S4 Auth] cloud member profile refresh failed", error);
    }
  }

  const localShopId = String(localUser.shopId || "").trim();
  const memberShopId = String(memberData?.shopId || "").trim();
  if (!localShopId && !memberShopId && !localOnly && isOnline()) {
    try {
      const index = await lookupStaffLoginIndex(localUser.username);
      if (index?.shopId) {
        memberData = { ...(memberData || {}), shopId: index.shopId };
      }
      if (index?.firebaseUid && !cloudUid) {
        memberData = { ...(memberData || {}), uid: index.firebaseUid };
      }
    } catch (error) {
      console.warn("[S4 Auth] staff login index lookup failed", error);
    }
  }

  if (memberData && isDisabledMember(memberData)) {
    return { ok: false, reason: "ACCOUNT_DISABLED" };
  }

  const profileExtras = {};
  const updates = {};
  let nextUser = localUser;

  const resolvedFirebaseUid =
    auth?.currentUser?.uid ||
    localUser.firebaseUid ||
    memberData?.uid ||
    memberData?.id ||
    "";

  if (resolvedFirebaseUid && resolvedFirebaseUid !== localUser.firebaseUid) {
    updates.firebaseUid = resolvedFirebaseUid;
  }

  const resolvedShopId =
    String(memberData?.shopId || "").trim() ||
    localShopId;

  if (resolvedShopId && resolvedShopId !== localShopId) {
    updates.shopId = resolvedShopId;
  }

  if (memberData?.permissions !== undefined && memberData?.permissions !== null) {
    updates.permissions = memberData.permissions;
    profileExtras.permissions = memberData.permissions;
  }
  if (memberData?.position) {
    profileExtras.position = memberData.position;
  }

  if (Object.keys(updates).length) {
    await updateLocalUserProfile(localUser.id, updates);
    nextUser = await getLocalUserById(localUser.id);
  }

  return { ok: true, localUser: nextUser, profileExtras };
}

function createId() {
  if (typeof globalThis.crypto?.randomUUID === "function") {
    return globalThis.crypto.randomUUID();
  }

  const bytes = new Uint8Array(16);
  globalThis.crypto.getRandomValues(bytes);
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = [...bytes].map((b) => b.toString(16).padStart(2, "0"));
  return `${hex.slice(0, 4).join("")}-${hex.slice(4, 6).join("")}-${hex
    .slice(6, 8)
    .join("")}-${hex.slice(8, 10).join("")}-${hex.slice(10).join("")}`;
}

export function buildAppUserFromLocal(localUser) {
  const uid = localUser.firebaseUid || localUser.id;

  return {
    uid,
    id: localUser.id,
    email: localUser.email || "",
    displayName: localUser.personName || localUser.username,
    emailVerified: true,
    isLocalAuth: true,
    localUserId: localUser.id,
    async getIdToken() {
      return "local-offline-token";
    },
  };
}

export function buildProfileFromLocal(localUser, extras = {}) {
  const uid = localUser.firebaseUid || localUser.id;

  return {
    uid,
    id: uid,
    role: localUser.role,
    shopId: localUser.shopId || "",
    personName: localUser.personName || localUser.username,
    username: localUser.username,
    email: localUser.email || extras.email || "",
    mobile: extras.mobile || "",
    country: extras.country || "BD",
    countryName: extras.countryName || "",
    area: extras.area || "",
    position: localUser.role === "owner" ? "মালিক" : "Salesman",
    permissions:
      localUser.role === "owner"
        ? null
        : localUser.permissions || extras.permissions || null,
    mustChangePassword: localUser.mustChangePassword,
    isEmergencyBootstrap: localUser.isEmergencyBootstrap,
    isLocalAuth: true,
    localUserId: localUser.id,
    ...extras,
  };
}

function buildDefaultShop(shopId, ownerUser) {
  return {
    id: shopId,
    companyName: "",
    ownerName: ownerUser.personName || "Admin",
    ownerUid: ownerUser.id,
    country: "BD",
    area: "",
    mobile: "",
    email: "",
    positions: [],
    inviteCode: generateInviteCode(),
    createdAt: new Date().toISOString(),
  };
}

function readLegacyCachedProfile() {
  if (typeof localStorage === "undefined") return null;

  try {
    for (let i = 0; i < localStorage.length; i += 1) {
      const key = localStorage.key(i);
      if (!key || !key.startsWith("s4-auth-profile-cache-v1:")) continue;

      const raw = localStorage.getItem(key);
      if (!raw) continue;

      const profile = JSON.parse(raw);
      if (profile?.uid || profile?.shopId) return profile;
    }
  } catch {
    return null;
  }

  return null;
}

function readLegacyCachedShop(shopId) {
  if (!shopId || typeof localStorage === "undefined") return null;

  try {
    const raw = localStorage.getItem(`s4-auth-shop-cache-v1:${shopId}`);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

// Callers at start-up can overlap (session restore, login, a second effect run in development); they share one
// run, otherwise both see zero users and the second "admin"insert fails with UNIQUE constraint failed.
let bootstrapInFlight = null;
export function ensureLocalAuthBootstrap() {
  if (!bootstrapInFlight) bootstrapInFlight = runLocalAuthBootstrap().finally(() => { bootstrapInFlight = null; });
  return bootstrapInFlight;
}

async function runLocalAuthBootstrap() {
  await bootOfflineSqlite();

  const count = await countLocalUsers();
  if (count > 0) {
    return { bootstrapped: false, shop: null };
  }

  // Fresh install: no emergency admin account — owner signs up via email (trial demo) or activates offline license later.
  return { bootstrapped: false, shop: null };
}

/**
 * Signs back in from the active offline session. localOnly: use only what is on this device (no server profile / shop /
 * licence refresh, no wait for the server token) - the boot fallback when the network is slow, so a valid mobile login
 * opens instead of showing the login page. The same local checks still apply (missing user, email not verified, staff
 * disabled in the local copy).
 */
export async function restoreLocalAuthSession({ localOnly = false } = {}) {
  await ensureLocalAuthBootstrap();

  const session = await getActiveOfflineSession();
  if (!session) return null;

  const localUser = await getLocalUserById(session.userId);
  if (!localUser || isEmailVerificationPending(localUser)) {
    await clearOfflineSessions();
    return null;
  }

  const access = await finalizeStaffLocalLogin(localUser, { localOnly });
  if (!access.ok) {
    await clearOfflineSessions();
    return null;
  }

  if (!localOnly) {
    try {
      const { getLocalAccessStatus } = await import("./licenseService.js");
      await getLocalAccessStatus();
    } catch {
      /* access policy refresh is best-effort */
    }
  }

  if (
    !localOnly &&
    isCloudAccessAllowedSync() &&
    isOnline() &&
    auth &&
    (access.localUser || localUser).firebaseUid
  ) {
    for (let attempt = 0; attempt < 24 && !auth.currentUser; attempt++) {
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
  }

  const finalUser = access.localUser || localUser;
  const shopId = finalUser?.shopId || "";

  return {
    session,
    localUser: finalUser,
    user: buildAppUserFromLocal(finalUser),
    profile: buildProfileFromLocal(finalUser, access.profileExtras || {}),
    shop: shopId ? await resolveShopForLogin(shopId, { localOnly }) : null,
  };
}

function isEmailVerificationPending(localUser) {
  return localUser?.emailVerified === false && isRealAuthEmail(localUser.email);
}

function looksLikeEmail(value) {
  return String(value || "").includes("@");
}

function isOnline() {
  return typeof navigator !== "undefined" ? navigator.onLine : false;
}

async function licenceBlocksAccess() {
  try {
    const { getLocalAccessStatus } = await import("./licenseService.js");
    return (await getLocalAccessStatus())?.accessAllowed === false;
  } catch {
    return false;
  }
}

async function ensureFirebaseSignedInAfterLocalLogin(localUser, password) {
  // Cloud sync belongs to a running trial or a cloud licence. A shop whose trial or licence has ended must still
  // reach the server to activate its new key (the server records the activation for the signed-in account), so its
  // existing account signs in here. Sync stays off until the key is active, and no new account is created.
  const cloudAllowed = isCloudAccessAllowedSync();
  if (!cloudAllowed && !(localUser?.firebaseUid && (await licenceBlocksAccess()))) return localUser;
  if (!isOnline() || !auth || !db) return localUser;

  let currentUser = localUser;
  const authEmail = resolveLocalUserAuthEmail(currentUser);
  if (!authEmail) return currentUser;

  if (auth.currentUser?.uid === currentUser.firebaseUid) {
    return currentUser;
  }

  try {
    await signInWithEmailAndPassword(auth, authEmail, password);
    if (!cloudAllowed) {
      // Signed in while blocked: take a licence S4 has issued for this device straight away.
      try {
        const licence = await import("./licenseService.js");
        await licence.tryAutoActivateRemoteLicense({ force: true, shopId: currentUser.shopId || "" });
        licence.invalidateLocalAccessCache();
      } catch {
        /* the lock screen has the same step as a button */
      }
    }
    if (auth.currentUser?.uid && auth.currentUser.uid !== currentUser.firebaseUid) {
      await updateLocalUserProfile(currentUser.id, {
        firebaseUid: auth.currentUser.uid,
        email: auth.currentUser.email || authEmail,
      });
      currentUser = await getLocalUserById(currentUser.id);
    }
    return currentUser;
  } catch (error) {
    const code = error?.code || "";
    const canProvision =
      cloudAllowed &&
      !currentUser.firebaseUid &&
      currentUser.shopId &&
      (code === "auth/user-not-found" ||
        code === "auth/invalid-credential" ||
        code === "auth/invalid-login-credentials");

    if (!canProvision) {
      console.warn(
        "[S4 Auth] Firebase session was not established after local login:",
        error?.message || error
      );
      return currentUser;
    }
  }

  try {
    const fbUser = await createFirebaseAccount(authEmail, password);
    await updateLocalUserProfile(currentUser.id, {
      firebaseUid: fbUser.uid,
      email: authEmail,
    });

    // The server accepts an owner profile only once the shop names this account as owner.
    if (currentUser.role === "owner" && currentUser.shopId) {
      const cachedShop = readLegacyCachedShop(currentUser.shopId);
      if (cachedShop) {
        await writeCloudShop(currentUser.shopId, {
          ...cachedShop,
          ownerUid: fbUser.uid,
        });
      }
    }

    await writeCloudUserProfile(fbUser.uid, {
      role: currentUser.role,
      shopId: currentUser.shopId,
      personName: currentUser.personName,
      username: currentUser.username,
      email: authEmail,
      position: currentUser.role === "owner" ? "মালিক" : "Salesman",
      permissions: currentUser.permissions,
      localUserId: currentUser.id,
    });

    currentUser = await getLocalUserById(currentUser.id);
    return currentUser;
  } catch (provisionError) {
    console.warn(
      "[S4 Auth] Could not provision Firebase account for local user:",
      provisionError?.message || provisionError
    );
    return localUser;
  }
}

async function seedCloudInviteCodesForShop(shopId, codes = []) {
  if (!db || !shopId || !codes.length) return;

  for (const code of codes) {
    try {
      await writeCloudInviteCode(code, shopId);
    } catch (error) {
      console.warn("[S4 Auth] Could not write cloud invite code", code, error);
    }
  }
}

async function getUserProfileWithRetry(uid, retries = 7) {
  let lastError;
  for (let attempt = 0; attempt <= retries; attempt += 1) {
    try {
      return await getDoc(doc(db, "users", uid));
    } catch (error) {
      lastError = error;
      if (error?.code !== "permission-denied" || attempt === retries) break;
      const delay = Math.min(500 * 2 ** attempt, 4000);
      await new Promise((resolve) => setTimeout(resolve, delay));
    }
  }

  if (lastError?.code === "permission-denied") {
    // Every retry failed identically — this is not a transient race, so
    // find out what the token Firestore actually used looked like
    // instead of surfacing a generic "server issue"to the user.
    const diagnostic = await computeAuthDiagnostics({ auth, expectedUid: uid }).catch(
      (diagError) => ({
        ok: false,
        verdict: "DIAGNOSTIC_FAILED",
        error: diagError?.message || String(diagError),
      })
    );
    logAuthDiagnostic("login-profile-read-denied", diagnostic);
    lastError.s4Diagnostics = diagnostic;

    if (diagnostic?.verdict === "UID_MISMATCH") {
      // The session Firestore is using belongs to a different account
      // than the one we just signed in as. Clear it so the *next* login
      // attempt starts from a clean slate instead of failing forever.
      try { await signOut(auth); } catch {}
    }
  }

  throw lastError;
}

function buildFirebaseErrorResult(error) {
  const diagnostic = error?.s4Diagnostics || null;
  return {
    ok: false,
    reason: diagnostic?.verdict === "CLOCK_SKEW" ? "DEVICE_CLOCK_SKEW" : "FIREBASE_ERROR",
    code: error?.code || "",
    message: error?.message || String(error),
    diagnostics: diagnostic,
  };
}

async function loginWithFirebaseEmail(email, password) {
  if (!auth || !db) {
    return { ok: false, reason: "FIREBASE_UNAVAILABLE" };
  }

  let cred;
  try {
    cred = await signInWithEmailAndPassword(auth, email.trim(), password);
  } catch (error) {
    try { await signOut(auth); } catch {}
    throw error;
  }

  const fbUser = cred.user;

  if (!fbUser.emailVerified && isRealAuthEmail(fbUser.email)) {
    try { await signOut(auth); } catch {}
    return {
      ok: false,
      reason: "EMAIL_NOT_VERIFIED",
      rawFirebaseUser: fbUser,
    };
  }

  try {
    // Force a fresh ID token so Firestore rules immediately see the
    // just-created auth session (avoids a transient permission-denied
    // race on the very first read right after sign-in).
    await fbUser.getIdToken(true);
  } catch (error) {
    console.warn("[S4 Auth] ID token refresh failed after sign-in", error);
  }

  const profSnap = await getUserProfileWithRetry(fbUser.uid);
  if (!profSnap.exists()) {
    try { await signOut(auth); } catch {}
    return { ok: false, reason: "PROFILE_NOT_FOUND" };
  }

  const profData = profSnap.data();

  if (profData.status === "disabled" || profData.status === "closed" || profData.isDeleted === true) {
    try { await signOut(auth); } catch {}
    return { ok: false, reason: "ACCOUNT_DISABLED" };
  }

  let shop = null;

  if (profData.shopId) {
    const shopSnap = await getDoc(doc(db, "shops", profData.shopId));
    if (shopSnap.exists()) {
      shop = { id: shopSnap.id, ...shopSnap.data() };
    }
  }

  const normalizedEmail = email.trim().toLowerCase();
  let localUser = await getLocalUserByFirebaseUid(fbUser.uid);

  if (!localUser) {
    localUser = await getLocalUserByEmail(normalizedEmail);
  }

  if (localUser) {
    await updateLocalUserPassword(localUser.id, password, {
      clearEmergencyBootstrap: true,
    });
    await updateLocalUserProfile(localUser.id, {
      email: fbUser.email || normalizedEmail,
      firebaseUid: fbUser.uid,
      shopId: profData.shopId || localUser.shopId || "",
      role: profData.role || localUser.role,
      personName: profData.personName || localUser.personName,
      permissions: profData.permissions ?? localUser.permissions,
      emailVerified: true,
    });
    localUser = await getLocalUserById(localUser.id);
  } else {
    localUser = await createLocalUser({
      username: profData.username || normalizedEmail.split("@")[0],
      password,
      role: profData.role === "salesman" ? "salesman" : "owner",
      personName: profData.personName || profData.username || normalizedEmail.split("@")[0],
      email: fbUser.email || normalizedEmail,
      firebaseUid: fbUser.uid,
      shopId: profData.shopId || "",
      permissions: profData.permissions ?? null,
      mustChangePassword: false,
      isEmergencyBootstrap: false,
      emailVerified: true,
    });
  }

  const login = await verifyLocalUserPassword(localUser.username, password, {
    createSession: true,
  });

  if (!login.ok) {
    return login;
  }

  const profileExtras = {
    mobile: profData.mobile || "",
    country: profData.country || "BD",
    countryName: profData.countryName || "",
    area: profData.area || "",
    companyName: profData.companyName || shop?.companyName || "",
    joinedShopName: profData.joinedShopName || "",
    permissions: profData.permissions ?? null,
  };

  const user = buildAppUserFromLocal(localUser);
  user.email = fbUser.email || user.email;
  user.emailVerified = true;

  return {
    ok: true,
    user,
    profile: buildProfileFromLocal(localUser, profileExtras),
    shop,
    migratedFromFirebase: true,
  };
}

export async function loginWithLocalCredentials(username, password) {
  return loginWithCredentials(username, password);
}

async function loginWithRemoteStaffUsername(username, password) {
  if (!isOnline() || !auth || !db) {
    return { ok: false, reason: "OFFLINE_STAFF_LOGIN" };
  }

  const index = await lookupStaffLoginIndex(username);
  if (!index?.authEmail) {
    return { ok: false, reason: "USER_NOT_FOUND" };
  }

  try {
    return await loginWithFirebaseEmail(index.authEmail, password);
  } catch (error) {
    const code = error?.code || "";
    if (
      code === "auth/wrong-password" ||
      code === "auth/invalid-credential" ||
      code === "auth/invalid-login-credentials"
    ) {
      return { ok: false, reason: "INVALID_PASSWORD" };
    }

    return buildFirebaseErrorResult(error);
  }
}

export async function loginWithCredentials(identifier, password) {
  await ensureLocalAuthBootstrap();

  const trimmed = String(identifier || "").trim();
  if (!trimmed || !password) {
    return { ok: false, reason: "VALIDATION" };
  }

  let localResult = await verifyLocalUserPassword(trimmed, password, {
    createSession: true,
  });

  if (!localResult.ok && localResult.reason === "USER_NOT_FOUND" && looksLikeEmail(trimmed)) {
    const byEmail = await getLocalUserByEmail(trimmed);
    if (byEmail) {
      localResult = await verifyLocalUserPassword(byEmail.username, password, {
        createSession: true,
      });
    }
  }

  // Unverified real-email accounts may only pass through the server, which re-checks verification.
  if (localResult.ok && isEmailVerificationPending(localResult.user)) {
    await clearOfflineSessions();
    if (!isOnline()) {
      return { ok: false, reason: "EMAIL_NOT_VERIFIED" };
    }
    try {
      return await loginWithFirebaseEmail(localResult.user.email, password);
    } catch (error) {
      return buildFirebaseErrorResult(error);
    }
  }

  if (localResult.ok) {
    const linkedUser = await ensureFirebaseSignedInAfterLocalLogin(localResult.user, password);
    const access = await finalizeStaffLocalLogin(linkedUser || localResult.user);
    if (!access.ok) {
      await clearOfflineSessions();
      try { await signOut(auth); } catch {}
      return access;
    }

    const finalUser = access.localUser || linkedUser || localResult.user;
    const shopId = finalUser?.shopId || localResult.user?.shopId;
    return {
      ok: true,
      user: buildAppUserFromLocal(finalUser),
      profile: buildProfileFromLocal(finalUser, access.profileExtras || {}),
      shop: shopId ? await resolveShopForLogin(shopId) : null,
    };
  }

  if (localResult.reason === "LOCKED") {
    return localResult;
  }

  if (looksLikeEmail(trimmed)) {
    if (!isOnline()) {
      if (localResult.ok) {
        const linkedUser = await ensureFirebaseSignedInAfterLocalLogin(localResult.user, password);
        const access = await finalizeStaffLocalLogin(linkedUser || localResult.user);
        if (!access.ok) {
          await clearOfflineSessions();
          try { await signOut(auth); } catch {}
          return access;
        }
        const finalUser = access.localUser || linkedUser || localResult.user;
        const shopId = finalUser?.shopId || localResult.user?.shopId;
        return {
          ok: true,
          user: buildAppUserFromLocal(finalUser),
          profile: buildProfileFromLocal(finalUser, access.profileExtras || {}),
          shop: shopId ? await resolveShopForLogin(shopId) : null,
        };
      }
      if (localResult.reason === "INVALID_PASSWORD") {
        return { ok: false, reason: "OFFLINE_EMAIL" };
      }
      return { ok: false, reason: "OFFLINE_EMAIL" };
    }

    try {
      const firebaseResult = await loginWithFirebaseEmail(trimmed, password);
      if (firebaseResult.ok || firebaseResult.reason === "EMAIL_NOT_VERIFIED") {
        try {
          const { getLocalAccessStatus } = await import("./licenseService.js");
          await getLocalAccessStatus();
        } catch {
          /* trial sync after online login is best-effort */
        }
        return firebaseResult;
      }
      if (localResult.reason === "INVALID_PASSWORD") {
        return localResult;
      }
      return firebaseResult;
    } catch (error) {
      if (localResult.reason === "INVALID_PASSWORD") {
        return localResult;
      }
      return buildFirebaseErrorResult(error);
    }
  }

  if (
    !localResult.ok &&
    localResult.reason === "USER_NOT_FOUND" &&
    !looksLikeEmail(trimmed)
  ) {
    if (!isOnline()) {
      return { ok: false, reason: "OFFLINE_STAFF_LOGIN" };
    }

    const remoteResult = await loginWithRemoteStaffUsername(trimmed, password);
    if (remoteResult.ok || remoteResult.reason === "EMAIL_NOT_VERIFIED") {
      return remoteResult;
    }
    if (remoteResult.reason === "INVALID_PASSWORD") {
      return remoteResult;
    }
  }

  return localResult;
}

export async function logoutLocalAuth() {
  await clearOfflineSessions();
}

const LOCAL_INVITE_CODES_KEY = "s4-local-invite-codes-v1";

function loadLocalInviteCodesMap() {
  if (typeof localStorage === "undefined") return {};

  try {
    const raw = localStorage.getItem(LOCAL_INVITE_CODES_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

function saveLocalInviteCodesMap(map) {
  if (typeof localStorage === "undefined") return;
  try {
    localStorage.setItem(LOCAL_INVITE_CODES_KEY, JSON.stringify(map));
  } catch {}
}

export function createLocalInviteCodesForShop(shopId, count = 3) {
  const map = loadLocalInviteCodesMap();
  const codes = [];

  for (let i = 0; i < count; i += 1) {
    const code = generateInviteCode();
    map[code] = {
      shopId,
      used: false,
      createdAt: new Date().toISOString(),
      expiresAt: new Date(Date.now() + INVITE_CODE_TTL_MS).toISOString(),
    };
    codes.push(code);
  }

  saveLocalInviteCodesMap(map);
  return codes;
}

export function addLocalInviteCode(shopId, code) {
  if (!shopId || !code) return;

  const map = loadLocalInviteCodesMap();
  map[String(code).toUpperCase()] = {
    shopId,
    used: false,
    createdAt: new Date().toISOString(),
    expiresAt: new Date(Date.now() + INVITE_CODE_TTL_MS).toISOString(),
  };
  saveLocalInviteCodesMap(map);
}

async function resolveInviteCode(inviteCode) {
  const code = String(inviteCode || "").trim().toUpperCase();
  if (!code) throw { code: "invite/required" };

  // The cloud copy is the only one the server accepts; a local copy may be stale or deleted.
  const online = typeof navigator !== "undefined" ? navigator.onLine : false;
  if (!online || !db) throw { code: "OFFLINE_REQUIRED" };

  const codeRef = doc(db, "inviteCodes", code);
  const codeSnap = await getDoc(codeRef);
  if (!codeSnap.exists()) throw { code: "invite/not-found" };
  const inviteData = codeSnap.data() || {};
  if (inviteData.used === true) throw { code: "invite/already-used" };
  if (inviteData.expiresAt) {
    const exp = Date.parse(String(inviteData.expiresAt));
    if (Number.isFinite(exp) && exp <= Date.now()) throw { code: "invite/expired" };
  }

  const shopId = String(inviteData.shopId || "").trim();
  if (!shopId) throw { code: "invite/not-found" };

  // The shop record is readable by its members only, so it is fetched after the account has joined.
  return {
    code,
    shopId,
    source: "cloud",
  };
}

async function markInviteCodeUsed(inviteInfo, usedBy, usedByName) {
  if (!db) throw new Error("Invite code could not be marked used in cloud. Check internet and try again.");

  const usedAt = new Date().toISOString();
  try {
    await updateDoc(doc(db, "inviteCodes", inviteInfo.code), {
      used: true,
      usedBy,
      usedByName,
      usedAt,
    });
  } catch (error) {
    console.warn("[S4 Auth] Could not mark cloud invite code used", error);
    throw new Error("Invite code could not be marked used in cloud. Check internet and try again.");
  }

  const map = loadLocalInviteCodesMap();
  if (map[inviteInfo.code]) {
    map[inviteInfo.code] = { ...map[inviteInfo.code], used: true, usedBy, usedByName, usedAt };
    saveLocalInviteCodesMap(map);
  }
}

const USERNAME_TAKEN = {
  ok: false,
  code: "auth/username-taken",
  message: "এই ইউজারনেম আগেই নেওয়া হয়েছে, অন্য একটি দিন / Username already taken, choose another",
};

async function isUsernameTaken(username) {
  return Boolean(await lookupStaffLoginIndex(username));
}

function requireOwnerSignupFields({
  username,
  password,
  personName,
  companyName,
  area,
  mobile,
  email,
  emailCode,
} = {}) {
  const mobileDigits = String(mobile || "").replace(/\D/g, "");
  if (!String(personName || "").trim()) return "SIGNUP_FIELDS_REQUIRED";
  if (!String(username || "").trim()) return "SIGNUP_FIELDS_REQUIRED";
  if (!String(companyName || "").trim()) return "SIGNUP_FIELDS_REQUIRED";
  if (!String(area || "").trim()) return "SIGNUP_FIELDS_REQUIRED";
  if (mobileDigits.length < 8) return "SIGNUP_MOBILE_REQUIRED";
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(email || "").trim().toLowerCase())) {
    return "SIGNUP_EMAIL_REQUIRED";
  }
  if (!/^\d{6}$/.test(String(emailCode || "").trim())) return "EMAIL_CODE_REQUIRED";
  if (String(password || "").length < 6) return "SIGNUP_FIELDS_REQUIRED";
  return null;
}

export async function registerLocalOwnerAccount({
  username,
  password,
  personName,
  companyName,
  country = "BD",
  countryName = "",
  area = "",
  mobile = "",
  email = "",
  emailCode = "",
} = {}) {
  await bootOfflineSqlite();
  if (!isOnline()) {
    return { ok: false, reason: "OFFLINE_SIGNUP_BLOCKED" };
  }
  if (!isCloudAccessAllowedSync()) {
    return { ok: false, reason: "CLOUD_NOT_LICENSED" };
  }
  assertFirebaseReady(true);

  const fieldFail = requireOwnerSignupFields({
    username,
    password,
    personName,
    companyName,
    area,
    mobile,
    email,
    emailCode,
  });
  if (fieldFail) return { ok: false, reason: fieldFail };

  if (await isUsernameTaken(username)) return USERNAME_TAKEN;

  const shopId = createId();
  const authEmail = buildLocalAuthEmail(username, shopId, email);
  if (!authEmail.isRealEmail) {
    return { ok: false, reason: "SIGNUP_EMAIL_REQUIRED" };
  }
  const fbUser = await createFirebaseAccount(authEmail.email, password, { emailCode });
  const verificationSent = await sendVerificationEmailIfNeeded(fbUser);

  const localUser = await createLocalUser({
    username,
    password,
    role: "owner",
    personName,
    email: authEmail.email,
    firebaseUid: fbUser.uid,
    shopId,
    mustChangePassword: false,
    isEmergencyBootstrap: false,
    emailVerified: true,
  });

  const shop = {
    id: shopId,
    companyName: String(companyName || "").trim(),
    ownerName: String(personName || "").trim(),
    ownerUid: fbUser.uid,
    country,
    countryName,
    area: String(area || "").trim(),
    mobile: String(mobile || "").trim(),
    email: String(email || "").trim().toLowerCase(),
    positions: [],
    inviteCode: generateInviteCode(),
    createdAt: new Date().toISOString(),
  };

  const inviteCodes = createLocalInviteCodesForShop(shopId, 3);

  const profileExtras = {
    mobile: shop.mobile,
    country,
    countryName,
    area: shop.area,
    companyName: shop.companyName,
  };

  await writeCloudShop(shopId, shop);
  await writeCloudUserProfile(fbUser.uid, {
    role: "owner",
    shopId,
    personName,
    username,
    email: authEmail.email,
    mobile: shop.mobile,
    country,
    countryName,
    area: shop.area,
    companyName: shop.companyName,
    position: "মালিক",
    localUserId: localUser.id,
  });
  // The server only accepts invite codes from an existing shop owner profile.
  await seedCloudInviteCodesForShop(shopId, inviteCodes);

  await writeStaffLoginIndex({
    username,
    shopId,
    authEmail: authEmail.email,
    firebaseUid: fbUser.uid,
    personName,
  });

  await saveShopRecord(shopId, shop, {
    ownerUid: fbUser.uid,
    profile: buildProfileFromLocal(localUser, profileExtras),
    user: buildAppUserFromLocal(localUser),
  });

  let deskSynced = false;
  try {
    const { syncVendorDeskInstallContext } = await import("./licenseService.js");
    for (let attempt = 0; attempt < 3 && !deskSynced; attempt += 1) {
      deskSynced = !!(await syncVendorDeskInstallContext(shop));
    }
  } catch {
    deskSynced = false;
  }

  // Email OTP was required above; treat signup as verified for app session.
  const login = await verifyLocalUserPassword(username, password, {
    createSession: true,
  });

  if (!login.ok) {
    return login;
  }

  const appUser = buildAppUserFromLocal(localUser);
  appUser.email = authEmail.email;
  appUser.emailVerified = true;

  return {
    ok: true,
    user: appUser,
    profile: buildProfileFromLocal(localUser, {
      ...profileExtras,
      emailVerified: true,
    }),
    shop,
    deskSynced,
    verificationSent,
  };
}

function requireStaffSignupFields({
  username,
  password,
  personName,
  inviteCode,
  area,
  mobile,
  email,
  emailCode,
} = {}) {
  const mobileDigits = String(mobile || "").replace(/\D/g, "");
  if (!String(personName || "").trim()) return "SIGNUP_FIELDS_REQUIRED";
  if (!String(username || "").trim()) return "SIGNUP_FIELDS_REQUIRED";
  if (!String(inviteCode || "").trim()) return "SIGNUP_FIELDS_REQUIRED";
  if (!String(area || "").trim()) return "SIGNUP_FIELDS_REQUIRED";
  if (mobileDigits.length < 8) return "SIGNUP_MOBILE_REQUIRED";
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(email || "").trim().toLowerCase())) {
    return "SIGNUP_EMAIL_REQUIRED";
  }
  if (!/^\d{6}$/.test(String(emailCode || "").trim())) return "EMAIL_CODE_REQUIRED";
  if (String(password || "").length < 6) return "SIGNUP_FIELDS_REQUIRED";
  return null;
}

export async function registerLocalSalesmanAccount({
  username,
  password,
  personName,
  inviteCode,
  country = "BD",
  countryName = "",
  area = "",
  mobile = "",
  email = "",
  emailCode = "",
  permissions = null,
} = {}) {
  await bootOfflineSqlite();
  if (!isOnline()) {
    return { ok: false, reason: "OFFLINE_SIGNUP_BLOCKED" };
  }
  if (!isCloudAccessAllowedSync()) {
    return { ok: false, reason: "CLOUD_NOT_LICENSED" };
  }
  assertFirebaseReady(true);

  const fieldFail = requireStaffSignupFields({
    username,
    password,
    personName,
    inviteCode,
    area,
    mobile,
    email,
    emailCode,
  });
  if (fieldFail) return { ok: false, reason: fieldFail };

  const inviteInfo = await resolveInviteCode(inviteCode);
  if (await isUsernameTaken(username)) return USERNAME_TAKEN;
  const authEmail = buildLocalAuthEmail(username, inviteInfo.shopId, email);
  if (!authEmail.isRealEmail) {
    return { ok: false, reason: "SIGNUP_EMAIL_REQUIRED" };
  }
  const fbUser = await createFirebaseAccount(authEmail.email, password, { emailCode });
  await markInviteCodeUsed(inviteInfo, fbUser.uid, personName);
  const verificationSent = await sendVerificationEmailIfNeeded(fbUser);

  const localUser = await createLocalUser({
    username,
    password,
    role: "salesman",
    personName,
    email: authEmail.email,
    firebaseUid: fbUser.uid,
    shopId: inviteInfo.shopId,
    permissions,
    mustChangePassword: false,
    isEmergencyBootstrap: false,
    emailVerified: true,
  });

  const profileExtras = {
    mobile: String(mobile || "").trim(),
    country,
    countryName,
    area: String(area || "").trim(),
    joinedShopName: "",
    permissions,
  };

  await writeCloudUserProfile(fbUser.uid, {
    role: "salesman",
    shopId: inviteInfo.shopId,
    personName,
    username,
    email: authEmail.email,
    mobile: profileExtras.mobile,
    country,
    countryName,
    area: profileExtras.area,
    joinedShopName: profileExtras.joinedShopName,
    position: "Salesman",
    permissions,
    inviteCode: inviteInfo.code,
    localUserId: localUser.id,
  });

  await writeStaffLoginIndex({
    username,
    shopId: inviteInfo.shopId,
    authEmail: authEmail.email,
    firebaseUid: fbUser.uid,
    personName,
  });

  // The account is a member now, so the server lets it read the shop.
  const shopSnap = await getDoc(doc(db, "shops", inviteInfo.shopId));
  const shop = {
    id: inviteInfo.shopId,
    ...(shopSnap.exists() ? shopSnap.data() : {}),
  };
  if (shop.companyName) {
    profileExtras.joinedShopName = shop.companyName;
    await writeCloudUserProfile(fbUser.uid, { joinedShopName: shop.companyName });
  }

  await saveShopRecord(inviteInfo.shopId, shop);

  const login = await verifyLocalUserPassword(username, password, {
    createSession: true,
  });

  if (!login.ok) {
    return login;
  }

  const appUser = buildAppUserFromLocal(localUser);
  appUser.email = authEmail.email;
  appUser.emailVerified = true;

  return {
    ok: true,
    user: appUser,
    profile: buildProfileFromLocal(localUser, {
      ...profileExtras,
      emailVerified: true,
    }),
    shop,
    verificationSent,
  };
}

export async function repairStaffProfileIfNeeded(localUserId) {
  if (!localUserId) return null;

  await ensureLocalAuthBootstrap();
  const localUser = await getLocalUserById(localUserId);
  if (!localUser || localUser.role === "owner" || String(localUser.shopId || "").trim()) {
    return null;
  }

  const access = await finalizeStaffLocalLogin(localUser);
  if (!access.ok) {
    return { ok: false, reason: access.reason };
  }

  const finalUser = access.localUser || localUser;
  const shopId = String(finalUser.shopId || "").trim();
  if (!shopId) return null;

  return {
    ok: true,
    localUser: finalUser,
    profile: buildProfileFromLocal(finalUser, access.profileExtras || {}),
    shop: await resolveShopForLogin(shopId),
  };
}

export function friendlyLocalAuthError(result, lang = "bn") {
  const isBn = lang === "bn";
  const reason = result?.reason || "UNKNOWN";

  const map = {
    USER_NOT_FOUND: isBn ? "ইউজারনেম/ইমেইল পাওয়া যায়নি" : "Username/email not found",
    INVALID_PASSWORD: isBn ? "পাসওয়ার্ড ভুল" : "Incorrect password",
    LOCKED: isBn
      ? "অ্যাকাউন্ট লক — ১৫ মিনিট পর আবার চেষ্টা করুন"
      : "Account locked — try again in 15 minutes",
    OFFLINE_EMAIL: isBn
      ? "পুরনো ইমেইল অ্যাকাউন্ট offline-এ কাজ করবে না। একবার internet দিয়ে email login করুন।"
      : "Legacy email accounts need internet once. Please login with email while online.",
    PROFILE_NOT_FOUND: isBn
      ? "Firebase-এ প্রোফাইল পাওয়া যায়নি"
      : "Profile not found in cloud",
    FIREBASE_UNAVAILABLE: isBn
      ? "Firebase প্রস্তুত নয়"
      : "Firebase is not ready",
    CLOUD_NOT_LICENSED: isBn
      ? "এই লাইসেন্সে online/cloud সুবিধা নেই — শুধু local username/password দিয়ে কাজ করুন"
      : "This license has no online/cloud access — use local username and password only",
    LOCAL_LOGIN_ONLY: isBn
      ? "শুধু দোকানের local username/password দিয়ে login করুন (email signup বন্ধ)"
      : "Log in with the shop's local username and password only (email signup is disabled)",
    OFFLINE_REQUIRED: isBn
      ? "অ্যাকাউন্ট তৈরি/যোগদানের জন্য ইন্টারনেট লাগবে"
      : "Internet is required to create or join an account",
    OFFLINE_SIGNUP_BLOCKED: isBn
      ? "নতুন অ্যাকাউন্ট শুধু অনলাইনে — প্রথমে ইন্টারনেট চালু করে Create Account করুন"
      : "New accounts require internet — turn on connection and use Create Account",
    OFFLINE_STAFF_LOGIN: isBn
      ? "নতুন device-এ প্রথম login-এর জন্য একবার internet লাগবে"
      : "Internet is required once for first login on a new device",
    EMAIL_NOT_VERIFIED: isBn
      ? "ইমেইল এখনো যাচাই হয়নি — ইমেইলের লিংকে ক্লিক করে ইন্টারনেট চালু রেখে আবার Login করুন"
      : "Email not verified yet — open the link in your email, then log in again while online",
    EMAIL_CODE_REQUIRED: isBn
      ? "ইমেইলে আসা ৬ সংখ্যার কোড ছাড়া অ্যাকাউন্ট তৈরি হবে না"
      : "A 6-digit email code is required before creating an account",
    SIGNUP_FIELDS_REQUIRED: isBn
      ? "অ্যাকাউন্টের সব ঘর পূরণ করতে হবে — কোনো কিছু খালি রাখা যাবে না"
      : "Every account field is required — nothing can be left blank",
    SIGNUP_MOBILE_REQUIRED: isBn
      ? "সঠিক মোবাইল নম্বর দিন"
      : "Enter a valid mobile number",
    SIGNUP_EMAIL_REQUIRED: isBn
      ? "সঠিক ইমেইল দিতে হবে"
      : "A valid email is required",
    VENDOR_DESK_SYNC_FAILED: isBn
      ? "অ্যাকাউন্ট তৈরি হয়েছে কিন্তু Vendor Desk-এ তথ্য যায়নি — ইন্টারনেট চেক করে আবার চেষ্টা করুন বা সাপোর্টে যোগাযোগ করুন"
      : "Account was created but Vendor Desk did not receive the details — check internet and retry or contact support",
    ACCOUNT_DISABLED: isBn
      ? "এই অ্যাকাউন্ট বন্ধ করা হয়েছে। মালিকের সাথে যোগাযোগ করুন"
      : "This account has been closed. Contact the owner",
    VALIDATION: isBn
      ? "ইউজারনেম/ইমেইল ও পাসওয়ার্ড দিন"
      : "Username/email and password required",
    DEVICE_CLOCK_SKEW: isBn
      ? "আপনার ডিভাইসের তারিখ/সময় ভুল আছে, তাই Login যাচাই করা যাচ্ছে না। Settings > Date & time-এ গিয়ে 'Automatic date & time'চালু করুন, তারপর আবার Login করুন।"
      : "Your device's date & time is wrong, so login can't be verified. Turn on 'Automatic date & time'in your phone's Settings, then log in again.",
  };

  if (reason === "FIREBASE_ERROR") {
    const code = result?.code || "";
    if (code === "auth/invalid-credential" || code === "auth/wrong-password" || code === "auth/user-not-found") {
      return isBn ? "ইমেইল বা পাসওয়ার্ড ভুল" : "Incorrect email or password";
    }
    if (code === "auth/network-request-failed") {
      const native =
        typeof window !== "undefined" && window.Capacitor?.isNativePlatform?.() === true;
      return native
        ? isBn
          ? "ফোন সার্ভারে পৌঁছাতে পারেনি (Wi‑Fi আছে কিন্তু অ্যাপের নেটওয়ার্ক ব্যর্থ হতে পারে)। Chrome-এ erp.s4businessthinking.com খুলুন; EXE-এর মতো একই ইমেইল+পাসওয়ার্ড দিন; না হলে অ্যাপ ডাটা মুছে v1.0.102 APK আপডেট করুন।"
          : "The app could not reach the S4 server (Wi‑Fi may show OK but in-app network failed). Open erp.s4businessthinking.com in Chrome, use the same email and password as on EXE, or clear app data and update to v1.0.102."
        : isBn
          ? "ইন্টারনেট সংযোগ চেক করুন"
          : "Please check your internet connection";
    }
    if (code === "permission-denied") {
      const detail = String(result?.message || "").slice(0, 120);
      const diagSummary = summarizeDiagnostic(result?.diagnostics);
      return (
        (isBn
          ? "সাময়িক সার্ভার সমস্যা হয়েছে — আবার Login করুন"
          : "Temporary server issue — please try logging in again") +
        ` [${code}${detail ? ": " + detail : ""}${diagSummary ? " | " + diagSummary : ""}]`
      );
    }
    return (
      (result?.message || (isBn ? "লগইন ব্যর্থ" : "Login failed")) +
      (code ? ` [${code}]` : "")
    );
  }

  return map[reason] || (isBn ? "লগইন ব্যর্থ" : "Login failed");
}
