#!/usr/bin/env bash
# Puts the whole S4 ERP database back from a backup.sh dump (.sql.gz or .sql.gz.enc).
# Usage: restore.sh /path/to/s4erp-YYYYmmdd-HHMMSS.sql.gz[.enc]
# Fail-closed: if the pre-restore safety dump cannot be created/verified, abort.
set -euo pipefail

FILE="${1:-}"
BASE="${S4_ERP_BASE:-/www/s4erp}"
APP_DIR="${S4_ERP_APP_DIR:-$BASE/s4-erp-server}"
ENV="${S4_ERP_ENV:-$APP_DIR/.env}"
BACKUP_SH="${S4_BACKUP_SH:-$BASE/backup.sh}"
ENCRYPT_KEY_FILE="${S4_BACKUP_ENCRYPT_KEY_FILE:-}"

[ -n "$FILE" ] || { echo "usage: restore.sh /path/to/backup.sql.gz[.enc]" >&2; exit 1; }
[ -f "$FILE" ] || { echo "backup file not found: $FILE" >&2; exit 1; }
[ -f "$ENV" ] || { echo "missing env: $ENV" >&2; exit 1; }
[ -x "$BACKUP_SH" ] || [ -f "$BACKUP_SH" ] || { echo "backup.sh not found: $BACKUP_SH" >&2; exit 1; }

WORK="$FILE"
TMP_DEC=""
if [[ "$FILE" == *.enc ]]; then
  BACKUP_DIR_FOR_KEY="${S4_BACKUP_DIR:-$BASE/backups}"
  ASSERT_KEY="${S4_BACKUP_ENCRYPT_ASSERT:-$APP_DIR/scripts/assert-backup-encrypt-key.js}"
  if [ -f "$ASSERT_KEY" ]; then
    node "$ASSERT_KEY" "$ENCRYPT_KEY_FILE" "$BACKUP_DIR_FOR_KEY" || exit 1
  else
    [ -n "$ENCRYPT_KEY_FILE" ] && [ -f "$ENCRYPT_KEY_FILE" ] || {
      echo "encrypted backup requires S4_BACKUP_ENCRYPT_KEY_FILE" >&2
      exit 1
    }
  fi
  TMP_DEC="$(mktemp /tmp/s4-restore-dec-XXXXXX.sql.gz)"
  openssl enc -d -aes-256-cbc -pbkdf2 -iter 200000 \
    -in "$FILE" -out "$TMP_DEC" -pass "file:$ENCRYPT_KEY_FILE" || {
    echo "decrypt failed — wrong key or damaged archive" >&2
    exit 1
  }
  WORK="$TMP_DEC"
fi

gzip -t "$WORK" || { echo "backup file is damaged (gzip check failed)" >&2; exit 1; }
set +o pipefail
SCHEMA_OK=0
zcat "$WORK" | grep -qE 'CREATE TABLE .documents.' && SCHEMA_OK=1
set -o pipefail
[ "$SCHEMA_OK" -eq 1 ] || { echo "not an S4 ERP database backup" >&2; exit 1; }

get() { grep -E "^$1=" "$ENV" | head -1 | cut -d= -f2-; }
CNF=$(mktemp)
SRC=$(mktemp)
cleanup() { rm -f "$CNF" "$SRC" ${TMP_DEC:+"$TMP_DEC"}; }
trap cleanup EXIT
chmod 600 "$CNF" "$SRC"
cp "$WORK" "$SRC"
HOST="$(get MYSQL_HOST)"; HOST="${HOST:-127.0.0.1}"
PORT="$(get MYSQL_PORT)"; PORT="${PORT:-3306}"
printf '[client]\nuser=%s\npassword=%s\nhost=%s\nport=%s\n' "$(get MYSQL_USER)" "$(get MYSQL_PASSWORD)" "$HOST" "$PORT" > "$CNF"
DB="$(get MYSQL_DATABASE)"

echo "1/4 safety backup of the current database (fail-closed)..."
if ! "$BACKUP_SH"; then
  echo "safety backup FAILED — restore aborted; live database unchanged" >&2
  exit 1
fi

echo "2/4 stopping the ERP server..."
cd "$APP_DIR"
docker compose stop

echo "3/4 importing $FILE ..."
if ! zcat "$SRC" | mysql --defaults-extra-file="$CNF" "$DB"; then
  echo "import FAILED - starting the server again with whatever is in the database" >&2
  docker compose start
  exit 1
fi

echo "4/4 starting the ERP server..."
docker compose start
for _ in $(seq 1 20); do
  if curl -fsS http://127.0.0.1:8710/health >/dev/null 2>&1; then
    echo "restore ok: $(mysql --defaults-extra-file="$CNF" -N -e 'SELECT COUNT(*) FROM documents' "$DB") documents, $(mysql --defaults-extra-file="$CNF" -N -e 'SELECT COUNT(*) FROM accounts' "$DB") accounts"
    exit 0
  fi
  sleep 1
done
echo "server did not come back healthy - check: docker logs s4erp" >&2
exit 1
