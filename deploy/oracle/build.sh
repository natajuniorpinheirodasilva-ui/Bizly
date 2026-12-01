#!/usr/bin/env bash
# Builds the API binary and the Next.js app as the bizly user. Called by setup.sh and update.sh.
set -euo pipefail

APP_DIR="/opt/bizly/app"

sudo -u bizly -H bash -lc "
set -euo pipefail
export PATH=/usr/local/go/bin:\$PATH
mkdir -p /opt/bizly/bin
cd $APP_DIR/bizly-api
CGO_ENABLED=0 go build -trimpath -o /opt/bizly/bin/bizly-api ./cmd/api

cd $APP_DIR/bizly-frontend
npm ci --no-audit --no-fund
# the /api rewrite target is fixed at build time: the API on this machine
API_URL=http://127.0.0.1:8080 NEXT_TELEMETRY_DISABLED=1 npm run build
"
