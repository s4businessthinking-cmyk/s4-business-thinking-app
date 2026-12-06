import test from "node:test";
import assert from "node:assert/strict";
import { classifyPersistError, wrapPersistError } from "./persistErrors.js";

test("classifyPersistError: quota", () => {
  const q = classifyPersistError({ name: "QuotaExceededError", message: "QuotaExceededError" });
  assert.equal(q.code, "PERSIST_QUOTA");
  assert.match(q.message, /storage is full/i);
});

test("classifyPersistError: indexeddb unavailable", () => {
  const u = classifyPersistError(new Error("IndexedDB open timed out"));
  assert.equal(u.code, "PERSIST_UNAVAILABLE");
});

test("classifyPersistError: generic", () => {
  const g = classifyPersistError(new Error("disk write failed"));
  assert.equal(g.code, "PERSIST_FAILED");
});

test("wrapPersistError preserves code", () => {
  const err = wrapPersistError({ name: "QuotaExceededError" });
  assert.equal(err.code, "PERSIST_QUOTA");
  assert.ok(err instanceof Error);
});
