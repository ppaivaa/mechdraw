#!/usr/bin/env bash
# Take the newest successful builds of main and publish them as a release (see .github/workflows/release.yml).
set -euo pipefail

# prints "run id, run number, commit" of a workflow's newest successful build
newest() {
  gh run list --workflow "$1" --branch main --status success --limit 1 \
    --json databaseId,number,headSha --jq '.[0] // empty | "\(.databaseId) \(.number) \(.headSha)"'
}
read -r mac_id mac_n mac_sha <<< "$(newest mac-app.yml)" || true
read -r wl_id wl_n wl_sha <<< "$(newest windows-linux-app.yml)" || true
if [ -z "$mac_id" ] || [ -z "$wl_id" ]; then
  echo "::error::No finished build of main yet. Run 'Mac app' and 'Windows and Linux app' first."; exit 1
fi
if [ "$mac_sha" != "$wl_sha" ]; then
  echo "::error::The newest Mac and Windows/Linux builds come from different commits ($mac_sha, $wl_sha). Wait for both to finish, or run the missing one again."; exit 1
fi

work=$(mktemp -d)
gh run download "$mac_id" --dir "$work/in" --name "mechdraw-mac-build-$mac_n"
gh run download "$wl_id" --dir "$work/in" --name "mechdraw-windows-build-$wl_n"
gh run download "$wl_id" --dir "$work/in" --name "mechdraw-linux-build-$wl_n"

# one file of each kind, under the names the README links to
mkdir "$work/out"
pick() {
  local found
  mapfile -t found < <(find "$work/in" -type f -name "$1")
  [ "${#found[@]}" -eq 1 ] || { echo "::error::Expected one $1, found ${#found[@]}"; exit 1; }
  cp "${found[0]}" "$work/out/$2"
}
pick '*.exe' mechdraw-windows-setup.exe
pick '*.deb' mechdraw-linux.deb
pick '*.AppImage' mechdraw-linux.AppImage
pick '*.dmg' mechdraw-mac.dmg

base=$(node -p "require('./src-tauri/tauri.conf.json').version.split('.').slice(0,2).join('.')")
tag="v$base-$GITHUB_RUN_NUMBER"
gh release create "$tag" "$work"/out/* --target "$wl_sha" --latest --title "mechdraw $base ($(date -u +%Y-%m-%d))" --notes \
"| System | File |
|---|---|
| Windows 10 or 11 | mechdraw-windows-setup.exe |
| LMDE 6 or 7, Debian 12+, Ubuntu 24.04+ | mechdraw-linux.deb |
| Other Linux, or no administrator rights | mechdraw-linux.AppImage |
| Mac (macOS 12+) | mechdraw-mac.dmg |

Installation: https://github.com/$GH_REPO#installation

Shown under About: $base.$wl_n on Windows and Linux, $base.$mac_n on Mac."
