#!/usr/bin/env node
/**
 * Local concurrency smoke against a running erp-server.
 * Not a capacity certification — prints latency + error rate only.
 *
 * Usage:
 *   node scripts/load-smoke.js
 *   BASE_URL=http://127.0.0.1:8710 CONCURRENCY=20 REQUESTS=200 node scripts/load-smoke.js
 */
const base = String(process.env.BASE_URL || "http://127.0.0.1:8710").replace(/\/$/, "");
const concurrency = Math.max(1, Number(process.env.CONCURRENCY || 20));
const total = Math.max(concurrency, Number(process.env.REQUESTS || 200));
const paths = String(process.env.PATHS || "/health,/ready,/metrics").split(",").map((s) => s.trim()).filter(Boolean);

function percentile(sorted, p) {
  if (!sorted.length) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return sorted[idx];
}

async function one(path) {
  const started = Date.now();
  try {
    const res = await fetch(`${base}${path}`);
    const ms = Date.now() - started;
    return { ok: res.status >= 200 && res.status < 400, status: res.status, ms, path };
  } catch (error) {
    return { ok: false, status: 0, ms: Date.now() - started, path, error: String(error?.message || error) };
  }
}

async function main() {
  console.log(`S4 load-smoke  base=${base}  concurrency=${concurrency}  requests=${total}  paths=${paths.join(" ")}`);
  const results = [];
  let next = 0;

  async function worker() {
    while (next < total) {
      const i = next;
      next += 1;
      const path = paths[i % paths.length];
      results.push(await one(path));
    }
  }

  const started = Date.now();
  await Promise.all(Array.from({ length: concurrency }, () => worker()));
  const wallMs = Date.now() - started;

  const ok = results.filter((r) => r.ok).length;
  const fail = results.length - ok;
  const latencies = results.map((r) => r.ms).sort((a, b) => a - b);
  const byPath = {};
  for (const r of results) {
    byPath[r.path] ||= { ok: 0, fail: 0 };
    byPath[r.path][r.ok ? "ok" : "fail"] += 1;
  }

  const summary = {
    ok: true,
    base,
    concurrency,
    requests: results.length,
    success: ok,
    failed: fail,
    errorRate: results.length ? Number((fail / results.length).toFixed(4)) : 0,
    wallMs,
    rps: wallMs ? Number(((results.length / wallMs) * 1000).toFixed(1)) : 0,
    latencyMs: {
      p50: percentile(latencies, 50),
      p95: percentile(latencies, 95),
      p99: percentile(latencies, 99),
      max: latencies.at(-1) || 0,
    },
    byPath,
    note: "Local smoke only — not a certification of production capacity.",
  };

  process.stdout.write(`${JSON.stringify(summary, null, 2)}\n`);
  if (fail > 0) process.exitCode = 2;
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
