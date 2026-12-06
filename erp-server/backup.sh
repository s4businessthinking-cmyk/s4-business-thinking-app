#!/usr/bin/env bash
# Automated MySQL dump for S4 ERP (production VPS layout).
# Writes: $BACKUP_DIR/s4erp-YYYYmmdd-HHMMSS.sql.gz
# Optional off-site: set S4_BACKUP_OFFSITE_CMD to a command that receives the
# absolute path of the new archive as $1 (credentials must stay outside git).
#
# Cron example (daily 02:15, fail closed to mail/log):
#   15 2 * * * /www/s4erp/backup.sh >> /var/log/s4erp-backup.log 2>&1
set -euo pipefail

BASE="${S4_ERP_BASE:-/www/s4erp}"
APP_DIR="${S4_ERP_APP_DIR:-$BASE/s4-erp-server}"
ENV="${S4_ERP_ENV:-$APP_DIR/.env}"
BACKUP_DIR="${S4_BACKUP_DIR:-$BASE/backups}"
KEEP_COUNT="${S4_BACKUP_KEEP:-30}"
ENCRYPT="${S4_BACKUP_ENCRYPT:-0}"
# Encryption key file path (never store next to backups). Example: /etc/s4erp/backup.key
ENCRYPT_KEY_FILE="${S4_BACKUP_ENCRYPT_KEY_FILE:-}"

[ -f "$ENV" ] || { echo "missing env: $ENV" >&2; exit 1; }
mkdir -p "$BACKUP_DIR"
chmod 700 "$BACKUP_DIR"

get() { grep -E "^$1=" "$ENV" | head -1 | cut -d= -f2-; }
USER="$(get MYSQL_USER)"
PASS="$(get MYSQL_PASSWORD)"
HOST="$(get MYSQL_HOST)"; HOST="${HOST:-127.0.0.1}"
PORT="$(get MYSQL_PORT)"; PORT="${PORT:-3306}"
DB="$(get MYSQL_DATABASE)"; DB="${DB:-s4erp}"

[ -n "$USER" ] || { echo "MYSQL_USER missing in $ENV" >&2; exit 1; }
[ -n "$DB" ] || { echo "MYSQL_DATABASE missing in $ENV" >&2; exit 1; }

STAMP="$(date +%Y%m%d-%H%M%S)"
OUT_RAW="$BACKUP_DIR/s4erp-$STAMP.sql.gz"
OUT="$OUT_RAW"
TMP_CNF="$(mktemp)"
trap 'rm -f "$TMP_CNF"' EXIT
chmod 600 "$TMP_CNF"
printf '[client]\nuser=%s\npassword=%s\nhost=%s\nport=%s\n' "$USER" "$PASS" "$HOST" "$PORT" > "$TMP_CNF"

echo "dumping $DB -> $OUT_RAW"
mysqldump --defaults-extra-file="$TMP_CNF" \
  --single-transaction \
  --routines \
  --triggers \
  --events \
  --hex-blob \
  --default-character-set=utf8mb4 \
  "$DB" | gzip -9 > "$OUT_RAW"

chmod 600 "$OUT_RAW"
gzip -t "$OUT_RAW" || { echo "gzip integrity check failed" >&2; rm -f "$OUT_RAW"; exit 1; }
zcat "$OUT_RAW" | grep -q 'CREATE TABLE `documents`' || {
  echo "dump does not look like an S4 ERP schema (documents table missing)" >&2
  rm -f "$OUT_RAW"
  exit 1
}

if [ "$ENCRYPT" = "1" ] || [ "$ENCRYPT" = "true" ]; then
  [ -n "$ENCRYPT_KEY_FILE" ] && [ -f "$ENCRYPT_KEY_FILE" ] || {
    echo "S4_BACKUP_ENCRYPT enabled but S4_BACKUP_ENCRYPT_KEY_FILE is missing" >&2
    exit 1
  }
  OUT_ENC="$OUT_RAW.enc"
  openssl enc -aes-256-cbc -pbkdf2 -iter 200000 -salt \
    -in "$OUT_RAW" -out "$OUT_ENC" -pass "file:$ENCRYPT_KEY_FILE"
  chmod 600 "$OUT_ENC"
  shred -u "$OUT_RAW" 2>/dev/null || rm -f "$OUT_RAW"
  OUT="$OUT_ENC"
  echo "encrypted archive: $OUT"
fi

BYTES="$(wc -c < "$OUT" | tr -d ' ')"
echo "backup ok: $OUT ($BYTES bytes)"

# Retention: keep newest KEEP_COUNT archives (sql.gz and .enc).
mapfile -t OLD < <(ls -1t "$BACKUP_DIR"/s4erp-*.sql.gz "$BACKUP_DIR"/s4erp-*.sql.gz.enc 2>/dev/null || true)
if [ "${#OLD[@]}" -gt "$KEEP_COUNT" ]; then
  for f in "${OLD[@]:$KEEP_COUNT}"; do
    rm -f -- "$f"
    echo "pruned $f"
  done
fi

if [ -n "${S4_BACKUP_OFFSITE_CMD:-}" ]; then
  # Example: S4_BACKUP_OFFSITE_CMD='/usr/local/bin/s4-offsite-upload.sh'
  # That script must read credentials from the environment or a root-only file.
  echo "off-site upload via S4_BACKUP_OFFSITE_CMD..."
  # shellcheck disable=SC2086
  $S4_BACKUP_OFFSITE_CMD "$OUT" || {
    echo "off-site upload FAILED (local backup kept)" >&2
    exit 2
  }
else
  echo "off-site skipped (set S4_BACKUP_OFFSITE_CMD when configured)"
fi

# Freshness marker for monitoring (mtime of this file = last successful backup).
date -u +%Y-%m-%dT%H:%M:%SZ > "$BACKUP_DIR/LAST_SUCCESS"
chmod 600 "$BACKUP_DIR/LAST_SUCCESS"
exit 0
