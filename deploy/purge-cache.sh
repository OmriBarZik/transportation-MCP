#!/usr/bin/env bash
# Purge the website's pages from Cloudflare's cache, so a deploy shows at once
# instead of after the pages' 6 hours at the edge (servers/website/src/website.ts).
# Run by CD (.github/workflows/cd.yml) after a deploy that changed the website.
#
# Settings, all from the GitHub `production` environment (DEPLOY.md, step 8):
#   CLOUDFLARE_ZONE_ID             variable: the zone the website's hostnames are in
#   WEBSITE_HOSTS                  variable: the website's hostnames, comma-separated
#   CLOUDFLARE_CACHE_PURGE_TOKEN   secret: an API token with Zone > Cache Purge on that zone only
#
# Until all three are set it says so and succeeds: the pages then update within
# 6 hours. A purge that fails is a warning, not a failure, because the deploy
# itself has already succeeded.
set -euo pipefail

# The pages the website serves (Website.routes); deploy/test/purge-cache.test.ts
# checks that they match. Assets have their content's hash in their address, so a
# deploy never needs them purged.
readonly PAGE_PATHS=(/ /en /privacy /en/privacy /accessibility /en/accessibility)
# Overridden only by deploy/test/purge-cache.test.ts.
readonly API="${CLOUDFLARE_API:-https://api.cloudflare.com/client/v4}"

warn() {
  echo "::warning title=Cloudflare cache not purged::$*"
  exit 0
}

zone="${CLOUDFLARE_ZONE_ID:-}"
hosts="${WEBSITE_HOSTS:-}"
token="${CLOUDFLARE_CACHE_PURGE_TOKEN:-}"
if [[ -z "$zone" || -z "$hosts" || -z "$token" ]]; then
  warn "set CLOUDFLARE_ZONE_ID, WEBSITE_HOSTS and CLOUDFLARE_CACHE_PURGE_TOKEN in the production environment (DEPLOY.md, step 8). Until then the pages update within 6 hours."
fi
[[ "$zone" =~ ^[0-9a-f]{32}$ ]] || warn "CLOUDFLARE_ZONE_ID is not a zone ID (32 hex digits)"

files=()
IFS=, read -r -a names <<<"$hosts"
for name in "${names[@]}"; do
  name="$(tr -d '[:space:]' <<<"$name" | tr '[:upper:]' '[:lower:]')"
  [[ -n "$name" ]] || continue
  [[ "$name" =~ ^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$ ]] \
    || warn "WEBSITE_HOSTS has something that isn't a hostname"
  for path in "${PAGE_PATHS[@]}"; do
    files+=("\"https://$name$path\"")
  done
done
((${#files[@]})) || warn "WEBSITE_HOSTS names no hostname"

# The token goes in a header file, never on a command line.
dir="$(umask 077 && mktemp -d)"
trap 'rm -rf "$dir"' EXIT
printf 'Authorization: Bearer %s\n' "$token" >"$dir/headers"
body="{\"files\":[$(
  IFS=,
  echo "${files[*]}"
)]}"
if ! reply="$(curl -sS --max-time 30 --retry 3 --retry-delay 5 -X POST \
  -H @"$dir/headers" -H 'Content-Type: application/json' \
  --data-binary "$body" "$API/zones/$zone/purge_cache" 2>&1)"; then
  warn "the request to Cloudflare failed: ${reply:0:200}"
fi
if [[ "$reply" != *'"success":true'* && "$reply" != *'"success": true'* ]]; then
  warn "Cloudflare refused the purge: ${reply:0:300}"
fi
echo "Purged from Cloudflare's cache: ${files[*]}"
