#!/usr/bin/env bash
set -Eeuo pipefail

API_URL=""
TOKEN=""
NAME="$(hostname -f 2>/dev/null || hostname)"
WORKER_IMAGE="ghcr.io/glide-sh/glide-worker:latest"
INSTALL_DIR="/opt/glide-worker"
WORKER_PORT="3002"
WORKER_URL=""
ROUTING_HOST=""

SUDO=()

log() {
  printf '\n==> %s\n' "$*"
}

die() {
  printf '\nERROR: %s\n' "$*" >&2
  exit 1
}

usage() {
  cat <<'USAGE'
Usage: addserver.sh --api-url URL --token TOKEN [options]

Options:
  --name NAME           Server name shown in Glide.
  --worker-image IMAGE  Worker Docker image to run.
  --install-dir DIR     Install directory. Default: /opt/glide-worker.
  --worker-port PORT    Worker service port behind local Caddy. Default: 3002.
  --worker-url URL      Worker URL reachable by the main API. Default: http://detected-ip.
  --routing-host HOST   Runtime host reachable by main Caddy. Default: detected IP.
  -h, --help            Show this help.
USAGE
}

while [ "$#" -gt 0 ]; do
  case "$1" in
    --api-url)
      API_URL="${2:-}"
      shift 2
      ;;
    --token)
      TOKEN="${2:-}"
      shift 2
      ;;
    --name)
      NAME="${2:-}"
      shift 2
      ;;
    --worker-image)
      WORKER_IMAGE="${2:-}"
      shift 2
      ;;
    --install-dir)
      INSTALL_DIR="${2:-}"
      shift 2
      ;;
    --worker-port)
      WORKER_PORT="${2:-}"
      shift 2
      ;;
    --worker-url)
      WORKER_URL="${2:-}"
      shift 2
      ;;
    --routing-host)
      ROUTING_HOST="${2:-}"
      shift 2
      ;;
    -h | --help)
      usage
      exit 0
      ;;
    *)
      die "Unknown option: $1"
      ;;
  esac
done

[ -n "${API_URL}" ] || die "--api-url is required"
[ -n "${TOKEN}" ] || die "--token is required"

if [ "$(id -u)" -ne 0 ]; then
  command -v sudo >/dev/null 2>&1 || die "Run as root or install sudo."
  SUDO=(sudo)
fi

have_command() {
  command -v "$1" >/dev/null 2>&1
}

install_docker() {
  if have_command docker && docker compose version >/dev/null 2>&1; then
    return
  fi

  log "Installing Docker"

  if have_command apt-get; then
    "${SUDO[@]}" apt-get update
    "${SUDO[@]}" apt-get install -y ca-certificates curl gnupg git python3
    curl -fsSL https://get.docker.com | "${SUDO[@]}" sh
    return
  fi

  if have_command dnf; then
    "${SUDO[@]}" dnf install -y ca-certificates curl git python3
    curl -fsSL https://get.docker.com | "${SUDO[@]}" sh
    return
  fi

  if have_command yum; then
    "${SUDO[@]}" yum install -y ca-certificates curl git python3
    curl -fsSL https://get.docker.com | "${SUDO[@]}" sh
    return
  fi

  if have_command apk; then
    "${SUDO[@]}" apk add --no-cache ca-certificates curl git python3 docker docker-cli-compose
    "${SUDO[@]}" rc-update add docker default || true
    "${SUDO[@]}" service docker start || true
    return
  fi

  die "Could not install Docker automatically on this distribution."
}

detect_ip() {
  local ip=""
  ip="$(hostname -I 2>/dev/null | awk '{print $1}' || true)"

  if [ -z "${ip}" ]; then
    ip="$(curl -fsSL https://api.ipify.org || true)"
  fi

  [ -n "${ip}" ] || die "Could not detect this server IP."
  printf '%s' "${ip}"
}

json_escape() {
  python3 -c 'import json,sys; print(json.dumps(sys.argv[1]))' "$1"
}

install_docker
have_command python3 || die "python3 is required to complete registration."

SERVER_IP="$(detect_ip)"
WORKER_URL="${WORKER_URL:-http://${SERVER_IP}}"
ROUTING_HOST="${ROUTING_HOST:-${SERVER_IP}}"
API_URL="${API_URL%/}"

log "Registering ${NAME} with ${API_URL}"

REGISTER_BODY="$(cat <<JSON
{
  "token": $(json_escape "${TOKEN}"),
  "name": $(json_escape "${NAME}"),
  "workerUrl": $(json_escape "${WORKER_URL}"),
  "routingHost": $(json_escape "${ROUTING_HOST}"),
  "capabilities": ["build", "deploy", "caddy"],
  "allowInsecureWorkerHttp": true,
  "version": "docker"
}
JSON
)"

REGISTER_RESPONSE="$(curl -fsSL \
  -H 'Content-Type: application/json' \
  -X POST \
  -d "${REGISTER_BODY}" \
  "${API_URL}/api/server-nodes/register")"

read -r WORKER_ID WORKER_SIGNING_SECRET WORKER_API_TOKEN < <(
  python3 -c 'import json,sys; data=json.load(sys.stdin)["data"]; print(data["workerId"], data["workerSigningSecret"], data["workerApiToken"])' <<<"${REGISTER_RESPONSE}"
)

log "Writing worker configuration"
"${SUDO[@]}" mkdir -p "${INSTALL_DIR}/caddy"
"${SUDO[@]}" tee "${INSTALL_DIR}/.env" >/dev/null <<EOF
GLIDE_API_URL=${API_URL}
GLIDE_WORKER_ID=${WORKER_ID}
GLIDE_WORKER_SIGNING_SECRET=${WORKER_SIGNING_SECRET}
GLIDE_WORKER_API_TOKEN=${WORKER_API_TOKEN}
GLIDE_WORKER_VERSION=docker
WORKER_PORT=${WORKER_PORT}
GLIDE_WORKER_IMAGE=${WORKER_IMAGE}
EOF

"${SUDO[@]}" tee "${INSTALL_DIR}/Caddyfile" >/dev/null <<EOF
:80 {
  reverse_proxy worker:${WORKER_PORT}
}
EOF

"${SUDO[@]}" tee "${INSTALL_DIR}/docker-compose.yml" >/dev/null <<'EOF'
services:
  caddy:
    image: caddy:2.8-alpine
    restart: unless-stopped
    ports:
      - "80:80"
    volumes:
      - ./Caddyfile:/etc/caddy/Caddyfile:ro
      - caddy-data:/data
      - caddy-config:/config

  worker:
    image: ${GLIDE_WORKER_IMAGE}
    restart: unless-stopped
    environment:
      WORKER_HOST: 0.0.0.0
      WORKER_PORT: ${WORKER_PORT}
      GLIDE_API_URL: ${GLIDE_API_URL}
      GLIDE_WORKER_ID: ${GLIDE_WORKER_ID}
      GLIDE_WORKER_SIGNING_SECRET: ${GLIDE_WORKER_SIGNING_SECRET}
      GLIDE_WORKER_API_TOKEN: ${GLIDE_WORKER_API_TOKEN}
      GLIDE_WORKER_VERSION: ${GLIDE_WORKER_VERSION}
      DEPLOYMENT_HOST_PORT_START: ${DEPLOYMENT_HOST_PORT_START:-3001}
      DEPLOYMENT_NODE_IMAGE: ${DEPLOYMENT_NODE_IMAGE:-node:22-alpine}
    volumes:
      - worker-repos:/app/storage/repos
      - worker-builds:/app/storage/builds
      - worker-logs:/app/storage/logs
      - worker-certs:/app/storage/certs
      - worker-volumes:/app/storage/volumes
      - /var/run/docker.sock:/var/run/docker.sock

volumes:
  caddy-data:
  caddy-config:
  worker-repos:
  worker-builds:
  worker-logs:
  worker-certs:
  worker-volumes:
EOF

log "Starting Glide worker"
"${SUDO[@]}" docker compose --env-file "${INSTALL_DIR}/.env" -f "${INSTALL_DIR}/docker-compose.yml" pull
"${SUDO[@]}" docker compose --env-file "${INSTALL_DIR}/.env" -f "${INSTALL_DIR}/docker-compose.yml" up -d

log "Server connected"
printf 'Worker URL: %s\n' "${WORKER_URL}"
printf 'Routing host: %s\n' "${ROUTING_HOST}"
