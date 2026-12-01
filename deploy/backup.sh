#!/bin/sh
# Backup online file SQLite Japri. Aman saat aplikasi berjalan karena memakai backup API SQLite
# (.backup), bukan menyalin file. Hasil dicek integrity_check, dikompres, dan disimpan KEEP_DAYS hari.
set -eu

DB=${JAPRI_DB_PATH:-/var/lib/japri/japri.db}
DEST=${JAPRI_BACKUP_DIR:-/var/backups/japri}
KEEP_DAYS=${JAPRI_BACKUP_KEEP_DAYS:-30}

umask 077
name="japri-$(date -u +%Y%m%dT%H%M%SZ).db"
tmp="$DEST/.$name.tmp"
trap 'rm -f "$tmp" "$tmp.gz"' EXIT

sqlite3 "$DB" ".backup '$tmp'"
if [ "$(sqlite3 "$tmp" 'PRAGMA integrity_check')" != "ok" ]; then
    echo "backup gagal: integrity_check tidak ok" >&2
    exit 1
fi
gzip -9 "$tmp"
mv "$tmp.gz" "$DEST/$name.gz"
find "$DEST" -maxdepth 1 -name 'japri-*.db.gz' -mtime +"$KEEP_DAYS" -delete
echo "backup: $DEST/$name.gz"
