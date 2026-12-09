import http from "node:http";
import crypto from "node:crypto";
import zlib from "node:zlib";
import { promisify } from "node:util";
import { ApiError, fail } from "./errors.js";

const RESTORE_MAX_BYTES = 300 * 1024 * 1024;
const GZIP_RESPONSE_MIN_BYTES = 64 * 1024;

function resolveRequestId(req) {
  const incoming = String(req.headers["x-request-id"] || "").trim().slice(0, 128);
  if (incoming && /^[\w.:-]+$/.test(incoming)) return incoming;
  return crypto.randomUUID();
}

function createMetrics() {
  return {
    startedAt: Date.now(),
    requests: 0,
    responses2xx: 0,
    responses4xx: 0,
    responses5xx: 0,
    errors: 0,
    totalMs: 0,
  };
}

function recordMetrics(metrics, status, elapsedMs) {
  metrics.requests += 1;
  metrics.totalMs += Math.max(0, elapsedMs);
  if (status >= 500) {
    metrics.responses5xx += 1;
    metrics.errors += 1;
  } else if (status >= 400) {
    metrics.responses4xx += 1;
  } else if (status >= 200) {
    metrics.responses2xx += 1;
  }
}

function metricsSnapshot(metrics) {
  const uptimeSec = Math.max(0, Math.round((Date.now() - metrics.startedAt) / 1000));
  const avgLatencyMs = metrics.requests ? Math.round(metrics.totalMs / metrics.requests) : 0;
  return {
    ok: true,
    uptimeSec,
    requests: metrics.requests,
    responses: {
      "2xx": metrics.responses2xx,
      "4xx": metrics.responses4xx,
      "5xx": metrics.responses5xx,
    },
    errors: metrics.errors,
    avgLatencyMs,
    time: new Date().toISOString(),
  };
}

// `limit` applies to the decoded body, so a gzip upload cannot expand past it.
function readJson(req, limit) {
  return new Promise((resolve, reject) => {
    const gzip = String(req.headers["content-encoding"] || "").toLowerCase() === "gzip";
    const source = gzip ? req.pipe(zlib.createGunzip()) : req;
    let size = 0;
    let done = false;
    const chunks = [];
    const stop = (error) => {
      if (done) return;
      done = true;
      reject(error);
      req.destroy();
    };
    source.on("data", (chunk) => {
      size += chunk.length;
      if (size > limit) return stop(new ApiError("invalid-argument", "request body too large"));
      chunks.push(chunk);
    });
    source.on("end", () => {
      if (done) return;
      done = true;
      if (!chunks.length) return resolve({});
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString("utf8")));
      } catch {
        reject(new ApiError("invalid-argument", "invalid JSON"));
      }
    });
    source.on("error", () => stop(new ApiError("invalid-argument", "could not decode request body")));
    req.on("error", (error) => stop(error));
  });
}

function corsHeaders(req, cfg) {
  const allowed = cfg?.corsAllowedOrigins?.length ? cfg.corsAllowedOrigins : ["*"];
  const origin = String(req.headers?.origin || "");
  let allowOrigin = "*";
  if (!allowed.includes("*")) {
    if (origin && allowed.includes(origin)) {
      // Reflect only an allowed Origin — never a fallback host that does not match
      // (wrong ACAO makes Chromium treat a reachable server as a network failure).
      allowOrigin = origin;
    } else if (!origin && allowed[0]) {
      allowOrigin = allowed[0];
    } else if (origin) {
      allowOrigin = "null";
    } else {
      allowOrigin = allowed[0] || "*";
    }
  }
  return {
    "Access-Control-Allow-Origin": allowOrigin,
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Content-Encoding, Authorization, X-Request-Id",
    "Access-Control-Expose-Headers": "X-Request-Id",
    "Access-Control-Max-Age": "86400",
    Vary: "Origin",
  };
}

const gzipAsync = promisify(zlib.gzip);

// A device stuck on a rejected write retries it every few seconds; log each distinct denial once a minute.
const deniedLoggedAt = new Map();
function logDenied(path, message) {
  const key = `${path} ${message}`;
  const now = Date.now();
  if (now - (deniedLoggedAt.get(key) || 0) < 60000) return;
  if (deniedLoggedAt.size > 2000) deniedLoggedAt.clear();
  deniedLoggedAt.set(key, now);
  console.warn("[S4 ERP] denied", path, message);
}

async function send(req, res, status, body, cfg, requestId) {
  let payload = Buffer.from(JSON.stringify(body), "utf8");
  const headers = {
    ...corsHeaders(req, cfg),
    "Content-Type": "application/json; charset=utf-8",
    "X-Request-Id": requestId || resolveRequestId(req),
    Vary: "Origin, Accept-Encoding",
  };
  if (payload.length >= GZIP_RESPONSE_MIN_BYTES && /\bgzip\b/.test(String(req.headers["accept-encoding"] || ""))) {
    payload = await gzipAsync(payload);
    headers["Content-Encoding"] = "gzip";
  }
  headers["Content-Length"] = payload.length;
  res.writeHead(status, headers);
  res.end(payload);
}

export function createHttpServer({ cfg, auth, store, pinReset, license, trialDevices, vendorCrm }) {
  const metrics = createMetrics();

  // Only honor X-Forwarded-For when TRUST_PROXY is explicitly enabled (reverse proxy must overwrite client XFF).
  const clientIp = (req) => {
    if (cfg.trustProxy) {
      const fwd = String(req.headers["x-forwarded-for"] || "").split(",")[0].trim();
      if (fwd) return fwd;
    }
    return req.socket.remoteAddress || "";
  };

  // Simple fixed-window limiter for abuse-sensitive routes (per process).
  const abuseWindows = new Map();
  const abuseLimit = (key, max, windowMs) => {
    const now = Date.now();
    const entry = abuseWindows.get(key);
    if (!entry || now - entry.first > windowMs) {
      abuseWindows.set(key, { first: now, count: 1 });
      return;
    }
    entry.count += 1;
    if (entry.count > max) fail("resource-exhausted", "too many requests — try again later");
  };

  const requireUid = (req) => {
    const header = String(req.headers.authorization || "");
    const claims = header.startsWith("Bearer ") ? auth.verifyIdToken(header.slice(7)) : null;
    if (!claims) fail("unauthenticated", "Sign in again.");
    return claims.sub;
  };

  const optionalUid = (req) => {
    const header = String(req.headers.authorization || "");
    if (!header.startsWith("Bearer ")) return null;
    const claims = auth.verifyIdToken(header.slice(7));
    if (!claims) fail("unauthenticated", "Sign in again.");
    return claims.sub;
  };

  const isShopOwner = async (uid) => {
    if (!uid) return false;
    const profile = await store.getDocument(uid, "users", uid);
    return profile?.data?.role === "owner";
  };

  const routes = {
    "GET /": async () => ({ ok: true, service: "S4 Business Thinking ERP server", message: "Server is running. Use the S4 Business Thinking app to connect." }),
    // Liveness: process is up (load balancers may use this).
    "GET /health": async () => ({ ok: true, live: true, time: new Date().toISOString() }),
    // Readiness: critical dependency (database) answers.
    "GET /ready": async () => {
      try {
        await store.pingDb();
        return { ok: true, ready: true, time: new Date().toISOString() };
      } catch {
        fail("unavailable", "database not ready");
      }
    },
    // Lightweight process metrics (no auth; ops scrape only — no PII).
    "GET /metrics": async () => metricsSnapshot(metrics),
    "POST /v1/auth/signup-code": async (req, body) => auth.requestSignupCode(body, clientIp(req)),
    "POST /v1/auth/signup": async (req, body) => auth.signUp(body, clientIp(req), { byShopOwner: await isShopOwner(optionalUid(req)) }),
    "POST /v1/auth/login": async (req, body) => auth.signIn(body, clientIp(req)),
    "POST /v1/auth/refresh": async (req, body) => auth.refresh(body),
    "POST /v1/auth/logout": async (req, body) => auth.signOut(body),
    "POST /v1/auth/change-password": async (req, body) => auth.changePassword(requireUid(req), body),
    "POST /v1/db/get": async (req, body) => {
      const uid = optionalUid(req);
      if (uid) await license.assertShopEntitled(uid);
      return { doc: await store.getDocument(uid, body.collection, body.id) };
    },
    "POST /v1/db/query": async (req, body) => {
      const uid = optionalUid(req);
      if (uid) await license.assertShopEntitled(uid);
      return { docs: await store.runQuery(uid, body) };
    },
    "POST /v1/db/commit": async (req, body) => {
      const uid = requireUid(req);
      await license.assertShopEntitled(uid);
      return store.commit(uid, body.writes, body.preconditions);
    },
    "POST /v1/backup/export": async (req, body) => {
      const uid = requireUid(req);
      abuseLimit(`backup-export:${uid}:${clientIp(req)}`, 20, 15 * 60 * 1000);
      await license.assertShopEntitled(uid);
      return store.exportShop(uid, body.shopId);
    },
    "POST /v1/backup/restore": async (req, body) => {
      const uid = requireUid(req);
      abuseLimit(`backup-restore:${uid}:${clientIp(req)}`, 5, 15 * 60 * 1000);
      await license.assertShopEntitled(uid);
      return store.restoreShop(uid, body.backup);
    },
    "POST /v1/pin/request-code": async (req) => pinReset.requestCode(requireUid(req)),
    "POST /v1/pin/verify-code": async (req, body) => pinReset.verifyCode(requireUid(req), body),
    "POST /v1/license/check": async (req, body) => license.checkLicense(requireUid(req), body),
    "POST /v1/license/pull": async (req, body) => {
      abuseLimit(`license-pull:${clientIp(req)}`, 60, 15 * 60 * 1000);
      return license.pullLicenseForDevice(body || {});
    },
    "POST /v1/license/activate": async (req, body) => {
      const uid = requireUid(req);
      abuseLimit(`license-activate:${uid}:${clientIp(req)}`, 30, 15 * 60 * 1000);
      return license.activateLicense(uid, body);
    },
    "POST /v1/license/deactivate": async (req, body) => {
      const uid = requireUid(req);
      abuseLimit(`license-deactivate:${uid}:${clientIp(req)}`, 20, 15 * 60 * 1000);
      return license.deactivateLicense(uid, body);
    },
    // Operator-only license ledger read (not merchant CRM). Requires S4_ADMIN_TOKEN.
    "GET /v1/admin/license-activations": async (req) => {
      abuseLimit(`admin-license:${clientIp(req)}`, 60, 15 * 60 * 1000);
      const url = new URL(req.url, "http://x");
      return license.adminListActivations(req, { limit: url.searchParams.get("limit") });
    },
    // Read-only enforce preview — does not turn on S4_LICENSE_ENFORCE.
    "GET /v1/admin/license-dry-run": async (req) => {
      abuseLimit(`admin-license-dryrun:${clientIp(req)}`, 30, 15 * 60 * 1000);
      return license.adminLicenseDryRun(req);
    },
    // Operator suspend / reactivate / revoke. Persistent + audited in license_events.
    "POST /v1/admin/license-status": async (req, body) => {
      abuseLimit(`admin-license-status:${clientIp(req)}`, 30, 15 * 60 * 1000);
      return license.adminSetLicenseStatus(req, body || {});
    },
    "POST /v1/admin/license-deactivate-device": async (req, body) => {
      abuseLimit(`admin-license-deactivate-device:${clientIp(req)}`, 30, 15 * 60 * 1000);
      return license.adminDeactivateDevice(req, body || {});
    },
    "GET /v1/admin/license-events": async (req) => {
      abuseLimit(`admin-license-events:${clientIp(req)}`, 60, 15 * 60 * 1000);
      const url = new URL(req.url, "http://x");
      return license.adminLicenseEvents(req, {
        licenseId: url.searchParams.get("licenseId"),
        limit: url.searchParams.get("limit"),
      });
    },
    // S4 vendor sales CRM (operator-only; not merchant shop CRM).
    "GET /v1/admin/vendor-leads": async (req) => {
      abuseLimit(`admin-vendor-leads:${clientIp(req)}`, 120, 15 * 60 * 1000);
      const url = new URL(req.url, "http://x");
      return vendorCrm.list(req, {
        stage: url.searchParams.get("stage"),
        q: url.searchParams.get("q"),
        limit: url.searchParams.get("limit"),
      });
    },
    "POST /v1/admin/vendor-leads": async (req, body) => {
      abuseLimit(`admin-vendor-leads-write:${clientIp(req)}`, 60, 15 * 60 * 1000);
      return vendorCrm.create(req, body);
    },
    "POST /v1/admin/vendor-leads/update": async (req, body) => {
      abuseLimit(`admin-vendor-leads-write:${clientIp(req)}`, 60, 15 * 60 * 1000);
      return vendorCrm.update(req, body);
    },
    "POST /v1/admin/vendor-leads/delete": async (req, body) => {
      abuseLimit(`admin-vendor-leads-write:${clientIp(req)}`, 30, 15 * 60 * 1000);
      return vendorCrm.remove(req, body);
    },
    "POST /v1/admin/vendor-leads/issue-license": async (req, body) => {
      abuseLimit(`admin-vendor-issue:${clientIp(req)}`, 20, 15 * 60 * 1000);
      return vendorCrm.issueLicense(req, body);
    },
    "GET /v1/admin/vendor-shop-devices": async (req) => {
      abuseLimit(`admin-vendor-shop-devices:${clientIp(req)}`, 120, 15 * 60 * 1000);
      const url = new URL(req.url, "http://x");
      return vendorCrm.shopDevices(req, { shopId: url.searchParams.get("shopId") });
    },
    "POST /v1/trial/resolve": async (_req, body) => trialDevices.resolveTrial(body),
    "POST /v1/trial/lookup": async (_req, body) => trialDevices.lookupTrial(body),
  };
  const bodyLimit = (path) => (path === "/v1/backup/restore" ? RESTORE_MAX_BYTES : cfg.maxBodyBytes);

  return http.createServer(async (req, res) => {
    const requestId = resolveRequestId(req);
    const started = Date.now();
    const finish = async (status, body) => {
      recordMetrics(metrics, status, Date.now() - started);
      await send(req, res, status, body, cfg, requestId);
    };

    if (req.method === "OPTIONS") {
      res.writeHead(204, { ...corsHeaders(req, cfg), "X-Request-Id": requestId });
      res.end();
      return;
    }
    const url = new URL(req.url, "http://x");
    const handler = routes[`${req.method} ${url.pathname}`];
    if (!handler) {
      await finish(404, { error: { code: "not-found", message: "no such endpoint" } });
      return;
    }
    try {
      const body = req.method === "POST" ? await readJson(req, bodyLimit(url.pathname)) : {};
      await finish(200, await handler(req, body));
    } catch (error) {
      if (res.headersSent) {
        console.error("[S4 ERP] response failed", requestId, req.method, url.pathname, error);
        recordMetrics(metrics, 500, Date.now() - started);
        res.destroy();
        return;
      }
      if (error instanceof ApiError) {
        if (error.code === "permission-denied") logDenied(url.pathname, error.message);
        await finish(error.status, { error: { code: error.code, message: error.message } });
        return;
      }
      console.error("[S4 ERP] request failed", requestId, req.method, url.pathname, error);
      await finish(500, { error: { code: "internal", message: "internal error" } });
    }
  });
}
