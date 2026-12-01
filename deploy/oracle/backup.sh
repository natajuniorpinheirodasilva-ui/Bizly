#!/usr/bin/env bash
# Daily database dump (run by bizly-backup.timer as the postgres user). Keeps the last 14 days.
# These files live on the same VM: copy them elsewhere now and then (README.md, "Backups").
set -euo pipefail

DIR=/var/backups/bizly
FILE="$DIR/bizly-$(date +%Y-%m-%d_%H%M).dump"

pg_dump --format=custom --file="$FILE.tmp" bizly
mv "$FILE.tmp" "$FILE"
find "$DIR" -name 'bizly-*.dump' -mtime +14 -delete
echo "backup: $FILE ($(du -h "$FILE" | cut -f1))"
