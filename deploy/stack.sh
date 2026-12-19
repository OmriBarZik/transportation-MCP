#!/usr/bin/env bash
# Run `docker compose <args>` on the production stack, with its secrets. Used by
# deploy.sh and by the transit.service boot unit; runs as the deploy user.
#
#   stack.sh pull --quiet
#   stack.sh up --detach --remove-orphans --wait
#   stack.sh ps
#
# Secrets (MOT_SIRI_API_KEY, CLOUDFLARE_TUNNEL_TOKEN):
#   /opt/transit/bws.token exists  from Bitwarden Secrets Manager: `bws run` puts
#                                  the project's secrets (BWS_PROJECT_ID in
#                                  transit.env) in compose's environment. If
#                                  that fails, nothing is started.
#   no token file                  from /opt/transit/transit.env, as before.
# Settings that are not secret always come from transit.env. A value from
# Bitwarden overrides the same name in transit.env.
set -euo pipefail

readonly APP_DIR=/opt/transit
readonly REPO_DIR="$APP_DIR/repo"
readonly ENV_FILE="$APP_DIR/transit.env"
readonly TOKEN_FILE="$APP_DIR/bws.token"
readonly UUID_RE='^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'

die() { printf 'stack.sh: %s\n' "$*" >&2; exit 1; }

# A NAME=value setting from transit.env, read as text (the file is never sourced).
setting() {
  sed -n "s/^$1=//p" "$ENV_FILE" | tail -n 1
}

# Docker runs rootless as this user; its socket is in the user's runtime dir.
uid="$(id -u)"
export XDG_RUNTIME_DIR="${XDG_RUNTIME_DIR:-/run/user/$uid}"
export DBUS_SESSION_BUS_ADDRESS="${DBUS_SESSION_BUS_ADDRESS:-unix:path=$XDG_RUNTIME_DIR/bus}"
export DOCKER_HOST="${DOCKER_HOST:-unix://$XDG_RUNTIME_DIR/docker.sock}"

[[ -f "$ENV_FILE" ]] || die "$ENV_FILE is missing"

if [[ "${1:-}" != --with-secrets && -e "$TOKEN_FILE" ]]; then
  # The token unlocks the secrets: only deploy may read it, and nobody may write it.
  read -r owner mode < <(stat -L -c '%u %a' "$TOKEN_FILE")
  [[ "$owner" == "$uid" && "$mode" =~ ^[46]00$ ]] \
    || die "$TOKEN_FILE must be owned by $(id -un) with mode 600 (fix: chmod 600 $TOKEN_FILE)"
  command -v bws >/dev/null || die "bws is not installed (bootstrap.sh installs it; run: sudo systemctl start transit-update)"
  project_id="$(setting BWS_PROJECT_ID)"
  [[ "$project_id" =~ $UUID_RE ]] \
    || die "set BWS_PROJECT_ID in $ENV_FILE to the Bitwarden project's id (see DEPLOY.md), or remove $TOKEN_FILE"
  server_url="$(setting BWS_SERVER_URL)"
  if [[ -n "$server_url" ]]; then
    [[ "$server_url" =~ ^https://[A-Za-z0-9.-]+(:[0-9]+)?/?$ ]] || die "BWS_SERVER_URL must be https://<host>"
    export BWS_SERVER_URL="$server_url"
  fi
  token="$(<"$TOKEN_FILE")"
  [[ -n "$token" ]] || die "$TOKEN_FILE is empty"
  # bws runs its command with `sh -c "<words joined by spaces>"`, so the compose
  # arguments travel in the environment, not on that command line.
  TRANSIT_STACK_ARGS="$(printf '%q ' "$@")"
  export TRANSIT_STACK_ARGS
  # bws removes BWS_ACCESS_TOKEN from the environment of the command it runs.
  BWS_ACCESS_TOKEN="$token" exec bws run --project-id "$project_id" -- \
    exec bash "$(printf '%q' "$REPO_DIR/deploy/stack.sh")" --with-secrets
fi

if [[ "${1:-}" == --with-secrets ]]; then
  # Our own printf %q output, from above.
  eval "set -- ${TRANSIT_STACK_ARGS:-}"
  unset TRANSIT_STACK_ARGS
fi

# transit.env is an --env-file so compose can read ${CLOUDFLARE_TUNNEL_TOKEN} and
# ${MOT_SIRI_API_KEY}; values in the environment (from Bitwarden) take precedence.
# .env holds IMAGE_TAG of the running deploy (deploy.sh exports a newer one).
compose=(docker compose --project-directory "$APP_DIR")
[[ -f "$APP_DIR/.env" ]] && compose+=(--env-file "$APP_DIR/.env")
compose+=(--env-file "$ENV_FILE" --file "$REPO_DIR/deploy/compose.yaml")

# The Cloudflare Tunnel runs only when its token is set, wherever it comes from.
if [[ -n "${CLOUDFLARE_TUNNEL_TOKEN:-}" || -n "$(setting CLOUDFLARE_TUNNEL_TOKEN)" ]]; then
  export COMPOSE_PROFILES=tunnel
else
  export COMPOSE_PROFILES=""
  if [[ "${1:-}" == up ]]; then
    "${compose[@]}" --profile tunnel rm --stop --force cloudflared >/dev/null 2>&1 || true
  fi
fi

exec "${compose[@]}" "$@"
