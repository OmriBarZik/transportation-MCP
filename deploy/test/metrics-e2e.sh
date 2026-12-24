#!/usr/bin/env bash
# End-to-end check, with real Docker, that every server image sends its metrics
# over OTLP, under the names deploy/grafana/dashboard.json queries. A Prometheus
# with its OTLP receiver on plays Grafana Cloud. Run by
# .github/workflows/deploy-tests.yml.
#
#   metrics-e2e.sh <tag>
#
# The containers' CPU and memory come from cgroup v2, as on the production
# server; on a cgroup v1 host those checks are skipped.
set -euo pipefail

tag="${1:?usage: metrics-e2e.sh <tag>}"
readonly name=transit-metrics-e2e
readonly images=ghcr.io/omribarzik/transportation-mcp
: "${PROMETHEUS_IMAGE:=prom/prometheus@sha256:a6f2ddb4d32d78318cb4b13444db5bc15121785be19b74599ae1067a9a20761c}"

cleanup() {
  docker rm --force "$name-prometheus" "$name-mcp-server" "$name-curlbus-relay" "$name-website" >/dev/null 2>&1 || true
  docker network rm "$name" >/dev/null 2>&1 || true
}
trap cleanup EXIT
cleanup

fail() {
  printf 'FAIL: %s\n' "$*" >&2
  docker logs --tail 20 "$name-mcp-server" >&2 || true
  exit 1
}

docker network create "$name" >/dev/null
docker run --detach --name "$name-prometheus" --network "$name" --publish 127.0.0.1::9090 \
  "$PROMETHEUS_IMAGE" --config.file=/etc/prometheus/prometheus.yml --web.enable-otlp-receiver >/dev/null
prometheus="http://$(docker port "$name-prometheus" 9090/tcp)"
curl -fsS --retry 30 --retry-delay 1 --retry-all-errors -o /dev/null "$prometheus/-/ready" 2>/dev/null \
  || fail "Prometheus did not start"

# As in deploy/compose.yaml: the memory limit is one of the values checked.
start() {
  docker run --detach --name "$name-$1" --network "$name" --memory "$2" --publish "127.0.0.1::$3" \
    --env GRAFANA_OTLP_URL="http://$name-prometheus:9090/api/v1/otlp" \
    --env GRAFANA_INSTANCE_ID=1 --env GRAFANA_TOKEN=test \
    --env GTFS_URL=http://127.0.0.1:9/gtfs.zip \
    "$images/$1:$tag" >/dev/null
}
start curlbus-relay 128m 3001
start mcp-server 768m 3000
start website 128m 3002

# Wait until this PromQL query has a result (the servers send once at startup).
expect() {
  local result=""
  for _ in $(seq 20); do
    result="$(curl -fsS --get --data-urlencode "query=$1" "$prometheus/api/v1/query")"
    if [[ "$result" == *'"value":'* ]]; then
      echo "ok: $1"
      return 0
    fi
    sleep 0.5
  done
  fail "no result for: $1 ($result)"
}

# Every tool is there from the start, at 0.
expect 'tool_calls_total{job="mcp-server", tool="get_stop_arrivals"} == 0'
expect 'website_interactions_total{job="website", language="he", action="copy", item="claude"} == 0'
expect 'website_sent_bytes_total{job="website", type="page", language="he"} == 0'
if [[ "$(docker info --format '{{.CgroupVersion}}')" == 2 ]]; then
  expect 'container_memory_limit_bytes{job="curlbus-relay"} == 128 * 1024 * 1024'
  expect 'container_memory_limit_bytes{job="mcp-server"} == 768 * 1024 * 1024'
  expect 'container_memory_limit_bytes{job="website"} == 128 * 1024 * 1024'
  for job in curlbus-relay mcp-server website; do
    expect "container_memory_usage_bytes{job=\"$job\"} > 1024 * 1024"
    expect "container_cpu_time_seconds_total{job=\"$job\"} > 0"
  done
else
  echo "skipped: CPU and memory (this host has cgroup v1)"
fi

# Each server says when it started (a restart shows as a new value), within the last 10 minutes.
for job in curlbus-relay mcp-server website; do
  expect "time() - process_start_time_seconds{job=\"$job\"} < 600"
done

# Traffic does not depend on the cgroup version.
for job in curlbus-relay mcp-server website; do
  for direction in receive transmit; do
    expect "container_network_io_bytes_total{job=\"$job\", direction=\"$direction\"} >= 0"
  done
done

# A call made between two sends is in the final values, sent on SIGTERM. Its
# arguments are invalid on purpose: no feed is needed to answer it.
curl -fsS --retry 20 --retry-delay 1 --retry-all-errors -o /dev/null \
  -H 'Content-Type: application/json' -H 'Accept: application/json, text/event-stream' \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"get_stop_arrivals","arguments":{"stop_code":"x"}}}' \
  "http://$(docker port "$name-mcp-server" 3000/tcp)/mcp" || fail "the tool call failed"
docker stop "$name-mcp-server" >/dev/null
[[ "$(docker inspect --format '{{.State.ExitCode}}' "$name-mcp-server")" == 0 ]] || fail "mcp-server did not exit 0"
expect 'tool_calls_total{job="mcp-server", tool="get_stop_arrivals"} == 1'

# The same for something done on the website; what asks for privacy is not counted.
website="http://$(docker port "$name-website" 3002/tcp)"
curl -fsS --retry 20 --retry-delay 1 --retry-all-errors -o /dev/null -X POST "$website/count/he/copy/claude" \
  || fail "the website did not take the count"
curl -fsS -o /dev/null -X POST -H 'Sec-GPC: 1' "$website/count/he/copy/claude" || fail "the website refused Sec-GPC"
page_bytes="$(curl -fsS "$website/" | wc -c)"
((page_bytes > 1000)) || fail "the website sent no page"
docker stop "$name-website" >/dev/null
expect 'website_interactions_total{job="website", language="he", action="copy", item="claude"} == 1'
# The page's body, counted as a Hebrew page.
expect "website_sent_bytes_total{job=\"website\", type=\"page\", language=\"he\"} == $page_bytes"
# The page it just sent is in its outgoing traffic, and the requests in its incoming traffic.
expect "container_network_io_bytes_total{job=\"website\", direction=\"transmit\"} > $page_bytes"
expect 'container_network_io_bytes_total{job="website", direction="receive"} > 0'
echo "metrics e2e: passed"
