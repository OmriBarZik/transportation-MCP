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

# Docker Engine + compose plugin from Docker's official apt repository.
install_docker() {
  log "Installing Docker Engine and the compose plugin (download.docker.com)"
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
  apt-get install -yq docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
  # Log rotation for every container, containers keep running while dockerd
  # restarts (e.g. an unattended upgrade), and no privilege escalation by default.
  cat >/etc/docker/daemon.json <<'JSON'
{
  "log-driver": "json-file",
  "log-opts": { "max-size": "10m", "max-file": "3" },
  "live-restore": true,
  "no-new-privileges": true
}
JSON
  systemctl enable docker.service containerd.service
  systemctl restart docker.service
}

create_deploy_user() {
  log "Creating the '$DEPLOY_USER' user (docker + sudo)"
  if ! id "$DEPLOY_USER" >/dev/null 2>&1; then
    adduser --disabled-password --gecos "" "$DEPLOY_USER"
  fi
  usermod -aG docker,sudo "$DEPLOY_USER"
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

# Docker restarts the containers on boot (restart: unless-stopped); this unit
# also brings the stack up after a reboot if it had been stopped with `down`.
install_boot_unit() {
  log "Installing transit.service (start the stack on boot)"
  cat >/etc/systemd/system/transit.service <<UNIT
[Unit]
Description=Israel transit MCP stack (docker compose)
Requires=docker.service
After=docker.service network-online.target
Wants=network-online.target

[Service]
Type=oneshot
RemainAfterExit=yes
User=$DEPLOY_USER
WorkingDirectory=$APP_DIR
ExecStart=/usr/bin/docker compose --project-directory $APP_DIR --file $APP_DIR/repo/deploy/compose.yaml up --detach --remove-orphans
ExecStop=/usr/bin/docker compose --project-directory $APP_DIR --file $APP_DIR/repo/deploy/compose.yaml stop
TimeoutStartSec=300

[Install]
WantedBy=multi-user.target
UNIT
  systemctl daemon-reload
  systemctl enable transit.service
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
  install_boot_unit
  configure_firewall
  log "First deploy"
  sudo -u "$DEPLOY_USER" -H "$DEPLOY_BIN"
  systemctl start transit.service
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
  read -r -p "Logged in as '$DEPLOY_USER' with your key in another terminal, and sudo works? [y/N] " answer
  [[ "$answer" =~ ^[Yy]$ ]] || die "aborted; nothing changed"

  log "SSH: keys only, no root login"
  # 00- sorts first, and for sshd the first value of a setting wins, so this
  # overrides e.g. a cloud-init PasswordAuthentication=yes drop-in.
  cat >"$SSH_HARDENING" <<'CONF'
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
