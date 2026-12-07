#!/usr/bin/env bash
# Build the zip that is uploaded to the Chrome Web Store.
#
# Usage: scripts/package-extension.sh
# Output: dist/halo-helper-<version>.zip, where <version> comes from manifest.json.
#
# Only the files the extension needs at runtime go in (allowlist), so docs, CI
# config and other repository files never end up in the store package.
set -euo pipefail

cd "$(dirname "$0")/.."

version=$(node -e 'process.stdout.write(require("./manifest.json").version)')
if ! [[ "$version" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]]; then
    echo "manifest.json version '$version' is not MAJOR.MINOR.PATCH" >&2
    exit 1
fi

files=(
    manifest.json
    *.js
    *.html
    *.css
    api/*.js
    images/16.png
    images/32.png
    images/48.png
    images/128.png
    images/claude.png
)

for f in "${files[@]}"; do
    [[ -f "$f" ]] || { echo "Missing file: $f" >&2; exit 1; }
    if [[ "$f" == *.js ]]; then
        node --check "$f"
    fi
done

mkdir -p dist
out="dist/halo-helper-$version.zip"
rm -f "$out"
# -X: leave out extra file attributes (uid/gid, timestamps beyond the basics).
zip -X -q "$out" "${files[@]}"

echo "$out"
