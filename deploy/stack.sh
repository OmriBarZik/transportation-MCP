#!/usr/bin/env bash
# Run `docker compose <args>` on the production stack, with its variables. Used by
# deploy.sh and by the transit.service boot unit; runs as the deploy user.
#
#   stack.sh pull --quiet
#   stack.sh rollout mcp-server ...   rolling update, no downtime (rollout.sh)
#   stack.sh up --detach --remove-orphans --wait
#   stack.sh ps
#
# Every variable, secret or not, comes only from Bitwarden Secrets Manager:
# `bws run`, with the access token in /opt/transit/bws.token, puts everything
# that token can read (one project) in compose's environment. Without the token,
# or if bws fails, nothing is started.
#
# Settings used to live in /opt/transit/transit.env. If that file still exists,
# nothing is started until each setting in it is in Bitwarden with the same
# value; then it can be deleted.
set -euo pipefail

readonly APP_DIR="${TRANSIT_APP_DIR:-/opt/transit}" # overridden only by deploy/test/stack.test.ts
readonly REPO_DIR="$APP_DIR/repo"
readonly OLD_ENV_FILE="$APP_DIR/transit.env"
readonly TOKEN_FILE="$APP_DIR/bws.token"

die() {
  printf 'stack.sh: %s\n' "$*" >&2
  exit 1
}

# Fail, naming them, if the old transit.env has settings that Bitwarden (now in
# this environment) lacks or has with another value. The file is read as text,
# never sourced, and values are never printed.
check_old_env_file() {
  local line name value missing=()
  [[ -f "$OLD_ENV_FILE" ]] || return 0
  while IFS= read -r line || [[ -n "$line" ]]; do
    line="${line%$'\r'}"
    [[ "$line" =~ ^([A-Za-z_][A-Za-z0-9_]*)=(.+)$ ]] || continue
    name="${BASH_REMATCH[1]}" value="${BASH_REMATCH[2]}"
    # Compose read quoted values without their quotes.
    if [[ "$value" =~ ^\"(.*)\"$ || "$value" =~ ^\'(.*)\'$ ]]; then
      value="${BASH_REMATCH[1]}"
    fi
    case "$name=$value" in
      # Not needed any more: bws loads what the token can read.
      BWS_PROJECT_ID=*) continue ;;
      # Handled before bws runs, below.
      BWS_SERVER_URL=*) continue ;;
      # As transit.env was created, and still the defaults.
      TRANSIT_REALTIME_PROVIDER=auto | LOG_LEVEL=info | ALLOWED_HOSTS=localhost,127.0.0.1)
        [[ -n "${!name:-}" ]] || continue
        ;;
    esac
    [[ "${!name:-}" == "$value" ]] || missing+=("$name")
  done <"$OLD_ENV_FILE"
  if ((${#missing[@]})); then
    die "these settings in $OLD_ENV_FILE are not in Bitwarden with the same value: ${missing[*]}. Every variable comes from Bitwarden now: add them there (DEPLOY.md, step 4), or delete the lines you don't want"
  fi
  echo "stack.sh: $OLD_ENV_FILE is not used any more and everything in it is in Bitwarden; you can delete it" >&2
}

# Docker runs rootless as this user; its socket is in the user's runtime dir.
uid="$(id -u)"
export XDG_RUNTIME_DIR="${XDG_RUNTIME_DIR:-/run/user/$uid}"
export DBUS_SESSION_BUS_ADDRESS="${DBUS_SESSION_BUS_ADDRESS:-unix:path=$XDG_RUNTIME_DIR/bus}"
export DOCKER_HOST="${DOCKER_HOST:-unix://$XDG_RUNTIME_DIR/docker.sock}"

[[ -e "$TOKEN_FILE" ]] \
  || die "$TOKEN_FILE is missing: every variable comes from Bitwarden Secrets Manager (DEPLOY.md, step 4)"

if [[ "${1:-}" != --with-secrets ]]; then
  # The token unlocks the secrets: only deploy may read it, and nobody may write it.
  read -r owner mode < <(stat -L -c '%u %a' "$TOKEN_FILE")
  [[ "$owner" == "$uid" && "$mode" =~ ^[46]00$ ]] \
    || die "$TOKEN_FILE must be owned by $(id -un) with mode 600 (fix: chmod 600 $TOKEN_FILE)"
  command -v bws >/dev/null || die "bws is not installed (bootstrap.sh installs it; run: sudo systemctl start transit-update)"
  # Which Bitwarden cloud to ask can't come from Bitwarden: bws keeps it in its
  # own config (~/.config/bws/config), not in transit.env.
  if [[ -f "$OLD_ENV_FILE" ]] && grep -q '^BWS_SERVER_URL=.' "$OLD_ENV_FILE"; then
    die "BWS_SERVER_URL in $OLD_ENV_FILE is not used any more: run 'bws config server-base <that URL>', then delete the line"
  fi
  token="$(<"$TOKEN_FILE")"
  [[ -n "$token" ]] || die "$TOKEN_FILE is empty"
  # bws runs its command with `sh -c "<words joined by spaces>"`, so the compose
  # arguments travel in the environment, not on that command line.
  TRANSIT_STACK_ARGS="$(printf '%q ' "$@")"
  export TRANSIT_STACK_ARGS
  # bws removes BWS_ACCESS_TOKEN from the environment of the command it runs.
  # No --project-id: the token can read exactly one project.
  BWS_ACCESS_TOKEN="$token" exec bws run -- \
    exec bash "$(printf '%q' "$REPO_DIR/deploy/stack.sh")" --with-secrets
fi

# Only reached through `bws run` above, with the arguments it passed on.
[[ "${1:-}" == --with-secrets && -n "${TRANSIT_STACK_ARGS+set}" ]] || die "run without --with-secrets"
# Our own printf %q output, from above.
eval "set -- ${TRANSIT_STACK_ARGS:-}"
unset TRANSIT_STACK_ARGS

check_old_env_file

# The variables in compose.yaml come from this environment (Bitwarden) only.
# .env holds just the image tags of the running deploy (deploy.sh exports newer ones).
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
