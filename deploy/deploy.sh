#!/usr/bin/env bash
# Deploy a commit of main: check it out, pull its images (sha-<commit>) and
# restart the stack, waiting until every container is healthy.
#
# Installed by bootstrap.sh as /usr/local/bin/transit-deploy (root-owned) and
# run as the deploy user, either by hand or by the CI key's forced command.
#
#   transit-deploy            deploy the tip of origin/main
#   transit-deploy <sha>      deploy that commit, if it is on main (CI sends the
#                             full sha it built; anything else is refused)
set -euo pipefail

readonly APP_DIR=/opt/transit
readonly REPO_DIR="$APP_DIR/repo"
# Docker runs rootless as this user; its socket is in the user's runtime dir.
export DOCKER_HOST="${DOCKER_HOST:-unix:///run/user/$(id -u)/docker.sock}"

# Over SSH the CI key's forced command passes what the client asked to run in
# SSH_ORIGINAL_COMMAND; on the command line it is the first argument.
requested="${SSH_ORIGINAL_COMMAND:-${1:-}}"

readonly IMAGES=(omribarzik/transportation-mcp/mcp-server omribarzik/transportation-mcp/curlbus-relay)

# True when CD has published both images for this commit (anonymous GHCR
# manifest check: the packages are public).
published() {
  local image token
  for image in "${IMAGES[@]}"; do
    token="$(curl -fsS "https://ghcr.io/token?scope=repository:$image:pull" | sed -n 's/.*"token":"\([^"]*\)".*/\1/p')" || return 1
    curl -fsI -o /dev/null \
      -H "Authorization: Bearer $token" \
      -H "Accept: application/vnd.oci.image.index.v1+json, application/vnd.docker.distribution.manifest.list.v2+json, application/vnd.oci.image.manifest.v1+json" \
      "https://ghcr.io/v2/$image/manifests/sha-${1:0:7}" || return 1
  done
}

git -C "$REPO_DIR" fetch --quiet origin main
if [[ -z "$requested" ]]; then
  # By hand: the newest commit on main whose images CD has already published
  # (right after a merge, the tip's images may still be building).
  commit=""
  for candidate in $(git -C "$REPO_DIR" rev-list --first-parent --max-count=10 origin/main); do
    if published "$candidate"; then
      commit="$candidate"
      break
    fi
    echo "images for ${candidate:0:7} are not published yet (CD still running?), trying the previous commit" >&2
  done
  if [[ -z "$commit" ]]; then
    echo "no published images for the last 10 commits on main; check the CD workflow" >&2
    exit 3
  fi
elif [[ "$requested" =~ ^[0-9a-f]{40}$ ]] \
  && git -C "$REPO_DIR" merge-base --is-ancestor "$requested" origin/main 2>/dev/null; then
  commit="$requested"
else
  echo "refusing to deploy '$requested': not a full commit sha on main" >&2
  exit 2
fi

git -C "$REPO_DIR" checkout --quiet --detach "$commit"
image_tag="sha-${commit:0:7}"
echo "deploying ${commit} (${image_tag})"

# transit.env is also an --env-file so compose can read CLOUDFLARE_TUNNEL_TOKEN;
# IMAGE_TAG and COMPOSE_PROFILES come from this script's environment.
compose=(docker compose --project-directory "$APP_DIR" --env-file "$APP_DIR/transit.env"
  --file "$REPO_DIR/deploy/compose.yaml")
export IMAGE_TAG="$image_tag"
# The Cloudflare Tunnel runs only when its token is set.
if grep -Eq '^CLOUDFLARE_TUNNEL_TOKEN=.+' "$APP_DIR/transit.env"; then
  export COMPOSE_PROFILES=tunnel
else
  export COMPOSE_PROFILES=""
  "${compose[@]}" --profile tunnel rm --stop --force cloudflared >/dev/null 2>&1 || true
fi
"${compose[@]}" pull --quiet
"${compose[@]}" up --detach --remove-orphans --wait --wait-timeout 180

# Remember what runs, so a reboot (transit.service) starts the same thing.
printf 'IMAGE_TAG=%s\nCOMPOSE_PROFILES=%s\n' "$image_tag" "$COMPOSE_PROFILES" >"$APP_DIR/.env"
docker image prune --force >/dev/null
"${compose[@]}" ps --format 'table {{.Service}}\t{{.Image}}\t{{.Status}}'
