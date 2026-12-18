#!/usr/bin/env bash
# Deploy the commit checked out in /opt/transit/repo. Run by transit-deploy
# (deploy/transit-deploy) after it has validated and checked out the commit;
# runs as the deploy user, never as root.
#
# 1. Syncs what the deploy user owns from this commit: the transit.service user
#    unit, and new settings from transit.env.example (added commented out; the
#    real transit.env is never changed otherwise).
# 2. Pulls this commit's images (sha-<commit>) and restarts the stack, waiting
#    until every container is healthy.
set -euo pipefail

readonly APP_DIR=/opt/transit
readonly REPO_DIR="$APP_DIR/repo"
commit="${1:?usage: deploy.sh <commit> (run transit-deploy instead)}"
[[ "$(git -C "$REPO_DIR" rev-parse HEAD)" == "$commit" ]] \
  || { echo "deploy.sh: $commit is not checked out; run transit-deploy" >&2; exit 2; }

# Docker runs rootless as this user; its socket is in the user's runtime dir.
uid="$(id -u)"
export XDG_RUNTIME_DIR="${XDG_RUNTIME_DIR:-/run/user/$uid}"
export DBUS_SESSION_BUS_ADDRESS="${DBUS_SESSION_BUS_ADDRESS:-unix:path=$XDG_RUNTIME_DIR/bus}"
export DOCKER_HOST="${DOCKER_HOST:-unix://$XDG_RUNTIME_DIR/docker.sock}"

# Boot unit: starts the stack at boot (lingering user session).
unit_dir="$HOME/.config/systemd/user"
if ! cmp -s "$REPO_DIR/deploy/transit.service" "$unit_dir/transit.service"; then
  echo "updating transit.service"
  install -d -m 755 "$unit_dir"
  install -m 644 "$REPO_DIR/deploy/transit.service" "$unit_dir/transit.service"
  systemctl --user daemon-reload
fi
systemctl --user enable --quiet transit.service

# Settings added to transit.env.example since transit.env was created: append
# them commented out, so nothing changes until you set them.
while IFS= read -r line; do
  name="${line%%=*}"
  if ! grep -Eq "^#? ?${name}=" "$APP_DIR/transit.env"; then
    echo "transit.env: adding new setting ${name} (commented out, see transit.env.example)"
    printf '\n# Added by deploy %s, see deploy/transit.env.example:\n# %s\n' "${commit:0:7}" "$line" \
      >>"$APP_DIR/transit.env"
  fi
done < <(grep -E '^[A-Z][A-Z0-9_]*=' "$REPO_DIR/deploy/transit.env.example")

image_tag="sha-${commit:0:7}"
echo "deploying ${commit} (${image_tag})"

# transit.env is also an --env-file so compose can read PUBLIC_HOSTNAME;
# IMAGE_TAG and COMPOSE_PROFILES come from this script's environment.
compose=(docker compose --project-directory "$APP_DIR" --env-file "$APP_DIR/transit.env"
  --file "$REPO_DIR/deploy/compose.yaml")
export IMAGE_TAG="$image_tag"

# The public HTTPS proxy (caddy) runs only when everything it needs is there.
tls_dir="$APP_DIR/tls"
proxy_missing=""
if ! grep -Eq '^PUBLIC_HOSTNAME=.+' "$APP_DIR/transit.env"; then
  proxy_missing="PUBLIC_HOSTNAME in transit.env"
elif [[ ! -s "$tls_dir/origin.pem" || ! -s "$tls_dir/origin.key" ]]; then
  proxy_missing="the origin certificate ($tls_dir/origin.pem and origin.key)"
elif (($(sysctl -n net.ipv4.ip_unprivileged_port_start) > 443)); then
  proxy_missing="port 443 for rootless Docker (transit-update sets it; run: sudo systemctl start transit-update)"
fi
if [[ -z "$proxy_missing" ]]; then
  export COMPOSE_PROFILES=proxy
  # Caddy runs as uid 65532, which is "other" on these files: the directory and
  # files must be world-readable inside $APP_DIR, which only deploy can enter.
  chmod 750 "$APP_DIR"
  chmod 755 "$tls_dir"
  chmod 644 "$tls_dir/origin.pem" "$tls_dir/origin.key"
else
  export COMPOSE_PROFILES=""
  if grep -Eq '^PUBLIC_HOSTNAME=.+' "$APP_DIR/transit.env" || [[ -d "$tls_dir" ]]; then
    echo "public URL not started: missing $proxy_missing" >&2
  fi
  "${compose[@]}" --profile proxy rm --stop --force caddy >/dev/null 2>&1 || true
fi
"${compose[@]}" pull --quiet
"${compose[@]}" up --detach --remove-orphans --wait --wait-timeout 180

# Remember what runs, so a reboot (transit.service) starts the same thing.
printf 'IMAGE_TAG=%s\nCOMPOSE_PROFILES=%s\n' "$image_tag" "$COMPOSE_PROFILES" >"$APP_DIR/.env"
docker image prune --force >/dev/null
"${compose[@]}" ps --format 'table {{.Service}}\t{{.Image}}\t{{.Status}}'
