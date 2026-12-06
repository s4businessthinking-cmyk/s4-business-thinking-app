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

export const friendlyAuthError = (e) => {
  const map = {
    "auth/invalid-email": "ইমেইল ফরম্যাট ভুল",
    "auth/user-not-found": "এই ইমেইলে কোন অ্যাকাউন্ট নেই",
    "auth/wrong-password": "পাসওয়ার্ড ভুল",
    "auth/invalid-credential": "ইমেইল বা পাসওয়ার্ড ভুল",
    "auth/email-already-in-use": "এই ইমেইল ইতিমধ্যে ব্যবহৃত হয়েছে",
    "auth/weak-password": "পাসওয়ার্ড দুর্বল (৬ অক্ষরের বেশি দিন)",
    "auth/too-many-requests": "অনেকবার চেষ্টা করেছেন, কিছুক্ষণ পর আবার চেষ্টা করুন",
    "auth/network-request-failed": "ইন্টারনেট সংযোগ চেক করুন",
    "auth/session-expired": "লগইন সেশন শেষ হয়েছে, আবার লগইন করুন",
    "auth/user-disabled": "এই অ্যাকাউন্ট বন্ধ করা আছে",
    "auth/password-reset-unavailable": "ইমেইলে পাসওয়ার্ড রিসেট এখন নেই — দোকান মালিক বা S4 সাপোর্টের সাথে যোগাযোগ করুন",
    "invite/expired": "Invite code মেয়াদ শেষ — মালিকের কাছ থেকে নতুন কোড নিন",
    "invite/already-used": "Invite code ইতিমধ্যে ব্যবহৃত হয়েছে",
    "invite/not-found": "Invite code পাওয়া যায়নি",
  };
  return map[e.code] || e.message || String(e);
};