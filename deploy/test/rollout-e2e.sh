#!/usr/bin/env bash
# End-to-end check, with real Docker, that an update of deploy/compose.yaml by
# rollout.sh (as deploy.sh does it) has no downtime. Run by .github/workflows/
# deploy-tests.yml; needs Docker with compose and the images below.
#
#   rollout-e2e.sh <old-tag> <new-tag> <broken-tag>
#
# ghcr.io/omribarzik/transportation-mcp/{mcp-server,curlbus-relay,website}:<tag> must
# exist locally for the three tags; <broken-tag>'s mcp-server must never turn
# healthy. While probes request /internal/health every 0.1s, both through the compose
# network by service name (as cloudflared does) and through the host's
# 127.0.0.1:3000 (as the SSH tunnel does), it:
#
#   1. starts the stack on <old-tag>, then updates it to <new-tag>: every probe
#      must succeed, each service must end with one container on <new-tag>, and
#      the final `up` must not recreate what rollout.sh started;
#   2. tries to update to <broken-tag>: rollout.sh must fail, remove the broken
#      container and leave <new-tag> serving, again with every probe succeeding;
#   3. changes the website's tag alone: only its container may be replaced.
#
# The host path may retry a request once: its forwarder (socat) connects to one
# container per connection, and doesn't try the other if that one is just
# stopping or starting. Only the SSH tunnel uses it. The compose network path,
# which the public uses, must never fail.
#
# OLD_COMPOSE=<file> starts step 1 from another compose file (the one before
# rollouts, whose mcp-server published the host port); the host probe is then
# not checked, since the port moves to the loopback service once.
set -euo pipefail

old_tag="${1:?usage: rollout-e2e.sh <old-tag> <new-tag> <broken-tag>}"
new_tag="${2:?usage: rollout-e2e.sh <old-tag> <new-tag> <broken-tag>}"
broken_tag="${3:?usage: rollout-e2e.sh <old-tag> <new-tag> <broken-tag>}"
repo="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
readonly project=transit-e2e
work="$(mktemp -d)"
compose_file="$repo/deploy/compose.yaml"
compose=(docker compose --project-name "$project" --project-directory "$work" --file "$compose_file")
old_compose=("${compose[@]}")
[[ -n "${OLD_COMPOSE:-}" ]] \
  && old_compose=(docker compose --project-name "$project" --project-directory "$work" --file "$OLD_COMPOSE")
# The probe client's image (curl), pinned; any image with curl and sh will do.
: "${PROBE_IMAGE:=curlimages/curl:8.24.0@sha256:7e4453d5b75226300a567e6b7b865d8c0da503d1550bbf5cd57849d69c8d9d4c}"
host_probe_pid=""
failed=0

cleanup() {
  [[ -n "$host_probe_pid" ]] && kill "$host_probe_pid" 2>/dev/null
  docker rm --force "$project-probe" >/dev/null 2>&1 || true
  IMAGE_TAG="$new_tag" "${compose[@]}" down --volumes --remove-orphans >/dev/null 2>&1 || true
  rm -rf "$work"
}
trap cleanup EXIT

fail() {
  printf 'FAIL: %s\n' "$*" >&2
  failed=1
}

# Compose files from before every variable came from Bitwarden need this file.
if [[ -n "${OLD_COMPOSE:-}" ]]; then
  printf 'ALLOWED_HOSTS=localhost,127.0.0.1\n' >"$work/transit.env"
fi

# Service -> "id image" of its containers.
containers() {
  local id
  for id in $(IMAGE_TAG="$new_tag" "${compose[@]}" ps --all --quiet "$1"); do
    docker inspect --format '{{.Id}} {{.Config.Image}}' "$id"
  done
}

# Every service has exactly one container, on this tag.
expect_tag() {
  local service lines
  for service in curlbus-relay mcp-server website; do
    mapfile -t lines < <(containers "$service")
    ((${#lines[@]} == 1)) || fail "$service has ${#lines[@]} containers, expected 1"
    [[ "${lines[0]:-}" == *":$1" ]] || fail "$service runs '${lines[0]:-nothing}', expected tag $1"
  done
}

# ok/FAIL counts of a probe log since line $2.
check_probe() {
  local name="$1" from="$2" file="$3" oks fails
  oks="$(tail -n "+$from" "$file" | grep -c '^ok$' || true)"
  fails="$(tail -n "+$from" "$file" | grep -vc '^ok$' || true)"
  echo "$name probe: $oks ok, $fails failed"
  tail -n "+$from" "$file" | grep -v '^ok$' | head -5 >&2 || true
  ((oks > 20)) || fail "$name probe: only $oks successful requests"
  ((fails == 0)) || fail "$name probe: $fails failed requests"
}

echo "== start on $old_tag"
IMAGE_TAG="$old_tag" "${old_compose[@]}" up --detach --wait --wait-timeout 180

# As cloudflared: by service name over the compose network, looked up for each
# request. Like cloudflared's Go dialer, curl tries the name's other address if
# the first refuses (an old container that is stopping).
docker run --detach --name "$project-probe" --network "${project}_default" --entrypoint sh \
  "$PROBE_IMAGE" -c 'while :; do
      if out="$(curl -fsS -m 10 -o /dev/null http://mcp-server:3000/internal/health 2>&1)"; then echo ok; else echo "FAIL $(date +%T) $out"; fi
      sleep 0.1
    done' >/dev/null
# As the SSH tunnel: the host's loopback port. One retry (see above), kept in a
# log of its own so that it stays visible.
host_log="$work/host-probe.log"
host_retries="$work/host-retries.log"
: >"$host_retries"
host_request() { curl -fsS -m 10 -o /dev/null http://127.0.0.1:3000/internal/health 2>&1; }
(while :; do
  if out="$(host_request)"; then
    echo ok
  else
    echo "$(date +%T.%N) $out" >>"$host_retries"
    sleep 0.5
    if out="$(host_request)"; then echo ok; else echo "FAIL $(date +%T.%N) $out"; fi
  fi
  sleep 0.1
done) >"$host_log" &
host_probe_pid=$!
sleep 3

probe_log="$work/probe.log"
lines() {
  docker logs "$project-probe" >"$probe_log" 2>&1
  wc -l <"$probe_log"
}

echo "== update to $new_tag"
probe_from="$(($(lines) + 1))"
host_from="$(($(wc -l <"$host_log") + 1))"
IMAGE_TAG="$new_tag" bash "$repo/deploy/rollout.sh" curlbus-relay mcp-server website cloudflared -- "${compose[@]}"
before_up="$(
  containers curlbus-relay
  containers mcp-server
  containers website
)"
IMAGE_TAG="$new_tag" "${compose[@]}" up --detach --remove-orphans --wait --wait-timeout 180
after_up="$(
  containers curlbus-relay
  containers mcp-server
  containers website
)"
sleep 2
[[ "$before_up" == "$after_up" ]] || fail "the final up recreated containers that rollout.sh had started"
expect_tag "$new_tag"
lines >/dev/null
check_probe "compose network" "$probe_from" "$probe_log"
if [[ -z "${OLD_COMPOSE:-}" ]]; then
  check_probe "host 127.0.0.1:3000" "$host_from" "$host_log"
else
  echo "host probe: not checked (OLD_COMPOSE: the port moves to loopback once)"
fi

echo "== nothing to do on $new_tag again"
output="$(IMAGE_TAG="$new_tag" bash "$repo/deploy/rollout.sh" curlbus-relay mcp-server website -- "${compose[@]}")"
echo "$output"
[[ "$(grep -c 'is up to date' <<<"$output")" == 3 ]] || fail "a rollout with no change did something"
[[ "$after_up" == "$(
  containers curlbus-relay
  containers mcp-server
  containers website
)" ]] || fail "a rollout with no change replaced containers"

echo "== update to $broken_tag (must fail and keep $new_tag)"
probe_from="$(($(lines) + 1))"
host_from="$(($(wc -l <"$host_log") + 1))"
# Only mcp-server is rolled: the relay of <broken-tag> would be healthy.
if IMAGE_TAG="$broken_tag" ROLLOUT_TIMEOUT="${BROKEN_TIMEOUT:-20}" \
  bash "$repo/deploy/rollout.sh" mcp-server -- "${compose[@]}"; then
  fail "rollout.sh succeeded with a container that is never healthy"
fi
sleep 2
expect_tag "$new_tag"
lines >/dev/null
check_probe "compose network" "$probe_from" "$probe_log"
check_probe "host 127.0.0.1:3000" "$host_from" "$host_log"

echo "== update only the website"
others="$(
  containers curlbus-relay
  containers mcp-server
)"
website="$(containers website)"
export IMAGE_TAG="$broken_tag" CURLBUS_RELAY_TAG="$new_tag" MCP_SERVER_TAG="$new_tag" WEBSITE_TAG="$old_tag"
bash "$repo/deploy/rollout.sh" curlbus-relay mcp-server website -- "${compose[@]}"
"${compose[@]}" up --detach --remove-orphans --wait --wait-timeout 180
[[ "$others" == "$(
  containers curlbus-relay
  containers mcp-server
)" ]] || fail "updating the website replaced another service"
[[ "$website" != "$(containers website)" && "$(containers website)" == *":$old_tag" ]] || fail "the website was not updated"

echo "host 127.0.0.1:3000 probe: $(wc -l <"$host_retries") requests needed a retry"
cat "$host_retries"

if ((failed)); then
  echo "rollout e2e: FAILED" >&2
  exit 1
fi
echo "rollout e2e: passed"
