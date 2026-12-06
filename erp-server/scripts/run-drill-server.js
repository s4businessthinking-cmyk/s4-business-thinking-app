#!/usr/bin/env node
/** Start erp-server against the disposable drill MySQL (port 8711). */
process.env.NODE_ENV = process.env.NODE_ENV || "development";
process.env.DB_DRIVER = "mysql";
process.env.MYSQL_HOST = "127.0.0.1";
process.env.MYSQL_PORT = "3307";
process.env.MYSQL_USER = "s4erp";
process.env.MYSQL_PASSWORD = "drill-pass-only";
process.env.MYSQL_DATABASE = "s4erp_drill";
process.env.HOST = "127.0.0.1";
process.env.PORT = process.env.PORT || "8711";
process.env.JWT_SECRET =
  process.env.JWT_SECRET || "drill-secret-drill-secret-drill-secret-12";
process.env.S4_ADMIN_TOKEN = process.env.S4_ADMIN_TOKEN || "drill-admin-token";

await import("../src/index.js");
