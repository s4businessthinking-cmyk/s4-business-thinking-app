import { test, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startServer } from "../src/app.js";
import { createSqliteDb } from "../src/db/sqlite.js";
import { codeMail, senderOf } from "../src/mailer.js";
import { createMailCodes } from "../src/mailCodes.js";

// Sign-up and PIN reset codes: what the mail looks like, the send limits, a failed send, and a server restart
// between sending the code and using it.

const MINUTE = 60 * 1000;
const dir = mkdtempSync(join(tmpdir(), "s4-mail-codes-"));
const apps = [];

const baseCfg = (extra) => ({
  production: false,
  host: "127.0.0.1",
  port: 0,
  dbDriver: "sqlite",
  sqlitePath: ":memory:",
  jwtSecret: "test-secret-test-secret-test-secret-123",
  idTokenTtlSec: 3600,
  refreshTokenTtlSec: 3600,
  maxBodyBytes: 1024 * 1024,
  trustProxy: false,
  ...extra,
});

async function start(extra) {
  const app = await startServer(baseCfg(extra));
  apps.push(app);
  const base = `http://127.0.0.1:${app.port}`;
  const api = async (path, body) => {
    const res = await fetch(`${base}${path}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    return { status: res.status, ...(await res.json()) };
  };
  return { app, api };
}

after(async () => {
  for (const app of apps) await app.close().catch(() => {});
  rmSync(dir, { recursive: true, force: true });
});

test("code mail: brand and code in the subject, text and HTML in both languages, no links", () => {
  const mail = codeMail({
    code: "042917",
    what: { subject: "verification code", en: "Your verification code", bn: "আপনার যাচাই কোড" },
    lines: { en: ["It expires in 10 minutes."], bn: ["১০ মিনিটের মধ্যে ব্যবহার করুন।"] },
  });
  assert.equal(mail.subject, "042917 - S4 Business Thinking verification code");
  assert.ok(/^[\x20-\x7e]+$/.test(mail.subject), "plain ASCII subject");
  assert.match(mail.text, /Your verification code: 042917/);
  assert.match(mail.text, /আপনার যাচাই কোড: 042917/);
  assert.match(mail.html, /042917/);
  assert.match(mail.html, /আপনার যাচাই কোড/);
  assert.ok(!/https?:|<a |<img/i.test(mail.html + mail.text));
});

test("sender: a bare address gets the brand as display name, a full one is kept", () => {
  assert.deepEqual(senderOf("noreply@s4businessthinking.com"), { name: "S4 Business Thinking", address: "noreply@s4businessthinking.com" });
  assert.equal(senderOf("S4 Support <help@s4businessthinking.com>"), "S4 Support <help@s4businessthinking.com>");
});

test("codes: one per minute, five per hour, dead after five wrong tries, used once", async () => {
  const codes = createMailCodes(await createSqliteDb(":memory:"));
  const t0 = Date.now();
  const key = "signup:limits@shop.test";

  assert.equal(await codes.sendBlock(key, t0), "");
  await codes.remember(key, "111111", t0);
  assert.equal(await codes.sendBlock(key, t0 + 30 * 1000), "too-soon");
  for (let n = 1; n <= 4; n += 1) {
    assert.equal(await codes.sendBlock(key, t0 + n * 2 * MINUTE), "");
    await codes.remember(key, "111111", t0 + n * 2 * MINUTE);
  }
  assert.equal(await codes.sendBlock(key, t0 + 20 * MINUTE), "too-many");
  assert.equal(await codes.sendBlock(key, t0 + 70 * MINUTE), "", "the hour has passed");

  await codes.remember("pin:u1", "222222", t0);
  for (let n = 1; n <= 4; n += 1) assert.equal(await codes.take("pin:u1", "000000", t0), "wrong");
  assert.equal(await codes.take("pin:u1", "000000", t0), "locked");
  assert.equal(await codes.take("pin:u1", "222222", t0), "expired", "the right code no longer works");

  await codes.remember("pin:u2", "333333", t0);
  assert.equal(await codes.take("pin:u2", "333333", t0 + 11 * MINUTE), "expired");
  await codes.remember("pin:u3", "444444", t0);
  assert.equal(await codes.take("pin:u3", " 444444 ", t0), "ok");
  assert.equal(await codes.take("pin:u3", "444444", t0), "expired", "a code works once");
  // Using a code does not reset the hourly count.
  assert.equal(await codes.sendBlock("pin:u3", t0 + 30 * 1000), "too-soon");
});

test("a mail server that refuses the message gives a clear error and leaves no code behind", async () => {
  let fails = true;
  const sent = [];
  const { api } = await start({
    sendMail: async (message) => {
      if (fails) throw Object.assign(new Error("connect ECONNREFUSED"), { code: "ESOCKET" });
      sent.push(message);
    },
  });
  const refused = await api("/v1/auth/signup-code", { email: "down@shop.test" });
  assert.equal(refused.status, 503);
  assert.equal(refused.error.message, "auth/email-send-failed");

  // Nothing was stored, so the next try is not held back by the one-minute gap.
  fails = false;
  assert.equal((await api("/v1/auth/signup-code", { email: "down@shop.test" })).status, 200);
  assert.equal(sent.length, 1);
  assert.ok(sent[0].html && sent[0].text && sent[0].subject);
});

test("a code sent before a server restart still creates the account after it", async () => {
  const sqlitePath = join(dir, "restart.sqlite");
  const sent = [];
  const sendMail = async (message) => { sent.push(message); };

  const first = await start({ sqlitePath, sendMail });
  assert.equal((await first.api("/v1/auth/signup-code", { email: "restart@shop.test" })).status, 200);
  const code = sent.at(-1).text.match(/\b(\d{6})\b/)[1];
  await first.app.close();

  const second = await start({ sqlitePath, sendMail });
  const wrong = await second.api("/v1/auth/signup", { email: "restart@shop.test", password: "secret11", code: code === "000000" ? "000001" : "000000" });
  assert.equal(wrong.error.message, "auth/invalid-email-code");
  const made = await second.api("/v1/auth/signup", { email: "restart@shop.test", password: "secret11", code });
  assert.equal(made.status, 200);
  assert.ok(made.idToken);
});

test("sign-up codes: the sixth code for one address within the hour is refused", async () => {
  const realNow = Date.now;
  const { api } = await start({ sendMail: async () => {} });
  try {
    let now = realNow();
    Date.now = () => now;
    for (let n = 0; n < 5; n += 1) {
      assert.equal((await api("/v1/auth/signup-code", { email: "flood@shop.test" })).status, 200);
      now += 2 * MINUTE;
    }
    const sixth = await api("/v1/auth/signup-code", { email: "flood@shop.test" });
    assert.equal(sixth.status, 429);
    assert.equal(sixth.error.message, "auth/too-many-codes");
  } finally {
    Date.now = realNow;
  }
});
