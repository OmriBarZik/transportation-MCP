#!/usr/bin/env bash
# Does a server's image have to be built again for the commit checked out here?
# Run by .github/workflows/cd.yml, which gives an unchanged image the new
# commit's tag instead of building it, so deploy.sh leaves its container alone.
#
#   needs-build.sh <server> <revision>
#
# <revision> is the commit the server's newest published image was built from
# (empty if there is none). Comparing with that, not with the previous commit,
# also covers commits whose CD run failed or was skipped. Prints "true" or
# "false", and the reason on stderr. When in doubt: true.
set -euo pipefail

server="${1:?usage: needs-build.sh <server> <revision>}"
revision="${2:-}"
cd "$(git rev-parse --show-toplevel)"
[[ -f "servers/$server/Dockerfile" ]] || {
  echo "needs-build.sh: no server '$server'" >&2
  exit 2
}

answer() {
  echo "$server: $2" >&2
  echo "$1"
  exit 0
}

[[ "$revision" =~ ^[0-9a-f]{40}$ ]] || answer true "no published image with a known commit"
git merge-base --is-ancestor "$revision" HEAD 2>/dev/null \
  || answer true "the published image's commit ($revision) is not in this one's history"

# What goes into the image: the server itself, and what every server shares. Tests
# never reach the image (it holds only the compiled server), so a change to a test/
# folder alone builds nothing. Neither do packages/lint and packages/storybook, which no server uses.
changed="$(git diff --name-only --no-renames "$revision" HEAD -- \
  "servers/$server" packages package.json bun.lock bunfig.toml tsconfig.json .dockerignore \
  ':(exclude,glob)**/test/**' ':(exclude)packages/lint' ':(exclude)packages/storybook')"
[[ -z "$changed" ]] || answer true "changed since ${revision:0:7}:"$'\n'"$changed"
answer false "unchanged since ${revision:0:7}"
