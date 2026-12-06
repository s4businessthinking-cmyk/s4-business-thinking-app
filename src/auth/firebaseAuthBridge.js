import {
  createUserWithEmailAndPassword,
  getSecondaryAuth,
  sendEmailVerification,
  signInWithEmailAndPassword,
} from "../backend/auth";
import { deleteDoc, doc, getDoc, setDoc, serverTimestamp } from "../backend/firestore";
import { auth, db } from "../firebase-config";

const LOCAL_EMAIL_DOMAIN = "s4local.app";

const PROVISIONER_APP_NAME = "s4-staff-provisioner";

export function sanitizeEmailPart(value) {
  return String(value || "").trim().toLowerCase().replace(/[^a-z0-9]/g, "") || "user";
}

export function buildLocalAuthEmail(username, shopId, providedEmail = "") {
  const trimmed = String(providedEmail || "").trim().toLowerCase();
  if (trimmed && trimmed.includes("@") && !trimmed.endsWith(`@${LOCAL_EMAIL_DOMAIN}`)) {
    return { email: trimmed, isRealEmail: true };
  }

  const userPart = sanitizeEmailPart(username);
  const shopPart = sanitizeEmailPart(shopId);
  return {
    email: `${userPart}.${shopPart}@${LOCAL_EMAIL_DOMAIN}`,
    isRealEmail: false,
  };
}

export function resolveLocalUserAuthEmail(localUser) {
  const stored = String(localUser?.email || "").trim().toLowerCase();
  if (stored && stored.includes("@")) {
    return stored;
  }

  if (!localUser?.username || !localUser?.shopId) return "";
  return buildLocalAuthEmail(localUser.username, localUser.shopId).email;
}

export function isRealAuthEmail(email) {
  const value = String(email || "").trim().toLowerCase();
  return Boolean(value && value.includes("@") && !value.endsWith(`@${LOCAL_EMAIL_DOMAIN}`));
}

export function isOnline() {
  return typeof navigator !== "undefined" ? navigator.onLine : false;
}

function getProvisionerAuth() {
  return getSecondaryAuth(PROVISIONER_APP_NAME);
}

export function assertFirebaseReady(requireNetwork = true) {
  if (!auth || !db) {
    const error = new Error("Firebase is not ready.");
    error.code = "FIREBASE_UNAVAILABLE";
    throw error;
  }

  if (requireNetwork && !isOnline()) {
    const error = new Error("Internet connection is required for this action.");
    error.code = "OFFLINE_REQUIRED";
    throw error;
  }
}

export async function createFirebaseAccount(email, password, { useProvisioner = false, emailCode = "" } = {}) {
  assertFirebaseReady(true);
  const authInstance = useProvisioner ? getProvisionerAuth() : auth;
  const ownerToken = useProvisioner ? await auth.currentUser?.getIdToken?.().catch(() => null) : null;
  const cred = await createUserWithEmailAndPassword(authInstance, email, password, emailCode, ownerToken);
  return cred.user;
}

export async function signInFirebaseAccount(email, password) {
  assertFirebaseReady(true);
  const cred = await signInWithEmailAndPassword(auth, email.trim(), password);
  return cred.user;
}

export async function sendVerificationEmailIfNeeded(firebaseUser) {
  if (!firebaseUser || firebaseUser.emailVerified) return false;
  if (!isRealAuthEmail(firebaseUser.email)) return false;
  await sendEmailVerification(firebaseUser);
  return true;
}

export async function writeCloudUserProfile(firebaseUid, data = {}) {
  assertFirebaseReady(false);
  await setDoc(
    doc(db, "users", firebaseUid),
    {
      ...data,
      uid: firebaseUid,
      id: firebaseUid,
      createdAt: data.createdAt || new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    },
    { merge: true }
  );
}

export async function writeCloudShop(shopId, data = {}) {
  assertFirebaseReady(false);
  await setDoc(
    doc(db, "shops", shopId),
    {
      ...data,
      id: shopId,
      updatedAt: new Date().toISOString(),
    },
    { merge: true }
  );
}

const INVITE_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export async function writeCloudInviteCode(code, shopId, { expiresAt } = {}) {
  assertFirebaseReady(false);
  await setDoc(doc(db, "inviteCodes", code), {
    shopId,
    used: false,
    createdAt: serverTimestamp(),
    expiresAt: expiresAt || new Date(Date.now() + INVITE_TTL_MS).toISOString(),
  });
}

export function normalizeStaffUsername(username) {
  return String(username || "").trim().toLowerCase();
}

export async function writeStaffLoginIndex({
  username,
  shopId,
  authEmail,
  firebaseUid,
  personName = "",
} = {}) {
  assertFirebaseReady(false);

  const id = normalizeStaffUsername(username);
  if (!id || !shopId || !authEmail || !firebaseUid) {
    throw new Error("Staff login index requires username, shopId, authEmail, and firebaseUid.");
  }

  await setDoc(
    doc(db, "staffLoginIndex", id),
    {
      username: id,
      shopId,
      authEmail,
      firebaseUid,
      personName,
      updatedAt: new Date().toISOString(),
    },
    { merge: true }
  );
}

export async function lookupStaffLoginIndex(username) {
  if (!db) return null;

  const id = normalizeStaffUsername(username);
  if (!id) return null;

  const snap = await getDoc(doc(db, "staffLoginIndex", id));
  return snap.exists() ? snap.data() : null;
}

export async function deleteStaffLoginIndex(username) {
  if (!db) return;

  const id = normalizeStaffUsername(username);
  if (!id) return;

  try {
    await deleteDoc(doc(db, "staffLoginIndex", id));
  } catch (error) {
    console.warn("[S4 Auth] Could not delete staff login index", id, error);
  }
}
