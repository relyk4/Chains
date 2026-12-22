#!/usr/bin/env bash
# Try-it kit: Keycloak (Docker, dev mode) -> oauth2-proxy -> Relyk Chains, over plain http.
#
#   ./start.sh [--chains PATH] [--oauth2-proxy PATH] [--host NAME]
#
# --chains        a relyk-chains binary; without it, `bun run server/main.ts` from this checkout
# --oauth2-proxy  an oauth2-proxy binary; without it, one on PATH, else it is downloaded once
# --host          the name other machines use to reach this one (a LAN or Tailscale name); without it,
#                 only this machine can sign in, at localhost. Chains itself always stays on 127.0.0.1.
# Stop everything with ./stop.sh. Demo only: fixed passwords and secrets, no TLS.
set -euo pipefail

HERE=$(cd "$(dirname "$0")" && pwd)
REPO=$(cd "$HERE/../.." && pwd)
STATE=${TMPDIR:-/tmp}
STATE=${STATE%/}/chains-keycloak-demo
KC_IMAGE=${KC_IMAGE:-quay.io/keycloak/keycloak:26.4.7}
O2P_VERSION=${O2P_VERSION:-v7.15.6}
KC_PORT=${KC_PORT:-8180} PROXY_PORT=${PROXY_PORT:-4180} CHAINS_PORT=${CHAINS_PORT:-8091}
CONTAINER="chains-keycloak-demo"

chains="" o2p="" host=localhost
while [ $# -gt 0 ]; do
  case $1 in
    --chains) chains=$2; shift 2 ;;
    --oauth2-proxy) o2p=$2; shift 2 ;;
    --host) host=$2; shift 2 ;;
    *) echo "Unknown option $1 (see the top of $0)" >&2; exit 2 ;;
  esac
done
# Keycloak and oauth2-proxy listen on every address only when other machines are meant to reach them.
bind=127.0.0.1
[ "$host" = localhost ] || bind=0.0.0.0

mkdir -p "$STATE/pids" "$STATE/logs" "$STATE/bin" "$STATE/data"

# The name and ports are baked into Keycloak's client and oauth2-proxy's settings, so new ones start them afresh;
# so does a changed realm.json, oauth2-proxy.yaml or start.sh (a new kit version).
setup="$host $KC_PORT $PROXY_PORT $CHAINS_PORT $(cat "$HERE/realm.json" "$HERE/oauth2-proxy.yaml" "$0" | cksum | cut -d' ' -f1)"
if [ -f "$STATE/setup" ] && [ "$(cat "$STATE/setup")" != "$setup" ]; then
  echo "Settings changed ($(cat "$STATE/setup") -> $setup): restarting with a fresh Keycloak..."
  "$HERE/stop.sh" >/dev/null
  docker rm "$CONTAINER" >/dev/null 2>&1 || true
fi
echo "$setup" >"$STATE/setup"

running() { [ -f "$STATE/pids/$1.pid" ] && kill -0 "$(cat "$STATE/pids/$1.pid")" 2>/dev/null; }
wait_for() { # url, what
  for _ in $(seq 1 120); do curl -fs -o /dev/null "$1" && return 0; sleep 1; done
  echo "$2 did not come up; see $STATE/logs" >&2; exit 1
}
free_port() { # port, what, variable to change it
  if (exec 3<>"/dev/tcp/127.0.0.1/$1") 2>/dev/null; then
    echo "Port $1 is already in use by another program; pick another for $2, e.g. $3=$(($1 + 1)) $0 ..." >&2; exit 1
  fi
}

# 1. Keycloak, with the chains realm imported on first start. The realm is copied in rather than mounted, so it
# works wherever Docker runs (colima and Docker Desktop only share some host folders).
if [ -z "$(docker ps -aq -f "name=^$CONTAINER\$")" ]; then
  free_port "$KC_PORT" Keycloak KC_PORT
  docker create --name "$CONTAINER" -p "$bind:$KC_PORT:8080" \
    -e KC_BOOTSTRAP_ADMIN_USERNAME=admin -e KC_BOOTSTRAP_ADMIN_PASSWORD=admin \
    "$KC_IMAGE" start-dev --import-realm >/dev/null
  mkdir -p "$STATE/import" && sed "s/localhost:4180/$host:$PROXY_PORT/g" "$HERE/realm.json" >"$STATE/import/realm.json"
  docker cp "$STATE/import" "$CONTAINER:/opt/keycloak/data/"
fi
docker start "$CONTAINER" >/dev/null
echo "Waiting for Keycloak (a minute on first start)..."
wait_for "http://localhost:$KC_PORT/realms/chains/.well-known/openid-configuration" Keycloak

# 2. oauth2-proxy: the path given, one on PATH, or a download for this machine.
if [ -z "$o2p" ]; then
  o2p=$(command -v oauth2-proxy || true)
fi
if [ -z "$o2p" ]; then
  o2p="$STATE/bin/oauth2-proxy"
  if [ ! -x "$o2p" ]; then
    os=$(uname -s | tr '[:upper:]' '[:lower:]')
    case $(uname -m) in x86_64|amd64) arch=amd64 ;; arm64|aarch64) arch=arm64 ;; *) echo "Unsupported CPU $(uname -m)" >&2; exit 1 ;; esac
    name="oauth2-proxy-$O2P_VERSION.$os-$arch"
    echo "Downloading $name..."
    curl -fsSL "https://github.com/oauth2-proxy/oauth2-proxy/releases/download/$O2P_VERSION/$name.tar.gz" | tar -xz -C "$STATE/bin"
    mv "$STATE/bin/$name/oauth2-proxy" "$o2p"
    rm -rf "${STATE:?}/bin/$name"
  fi
fi

# 3. Chains, only on 127.0.0.1, taking the person from the header oauth2-proxy sets.
chains_args=(--host 127.0.0.1 --port "$CHAINS_PORT" --data "$STATE/data"
  --trust-user-header X-Forwarded-Email --name-header X-Forwarded-Name --groups-header X-Forwarded-Groups
  --admins admin@chains.test
  --sign-out-url /oauth2/sign_out)
# oauth2-proxy passes the browser's Host on, so Chains must answer to that name too; and to host.docker.internal, the
# name an AI app in a container on this machine (Open WebUI) reaches the kit by.
if [ "$host" = localhost ]; then chains_args+=(--allowed-hosts host.docker.internal); else chains_args+=(--allowed-hosts "$host,host.docker.internal"); fi
if ! running chains; then
  free_port "$CHAINS_PORT" Chains CHAINS_PORT
  if [ -n "$chains" ]; then
    "$chains" "${chains_args[@]}" >"$STATE/logs/chains.log" 2>&1 &
  else
    if [ ! -f "$REPO/web/dist/index.html" ]; then
      echo "Building the page (first run from the checkout)..."
      (cd "$REPO" && bun install --frozen-lockfile && bun web/scripts/build.ts)
    fi
    (cd "$REPO" && exec bun run server/main.ts "${chains_args[@]}") >"$STATE/logs/chains.log" 2>&1 &
  fi
  echo $! >"$STATE/pids/chains.pid"
fi
wait_for "http://127.0.0.1:$CHAINS_PORT/api/health" Chains

# 4. oauth2-proxy in front of Chains, with Keycloak, Chains and the headers in oauth2-proxy.yaml. The cookie secret
# goes in through the environment, not the process list.
if ! running oauth2-proxy; then
  free_port "$PROXY_PORT" oauth2-proxy PROXY_PORT
  [ -f "$STATE/cookie-secret" ] || head -c 24 /dev/urandom | base64 >"$STATE/cookie-secret"
  sed -e "s/localhost:8180/$host:$KC_PORT/g" -e "s/127.0.0.1:4180/$bind:$PROXY_PORT/" -e "s/127.0.0.1:8091/127.0.0.1:$CHAINS_PORT/" \
    "$HERE/oauth2-proxy.yaml" >"$STATE/oauth2-proxy.yaml"
  OAUTH2_PROXY_COOKIE_SECRET=$(cat "$STATE/cookie-secret") \
  "$o2p" \
    --alpha-config="$STATE/oauth2-proxy.yaml" \
    --redirect-url="http://$host:$PROXY_PORT/oauth2/callback" \
    --email-domain='*' \
    --cookie-secure=false \
    --skip-provider-button \
    --skip-auth-route='GET=^/feed/[A-Za-z0-9_-]{32}[.]ics$' \
    --skip-auth-route='^/ext/' \
    >"$STATE/logs/oauth2-proxy.log" 2>&1 &
  echo $! >"$STATE/pids/oauth2-proxy.pid"
fi
wait_for "http://localhost:$PROXY_PORT/ping" oauth2-proxy

cat <<EOF

Ready. Open http://$host:$PROXY_PORT and sign in (see README.md for users).
  Keycloak admin console: http://$host:$KC_PORT  (admin / admin)
  Logs and data:          $STATE
Stop with ./stop.sh
EOF
