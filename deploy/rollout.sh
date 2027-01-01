#!/usr/bin/env bash
# Rolling update of compose services, one at a time, with no downtime: for each
# service whose running container is out of date, start a second container with
# the new config next to the old one, wait until Docker reports it healthy, and
# only then stop (gracefully) and remove the old one. Called by stack.sh, which
# passes the compose command it built (with the secrets in the environment):
#
#   rollout.sh <service>... -- docker compose --project-directory … --file …
#
# Both containers answer to the service's name on the compose network while
# they overlap, so cloudflared (http://mcp-server:3000) always reaches one that
# is up. If the new container fails its health check it is removed and the old
# one keeps running; the script then fails, and deploy.sh stops there.
#
# Services with a fixed host port can't run twice; don't list them (the
# loopback service publishes 127.0.0.1:3000 so that mcp-server doesn't have to).
# A service that has no container yet is left to the `up` that follows.
#
#   ROLLOUT_TIMEOUT    seconds to wait for a new container to be healthy (180)
#   ROLLOUT_INTERVAL   seconds between health polls (2)
set -euo pipefail

services=()
while (($#)) && [[ "$1" != -- ]]; do
  services+=("$1")
  shift
done
[[ "${1:-}" == -- && $# -ge 2 && ${#services[@]} -ge 1 ]] \
  || {
    echo "usage: rollout.sh <service>... -- <compose command>" >&2
    exit 2
  }
shift
compose=("$@")

readonly timeout="${ROLLOUT_TIMEOUT:-180}"
readonly interval="${ROLLOUT_INTERVAL:-2}"

log() { printf 'rollout: %s\n' "$*"; }
die() {
  printf 'rollout: %s\n' "$*" >&2
  exit 1
}

# Container ids of a service, running or not.
containers() {
  "${compose[@]}" ps --all --quiet "$1"
}

# True when the service's one container is up to date: running, on the image
# its tag points to now, and with nothing `compose up` would recreate. That last
# part is compose's own decision (a dry run), not `config --hash`, whose hash
# differs from the one `up` records for some services in some compose versions
# (5.1.3 with env_file).
is_current() {
  local service="$1" id="$2" image ref state plan
  read -r image ref state < <(docker inspect --format '{{.Image}} {{.Config.Image}} {{.State.Status}}' "$id")
  [[ "$state" == running ]] || return 1
  [[ "$(docker image inspect --format '{{.Id}}' "$ref" 2>/dev/null)" == "$image" ]] || return 1
  # Captured, not piped into grep -q (which could end compose early: SIGPIPE).
  plan="$("${compose[@]}" up --dry-run --detach --no-deps "$service" 2>&1)" \
    || die "$service: compose up --dry-run failed: $plan"
  ! grep -qw Recreate <<<"$plan"
}

# The newest container of these that is healthy (or running, with no health
# check); nothing if none is.
newest_healthy() {
  docker inspect --format \
    '{{.Created}} {{.Id}} {{if .State.Health}}{{.State.Health.Status}}{{else}}{{.State.Status}}{{end}}' "$@" \
    | sort -r | awk '$3 == "healthy" || $3 == "running" { print $2; exit }'
}

# Wait until the container is healthy (or running, if it has no health check).
# Fails at once if it exits or turns unhealthy, and after $timeout seconds.
wait_healthy() {
  local id="$1" status deadline=$((SECONDS + timeout))
  while :; do
    status="$(docker inspect --format \
      '{{if .State.Health}}{{.State.Health.Status}}{{else}}{{.State.Status}}{{end}}' "$id")"
    case "$status" in
      healthy | running) return 0 ;;
      unhealthy | exited | dead)
        log "container ${id:0:12} is $status"
        return 1
        ;;
    esac
    if ((SECONDS >= deadline)); then
      log "container ${id:0:12} is still $status after ${timeout}s"
      return 1
    fi
    sleep "$interval"
  done
}

# Stop gracefully (SIGTERM, then the service's stop_grace_period) and remove.
retire() {
  log "stopping container ${1:0:12}"
  docker stop "$1" >/dev/null
  docker rm "$1" >/dev/null
}

roll() {
  local service="$1" old=() after=() new=() id keep

  mapfile -t old < <(containers "$service")
  if ((${#old[@]} == 0)); then
    log "$service has no container yet; up starts it"
    return 0
  fi

  if ((${#old[@]} > 1)); then
    # An earlier rollout was interrupted: keep the newest healthy container,
    # then treat it like any single container below.
    keep="$(newest_healthy "${old[@]}")"
    if [[ -n "$keep" ]]; then
      for id in "${old[@]}"; do
        [[ "$id" == "$keep" ]] || retire "$id"
      done
      old=("$keep")
    fi
  fi

  if ((${#old[@]} == 1)) && is_current "$service" "${old[0]}"; then
    log "$service is up to date"
    return 0
  fi

  log "$service: starting a new container next to the old one"
  # --no-recreate keeps the old container(s) as they are; the extra one gets
  # the new config. --no-deps leaves every other service alone.
  "${compose[@]}" up --detach --no-deps --no-recreate --scale "$service=$((${#old[@]} + 1))" "$service"
  mapfile -t after < <(containers "$service")
  for id in "${after[@]}"; do
    [[ " ${old[*]} " == *" $id "* ]] || new+=("$id")
  done
  ((${#new[@]} == 1)) || die "$service: expected one new container, found ${#new[@]}"
  keep="${new[0]}"
  log "$service: waiting for ${keep:0:12} to be healthy"
  if ! wait_healthy "$keep"; then
    docker logs --tail 50 "$keep" >&2 || true
    # Gracefully: it may already be answering requests under the service name.
    retire "$keep" || docker rm --force "$keep" >/dev/null || true
    die "$service: the new container is not healthy; removed it, the old one keeps running"
  fi

  for id in "${old[@]}"; do
    retire "$id"
  done
  log "$service: now on ${keep:0:12}"
}

# Services that are on (cloudflared only with its profile). Read in full, not
# piped into grep -q, which would end compose early (SIGPIPE, with pipefail).
enabled="$("${compose[@]}" config --services)"
for service in "${services[@]}"; do
  if ! grep -Fxq "$service" <<<"$enabled"; then
    log "$service is not enabled; skipping"
    continue
  fi
  roll "$service"
done
