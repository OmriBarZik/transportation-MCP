#!/usr/bin/env bash
# Download the Chrome that takes the approved pictures (chrome.json), and check
# that it is that very file. Linux x64: other systems draw text differently.
#
#   get-chrome.sh <folder>
set -euo pipefail

folder="${1:?usage: get-chrome.sh <folder>}"
pinned="$(dirname "$0")/../chrome.json"
version="$(jq -r .version "$pinned")"
sha256="$(jq -r .sha256 "$pinned")"
mkdir -p "$folder"
curl -fsSL --retry 3 -o "$folder/chrome.zip" \
  "https://storage.googleapis.com/chrome-for-testing-public/$version/linux64/chrome-linux64.zip"
echo "$sha256  $folder/chrome.zip" | sha256sum --check --quiet
unzip -q "$folder/chrome.zip" -d "$folder"
rm "$folder/chrome.zip"
