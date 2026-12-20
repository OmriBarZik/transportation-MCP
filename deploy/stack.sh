#!/usr/bin/env bash
# Run `docker compose <args>` on the production stack, with its secrets. Used by
# deploy.sh and by the transit.service boot unit; runs as the deploy user.
#
#   stack.sh pull --quiet
#   stack.sh rollout mcp-server ...   rolling update, no downtime (rollout.sh)
#   stack.sh up --detach --remove-orphans --wait
#   stack.sh ps
#
# The secrets (MOT_SIRI_API_KEY, MOT_ALERTS_API_KEY, CLOUDFLARE_TUNNEL_TOKEN, BACKUP_S3_*_KEY*) come only from
# Bitwarden Secrets Manager: `bws run`, with the access token in
# /opt/transit/bws.token, puts the project's secrets (BWS_PROJECT_ID in
# transit.env) in compose's environment. Without the token, or if bws fails,
# nothing is started. transit.env holds only settings that are not secret, and
# a secret found there is refused.
set -euo pipefail

readonly APP_DIR=/opt/transit
readonly REPO_DIR="$APP_DIR/repo"
readonly ENV_FILE="$APP_DIR/transit.env"
readonly TOKEN_FILE="$APP_DIR/bws.token"
readonly SECRETS=(MOT_SIRI_API_KEY MOT_ALERTS_API_KEY CLOUDFLARE_TUNNEL_TOKEN BACKUP_S3_ACCESS_KEY_ID BACKUP_S3_SECRET_ACCESS_KEY)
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

for name in "${SECRETS[@]}"; do
  [[ -z "$(setting "$name")" ]] \
    || die "$name is set in $ENV_FILE: secrets come only from Bitwarden. Add it to the Bitwarden project, then delete the line"
done

[[ -e "$TOKEN_FILE" ]] \
  || die "$TOKEN_FILE is missing: the secrets come from Bitwarden Secrets Manager (DEPLOY.md, step 4)"

if [[ "${1:-}" != --with-secrets ]]; then
  # The token unlocks the secrets: only deploy may read it, and nobody may write it.
  read -r owner mode < <(stat -L -c '%u %a' "$TOKEN_FILE")
  [[ "$owner" == "$uid" && "$mode" =~ ^[46]00$ ]] \
    || die "$TOKEN_FILE must be owned by $(id -un) with mode 600 (fix: chmod 600 $TOKEN_FILE)"
  command -v bws >/dev/null || die "bws is not installed (bootstrap.sh installs it; run: sudo systemctl start transit-update)"
  project_id="$(setting BWS_PROJECT_ID)"
  [[ "$project_id" =~ $UUID_RE ]] \
    || die "set BWS_PROJECT_ID in $ENV_FILE to the Bitwarden project's id (DEPLOY.md, step 4)"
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

# Only reached through `bws run` above, with the arguments it passed on.
[[ "${1:-}" == --with-secrets && -n "${TRANSIT_STACK_ARGS+set}" ]] || die "run without --with-secrets"
# Our own printf %q output, from above.
eval "set -- ${TRANSIT_STACK_ARGS:-}"
unset TRANSIT_STACK_ARGS

# ${MOT_SIRI_API_KEY}, ${MOT_ALERTS_API_KEY}, ${CLOUDFLARE_TUNNEL_TOKEN} and ${BACKUP_S3_*} in compose.yaml come from
# this environment (Bitwarden) only. .env holds IMAGE_TAG of the running deploy
# (deploy.sh exports a newer one).
compose=(docker compose --project-directory "$APP_DIR")
[[ -f "$APP_DIR/.env" ]] && compose+=(--env-file "$APP_DIR/.env")
compose+=(--file "$REPO_DIR/deploy/compose.yaml")

# The Cloudflare Tunnel runs only when its secret is in the Bitwarden project.
if [[ -n "${CLOUDFLARE_TUNNEL_TOKEN:-}" ]]; then
  export COMPOSE_PROFILES=tunnel
else
  export COMPOSE_PROFILES=""
  if [[ "${1:-}" == up ]]; then
    "${compose[@]}" --profile tunnel rm --stop --force cloudflared >/dev/null 2>&1 || true
  fi
fi

# `rollout <service>...`: replace those services' containers one by one, each
# only once its successor is healthy (rollout.sh).
if [[ "${1:-}" == rollout ]]; then
  shift
  exec bash "$REPO_DIR/deploy/rollout.sh" "$@" -- "${compose[@]}"
fi

exec "${compose[@]}" "$@"
