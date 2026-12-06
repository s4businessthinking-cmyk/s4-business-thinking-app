import test from "node:test";
import assert from "node:assert/strict";
import { TRIAL_RESOLVE_TIMEOUT_MS, clearTrialServerResolveCache, resolveTrialOnServer } from "./trialServerSync.js";

// Node's own navigator has no onLine; the device reports online, the network just stalls.
Object.defineProperty(globalThis, "navigator", { value: { onLine: true }, configurable: true });

// A stalled network: fetch never answers until its signal aborts.
function stalledFetch() {
  return (_url, { signal } = {}) =>
    new Promise((_resolve, reject) => {
      signal?.addEventListener("abort", () => reject(Object.assign(new Error("aborted"), { name: "AbortError" })));
    });
}

test("trial resolve ends as skipped TIMEOUT when the server never answers", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const realFetch = globalThis.fetch;
  globalThis.fetch = stalledFetch();
  t.after(() => { globalThis.fetch = realFetch; clearTrialServerResolveCache(); });
  clearTrialServerResolveCache();

  const pending = resolveTrialOnServer({ deviceId: "d1", deviceFingerprint: "fp1", trialDays: 15 });
  await Promise.resolve();
  t.mock.timers.tick(TRIAL_RESOLVE_TIMEOUT_MS);
  const response = await pending;

  assert.equal(response.ok, false);
  assert.equal(response.skipped, true);
  assert.equal(response.reason, "TIMEOUT");
});

test("trial resolve still returns the server answer when it arrives in time", async (t) => {
  const realFetch = globalThis.fetch;
  globalThis.fetch = async () => ({ ok: true, status: 200, json: async () => ({ ok: true, status: "TRIAL_ACTIVE" }) });
  t.after(() => { globalThis.fetch = realFetch; clearTrialServerResolveCache(); });
  clearTrialServerResolveCache();

  const response = await resolveTrialOnServer({ deviceId: "d2", deviceFingerprint: "fp2", trialDays: 15, force: true });
  assert.equal(response.ok, true);
  assert.equal(response.status, "TRIAL_ACTIVE");
});
