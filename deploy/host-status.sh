#!/usr/bin/env bash
# Report the server's own state to Grafana: updates waiting to be installed,
# whether Ubuntu asks for a reboot, whether the running kernel is the newest
# installed one, when the server booted, and for each container of the stack
# whether it runs and how often Docker restarted it after a crash. It only
# reports; it never installs, reboots, restarts or changes anything. Installed
# by bootstrap.sh as transit-host-status.timer (every 15 minutes, and shortly
# after boot), and run as the deploy user, who owns the rootless Docker daemon:
# nothing it reads needs root.
#
#   host-status.sh            collect, and send with the Grafana settings from Bitwarden
#   host-status.sh --print    collect, and print the OTLP request body instead (no Bitwarden)
#
# The Grafana settings are the containers' own (GRAFANA_OTLP_URL,
# GRAFANA_INSTANCE_ID, GRAFANA_TOKEN in the Bitwarden project), read with `bws
# run` like stack.sh does. Without them nothing is sent.
set -euo pipefail

# The paths below are overridden only by deploy/test/host-status.test.ts.
readonly APP_DIR="${TRANSIT_APP_DIR:-/opt/transit}"
readonly TOKEN_FILE="$APP_DIR/bws.token"
readonly REBOOT_FLAG="${TRANSIT_REBOOT_FLAG:-/var/run/reboot-required}"
readonly BOOT_DIR="${TRANSIT_BOOT_DIR:-/boot}"
readonly UPTIME_FILE="${TRANSIT_UPTIME_FILE:-/proc/uptime}"
readonly STAT_FILE="${TRANSIT_STAT_FILE:-/proc/stat}"
# Where the crash restart totals are kept between runs (systemd's StateDirectory=).
readonly STATE_DIR="${TRANSIT_STATE_DIR:-${STATE_DIRECTORY:-/var/lib/transit-host-status}}"
readonly STATE_FILE="$STATE_DIR/restarts"
# The deploy user's rootless Docker daemon.
export DOCKER_HOST="${DOCKER_HOST:-unix:///run/user/$(id -u)/docker.sock}"
# --print shows what would be sent, and changes nothing.
save_state=true
readonly SCRIPT="${BASH_SOURCE[0]}"

die() {
  printf 'host-status: %s\n' "$*" >&2
  exit 1
}

# Updates apt would install now, from the package lists unattended-upgrades
# refreshes daily. A simulation: no root, no lock, nothing installed. An update
# from the -security pocket counts as security, whatever else also offers it.
count_updates() {
  local plan
  plan="$(apt-get -s -q -o Debug::NoLocking=1 dist-upgrade 2>/dev/null)" \
    || die "apt-get could not plan the upgrade"
  security="$(grep -c '^Inst .*-security' <<<"$plan" || true)"
  other=$(($(grep -c '^Inst ' <<<"$plan" || true) - security))
}

# 1 when Ubuntu asks for a reboot (a new kernel, libc, systemd...), else 0.
reboot_required() {
  [[ -e "$REBOOT_FLAG" ]] && echo 1 || echo 0
}

# 1 when a newer kernel than the running one is installed, else 0.
kernel_outdated() {
  local running newest
  running="$(uname -r)"
  newest="$(find "$BOOT_DIR" -maxdepth 1 -name 'vmlinuz-*' -printf '%f\n' 2>/dev/null \
    | sed 's/^vmlinuz-//' | sort -V | tail -n1)"
  [[ -n "$newest" && "$newest" != "$running" ]] && echo 1 || echo 0
}

# Whole seconds since boot.
uptime_seconds() {
  local seconds
  read -r seconds _ <"$UPTIME_FILE"
  echo "${seconds%%.*}"
}

# When the server booted, in seconds since the epoch, rounded down to the
# minute: the kernel's figure can move by a second, and a new value must mean
# a new boot.
boot_time() {
  local seconds
  seconds="$(awk '$1 == "btime" { print $2 }' "$STAT_FILE")"
  [[ "$seconds" =~ ^[0-9]+$ ]] || die "no boot time in $STAT_FILE"
  echo $((seconds / 60 * 60))
}

# The containers of the compose project `transit`, one line each:
# <service> <running: true|false> <times Docker restarted it> <container id>.
# Nothing (and a note in the journal) when Docker can't be asked.
list_containers() {
  local listed ids=()
  if ! listed="$(docker ps --all --quiet --filter label=com.docker.compose.project=transit 2>/dev/null)"; then
    echo "host-status: could not list the containers" >&2
    return 0
  fi
  [[ -n "$listed" ]] || return 0
  mapfile -t ids <<<"$listed"
  docker inspect --format \
    '{{index .Config.Labels "com.docker.compose.service"}} {{.State.Running}} {{.RestartCount}} {{.Id}}' \
    "${ids[@]}" 2>/dev/null || echo "host-status: could not inspect the containers" >&2
}

# Per service: whether a container of it runs (running_points), and how many
# times in all Docker restarted one after it crashed or was killed for memory
# (restart_points, a counter kept in $STATE_FILE). A deploy or a reboot makes a
# new container or starts it again, which RestartCount doesn't count, so only
# crashes add up here. Labels are compose service names, a small fixed set;
# anything else is skipped.
collect_containers() {
  local -A seen=() totals=() running=() now_seen=()
  local kind name value service is_running count id previous since=""
  if [[ -f "$STATE_FILE" ]]; then
    while read -r kind name value; do
      case "$kind" in
        seen) [[ "$value" =~ ^[0-9]+$ ]] && seen[$name]="$value" ;;
        total) [[ "$value" =~ ^[0-9]+$ ]] && totals[$name]="$value" ;;
        since) [[ "$name" =~ ^[0-9]+$ ]] && since="$name" ;;
      esac
    done <"$STATE_FILE"
  fi
  [[ -n "$since" ]] || since="$now"
  while read -r service is_running count id; do
    [[ "$service" =~ ^[a-z0-9][a-z0-9-]{0,31}$ && "$count" =~ ^[0-9]+$ && "$id" =~ ^[0-9a-f]{12,64}$ ]] \
      || continue
    previous="${seen[$id]:-0}"
    totals[$service]=$((${totals[$service]:-0} + (count > previous ? count - previous : 0)))
    now_seen[$id]="$count"
    if [[ "$is_running" == true ]]; then
      running[$service]=1
    else
      running[$service]="${running[$service]:-0}"
    fi
  done < <(list_containers)
  running_points=""
  for service in "${!running[@]}"; do
    running_points+="${running_points:+,}$(point "${running[$service]}" service "$service")"
  done
  restart_points=""
  if $save_state; then
    # Only a total that was saved is sent, so a run that can't save never
    # counts the same restart twice.
    local new
    new="$({
      echo "since $since"
      for service in "${!totals[@]}"; do echo "total $service ${totals[$service]}"; done
      for id in "${!now_seen[@]}"; do echo "seen $id ${now_seen[$id]}"; done
    })"
    if mkdir -p "$STATE_DIR" 2>/dev/null && printf '%s\n' "$new" >"$STATE_FILE.new" 2>/dev/null \
      && mv "$STATE_FILE.new" "$STATE_FILE"; then
      for service in "${!totals[@]}"; do
        restart_points+="${restart_points:+,}$(point "${totals[$service]}" service "$service" "$since")"
      done
    else
      echo "host-status: could not save $STATE_FILE; crash restarts not sent" >&2
    fi
  fi
}

# One OTLP data point: <value> [<attribute key> <attribute value> [<start, ns>]].
# A counter's points carry the time it started counting.
point() {
  local attributes="" start=""
  if (($# >= 3)); then
    attributes="{\"key\":\"$2\",\"value\":{\"stringValue\":\"$3\"}}"
  fi
  if (($# == 4)); then
    start="\"startTimeUnixNano\":\"$4\","
  fi
  printf '{"attributes":[%s],%s"timeUnixNano":"%s","asDouble":%s}' "$attributes" "$start" "$now" "$1"
}

# One OTLP gauge: <name> <unit> <description> <points JSON>.
gauge() {
  printf '{"name":"%s","unit":"%s","description":"%s","gauge":{"dataPoints":[%s]}}' "$1" "$2" "$3" "$4"
}

# One OTLP counter (cumulative, only goes up): <name> <description> <points JSON>.
counter() {
  printf '{"name":"%s","unit":"","description":"%s","sum":{"aggregationTemporality":2,"isMonotonic":true,"dataPoints":[%s]}}' \
    "$1" "$2" "$3"
}

# The OTLP/HTTP (JSON) request body. Every value is a number this script
# computed, and every name is fixed here, so nothing needs escaping.
otlp_body() {
  local security other reboot outdated uptime boot now running_points restart_points
  now="$(date +%s%N)"
  count_updates
  reboot="$(reboot_required)"
  outdated="$(kernel_outdated)"
  uptime="$(uptime_seconds)"
  boot="$(boot_time)"
  collect_containers
  local metrics=(
    "$(gauge host.updates.pending "" "Updates apt would install now, by kind" \
      "$(point "$security" kind security),$(point "$other" kind other)")"
    "$(gauge host.reboot.required "" "1 when Ubuntu asks for a reboot" "$(point "$reboot")")"
    "$(gauge host.kernel.outdated "" "1 when a newer kernel is installed than the one running" \
      "$(point "$outdated")")"
    "$(gauge host.uptime s "Time since the server booted" "$(point "$uptime")")"
    "$(gauge host.boot.time s "When the server booted, in seconds since the epoch" "$(point "$boot")")"
  )
  if [[ -n "$running_points" ]]; then
    metrics+=("$(gauge container.running "" "1 when a container of the service runs" "$running_points")")
  fi
  if [[ -n "$restart_points" ]]; then
    metrics+=("$(counter container.crash.restarts \
      "Times Docker restarted a container of the service after it crashed or was killed" "$restart_points")")
  fi
  local joined
  joined="$(
    IFS=,
    echo "${metrics[*]}"
  )"
  # A fixed instance: one series per value, not a new one every run.
  printf '{"resourceMetrics":[{"resource":{"attributes":[%s,%s]},"scopeMetrics":[{"scope":{"name":"transit-host-status"},"metrics":[%s]}]}]}\n' \
    '{"key":"service.name","value":{"stringValue":"host"}}' \
    '{"key":"service.instance.id","value":{"stringValue":"server"}}' \
    "$joined"
}

# Send the body to Grafana Cloud's OTLP endpoint, gzipped like the containers'
# metrics. The credentials go in a header file only this user can read, never
# on a command line (which any user on the server can see).
send() {
  if [[ -z "${GRAFANA_OTLP_URL:-}" || -z "${GRAFANA_INSTANCE_ID:-}" || -z "${GRAFANA_TOKEN:-}" ]]; then
    echo "host-status: metrics are off: the Grafana settings are not in Bitwarden"
    return 0
  fi
  local body reply
  body="$(otlp_body)"
  # Global, so the trap still knows it when the script exits.
  dir="$(umask 077 && mktemp -d)"
  trap 'rm -rf "$dir"' EXIT
  printf 'Authorization: Basic %s\n' "$(printf '%s:%s' "$GRAFANA_INSTANCE_ID" "$GRAFANA_TOKEN" | base64 -w0)" \
    >"$dir/headers"
  # No -L: the credentials go to the configured address and nowhere else.
  if ! reply="$(gzip -c <<<"$body" | curl -fsS --max-time 20 --retry 3 --retry-delay 5 \
    -H @"$dir/headers" -H 'Content-Type: application/json' -H 'Content-Encoding: gzip' \
    --data-binary @- "${GRAFANA_OTLP_URL%/}/v1/metrics" 2>&1)"; then
    die "sending to Grafana failed: ${reply:0:200}"
  fi
  # A 200 can still say that some values were refused.
  if [[ "$reply" == *rejectedDataPoints* ]]; then
    die "Grafana refused some values: ${reply:0:200}"
  fi
  echo "host-status: sent"
}

case "${1:-}" in
  --print)
    save_state=false
    otlp_body
    ;;
  --with-secrets)
    # Only reached through `bws run` below.
    send
    ;;
  "")
    [[ -e "$TOKEN_FILE" ]] || die "$TOKEN_FILE is missing: the Grafana settings come from Bitwarden"
    command -v bws >/dev/null || die "bws is not installed"
    token="$(<"$TOKEN_FILE")"
    [[ -n "$token" ]] || die "$TOKEN_FILE is empty"
    # bws removes BWS_ACCESS_TOKEN from the environment of the command it runs.
    BWS_ACCESS_TOKEN="$token" exec bws run -- exec bash "$(printf '%q' "$SCRIPT")" --with-secrets
    ;;
  *)
    sed -n '2,15p' "$0" | sed 's/^# \{0,1\}//'
    exit 1
    ;;
esac
