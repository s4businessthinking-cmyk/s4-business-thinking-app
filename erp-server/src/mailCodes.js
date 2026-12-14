import crypto from "node:crypto";

export const CODE_TTL_MS = 10 * 60 * 1000;
const RESEND_GAP_MS = 60 * 1000;
const MAX_SENDS_PER_HOUR = 5;
const MAX_TRIES = 5;
const HOUR_MS = 60 * 60 * 1000;

const sha256 = (s) => crypto.createHash("sha256").update(s).digest("hex");

/**
 * 6-digit codes mailed for sign-up and owner PIN reset. Only the hash is kept, in the database, so a code still
 * works after a server restart. One key (an email or a uid) gets one code per minute and five per hour, and a code
 * dies after five wrong tries.
 */
export function createMailCodes(db) {
  const recentSends = (row, now) => (row?.sends || []).filter((t) => now - t < HOUR_MS);

  return {
    /** Why this key may not get a new code now: "too-soon", "too-many" or "". */
    async sendBlock(key, now = Date.now()) {
      const row = await db.getMailCode(key);
      if (!row) return "";
      if (now - row.sentAt < RESEND_GAP_MS) return "too-soon";
      return recentSends(row, now).length >= MAX_SENDS_PER_HOUR ? "too-many" : "";
    },

    newCode() {
      return String(crypto.randomInt(0, 1_000_000)).padStart(6, "0");
    },

    /** Call after the mail has gone out. */
    async remember(key, code, now = Date.now()) {
      const prev = await db.getMailCode(key);
      await db.putMailCode({
        key,
        hash: sha256(`${key}:${code}`),
        expiresAt: now + CODE_TTL_MS,
        sentAt: now,
        tries: 0,
        sends: [...recentSends(prev, now), now],
      });
    },

    /** "ok" (the code is used up), "expired", "wrong", or "locked" (this wrong try was the last one). */
    async take(key, code, now = Date.now()) {
      const row = await db.getMailCode(key);
      if (!row || !row.hash || row.expiresAt < now) return "expired";
      const given = Buffer.from(sha256(`${key}:${String(code || "").trim()}`));
      const right = crypto.timingSafeEqual(given, Buffer.from(row.hash));
      const tries = row.tries + 1;
      // The row stays after use so the hourly limit still counts its sends.
      if (right || tries >= MAX_TRIES) {
        await db.putMailCode({ ...row, hash: "", expiresAt: 0, tries });
        return right ? "ok" : "locked";
      }
      await db.putMailCode({ ...row, tries });
      return "wrong";
    },

    /** Housekeeping: rows whose code is dead and whose sends no longer count. */
    async prune(now = Date.now()) {
      await db.deleteMailCodesBefore(now - HOUR_MS);
    },
  };
}
