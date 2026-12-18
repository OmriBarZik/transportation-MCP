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

git -C "$REPO_DIR" fetch --quiet origin main
if [[ -z "$requested" ]]; then
  commit="$(git -C "$REPO_DIR" rev-parse origin/main)"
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

compose=(docker compose --project-directory "$APP_DIR" --file "$REPO_DIR/deploy/compose.yaml")
export IMAGE_TAG="$image_tag"
"${compose[@]}" pull --quiet
"${compose[@]}" up --detach --remove-orphans --wait --wait-timeout 180

# Remember the running tag so a reboot or a manual `docker compose` uses it too.
printf 'IMAGE_TAG=%s\n' "$image_tag" >"$APP_DIR/.env"
docker image prune --force >/dev/null
"${compose[@]}" ps --format 'table {{.Service}}\t{{.Image}}\t{{.Status}}'
