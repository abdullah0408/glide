#!/usr/bin/env bash
set -Eeuo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_ROOT="$(cd "${SCRIPT_DIR}/.." && pwd)"

START_STACK=1
INSTALL_DOCKER=1

SUDO=()
DOCKER=()

log() {
  printf '\n==> %s\n' "$*"
}

warn() {
  printf '\nWARN: %s\n' "$*" >&2
}

die() {
  printf '\nERROR: %s\n' "$*" >&2
  exit 1
}

usage() {
  cat <<'USAGE'
Usage: scripts/setup-linux.sh [options]

Fresh Linux machine setup for Glide.

Options:
  --no-start          Install and prepare everything, but do not start containers.
  --no-docker-install Do not install Docker. Fail if Docker/Compose is missing.
  -h, --help          Show this help.
USAGE
}

for arg in "$@"; do
  case "$arg" in
    --no-start)
      START_STACK=0
      ;;
    --no-docker-install)
      INSTALL_DOCKER=0
      ;;
    -h | --help)
      usage
      exit 0
      ;;
    *)
      die "Unknown option: ${arg}"
      ;;
  esac
done

have_command() {
  command -v "$1" >/dev/null 2>&1
}

setup_privileges() {
  if [ "$(id -u)" -eq 0 ]; then
    SUDO=()
    return
  fi

  if ! have_command sudo; then
    die "Run this script as root, or install sudo for the current user."
  fi

  SUDO=(sudo)
  log "Checking sudo access"
  "${SUDO[@]}" -v
}

load_os_release() {
  OS_ID=""
  OS_ID_LIKE=""
  OS_VERSION_CODENAME=""
  OS_UBUNTU_CODENAME=""

  if [ -r /etc/os-release ]; then
    # shellcheck disable=SC1091
    . /etc/os-release
    OS_ID="${ID:-}"
    OS_ID_LIKE="${ID_LIKE:-}"
    OS_VERSION_CODENAME="${VERSION_CODENAME:-}"
    OS_UBUNTU_CODENAME="${UBUNTU_CODENAME:-}"
  fi
}

install_common_packages() {
  if have_command apt-get; then
    "${SUDO[@]}" apt-get update
    "${SUDO[@]}" apt-get install -y ca-certificates curl gnupg git
    return
  fi

  if have_command dnf; then
    "${SUDO[@]}" dnf install -y ca-certificates curl git
    return
  fi

  if have_command yum; then
    "${SUDO[@]}" yum install -y ca-certificates curl git
    return
  fi

  if have_command pacman; then
    "${SUDO[@]}" pacman -Sy --noconfirm ca-certificates curl git
    return
  fi

  if have_command zypper; then
    "${SUDO[@]}" zypper --non-interactive refresh
    "${SUDO[@]}" zypper --non-interactive install ca-certificates curl git
    return
  fi

  if have_command apk; then
    "${SUDO[@]}" apk add --no-cache ca-certificates curl git
    return
  fi

  warn "Could not detect a supported package manager for common tools."
}

docker_compose_available() {
  have_command docker && docker compose version >/dev/null 2>&1
}

install_docker_with_apt() {
  local docker_os=""
  local codename=""
  local arch=""

  if [[ "${OS_ID}" == "ubuntu" || "${OS_ID_LIKE}" == *"ubuntu"* ]]; then
    docker_os="ubuntu"
    codename="${OS_UBUNTU_CODENAME:-${OS_VERSION_CODENAME}}"
  elif [[ "${OS_ID}" == "debian" || "${OS_ID_LIKE}" == *"debian"* ]]; then
    docker_os="debian"
    codename="${OS_VERSION_CODENAME}"
  fi

  if [[ -z "${docker_os}" || -z "${codename}" ]]; then
    warn "Could not determine an official Docker apt repo for this distro."
    return 1
  fi

  log "Installing Docker from the official ${docker_os} apt repository"
  "${SUDO[@]}" install -m 0755 -d /etc/apt/keyrings
  "${SUDO[@]}" rm -f /etc/apt/keyrings/docker.gpg
  curl -fsSL "https://download.docker.com/linux/${docker_os}/gpg" |
    "${SUDO[@]}" gpg --dearmor -o /etc/apt/keyrings/docker.gpg
  "${SUDO[@]}" chmod a+r /etc/apt/keyrings/docker.gpg

  arch="$(dpkg --print-architecture)"
  printf 'deb [arch=%s signed-by=/etc/apt/keyrings/docker.gpg] https://download.docker.com/linux/%s %s stable\n' \
    "${arch}" "${docker_os}" "${codename}" |
    "${SUDO[@]}" tee /etc/apt/sources.list.d/docker.list >/dev/null

  "${SUDO[@]}" apt-get update
  "${SUDO[@]}" apt-get install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
}

install_docker_with_dnf() {
  local repo_url="https://download.docker.com/linux/centos/docker-ce.repo"

  if [[ "${OS_ID}" == "fedora" || "${OS_ID_LIKE}" == *"fedora"* ]]; then
    repo_url="https://download.docker.com/linux/fedora/docker-ce.repo"
  fi

  log "Installing Docker with dnf"
  "${SUDO[@]}" dnf install -y dnf-plugins-core ca-certificates curl git

  if ! "${SUDO[@]}" dnf config-manager --add-repo "${repo_url}"; then
    "${SUDO[@]}" dnf config-manager addrepo --from-repofile="${repo_url}"
  fi

  "${SUDO[@]}" dnf install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
}

install_docker_with_yum() {
  log "Installing Docker with yum"
  "${SUDO[@]}" yum install -y yum-utils ca-certificates curl git

  if "${SUDO[@]}" yum-config-manager --add-repo https://download.docker.com/linux/centos/docker-ce.repo; then
    "${SUDO[@]}" yum install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
    return
  fi

  warn "Official Docker yum repository failed; trying distribution Docker packages."
  "${SUDO[@]}" yum install -y docker docker-compose-plugin
}

install_docker_with_pacman() {
  log "Installing Docker with pacman"
  "${SUDO[@]}" pacman -Sy --noconfirm docker docker-compose
}

install_docker_with_zypper() {
  log "Installing Docker with zypper"
  "${SUDO[@]}" zypper --non-interactive refresh
  "${SUDO[@]}" zypper --non-interactive install docker docker-compose
}

install_docker_with_apk() {
  log "Installing Docker with apk"
  "${SUDO[@]}" apk add --no-cache docker docker-cli-compose
}

install_docker_with_official_script() {
  log "Installing Docker with Docker's official convenience script"
  warn "This fallback downloads and runs https://get.docker.com because no supported package flow matched."

  if ! have_command curl; then
    die "curl is required to install Docker with the fallback installer."
  fi

  curl -fsSL https://get.docker.com -o /tmp/get-docker.sh
  "${SUDO[@]}" sh /tmp/get-docker.sh
}

install_docker() {
  if docker_compose_available; then
    log "Docker and Docker Compose are already installed"
    return
  fi

  if [ "${INSTALL_DOCKER}" -eq 0 ]; then
    die "Docker Compose is missing and --no-docker-install was requested."
  fi

  load_os_release
  install_common_packages

  if have_command apt-get && install_docker_with_apt; then
    return
  fi

  if have_command dnf && install_docker_with_dnf; then
    return
  fi

  if have_command yum && install_docker_with_yum; then
    return
  fi

  if have_command pacman && install_docker_with_pacman; then
    return
  fi

  if have_command zypper && install_docker_with_zypper; then
    return
  fi

  if have_command apk && install_docker_with_apk; then
    return
  fi

  install_docker_with_official_script
}

start_docker_service() {
  log "Starting Docker"

  if have_command systemctl; then
    "${SUDO[@]}" systemctl enable --now docker
    return
  fi

  if have_command rc-update; then
    "${SUDO[@]}" rc-update add docker boot || true
  fi

  if have_command service; then
    "${SUDO[@]}" service docker start
    return
  fi

  warn "Could not detect a service manager. Start Docker manually if it is not running."
}

configure_docker_group() {
  local target_user="${SUDO_USER:-${USER:-}}"

  if [ "$(id -u)" -eq 0 ] || [ -z "${target_user}" ]; then
    return
  fi

  if ! getent group docker >/dev/null 2>&1; then
    return
  fi

  if id -nG "${target_user}" | tr ' ' '\n' | grep -qx docker; then
    return
  fi

  log "Adding ${target_user} to the docker group"
  "${SUDO[@]}" usermod -aG docker "${target_user}" || {
    warn "Could not add ${target_user} to the docker group."
    return
  }

  warn "Log out and back in later to use Docker without sudo."
}

setup_docker_command() {
  if docker info >/dev/null 2>&1; then
    DOCKER=(docker)
    return
  fi

  DOCKER=("${SUDO[@]}" docker)
}

verify_docker() {
  setup_docker_command

  "${DOCKER[@]}" version >/dev/null
  "${DOCKER[@]}" compose version >/dev/null
}

prepare_project_files() {
  log "Preparing Glide runtime folders"
  mkdir -p \
    "${PROJECT_ROOT}/storage/repos" \
    "${PROJECT_ROOT}/storage/builds" \
    "${PROJECT_ROOT}/storage/logs" \
    "${PROJECT_ROOT}/storage/certs" \
    "${PROJECT_ROOT}/storage/volumes"

  if [ ! -f "${PROJECT_ROOT}/.env" ] && [ -f "${PROJECT_ROOT}/.env.example" ]; then
    log "Creating .env from .env.example"
    cp "${PROJECT_ROOT}/.env.example" "${PROJECT_ROOT}/.env"
  fi
}

validate_compose_file() {
  log "Validating docker-compose.yml"
  cd "${PROJECT_ROOT}"
  "${DOCKER[@]}" compose config >/dev/null
}

start_stack() {
  if [ "${START_STACK}" -eq 0 ]; then
    log "Skipping container startup because --no-start was provided"
    return
  fi

  log "Building and starting Glide"
  cd "${PROJECT_ROOT}"
  "${DOCKER[@]}" compose up --build -d
}

print_summary() {
  cat <<SUMMARY

Glide Linux setup complete.

Project:
  ${PROJECT_ROOT}

Useful commands:
  docker compose ps
  docker compose logs -f
  docker compose down

Open:
  http://localhost:5173
  http://<server-ip>:5173

API:
  http://localhost:3001
SUMMARY
}

main() {
  setup_privileges
  install_docker
  start_docker_service
  configure_docker_group
  verify_docker
  prepare_project_files
  validate_compose_file
  start_stack
  print_summary
}

main "$@"
