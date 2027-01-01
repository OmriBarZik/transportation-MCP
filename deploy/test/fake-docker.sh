#!/usr/bin/env bash
# A stand-in for `docker` (and `docker compose`) for rollout.test.ts: just the
# commands rollout.sh runs, over a state directory instead of a daemon.
#
#   $FAKE_STATE/containers/<id>   "<service> <config-hash> <image-id> <ref> <state> <health> <created>"
#   $FAKE_STATE/images/<ref>      the image id that ref points to now
#   $FAKE_STATE/want/<service>    the config hash compose computes now (a dry-run
#                                 `up` says Recreate for containers without it)
#   $FAKE_STATE/services          enabled services, one per line
#   $FAKE_STATE/new-health        health a new container gets (default: healthy)
#   $FAKE_STATE/log               every command, one per line
set -euo pipefail
state="${FAKE_STATE:?}"
echo "$*" >>"$state/log"

field() {
  read -r -a fields <"$state/containers/$1"
  echo "${fields[$2]}"
}

if [[ "$1" == compose ]]; then
  # Skip compose's global flags (--project-directory x --file y ...).
  shift
  while [[ "$1" == --* ]]; do shift 2; done
  case "$1" in
    ps)
      service="${*: -1}"
      for file in "$state"/containers/*; do
        [[ -e "$file" ]] || continue
        [[ "$(field "$(basename "$file")" 0)" == "$service" ]] && basename "$file"
      done
      exit 0
      ;;
    config)
      [[ "$2" == --services ]] && cat "$state/services"
      exit 0
      ;;
    up)
      service="${*: -1}"
      if [[ "$2" == --dry-run ]]; then
        for file in "$state"/containers/*; do
          id="$(basename "$file")"
          [[ "$(field "$id" 0)" == "$service" ]] || continue
          if [[ "$(field "$id" 1)" == "$(cat "$state/want/$service")" ]]; then
            echo " Container $id Running"
          else
            echo " Container $id Recreate"
          fi
        done
        exit 0
      fi
      id="new$(date +%s%N)"
      ref="ref-$service"
      echo "$service $(cat "$state/want/$service") $(cat "$state/images/$ref") $ref running $(cat "$state/new-health" 2>/dev/null || echo healthy) 9999" \
        >"$state/containers/$id"
      echo "$id" >>"$state/created"
      exit 0
      ;;
  esac
  echo "fake-docker: unexpected compose command: $*" >&2
  exit 99
fi

case "$1" in
  inspect)
    format="$3"
    shift 3
    for id in "$@"; do
      health="$(field "$id" 5)"
      [[ "$health" == none ]] && health="$(field "$id" 4)"
      case "$format" in
        *.Created*) echo "$(field "$id" 6) $id $health" ;;
        *.Config.Image*) echo "$(field "$id" 2) $(field "$id" 3) $(field "$id" 4)" ;;
        *) echo "$health" ;;
      esac
    done
    ;;
  image) cat "$state/images/$5" ;;
  logs) echo "fake logs" ;;
  stop) sed -i 's/ running / exited /' "$state/containers/$2" ;;
  rm) rm "$state/containers/${*: -1}" ;;
  *)
    echo "fake-docker: unexpected command: $*" >&2
    exit 99
    ;;
esac
