#!/bin/sh
# Daily database backup: a compressed pg_dump named by date and time, keeping the last
# BACKUP_KEEP_DAYS days. With BACKUP_COPY_DIR each backup is
# also copied there (another disk or a synced folder), with the same days kept. Restore with: gunzip -c FILE | psql "$DATABASE_URL"
set -eu

: "${DATABASE_URL:?DATABASE_URL is required}"
BACKUP_DIR="${BACKUP_DIR:-./backups}"
BACKUP_KEEP_DAYS="${BACKUP_KEEP_DAYS:-14}"

mkdir -p "$BACKUP_DIR"
stamp="$(date -u +%Y-%m-%dT%H%M%SZ)"
target="$BACKUP_DIR/tycoon-$stamp.sql.gz"
partial="$target.partial"

# Write to a temporary name first so a failed dump never looks like a good backup.
pg_dump --no-owner --no-privileges --clean --if-exists "$DATABASE_URL" | gzip -9 > "$partial"
mv "$partial" "$target"
echo "backup written: $target ($(wc -c < "$target") bytes)"

if [ -n "${BACKUP_COPY_DIR:-}" ]; then
  mkdir -p "$BACKUP_COPY_DIR"
  copy="$BACKUP_COPY_DIR/$(basename "$target")"
  cp "$target" "$copy.partial"
  mv "$copy.partial" "$copy"
  echo "backup copied: $copy"
  find "$BACKUP_COPY_DIR" -name 'tycoon-*.sql.gz' -type f -mtime +"$BACKUP_KEEP_DAYS" -print -delete
fi

find "$BACKUP_DIR" -name 'tycoon-*.sql.gz' -type f -mtime +"$BACKUP_KEEP_DAYS" -print -delete
