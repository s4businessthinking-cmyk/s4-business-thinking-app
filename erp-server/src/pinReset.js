import { fail } from "./errors.js";
import { codeMail } from "./mailer.js";
import { CODE_TTL_MS, createMailCodes } from "./mailCodes.js";

export const maskEmail = (email) => {
  const [name, domain] = String(email || "").split("@");
  if (!domain) return "";
  const keep = name.length <= 2 ? name.slice(0, 1) : name.slice(0, 2);
  return `${keep}${"*".repeat(Math.max(2, name.length - keep.length))}@${domain}`;
};

/** Owner PIN recovery: a 6-digit code mailed to the owner's login email. */
export function createPinResetService({ db, store, sendMail }) {
  const mailCodes = createMailCodes(db);
  const pinKey = (uid) => `pin:${uid}`;

  const ownerAccount = async (uid) => {
    const account = await db.findAccountByUid(uid);
    if (!account?.email) fail("unauthenticated", "auth/user-not-found");
    const profile = await store.getDocument(uid, "users", uid);
    if (profile?.data?.role !== "owner") fail("permission-denied", "Only the shop owner can reset the owner PIN.");
    return account;
  };

  return {
    async requestCode(uid) {
      if (!sendMail) fail("unavailable", "Email is not set up on the server yet.");
      const account = await ownerAccount(uid);
      const block = await mailCodes.sendBlock(pinKey(uid));
      if (block === "too-soon") fail("resource-exhausted", "Wait a minute before asking for another code.");
      if (block === "too-many") fail("resource-exhausted", "Too many codes requested. Try again later.");

      const code = mailCodes.newCode();
      try {
        await sendMail({
          to: account.email,
          ...codeMail({
            code,
            what: { subject: "owner PIN reset code", en: "Your owner PIN reset code", bn: "আপনার মালিকের পিন রিসেট কোড" },
            lines: {
              en: ["It expires in 10 minutes.", "If you did not ask for this, someone may know your login password - change it."],
              bn: ["১০ মিনিটের মধ্যে ব্যবহার করুন।", "আপনি না চাইলে কেউ আপনার লগইন পাসওয়ার্ড জানে - পাসওয়ার্ড বদলান।"],
            },
          }),
        });
      } catch (error) {
        console.error("[S4 ERP] PIN reset mail failed", error?.code || "", error?.message || error);
        fail("unavailable", "The code email could not be sent. Try again in a few minutes.");
      }
      await mailCodes.remember(pinKey(uid), code);
      return { ok: true, email: maskEmail(account.email), expiresInSec: CODE_TTL_MS / 1000 };
    },

    async verifyCode(uid, { code }) {
      await ownerAccount(uid);
      const result = await mailCodes.take(pinKey(uid), code);
      if (result === "expired") fail("not-found", "The code has expired. Ask for a new one.");
      if (result === "locked") fail("invalid-argument", "Too many wrong codes. Ask for a new one.");
      if (result === "wrong") fail("invalid-argument", "Wrong code.");
      return { ok: true };
    },
  };
}
