#!/usr/bin/env bash
# One-time server setup for Bizly on an Oracle Cloud "Always Free" Ampere VM (Ubuntu 24.04, arm64).
# Installs Postgres 17, Go, Node, Caddy; creates the database roles; builds and starts everything.
#
# Usage (as root, repo already cloned to /opt/bizly/app by the bizly user, see README.md):
#   sudo bash /opt/bizly/app/deploy/oracle/setup.sh bizly.example.com
# Running it again is safe: it keeps existing secrets and only rebuilds and restarts.
set -euo pipefail

DOMAIN="${1:?usage: setup.sh <domain>}"
GO_VERSION="1.27.4"
NODE_MAJOR="24"
APP_DIR="/opt/bizly/app"
HERE="$APP_DIR/deploy/oracle"
ENV_FILE="/etc/bizly/api.env"

[ "$(id -u)" = 0 ] || { echo "run as root (sudo)"; exit 1; }
[ -d "$APP_DIR/.git" ] || { echo "clone the repo to $APP_DIR first (README.md, step 3)"; exit 1; }
id bizly >/dev/null 2>&1 || { echo "create the bizly user first (README.md, step 3)"; exit 1; }

echo "==> packages"
export DEBIAN_FRONTEND=noninteractive
apt-get update -y
apt-get install -y curl git ca-certificates gnupg debian-keyring debian-archive-keyring apt-transport-https postgresql-common iptables-persistent

# Postgres 17 from the official PGDG repository
if ! command -v /usr/lib/postgresql/17/bin/postgres >/dev/null; then
    /usr/share/postgresql-common/pgdg/apt.postgresql.org.sh -y
    apt-get install -y postgresql-17
fi

# Caddy (HTTPS certificates are automatic)
if ! command -v caddy >/dev/null; then
    curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' | gpg --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
    curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' > /etc/apt/sources.list.d/caddy-stable.list
    apt-get update -y
    apt-get install -y caddy
fi

# Node LTS
if ! command -v node >/dev/null || [ "$(node -p 'process.versions.node.split(".")[0]')" -lt "$NODE_MAJOR" ]; then
    curl -fsSL "https://deb.nodesource.com/setup_${NODE_MAJOR}.x" | bash -
    apt-get install -y nodejs
fi

# Go (only to build the API)
if [ "$(/usr/local/go/bin/go version 2>/dev/null | awk '{print $3}')" != "go$GO_VERSION" ]; then
    curl -fsSL "https://go.dev/dl/go${GO_VERSION}.linux-arm64.tar.gz" -o /tmp/go.tgz
    rm -rf /usr/local/go && tar -C /usr/local -xzf /tmp/go.tgz && rm /tmp/go.tgz
fi

echo "==> secrets (kept if they already exist)"
mkdir -p /etc/bizly
if [ ! -f "$ENV_FILE" ]; then
    OWNER_PW="$(openssl rand -hex 24)"
    APP_PW="$(openssl rand -hex 24)"
    cat > "$ENV_FILE" <<EOF
APP_ENV=production
HTTP_ADDR=127.0.0.1:8080
EMBEDDED_PG=false
JWT_SECRET=$(openssl rand -hex 32)
OWNER_DATABASE_URL=postgres://bizly_owner:${OWNER_PW}@127.0.0.1:5432/bizly?sslmode=disable
APP_DATABASE_URL=postgres://bizly_app:${APP_PW}@127.0.0.1:5432/bizly?sslmode=disable
EOF
    chmod 600 "$ENV_FILE"
fi
OWNER_PW="$(sed -n 's#^OWNER_DATABASE_URL=postgres://bizly_owner:\([^@]*\)@.*#\1#p' "$ENV_FILE")"
APP_PW="$(sed -n 's#^APP_DATABASE_URL=postgres://bizly_app:\([^@]*\)@.*#\1#p' "$ENV_FILE")"

echo "==> database roles"
# bizly_owner runs the migrations and owns the tables; bizly_app is what the API uses (subject to RLS).
sudo -u postgres psql -v ON_ERROR_STOP=1 -q <<EOF
DO \$\$ BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'bizly_owner') THEN
    CREATE ROLE bizly_owner LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE;
  END IF;
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'bizly_app') THEN
    CREATE ROLE bizly_app LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;
  END IF;
END \$\$;
ALTER ROLE bizly_owner WITH LOGIN PASSWORD '${OWNER_PW}';
ALTER ROLE bizly_app WITH LOGIN NOBYPASSRLS PASSWORD '${APP_PW}';
EOF
if ! sudo -u postgres psql -tAc "SELECT 1 FROM pg_database WHERE datname = 'bizly'" | grep -q 1; then
    sudo -u postgres createdb -O bizly_owner -E UTF8 --locale=C.UTF-8 -T template0 bizly
fi
# the overlap constraint needs btree_gist; created here because the owner is not a superuser
sudo -u postgres psql -d bizly -q -c "CREATE EXTENSION IF NOT EXISTS btree_gist"

echo "==> build"
bash "$HERE/build.sh"

echo "==> services"
install -m 644 "$HERE/bizly-api.service" /etc/systemd/system/bizly-api.service
install -m 644 "$HERE/bizly-web.service" /etc/systemd/system/bizly-web.service
install -m 644 "$HERE/bizly-backup.service" /etc/systemd/system/bizly-backup.service
install -m 644 "$HERE/bizly-backup.timer" /etc/systemd/system/bizly-backup.timer
install -d -o postgres -g postgres -m 700 /var/backups/bizly
# outside /opt/bizly: the bizly home is not readable by the postgres user
install -m 755 "$HERE/backup.sh" /usr/local/bin/bizly-backup
systemctl daemon-reload
systemctl enable --now bizly-api bizly-web bizly-backup.timer
systemctl restart bizly-api bizly-web

sed "s/{{DOMAIN}}/$DOMAIN/g" "$HERE/Caddyfile" > /etc/caddy/Caddyfile
systemctl enable caddy
systemctl reload caddy || systemctl restart caddy

echo "==> firewall (Oracle's Ubuntu image rejects everything but SSH)"
for port in 80 443; do
    iptables -C INPUT -p tcp --dport "$port" -m conntrack --ctstate NEW -j ACCEPT 2>/dev/null \
        || iptables -I INPUT 1 -p tcp --dport "$port" -m conntrack --ctstate NEW -j ACCEPT
done
netfilter-persistent save

echo
echo "Done. Open https://$DOMAIN (the certificate can take a minute on the first visit)."
echo "Logs: journalctl -u bizly-api -f   |   journalctl -u bizly-web -f"
