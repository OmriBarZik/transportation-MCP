#!/usr/bin/env bash
# Deploy the commit checked out in /opt/transit/repo. Run by transit-deploy
# (deploy/transit-deploy) after it has validated and checked out the commit;
# runs as the deploy user, never as root.
#
# 1. Syncs the transit.service user unit from this commit.
# 2. Pulls this commit's images (sha-<commit>) and updates the stack through
#    stack.sh (variables from Bitwarden) without downtime: each service gets a new
#    container next to the old one, and the old one is stopped only once the new
#    one is healthy (rollout.sh). If a new container is not healthy, the old one
#    keeps serving and the deploy fails.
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

image_tag="sha-${commit:0:7}"
echo "deploying ${commit} (${image_tag})"

# stack.sh runs compose with every variable from Bitwarden Secrets Manager. It
# also starts the Cloudflare Tunnel only when its token is set.
stack=(bash "$REPO_DIR/deploy/stack.sh")
export IMAGE_TAG="$image_tag"
"${stack[@]}" pull --quiet
# One service at a time, in dependency order; at most one extra container runs
# at once (the server has 1 CPU and 1 GB). A plain `up` would stop each old
# container before starting its successor: the MCP server was unreachable until
# the new one was healthy.
"${stack[@]}" rollout curlbus-relay mcp-server website cloudflared
# Then the rest: services that aren't running yet (first deploy), loopback, and
# removed services. The containers rolled above are current, so `up` keeps them.
"${stack[@]}" up --detach --remove-orphans --wait --wait-timeout 180

# Remember what runs, so a reboot (transit.service) starts the same thing.
printf 'IMAGE_TAG=%s\n' "$image_tag" >"$APP_DIR/.env"
docker image prune --force >/dev/null
docker compose --project-name transit ps --format 'table {{.Service}}\t{{.Image}}\t{{.Status}}'
