#!/usr/bin/env bash
# Report the server's own state to Grafana: updates waiting to be installed,
# whether Ubuntu asks for a reboot, whether the running kernel is the newest
# installed one, and how long the server has been up. It only reports; it never
# installs, reboots or changes anything. Installed by bootstrap.sh as
# transit-host-status.timer (hourly, and shortly after boot), and run as the
# deploy user: nothing it reads needs root.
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
readonly SCRIPT="${BASH_SOURCE[0]}"

die() { printf 'host-status: %s\n' "$*" >&2; exit 1; }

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

# One OTLP gauge data point: <value> [<attribute key> <attribute value>].
point() {
  local attributes=""
  if (($# == 3)); then
    attributes="{\"key\":\"$2\",\"value\":{\"stringValue\":\"$3\"}}"
  fi
  printf '{"attributes":[%s],"timeUnixNano":"%s","asDouble":%s}' "$attributes" "$now" "$1"
}

# One OTLP gauge: <name> <unit> <description> <points JSON>.
gauge() {
  printf '{"name":"%s","unit":"%s","description":"%s","gauge":{"dataPoints":[%s]}}' "$1" "$2" "$3" "$4"
}

# The OTLP/HTTP (JSON) request body. Every value is a number this script
# computed, and every name is fixed here, so nothing needs escaping.
otlp_body() {
  local security other reboot outdated uptime now
  count_updates
  reboot="$(reboot_required)"
  outdated="$(kernel_outdated)"
  uptime="$(uptime_seconds)"
  now="$(date +%s%N)"
  local metrics=(
    "$(gauge host.updates.pending "" "Updates apt would install now, by kind" \
      "$(point "$security" kind security),$(point "$other" kind other)")"
    "$(gauge host.reboot.required "" "1 when Ubuntu asks for a reboot" "$(point "$reboot")")"
    "$(gauge host.kernel.outdated "" "1 when a newer kernel is installed than the one running" \
      "$(point "$outdated")")"
    "$(gauge host.uptime s "Time since the server booted" "$(point "$uptime")")"
  )
  local joined
  joined="$(IFS=,; echo "${metrics[*]}")"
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
