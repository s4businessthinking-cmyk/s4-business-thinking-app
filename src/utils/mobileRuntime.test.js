import assert from "node:assert/strict";
import test from "node:test";
import { keepsSlidingSessionFromEnv } from "./mobileRuntime.js";

test("keepsSlidingSession: desktop website does not keep session across runs", () => {
  assert.equal(keepsSlidingSessionFromEnv({
    href: "https://app.example.com/",
    userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/120",
  }), false);
});

test("keepsSlidingSession: Electron EXE / Vite localhost must NOT keep 16h (close = logout)", () => {
  assert.equal(keepsSlidingSessionFromEnv({
    href: "http://localhost:5173/",
    userAgent: "Mozilla/5.0 (Windows NT 10.0) Chrome/120",
  }), false);
  assert.equal(keepsSlidingSessionFromEnv({
    href: "http://127.0.0.1:18713/index.html",
    userAgent: "Mozilla/5.0 (Windows NT 10.0) Chrome/120 Electron/42",
    electronDesktop: true,
  }), false);
  assert.equal(keepsSlidingSessionFromEnv({
    href: "http://127.0.0.1:18713/index.html",
    userAgent: "Mozilla/5.0 (Windows NT 10.0) Electron/42.0",
    electronDesktop: true,
  }), false);
});

test("keepsSlidingSession: Capacitor APK shell keeps 16h session", () => {
  assert.equal(keepsSlidingSessionFromEnv({ capacitorNative: true }), true);
  assert.equal(keepsSlidingSessionFromEnv({ href: "https://localhost/" }), true);
  assert.equal(keepsSlidingSessionFromEnv({ href: "capacitor://localhost" }), true);
  assert.equal(keepsSlidingSessionFromEnv({
    href: "https://127.0.0.1/",
    userAgent: "Mozilla/5.0 (Linux; Android 14; wv) CapacitorAndroid",
  }), true);
});

test("keepsSlidingSession: installed PWA and phone browsers keep 16h session", () => {
  assert.equal(keepsSlidingSessionFromEnv({
    href: "https://app.example.com/",
    userAgent: "Mozilla/5.0 (Windows NT 10.0) Chrome/120",
    standaloneDisplay: true,
  }), true);
  assert.equal(keepsSlidingSessionFromEnv({
    href: "https://app.example.com/",
    userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0) Safari/605",
    iosStandalone: true,
  }), true);
  assert.equal(keepsSlidingSessionFromEnv({
    href: "https://app.example.com/",
    userAgent: "Mozilla/5.0 (Linux; Android 14) Chrome/120",
  }), true);
  assert.equal(keepsSlidingSessionFromEnv({
    href: "https://app.example.com/",
    userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0) Mobile Safari/605",
  }), true);
});
