#!/usr/bin/env bash
# Example off-site adapter. Copy to a root-only path (e.g. /usr/local/bin/s4-offsite-upload.sh),
# fill credentials from the environment or a root-only secrets file, then set:
#   S4_BACKUP_OFFSITE_CMD=/usr/local/bin/s4-offsite-upload.sh
#
# Supported patterns (pick one; do not commit credentials):
#   - rsync/SSH to another host
#   - AWS S3 (aws cli)
#   - rclone remote
set -euo pipefail
SRC="${1:-}"
[ -f "$SRC" ] || { echo "usage: s4-offsite-upload.sh /path/to/archive" >&2; exit 1; }

# --- choose ONE block and configure outside the repository ---

# rsync example:
#   rsync -az --chmod=600 "$SRC" "backup-user@backup-host:/s4erp/$(basename "$SRC")"

# AWS S3 example (credentials via IAM role or ~/.aws — never in git):
#   aws s3 cp "$SRC" "s3://${S4_BACKUP_S3_BUCKET}/s4erp/$(basename "$SRC")" --sse AES256

# rclone example:
#   rclone copyto "$SRC" "${S4_BACKUP_RCLONE_REMOTE}:s4erp/$(basename "$SRC")"

# Local second-path simulator (dev/staging only — not real off-site):
#   export S4_BACKUP_OFFSITE_DIR=/var/backups/s4erp-offsite
#   export S4_BACKUP_OFFSITE_CMD='node /www/s4erp/s4-erp-server/scripts/offsite-copy-local.js'

echo "offsite-upload.example.sh is a template — install a real script and point S4_BACKUP_OFFSITE_CMD at it" >&2
exit 1
