#!/usr/bin/env bash
# Setup of a fresh Ubuntu 26.04 server for the transit stack, and its automatic
# updates. Run as root. By hand, once, in order (see DEPLOY.md):
#
#   bootstrap.sh setup "<your SSH public key>"   install everything, first deploy
#   bootstrap.sh harden-ssh                       keys only, no root login (after you
#                                                 have logged in as deploy with your key)
#   bootstrap.sh add-ci-key "<CI public key>"     let GitHub Actions deploy (forced command)
#
# Automatically, as root (transit-update.timer daily, transit-update.path after
# every deploy), from a root-owned clone at the tip of origin/main:
#
#   bootstrap.sh update                           re-apply the root-level setup:
#                                                 packages, Docker, AppArmor, bws,
#                                                 ufw, the deploy launcher, the
#                                                 host status report, SSH
#                                                 hardening (only if harden-ssh was run)
set -euo pipefail

readonly DEPLOY_USER=deploy
readonly APP_DIR=/opt/transit
readonly REPO_URL=https://github.com/OmriBarZik/transportation-MCP.git
readonly DEPLOY_BIN=/usr/local/bin/transit-deploy
# Root's own clone: root never runs code from the deploy-writable $APP_DIR/repo.
readonly ROOT_REPO=/usr/local/lib/transit/repo
readonly UPDATE_BIN=/usr/local/sbin/transit-update
readonly SSH_HARDENING=/etc/ssh/sshd_config.d/00-transit-hardening.conf
# Hybrid post-quantum key exchanges: ML-KEM (OpenSSH 9.9+) and sntrup761 (8.5+).
readonly PQ_KEX_RE='mlkem768x25519-sha256|sntrup761x25519-sha512(@openssh\.com)?'
# Bitwarden Secrets Manager CLI (github.com/bitwarden/sdk-sm releases). To update:
# new version, and the sha256 of both linux-gnu zips from bws-sha256-checksums-<version>.txt.
readonly BWS_VERSION=2.1.0
readonly BWS_SHA256_X86_64=ba8233c3a4aee5d43e3c73bbd04d99e9bc5aba13bbbfd06d89b073abe732b860
readonly BWS_SHA256_AARCH64=18253757286e119d450133a87eb463bf8c1ce418ce24c834f4f250d60cba6f9e
readonly BWS_BIN=/usr/local/bin/bws
readonly BWS_STAMP=/usr/local/lib/transit/bws.installed

log() { printf '\n==> %s\n' "$*"; }
die() {
  printf 'error: %s\n' "$*" >&2
  exit 1
}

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
  apt-get install -yq ca-certificates curl git ufw unattended-upgrades unzip
}

readonly DOCKER_PACKAGES=(docker-ce docker-ce-cli containerd.io docker-compose-plugin
  docker-ce-rootless-extras uidmap dbus-user-session slirp4netns)

# Install the packages that are missing (upgrades are unattended-upgrades' job).
ensure_packages() {
  local missing=()
  for package in "$@"; do
    [[ "$(dpkg-query -W -f='${Status}' "$package" 2>/dev/null || true)" == "install ok installed" ]] \
      || missing+=("$package")
  done
  if ((${#missing[@]})); then
    log "Installing ${missing[*]}"
    export DEBIAN_FRONTEND=noninteractive
    apt-get -o DPkg::Lock::Timeout=600 update -q
    apt-get -o DPkg::Lock::Timeout=600 install -yq "${missing[@]}"
  fi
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
  log "Docker Engine, the compose plugin and rootless extras (download.docker.com)"
  local codename arch
  # DOCKER_CODENAME overrides, e.g. if Docker has not published a new release yet.
  # The server's own file, not one of the repository's, so there is nothing for ShellCheck to follow.
  # shellcheck source=/dev/null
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
  ensure_packages "${DOCKER_PACKAGES[@]}"
  # Rootless only: the root daemon never runs (masked, so package upgrades
  # cannot start it again) and nobody is in the docker group.
  if [[ "$(systemctl is-enabled docker.service 2>/dev/null)" != masked ]]; then
    log "Disabling the root Docker daemon"
    systemctl disable --now docker.service docker.socket containerd.service 2>/dev/null || true
    systemctl mask docker.service docker.socket containerd.service
  fi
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

# bws, pinned: the zip must match the sha256 above, or nothing is installed. The
# stamp records what was installed (version, target, sha256 of the binary), so
# a matching binary is left alone and a changed one is replaced.
install_bws() {
  local target sha256 dir
  case "$(dpkg --print-architecture)" in
    amd64) target=x86_64-unknown-linux-gnu sha256="$BWS_SHA256_X86_64" ;;
    arm64) target=aarch64-unknown-linux-gnu sha256="$BWS_SHA256_AARCH64" ;;
    *) die "no bws build for $(dpkg --print-architecture)" ;;
  esac
  if [[ -x "$BWS_BIN" && -f "$BWS_STAMP" ]] \
    && [[ "$(cat "$BWS_STAMP")" == "$BWS_VERSION $target $(sha256sum "$BWS_BIN" | cut -d' ' -f1)" ]]; then
    return
  fi
  log "Bitwarden Secrets Manager CLI (bws $BWS_VERSION)"
  dir="$(mktemp -d)"
  curl -fsSL -o "$dir/bws.zip" \
    "https://github.com/bitwarden/sdk-sm/releases/download/bws-v$BWS_VERSION/bws-$target-$BWS_VERSION.zip"
  if ! sha256sum --quiet --check - <<<"$sha256  $dir/bws.zip"; then
    rm -rf "$dir"
    die "bws-$target-$BWS_VERSION.zip does not match its pinned sha256; nothing installed"
  fi
  unzip -q -o "$dir/bws.zip" bws -d "$dir"
  install -m 755 -o root -g root "$dir/bws" "$BWS_BIN"
  rm -rf "$dir"
  install -d -m 755 "$(dirname "$BWS_STAMP")"
  echo "$BWS_VERSION $target $(sha256sum "$BWS_BIN" | cut -d' ' -f1)" >"$BWS_STAMP"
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
}

# Root-owned clone of main, the only code root runs (setup excepted).
sync_root_repo() {
  if [[ -d "$ROOT_REPO/.git" ]]; then
    git -C "$ROOT_REPO" fetch --quiet origin main
  else
    install -d -m 755 "$(dirname "$ROOT_REPO")"
    git clone --quiet "$REPO_URL" "$ROOT_REPO"
  fi
  git -C "$ROOT_REPO" checkout --quiet --force --detach origin/main
}

# The CI key's forced command. A small, stable launcher: it checks out the
# commit and runs that commit's deploy/deploy.sh as deploy (never as root).
install_launcher() {
  if ! cmp -s "$ROOT_REPO/deploy/transit-deploy" "$DEPLOY_BIN"; then
    log "Installing $DEPLOY_BIN"
    install -m 755 -o root -g root "$ROOT_REPO/deploy/transit-deploy" "$DEPLOY_BIN"
  fi
}

# transit-update: `bootstrap.sh update` from the tip of origin/main, as root.
# Runs daily, and after every deploy (deploy.sh rewrites /opt/transit/.env). CI
# can trigger it but not change what it runs: it always fetches main itself.
install_auto_update() {
  log "Automatic updates (transit-update.timer, transit-update.path)"
  cat >"$UPDATE_BIN" <<SCRIPT
#!/usr/bin/env bash
# Installed by deploy/bootstrap.sh: re-apply the root-level setup from main.
set -euo pipefail
git -C "$ROOT_REPO" fetch --quiet origin main
git -C "$ROOT_REPO" checkout --quiet --force --detach origin/main
echo "transit-update: applying \$(git -C "$ROOT_REPO" log -1 --format='%h %s')"
exec bash "$ROOT_REPO/deploy/bootstrap.sh" update
SCRIPT
  chmod 755 "$UPDATE_BIN"
  cat >/etc/systemd/system/transit-update.service <<UNIT
[Unit]
Description=Re-apply the transit server setup from main (deploy/bootstrap.sh update)
Wants=network-online.target
After=network-online.target
# A burst of deploys runs it at most a few times.
StartLimitIntervalSec=10min
StartLimitBurst=3

[Service]
Type=oneshot
ExecStart=$UPDATE_BIN
TimeoutStartSec=30min
UNIT
  cat >/etc/systemd/system/transit-update.timer <<'UNIT'
[Unit]
Description=Daily transit server setup update

[Timer]
OnCalendar=daily
RandomizedDelaySec=1h
Persistent=true

[Install]
WantedBy=timers.target
UNIT
  cat >/etc/systemd/system/transit-update.path <<UNIT
[Unit]
Description=Run transit-update after each deploy

[Path]
PathChanged=$APP_DIR/.env
Unit=transit-update.service

[Install]
WantedBy=paths.target
UNIT
  systemctl daemon-reload
  systemctl enable --quiet --now transit-update.timer transit-update.path
}

# transit-host-status: every 15 minutes, and a few minutes after boot, report
# pending updates, whether a reboot is needed, the kernel's state, when the
# server booted and the containers' crash restarts to Grafana
# (deploy/host-status.sh). It only reports: rebooting stays a person's decision.
# It runs root's clone as deploy, the owner of bws.token and of the rootless
# Docker daemon: nothing it reads needs root, and deploy can't change the code
# it runs.
install_host_status() {
  log "Host status report (transit-host-status.timer)"
  cat >/etc/systemd/system/transit-host-status.service <<UNIT
[Unit]
Description=Report updates, reboots and container restarts to Grafana (deploy/host-status.sh)
Wants=network-online.target
After=network-online.target
# Nothing to report with until the first deploy has the Bitwarden token.
ConditionPathExists=$APP_DIR/bws.token

[Service]
Type=oneshot
User=$DEPLOY_USER
ExecStart=/usr/bin/bash $ROOT_REPO/deploy/host-status.sh
TimeoutStartSec=5min
# /var/lib/transit-host-status: the crash restart totals between runs.
StateDirectory=transit-host-status
NoNewPrivileges=yes
PrivateTmp=yes
ProtectSystem=full
UNIT
  cat >/etc/systemd/system/transit-host-status.timer <<'UNIT'
[Unit]
Description=Report pending updates, reboots and container restarts every 15 minutes

[Timer]
OnBootSec=3min
OnUnitActiveSec=15min
RandomizedDelaySec=2min
Persistent=true

[Install]
WantedBy=timers.target
UNIT
  systemctl daemon-reload
  systemctl enable --quiet --now transit-host-status.timer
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
  log "Rootless Docker for '$DEPLOY_USER'"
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
  local daemon_json
  daemon_json="$(mktemp)"
  cat >"$daemon_json" <<'JSON'
{
  "log-driver": "json-file",
  "log-opts": { "max-size": "10m", "max-file": "3" },
  "no-new-privileges": true
}
JSON
  local restart_docker=false
  if ! cmp -s "$daemon_json" "$home/.config/docker/daemon.json"; then
    install -m 644 -o "$DEPLOY_USER" -g "$DEPLOY_USER" "$daemon_json" "$home/.config/docker/daemon.json"
    restart_docker=true
  fi
  rm -f "$daemon_json"
  if [[ -f "$home/.config/systemd/user/docker.service" ]]; then
    as_deploy systemctl --user enable --quiet --now docker.service
    if $restart_docker; then
      as_deploy systemctl --user restart docker.service
    fi
    return
  fi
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

configure_firewall() {
  log "Firewall: deny incoming except SSH (rate-limited)"
  ufw default deny incoming >/dev/null
  ufw default allow outgoing >/dev/null
  # limit: an address that opens 6+ connections in 30s is dropped for a while
  # (brute force, scanners); a deploy or an admin session opens one. ufw
  # updates the earlier `allow OpenSSH` rule in place.
  ufw limit OpenSSH >/dev/null
  ufw --force enable
  ufw status verbose
}

# Kernel settings that narrow what a local foothold (e.g. a container escape
# as an unprivileged user) can learn or exploit. Nothing here touches user
# namespaces, which rootless Docker needs. Keys this kernel lacks (no IPv6)
# are skipped.
readonly SYSCTL_HARDENING=/etc/sysctl.d/90-transit-hardening.conf
harden_kernel() {
  local new
  new="$(mktemp)"
  cat >"$new" <<'CONF'
# Installed by deploy/bootstrap.sh.
# Hide kernel pointers and the kernel log from unprivileged users.
kernel.kptr_restrict = 2
kernel.dmesg_restrict = 1
# No unprivileged eBPF; harden the BPF JIT.
kernel.unprivileged_bpf_disabled = 1
net.core.bpf_jit_harden = 2
# Processes may only ptrace their own descendants.
kernel.yama.ptrace_scope = 1
# No core dumps of setuid programs; safer links, FIFOs and files in sticky dirs.
fs.suid_dumpable = 0
fs.protected_symlinks = 1
fs.protected_hardlinks = 1
fs.protected_fifos = 2
fs.protected_regular = 2
# Ignore ICMP redirects and source-routed packets; this host routes nothing.
net.ipv4.conf.all.accept_redirects = 0
net.ipv4.conf.default.accept_redirects = 0
net.ipv4.conf.all.secure_redirects = 0
net.ipv4.conf.default.secure_redirects = 0
net.ipv4.conf.all.send_redirects = 0
net.ipv4.conf.default.send_redirects = 0
net.ipv4.conf.all.accept_source_route = 0
net.ipv4.conf.default.accept_source_route = 0
net.ipv6.conf.all.accept_redirects = 0
net.ipv6.conf.default.accept_redirects = 0
net.ipv6.conf.all.accept_source_route = 0
net.ipv6.conf.default.accept_source_route = 0
net.ipv4.tcp_syncookies = 1
CONF
  if cmp -s "$new" "$SYSCTL_HARDENING"; then
    rm -f "$new"
    return
  fi
  log "Kernel hardening ($SYSCTL_HARDENING)"
  install -m 644 "$new" "$SYSCTL_HARDENING"
  rm -f "$new"
  sysctl -q -e -p "$SYSCTL_HARDENING" >/dev/null || echo "warning: some kernel settings were not applied" >&2
}

cmd_setup() {
  local admin_key="${1:-}"
  require_root setup
  cd / # so `sudo -u deploy` commands do not start in root's home
  grep -q '^ID=ubuntu' /etc/os-release || die "this script is for Ubuntu"
  if [[ -n "$admin_key" ]]; then
    valid_public_key "$admin_key" || die "not an SSH public key: $admin_key"
  elif [[ ! -s "$(authorized_keys_file)" ]]; then
    die "pass your SSH public key: $0 setup \"\$(cat ~/.ssh/id_ed25519.pub)\" (from your computer)"
  fi
  install_base_packages
  enable_security_upgrades
  add_swap
  harden_kernel
  install_docker
  install_bws
  create_deploy_user
  if [[ -n "$admin_key" ]]; then
    log "Authorizing your key for '$DEPLOY_USER'"
    add_authorized_key "$admin_key" "$admin_key"
  fi
  install_app
  sync_root_repo
  install_launcher
  setup_rootless_docker
  configure_firewall
  # Keep the SSH hardening current if harden-ssh was already run.
  if [[ -f "$SSH_HARDENING" ]]; then
    apply_ssh_hardening
  fi
  # The secrets come only from Bitwarden: the first deploy needs its access token.
  local deployed=false
  if [[ -f "$APP_DIR/bws.token" ]]; then
    log "First deploy"
    as_deploy "$DEPLOY_BIN"
    deployed=true
  fi
  # After the deploy, so its .env write doesn't start an update mid-setup.
  install_auto_update
  install_host_status
  cat <<NEXT

Setup done. Next (DEPLOY.md):
  1. From your computer, in a NEW terminal:  ssh $DEPLOY_USER@<server-ip>
     and check that 'sudo -v' accepts the password you chose.
  2. Only then, here as root:               $0 harden-ssh
  3. Add the CI key:                         $0 add-ci-key "<contents of the .pub file>"
NEXT
  if ! $deployed; then
    cat <<NEXT
  Not deployed yet: every variable comes from Bitwarden. Put the access token
  in $APP_DIR/bws.token, then run transit-deploy as $DEPLOY_USER (DEPLOY.md, step 4).
NEXT
  fi
}

# Non-interactive and idempotent: everything root owns, as setup left it, from
# the commit this script came from (transit-update runs it from main). Never
# touches authorized_keys, passwords or bws.token, never deploys, and only
# re-applies the SSH hardening if harden-ssh was run.
cmd_update() {
  require_root update
  cd /
  if [[ ! -d "$APP_DIR/repo/.git" ]] || ! id "$DEPLOY_USER" >/dev/null 2>&1; then
    die "run '$0 setup' first"
  fi
  ensure_packages ca-certificates curl git ufw unattended-upgrades unzip
  enable_security_upgrades
  add_swap
  harden_kernel
  install_docker
  install_bws
  sync_root_repo
  install_launcher
  setup_rootless_docker
  configure_firewall
  install_auto_update
  install_host_status
  if [[ -f "$SSH_HARDENING" ]]; then
    apply_ssh_hardening
  fi
  log "Server setup is up to date ($(git -C "$ROOT_REPO" log -1 --format='%h'))"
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
  secret   DEPLOY_HOST          <server-ip>
(<server-ip> is the address you SSH to; this server's addresses: $(hostname -I))
SECRETS
}

# Keys only, no root login, post-quantum key exchange only. Never leaves sshd
# with a configuration `sshd -t` rejects: the previous file is restored, and
# sshd is only reloaded when the file changed and validated.
apply_ssh_hardening() {
  # Post-quantum hybrid key exchange only, under whichever names this sshd knows.
  local kex new
  # ML-KEM (the NIST standard) first, then sntrup761 for older clients.
  kex="$(ssh -Q kex | grep -xE "$PQ_KEX_RE" | sort -k1,1 -t- | awk '/^mlkem/ { print; next } { rest = rest $0 "\n" } END { printf "%s", rest }' | paste -sd, - || true)"
  [[ -n "$kex" ]] || die "this OpenSSH offers no post-quantum key exchange"
  # 00- sorts first, and for sshd the first value of a setting wins, so this
  # overrides e.g. a cloud-init PasswordAuthentication=yes drop-in.
  new="$(mktemp)"
  cat >"$new" <<CONF
KexAlgorithms $kex
PermitRootLogin no
PasswordAuthentication no
KbdInteractiveAuthentication no
PubkeyAuthentication yes
AuthenticationMethods publickey
MaxAuthTries 3
LoginGraceTime 30
# Only the deploy user may log in (your key, and the CI key's forced command).
AllowUsers $DEPLOY_USER
# The SSH tunnel to 127.0.0.1:3000 (DEPLOY.md) needs local forwarding; nothing
# else is forwarded: no remote ports, agent, X11, Unix sockets or tun devices.
AllowTcpForwarding local
GatewayPorts no
AllowAgentForwarding no
AllowStreamLocalForwarding no
PermitTunnel no
X11Forwarding no
PermitUserEnvironment no
# Drop dead sessions after ~10 minutes.
ClientAliveInterval 300
ClientAliveCountMax 2
CONF
  if cmp -s "$new" "$SSH_HARDENING"; then
    rm -f "$new"
    return
  fi
  log "SSH: keys only, no root login, post-quantum key exchange only ($kex)"
  local backup=""
  if [[ -f "$SSH_HARDENING" ]]; then
    backup="$(mktemp)"
    cp -p "$SSH_HARDENING" "$backup"
  fi
  install -m 644 "$new" "$SSH_HARDENING"
  rm -f "$new"
  if ! sshd -t; then
    if [[ -n "$backup" ]]; then
      install -m 644 "$backup" "$SSH_HARDENING"
    else
      rm -f "$SSH_HARDENING"
    fi
    rm -f "$backup"
    die "sshd rejected the new configuration; the previous one is kept"
  fi
  rm -f "$backup"
  systemctl try-reload-or-restart ssh.service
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

  apply_ssh_hardening
  echo "Done. Keep this session open and check 'ssh $DEPLOY_USER@<server-ip>' once more in a new terminal."
}

case "${1:-}" in
  setup)
    shift
    cmd_setup "$@"
    ;;
  add-ci-key)
    shift
    cmd_add_ci_key "$@"
    ;;
  harden-ssh)
    shift
    cmd_harden_ssh "$@"
    ;;
  update)
    shift
    cmd_update "$@"
    ;;
  *)
    sed -n '2,16p' "$0" | sed 's/^# \{0,1\}//'
    exit 1
    ;;
esac
