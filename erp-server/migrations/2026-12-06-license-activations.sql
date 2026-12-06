-- License activation ledger (MySQL).
-- Applied automatically by createMysqlDb SCHEMA on server start (CREATE TABLE IF NOT EXISTS).
-- This file documents the change for ops / rollback planning.
--
-- Forward: create tables (safe if already present).
-- Rollback: DROP TABLE license_events; DROP TABLE license_activations;
--   (destroys activation history — only on disposable staging unless intentionally retiring the feature)

CREATE TABLE IF NOT EXISTS license_activations (
  id VARCHAR(64) NOT NULL PRIMARY KEY,
  license_id VARCHAR(128) NOT NULL,
  shop_id VARCHAR(191) NULL,
  uid VARCHAR(128) NOT NULL,
  device_id VARCHAR(128) NOT NULL,
  device_fingerprint VARCHAR(128) NOT NULL,
  plan VARCHAR(32) NULL,
  max_devices INT NOT NULL DEFAULT 1,
  max_users INT NULL,
  max_branches INT NULL,
  status VARCHAR(32) NOT NULL,
  expires_at VARCHAR(32) NULL,
  activated_at VARCHAR(32) NOT NULL,
  deactivated_at VARCHAR(32) NULL,
  last_seen_at VARCHAR(32) NOT NULL,
  payload_fingerprint VARCHAR(128) NULL,
  meta_json LONGTEXT NULL,
  UNIQUE KEY idx_lic_act_device (license_id, device_id),
  KEY idx_lic_act_license (license_id, status),
  KEY idx_lic_act_shop (shop_id, status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE IF NOT EXISTS license_events (
  id VARCHAR(64) NOT NULL PRIMARY KEY,
  license_id VARCHAR(128) NOT NULL,
  activation_id VARCHAR(64) NULL,
  event_type VARCHAR(64) NOT NULL,
  uid VARCHAR(128) NULL,
  detail_json LONGTEXT NULL,
  created_at VARCHAR(32) NOT NULL,
  KEY idx_lic_events_license (license_id, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;
