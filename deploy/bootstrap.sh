#!/usr/bin/env bash
# One-time (and safely re-runnable) setup of a fresh Ubuntu 26.04 server for the
# transit stack. Run as root. Steps, in order (see DEPLOY.md):
#
#   bootstrap.sh setup "<your SSH public key>"   install everything, first deploy
#   bootstrap.sh add-ci-key "<CI public key>"     let GitHub Actions deploy (forced command)
#   bootstrap.sh harden-ssh                       keys only, no root login (after you
#                                                 have logged in as deploy with your key)
set -euo pipefail

readonly DEPLOY_USER=deploy
readonly APP_DIR=/opt/transit
readonly REPO_URL=https://github.com/OmriBarZik/transportation-MCP.git
readonly DEPLOY_BIN=/usr/local/bin/transit-deploy
readonly SSH_HARDENING=/etc/ssh/sshd_config.d/00-transit-hardening.conf
# Hybrid post-quantum key exchanges: ML-KEM (OpenSSH 9.9+) and sntrup761 (8.5+).
readonly PQ_KEX_RE='mlkem768x25519-sha256|sntrup761x25519-sha512(@openssh\.com)?'

log() { printf '\n==> %s\n' "$*"; }
die() { printf 'error: %s\n' "$*" >&2; exit 1; }

require_root() {
  [[ $EUID -eq 0 ]] || die "run as root (sudo bash $0 $*)"
}

# A single OpenSSH public key line, without options in front of it.
valid_public_key() {
  [[ "$1" =~ ^(ssh-ed25519|ecdsa-sha2-nistp(256|384|521)|ssh-rsa|sk-ssh-ed25519@openssh.com|sk-ecdsa-sha2-nistp256@openssh.com)\ [A-Za-z0-9+/=]+(\ .*)?$ ]]
}

authorized_keys_file() { echo "/home/$DEPLOY_USER/.ssh/authorized_keys"; }

# Append a line to the deploy user's authorized_keys unless the key is already there.
add_authorized_key() {
  local line="$1" key="$2" file
  file="$(authorized_keys_file)"
  install -d -m 700 -o "$DEPLOY_USER" -g "$DEPLOY_USER" "/home/$DEPLOY_USER/.ssh"
  touch "$file"
  if grep -qF "$(cut -d' ' -f2 <<<"$key")" "$file"; then
    echo "key already authorized"
  else
    printf '%s\n' "$line" >>"$file"
  fi
  chown "$DEPLOY_USER:$DEPLOY_USER" "$file"
  chmod 600 "$file"
}

install_base_packages() {
  log "Updating the system and installing base packages"
  export DEBIAN_FRONTEND=noninteractive
  apt-get update -q
  apt-get upgrade -yq
  apt-get install -yq ca-certificates curl git ufw unattended-upgrades
}

enable_security_upgrades() {
  log "Enabling unattended security upgrades"
  cat >/etc/apt/apt.conf.d/20auto-upgrades <<'CONF'
APT::Periodic::Update-Package-Lists "1";
APT::Periodic::Unattended-Upgrade "1";
APT::Periodic::AutocleanInterval "7";
CONF
  systemctl enable --now unattended-upgrades.service
}

# 1 GB of RAM is tight for two servers plus GTFS indexing: add 2 GB of swap once.
add_swap() {
  if [[ -n "$(swapon --show --noheadings)" ]]; then
    return
  fi
  log "Adding a 2 GB swap file"
  fallocate -l 2G /swapfile
  chmod 600 /swapfile
  mkswap /swapfile >/dev/null
  swapon /swapfile
  grep -q '^/swapfile ' /etc/fstab || echo '/swapfile none swap sw 0 0' >>/etc/fstab
  sysctl -q vm.swappiness=10
  echo 'vm.swappiness=10' >/etc/sysctl.d/90-transit-swap.conf
}

# Docker Engine + compose plugin + rootless extras from Docker's official apt repository.
install_docker() {
  log "Installing Docker Engine, the compose plugin and rootless extras (download.docker.com)"
  local codename arch
  # DOCKER_CODENAME overrides, e.g. if Docker has not published a new release yet.
  codename="${DOCKER_CODENAME:-$(. /etc/os-release && echo "${UBUNTU_CODENAME:-$VERSION_CODENAME}")}"
  arch="$(dpkg --print-architecture)"
  curl -fsI "https://download.docker.com/linux/ubuntu/dists/$codename/Release" >/dev/null \
    || die "Docker has no apt repository for Ubuntu '$codename' yet (try DOCKER_CODENAME=noble)"
  install -m 0755 -d /etc/apt/keyrings
  curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
  chmod a+r /etc/apt/keyrings/docker.asc
  cat >/etc/apt/sources.list.d/docker.sources <<SOURCES
Types: deb
URIs: https://download.docker.com/linux/ubuntu
Suites: $codename
Components: stable
Architectures: $arch
Signed-By: /etc/apt/keyrings/docker.asc
SOURCES
  apt-get update -q
  apt-get install -yq docker-ce docker-ce-cli containerd.io docker-compose-plugin \
    docker-ce-rootless-extras uidmap dbus-user-session slirp4netns
  # Rootless only: the root daemon never runs (masked, so package upgrades
  # cannot start it again) and nobody is in the docker group.
  log "Disabling the root Docker daemon"
  systemctl disable --now docker.service docker.socket containerd.service 2>/dev/null || true
  systemctl mask docker.service docker.socket containerd.service
  rm -f /var/run/docker.sock
  allow_rootlesskit_userns
}

# Ubuntu (kernel.apparmor_restrict_unprivileged_userns=1) only lets programs
# with an AppArmor profile that allows `userns` create user namespaces, which
# rootlesskit needs. Ubuntu 24.04+ ships such a profile (/etc/apparmor.d/rootlesskit).
# A second profile for the same path is a conflicting attachment: AppArmor then
# applies neither and rootlesskit fails with "fork/exec /proc/self/exe:
# permission denied". So use the distro profile, and only add one where none exists.
allow_rootlesskit_userns() {
  local bin own=/etc/apparmor.d/usr.bin.rootlesskit distro
  bin="$(command -v rootlesskit)" || die "rootlesskit not found (docker-ce-rootless-extras)"
  bin="$(readlink -f "$bin")"
  if [[ "$(sysctl -n kernel.apparmor_restrict_unprivileged_userns 2>/dev/null || echo 0)" != 1 ]]; then
    return
  fi
  distro="$(grep -lE "^profile rootlesskit [^ ]*$bin( |$)" /etc/apparmor.d/* 2>/dev/null | grep -vxF "$own" | head -n1 || true)"
  if [[ -n "$distro" ]]; then
    log "AppArmor: using $distro for $bin"
    # Remove the duplicate profile earlier versions of this script installed.
    if [[ -f "$own" ]]; then
      apparmor_parser -R "$own" 2>/dev/null || true
      rm -f "$own"
    fi
    apparmor_parser -r "$distro"
  else
    log "AppArmor: adding a userns profile for $bin"
    cat >"$own" <<PROFILE
abi <abi/4.0>,
include <tunables/global>

profile transit-rootlesskit $bin flags=(unconfined) {
  userns,

  include if exists <local/usr.bin.rootlesskit>
}
PROFILE
    apparmor_parser -r "$own"
  fi
}

create_deploy_user() {
  log "Creating the '$DEPLOY_USER' user (sudo, not docker: Docker runs rootless as this user)"
  if ! id "$DEPLOY_USER" >/dev/null 2>&1; then
    adduser --disabled-password --gecos "" "$DEPLOY_USER"
  fi
  usermod -aG sudo "$DEPLOY_USER"
  if getent group docker >/dev/null; then
    gpasswd -d "$DEPLOY_USER" docker >/dev/null 2>&1 || true
  fi
  # Rootless Docker maps container uids into these ranges (adduser normally adds them).
  grep -q "^$DEPLOY_USER:" /etc/subuid || usermod --add-subuids 100000-165535 "$DEPLOY_USER"
  grep -q "^$DEPLOY_USER:" /etc/subgid || usermod --add-subgids 100000-165535 "$DEPLOY_USER"
  if passwd -S "$DEPLOY_USER" | awk '{exit ($2 == "P") ? 0 : 1}'; then
    echo "'$DEPLOY_USER' already has a sudo password"
  elif [[ -t 0 ]]; then
    echo "Choose a password for '$DEPLOY_USER'. It is only for sudo: SSH will accept keys only."
    passwd "$DEPLOY_USER"
  else
    echo "warning: no terminal; set a sudo password later with: passwd $DEPLOY_USER" >&2
  fi
}

install_app() {
  log "Installing the app in $APP_DIR"
  install -d -m 750 -o "$DEPLOY_USER" -g "$DEPLOY_USER" "$APP_DIR"
  if [[ -d "$APP_DIR/repo/.git" ]]; then
    sudo -u "$DEPLOY_USER" git -C "$APP_DIR/repo" fetch --quiet origin main
  else
    sudo -u "$DEPLOY_USER" git clone --quiet "$REPO_URL" "$APP_DIR/repo"
  fi
  sudo -u "$DEPLOY_USER" git -C "$APP_DIR/repo" checkout --quiet --detach origin/main
  if [[ ! -f "$APP_DIR/transit.env" ]]; then
    install -m 600 -o "$DEPLOY_USER" -g "$DEPLOY_USER" \
      "$APP_DIR/repo/deploy/transit.env.example" "$APP_DIR/transit.env"
  fi
  # Root-owned copy: what the CI key's forced command runs. Re-run `setup` to update it.
  install -m 755 -o root -g root "$APP_DIR/repo/deploy/deploy.sh" "$DEPLOY_BIN"
}

# Run a command as the deploy user inside its systemd user session (needed for
# the rootless daemon and `systemctl --user`).
as_deploy() {
  local uid
  uid="$(id -u "$DEPLOY_USER")"
  sudo -u "$DEPLOY_USER" -H \
    XDG_RUNTIME_DIR="/run/user/$uid" \
    DBUS_SESSION_BUS_ADDRESS="unix:path=/run/user/$uid/bus" \
    DOCKER_HOST="unix:///run/user/$uid/docker.sock" \
    "$@"
}

# The rootless daemon is a systemd user service of deploy; lingering starts it
# at boot without anyone logging in.
setup_rootless_docker() {
  log "Setting up rootless Docker for '$DEPLOY_USER'"
  local uid home
  uid="$(id -u "$DEPLOY_USER")"
  home="$(getent passwd "$DEPLOY_USER" | cut -d: -f6)"
  loginctl enable-linger "$DEPLOY_USER"
  for _ in $(seq 30); do
    [[ -S "/run/user/$uid/bus" ]] && break
    sleep 1
  done
  [[ -S "/run/user/$uid/bus" ]] || die "the systemd user session of '$DEPLOY_USER' did not start"
  # Log rotation and no privilege escalation for every container.
  install -d -m 700 -o "$DEPLOY_USER" -g "$DEPLOY_USER" "$home/.config" "$home/.config/docker"
  cat >"$home/.config/docker/daemon.json" <<'JSON'
{
  "log-driver": "json-file",
  "log-opts": { "max-size": "10m", "max-file": "3" },
  "no-new-privileges": true
}
JSON
  chown "$DEPLOY_USER:$DEPLOY_USER" "$home/.config/docker/daemon.json"
  # Fail early, with the facts needed to debug, if user namespaces are blocked.
  if ! as_deploy rootlesskit true; then
    echo "rootlesskit cannot create a user namespace. Diagnostics:" >&2
    sysctl kernel.apparmor_restrict_unprivileged_userns kernel.unprivileged_userns_clone 2>&1 >&2 || true
    aa-status 2>/dev/null | grep -iE 'rootless|unprivileged_userns' >&2 || true
    grep -lE 'rootlesskit' /etc/apparmor.d/* >&2 || true
    die "rootless Docker cannot start (see above)"
  fi
  as_deploy dockerd-rootless-setuptool.sh install
  as_deploy systemctl --user enable --now docker.service
  # Interactive logins as deploy talk to the rootless daemon too.
  local line="export DOCKER_HOST=unix:///run/user/$uid/docker.sock"
  grep -qxF "$line" "$home/.bashrc" 2>/dev/null || echo "$line" >>"$home/.bashrc"
}

# The daemon restarts containers itself (restart: unless-stopped); this user
# unit also brings the stack up at boot if it had been stopped with `down`.
install_boot_unit() {
  log "Installing transit.service (user unit of '$DEPLOY_USER', starts the stack at boot)"
  local home unit_dir
  home="$(getent passwd "$DEPLOY_USER" | cut -d: -f6)"
  unit_dir="$home/.config/systemd/user"
  rm -f /etc/systemd/system/transit.service
  install -d -m 755 -o "$DEPLOY_USER" -g "$DEPLOY_USER" "$home/.config/systemd" "$unit_dir"
  cat >"$unit_dir/transit.service" <<UNIT
[Unit]
Description=Israel transit MCP stack (docker compose, rootless)
Requires=docker.service
After=docker.service

[Service]
Type=oneshot
RemainAfterExit=yes
Environment=DOCKER_HOST=unix://%t/docker.sock
WorkingDirectory=$APP_DIR
ExecStart=/usr/bin/docker compose --project-directory $APP_DIR --env-file $APP_DIR/.env --env-file $APP_DIR/transit.env --file $APP_DIR/repo/deploy/compose.yaml up --detach --remove-orphans
ExecStop=/usr/bin/docker compose --project-directory $APP_DIR --env-file $APP_DIR/.env --env-file $APP_DIR/transit.env --file $APP_DIR/repo/deploy/compose.yaml stop
TimeoutStartSec=300

[Install]
WantedBy=default.target
UNIT
  chown "$DEPLOY_USER:$DEPLOY_USER" "$unit_dir/transit.service"
  as_deploy systemctl --user daemon-reload
  as_deploy systemctl --user enable transit.service
}

configure_firewall() {
  log "Firewall: deny incoming except SSH"
  ufw default deny incoming >/dev/null
  ufw default allow outgoing >/dev/null
  ufw allow OpenSSH >/dev/null
  ufw --force enable
  ufw status verbose
}

cmd_setup() {
  local admin_key="${1:-}"
  require_root setup
  cd /  # so `sudo -u deploy` commands do not start in root's home
  grep -q '^ID=ubuntu' /etc/os-release || die "this script is for Ubuntu"
  if [[ -n "$admin_key" ]]; then
    valid_public_key "$admin_key" || die "not an SSH public key: $admin_key"
  elif [[ ! -s "$(authorized_keys_file)" ]]; then
    die "pass your SSH public key: $0 setup \"\$(cat ~/.ssh/id_ed25519.pub)\" (from your computer)"
  fi
  install_base_packages
  enable_security_upgrades
  add_swap
  install_docker
  create_deploy_user
  if [[ -n "$admin_key" ]]; then
    log "Authorizing your key for '$DEPLOY_USER'"
    add_authorized_key "$admin_key" "$admin_key"
  fi
  install_app
  setup_rootless_docker
  install_boot_unit
  configure_firewall
  log "First deploy"
  as_deploy "$DEPLOY_BIN"
  as_deploy systemctl --user start transit.service
  cat <<NEXT

Setup done. Next (DEPLOY.md):
  1. From your computer, in a NEW terminal:  ssh $DEPLOY_USER@<server-ip>
     and check that 'sudo -v' accepts the password you chose.
  2. Only then, here as root:               $0 harden-ssh
  3. Add the CI key:                         $0 add-ci-key "<contents of the .pub file>"
NEXT
}

cmd_add_ci_key() {
  local key="${1:-}"
  require_root add-ci-key
  valid_public_key "$key" || die "pass the CI public key: $0 add-ci-key \"ssh-ed25519 AAAA... github-actions\""
  id "$DEPLOY_USER" >/dev/null 2>&1 || die "run '$0 setup' first"
  log "Authorizing the CI key, restricted to running $DEPLOY_BIN"
  # restrict: no shell, PTY, port/agent/X11 forwarding. command=: whatever the
  # client asks to run, only the deploy script runs (with the request in
  # SSH_ORIGINAL_COMMAND, which it validates).
  add_authorized_key "restrict,command=\"$DEPLOY_BIN\" $key" "$key"
  local host_key
  host_key="$(cut -d' ' -f1,2 /etc/ssh/ssh_host_ed25519_key.pub)"
  cat <<SECRETS

GitHub repository settings (Settings → Environments → production):
  secret   DEPLOY_SSH_KEY       the PRIVATE key file that goes with this public key
  secret   DEPLOY_KNOWN_HOSTS   <server-ip> $host_key
  variable DEPLOY_HOST          <server-ip>
(<server-ip> is the address you SSH to; this server's addresses: $(hostname -I))
SECRETS
}

cmd_harden_ssh() {
  require_root harden-ssh
  local file
  file="$(authorized_keys_file)"
  # Refuse unless an unrestricted (interactive) key and a sudo password exist,
  # so turning off root and password logins cannot lock you out.
  grep -Eq '^(ssh-|ecdsa-|sk-)' "$file" 2>/dev/null \
    || die "no personal key in $file: run '$0 setup \"<your public key>\"' first"
  passwd -S "$DEPLOY_USER" | awk '{exit ($2 == "P") ? 0 : 1}' \
    || die "'$DEPLOY_USER' has no password, so it could not use sudo: run 'passwd $DEPLOY_USER'"
  grep -qw sudo <<<"$(id -nG "$DEPLOY_USER")" || die "'$DEPLOY_USER' is not in the sudo group"
  echo "Your SSH client must be OpenSSH 9.0 or newer: 'ssh -v deploy@<server-ip>' should show"
  echo "'kex: algorithm: mlkem768x25519-sha256' (or sntrup761x25519-sha512)."
  read -r -p "Logged in as '$DEPLOY_USER' with your key in another terminal, and sudo works? [y/N] " answer
  [[ "$answer" =~ ^[Yy]$ ]] || die "aborted; nothing changed"

  # Post-quantum hybrid key exchange only, under whichever names this sshd knows.
  local kex
  kex="$(ssh -Q kex | grep -xE "$PQ_KEX_RE" | paste -sd, - || true)"
  [[ -n "$kex" ]] || die "this OpenSSH offers no post-quantum key exchange"

  log "SSH: keys only, no root login, post-quantum key exchange only ($kex)"
  # 00- sorts first, and for sshd the first value of a setting wins, so this
  # overrides e.g. a cloud-init PasswordAuthentication=yes drop-in.
  cat >"$SSH_HARDENING" <<CONF
KexAlgorithms $kex
PermitRootLogin no
PasswordAuthentication no
KbdInteractiveAuthentication no
PubkeyAuthentication yes
AuthenticationMethods publickey
MaxAuthTries 3
X11Forwarding no
CONF
  if ! sshd -t; then
    rm -f "$SSH_HARDENING"
    die "sshd rejected the configuration; nothing changed"
  fi
  systemctl try-reload-or-restart ssh.service
  echo "Done. Keep this session open and check 'ssh $DEPLOY_USER@<server-ip>' once more in a new terminal."
}

case "${1:-}" in
  setup) shift; cmd_setup "$@" ;;
  add-ci-key) shift; cmd_add_ci_key "$@" ;;
  harden-ssh) shift; cmd_harden_ssh "$@" ;;
  *)
    sed -n '2,9p' "$0" | sed 's/^# \{0,1\}//'
    exit 1
    ;;
esac
