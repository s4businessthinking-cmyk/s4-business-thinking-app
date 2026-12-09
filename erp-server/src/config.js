const env = process.env;

const production = env.NODE_ENV === "production";

export const config = {
  production,
  host: env.HOST || "127.0.0.1",
  port: Number(env.PORT || 8710),
  dbDriver: env.DB_DRIVER || (production ? "mysql" : "sqlite"),
  sqlitePath: env.SQLITE_PATH || "./data/s4erp.sqlite",
  mysql: {
    host: env.MYSQL_HOST || "127.0.0.1",
    port: Number(env.MYSQL_PORT || 3306),
    user: env.MYSQL_USER || "s4erp",
    password: env.MYSQL_PASSWORD || "",
    database: env.MYSQL_DATABASE || "s4erp",
  },
  jwtSecret: env.JWT_SECRET || "",
  idTokenTtlSec: Number(env.ID_TOKEN_TTL_SEC || 60 * 60),
  refreshTokenTtlSec: Number(env.REFRESH_TOKEN_TTL_SEC || 90 * 24 * 60 * 60),
  maxBodyBytes: Number(env.MAX_BODY_BYTES || 15 * 1024 * 1024),
  // Opt-in only. When true, the first X-Forwarded-For hop is used for rate limits.
  // Enable solely behind a reverse proxy that strips/overwrites client XFF.
  trustProxy: env.TRUST_PROXY === "1" || env.TRUST_PROXY === "true",
  smtp: {
    host: env.SMTP_HOST || "",
    port: Number(env.SMTP_PORT || 587),
    user: env.SMTP_USER || "",
    pass: env.SMTP_PASS || "",
    from: env.SMTP_FROM || "",
    noAuth: env.SMTP_NO_AUTH === "1" || env.SMTP_NO_AUTH === "true",
  },
  autoRemindersEnabled: env.S4_AUTO_REMINDERS !== "0",
  autoRemindersIntervalMs: Number(env.S4_AUTO_REMINDERS_MS || 15 * 60 * 1000),
  autoRemindersTz: env.S4_REMINDER_TZ || "",
  corsAllowedOrigins: (() => {
    // Packaged EXE (Electron local UI) + Capacitor must always be allowed in production,
    // even when CORS_ALLOWED_ORIGINS is set on the VPS — otherwise Chromium blocks /v1
    // and the app shows "Could not reach the S4 server" / Email login needed.
    const clientOrigins = [
      "http://127.0.0.1:18713",
      "http://localhost:18713",
      "https://localhost",
      "http://localhost",
      "capacitor://localhost",
      "http://localhost:5173",
    ];
    const raw = String(env.CORS_ALLOWED_ORIGINS || "").trim();
    if (raw) {
      const fromEnv = raw.split(",").map((s) => s.trim()).filter(Boolean);
      if (fromEnv.includes("*")) return ["*"];
      return [...new Set([...fromEnv, ...clientOrigins])];
    }
    if (production) {
      return [
        "https://erp.s4businessthinking.com",
        "https://app.s4businessthinking.com",
        "https://s4businessthinking.com",
        ...clientOrigins,
      ];
    }
    return ["*"];
  })(),
  revokedLicenseIds: env.S4_REVOKED_LICENSE_IDS || "",
  trialDays: Number(env.S4_TRIAL_DAYS || 15),
  // When true, /v1/db/* denies shops whose server ledger shows expired/revoked (compat: no ledger row still allowed).
  licenseEnforce: env.S4_LICENSE_ENFORCE === "1" || env.S4_LICENSE_ENFORCE === "true",
  licenseGraceMs: Number(env.S4_LICENSE_GRACE_MS || 7 * 24 * 60 * 60 * 1000),
  // Optional operator token for GET /v1/admin/* (empty = admin API disabled).
  adminToken: String(env.S4_ADMIN_TOKEN || "").trim(),
  // Private JWK path for Vendor Desk license issue (never commit the key file).
  licenseSigningJwkPath: String(env.S4_LICENSE_SIGNING_JWK_PATH || "").trim(),
};

const WEAK_JWT = /dev-only|change-me|test-secret/i;

export function assertConfig(cfg = config) {
  const secret = String(cfg.jwtSecret || "");
  if (cfg.production && (secret.length < 32 || WEAK_JWT.test(secret))) {
    throw new Error("JWT_SECRET must be set to at least 32 random characters in production.");
  }
  if (!secret) {
    cfg.jwtSecret = "dev-only-insecure-secret-change-me-0123456789";
  }
}
