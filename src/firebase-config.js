// ============================================================
//  CLOUD CONFIG — S4 Business Thinking (own ERP server on the VPS)
// ============================================================
import { getAuth } from "./backend/auth";
import { getFirestore } from "./backend/firestore";

export const FIREBASE_READY = true;

export const auth = getAuth();
export const db = getFirestore();

// ============================================================
// COUNTRIES — for sign up form
// ============================================================
export const COUNTRIES = [
  { code: "BD", name: "Bangladesh", dial: "+880" },
  { code: "IN", name: "India",      dial: "+91" },
  { code: "PK", name: "Pakistan",   dial: "+92" },
  { code: "MY", name: "Malaysia",   dial: "+60" },
  { code: "SG", name: "Singapore",  dial: "+65" },
  { code: "AE", name: "UAE",        dial: "+971" },
  { code: "SA", name: "Saudi Arabia", dial: "+966" },
  { code: "GB", name: "UK",         dial: "+44" },
  { code: "US", name: "USA",        dial: "+1" },
];

// ============================================================
// HELPERS
// ============================================================
// Cryptographically random invite codes (ambiguous 0/O/1/I omitted). Do not use Math.random.
const INVITE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
export const generateInviteCode = (length = 10) => {
  const n = Math.max(8, Math.min(32, Number(length) || 10));
  const bytes = new Uint8Array(n);
  crypto.getRandomValues(bytes);
  let out = "";
  for (let i = 0; i < n; i += 1) out += INVITE_ALPHABET[bytes[i] % INVITE_ALPHABET.length];
  return out;
};

/** Default invite lifetime for newly issued staff codes (7 days). */
export const INVITE_CODE_TTL_MS = 7 * 24 * 60 * 60 * 1000;

const AUTH_ERROR_TEXT = {
  "auth/invalid-email": ["ইমেইল ফরম্যাট ভুল", "The email address is not valid"],
  "auth/user-not-found": ["এই ইমেইলে কোন অ্যাকাউন্ট নেই", "No account with this email"],
  "auth/wrong-password": ["পাসওয়ার্ড ভুল", "Wrong password"],
  "auth/invalid-credential": ["ইমেইল বা পাসওয়ার্ড ভুল", "Wrong email or password"],
  "auth/email-already-in-use": ["এই ইমেইল ইতিমধ্যে ব্যবহৃত হয়েছে", "This email is already in use"],
  "auth/weak-password": ["পাসওয়ার্ড দুর্বল — কমপক্ষে ৮ অক্ষর, অক্ষর ও সংখ্যা মিশিয়ে", "Weak password — at least 8 characters with letters and numbers"],
  "auth/too-many-requests": ["অনেকবার চেষ্টা করেছেন, কিছুক্ষণ পর আবার চেষ্টা করুন", "Too many attempts — try again in a while"],
  "auth/too-many-codes": ["এই ইমেইলে অনেক কোড পাঠানো হয়েছে — এক ঘণ্টা পরে আবার চেষ্টা করুন", "Too many codes were sent to this email — try again in an hour"],
  "auth/code-resend-too-soon": ["এক মিনিট পর আবার কোড চান", "Wait a minute before asking for another code"],
  "auth/email-send-failed": ["কোডের ইমেইল পাঠানো যায়নি — কয়েক মিনিট পরে আবার চেষ্টা করুন; না হলে সাপোর্টে জানান", "The code email could not be sent — try again in a few minutes, or contact support"],
  "auth/email-not-configured": ["ইমেইল যাচাই চালু নেই — অ্যাকাউন্ট তৈরি বন্ধ। সাপোর্টে যোগাযোগ করুন।", "Email verification is not configured — account create is blocked. Contact support."],
  "auth/invalid-email-code": ["কোড ভুল — ইমেইলের কোডটা আবার দেখে দিন", "Wrong code — check the email again"],
  "auth/email-code-expired": ["কোডের মেয়াদ শেষ — নতুন কোড নিন", "The code has expired — ask for a new one"],
  "auth/network-request-failed": ["সার্ভারে পৌঁছানো যায়নি — ইন্টারনেট সংযোগ চেক করুন", "Could not reach the server — check your internet connection"],
  "auth/session-expired": ["লগইন সেশন শেষ হয়েছে, আবার লগইন করুন", "The login session has ended — log in again"],
  "auth/user-disabled": ["এই অ্যাকাউন্ট বন্ধ করা আছে", "This account is disabled"],
  "auth/password-reset-unavailable": ["ইমেইলে পাসওয়ার্ড রিসেট এখন নেই — দোকান মালিক বা S4 সাপোর্টের সাথে যোগাযোগ করুন", "Password reset by email is not available — ask the shop owner or S4 support"],
  "auth/internal": ["সার্ভারে সমস্যা হয়েছে — একটু পরে আবার চেষ্টা করুন", "The server had a problem — try again shortly"],
  "auth/internal-error": ["সার্ভারে সমস্যা হয়েছে — একটু পরে আবার চেষ্টা করুন", "The server had a problem — try again shortly"],
  "invite/required": ["Invite code দিন", "Enter the invite code"],
  "invite/expired": ["Invite code মেয়াদ শেষ — মালিকের কাছ থেকে নতুন কোড নিন", "The invite code has expired — get a new one from the owner"],
  "invite/already-used": ["Invite code ইতিমধ্যে ব্যবহৃত হয়েছে", "The invite code has already been used"],
  "invite/not-found": ["Invite code পাওয়া যায়নি", "Invite code not found"],
  "validation/required": ["ইমেইল দিন", "Enter the email"],
  "validation/short-password": ["পাসওয়ার্ড কমপক্ষে ৮ অক্ষর, অক্ষর ও সংখ্যা মিশিয়ে লিখুন", "Password needs at least 8 characters with both letters and numbers"],
  "validation/password-mismatch": ["দুই ঘরের পাসওয়ার্ড মিলছে না", "The two passwords do not match"],
};

/** Text for an auth error code in the screen language (Bangla when no language is given). */
export const friendlyAuthError = (e, lang = "bn") => {
  const pair = AUTH_ERROR_TEXT[e?.code];
  if (pair) return lang === "en" ? pair[1] : pair[0];
  return e?.message || (lang === "en" ? "Something went wrong" : "সমস্যা হয়েছে");
};