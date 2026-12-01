#!/usr/bin/env bash
# Pulls the latest main, rebuilds and restarts. The API applies new migrations when it starts.
#   sudo bash /opt/bizly/app/deploy/oracle/update.sh
set -euo pipefail

[ "$(id -u)" = 0 ] || { echo "run as root (sudo)"; exit 1; }

# a backup before migrations touch the database
systemctl start bizly-backup.service

sudo -u bizly -H git -C /opt/bizly/app pull --ff-only
bash /opt/bizly/app/deploy/oracle/build.sh
systemctl restart bizly-api
systemctl restart bizly-web

sleep 3
systemctl --no-pager --lines=5 status bizly-api bizly-web
