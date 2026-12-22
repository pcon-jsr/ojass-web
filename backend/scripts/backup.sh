#!/usr/bin/env bash
# Usage: scripts/backup.sh [backup_dir]
# Env:   BACKUP_DIR (default: <repo>/backups), KEEP_DAYS (default: 14), RSYNC_TARGET (optional offsite copy)
set -Eeuo pipefail
umask 077   # backups hold emails, phones and password hashes: owner-only

REPO_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
BACKUP_DIR="${1:-${BACKUP_DIR:-$REPO_DIR/backups}}"
KEEP_DAYS="${KEEP_DAYS:-14}"
COMPOSE=(docker compose -f "$REPO_DIR/docker-compose.yml")
STAMP="$(date +%Y%m%d-%H%M%S)"
DB_FILE="$BACKUP_DIR/ojass-db-$STAMP.dump"
FILES_FILE="$BACKUP_DIR/ojass-uploads-$STAMP.tar.gz"

log() { echo "[$(date '+%F %T')] $*"; }
trap 'log "BACKUP FAILED"; rm -f "$DB_FILE.partial" "$FILES_FILE.partial"' ERR

cd "$REPO_DIR"
mkdir -p "$BACKUP_DIR"

# 1. database (custom format: compressed, and restorable table by table)
log "dumping database"
"${COMPOSE[@]}" exec -T db sh -c 'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Fc' > "$DB_FILE.partial"
[ -s "$DB_FILE.partial" ] || { log "database dump is empty"; false; }
"${COMPOSE[@]}" exec -T db pg_restore --list < "$DB_FILE.partial" > /dev/null   # fails if the dump is unreadable
mv "$DB_FILE.partial" "$DB_FILE"
log "database ok: $DB_FILE ($(du -h "$DB_FILE" | cut -f1))"

# 2. uploaded files (rulebooks, sponsor logos)
if "${COMPOSE[@]}" ps --status running --services | grep -qx api; then
  "${COMPOSE[@]}" exec -T api tar -C /data -czf - uploads > "$FILES_FILE.partial"
  tar -tzf "$FILES_FILE.partial" > /dev/null
  mv "$FILES_FILE.partial" "$FILES_FILE"
  log "uploads ok: $FILES_FILE ($(du -h "$FILES_FILE" | cut -f1))"
else
  log "WARNING: api container not running, skipped uploads"
  FILES_FILE=""
fi

# 3. optional offsite copy, e.g. RSYNC_TARGET=user@otherhost:/srv/ojass-backups/
if [ -n "${RSYNC_TARGET:-}" ]; then
  rsync -a "$DB_FILE" ${FILES_FILE:+"$FILES_FILE"} "$RSYNC_TARGET"
  log "copied to $RSYNC_TARGET"
fi

# 4. delete backups older than KEEP_DAYS
find "$BACKUP_DIR" -maxdepth 1 -type f -name 'ojass-*' -mtime +"$KEEP_DAYS" -delete
log "done"