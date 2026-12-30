#!/bin/bash
# Builds VaultScope.zip, a double-click version for Windows and Mac: bash desktop/build.sh [output folder]
set -euo pipefail
cd "$(dirname "$0")/.."
V=v22.24.0 OUT="$(realpath "${1:-.}")" W="$(mktemp -d)"; trap 'rm -rf "$W"' EXIT
D="$W/VaultScope"; mkdir -p "$D/app/desktop"
cp -r server shared public seed package.json package-lock.json "$D/app/"; cp desktop/launch.mjs "$D/app/desktop/"
(cd "$D/app" && npm ci --omit=dev --silent && find node_modules -type f \( -name '*.map' -o -name '*.ts' -o -name '*.mts' -o -name '*.cts' -o -iname 'changelog*' \) -delete)
SUMS="$(curl -fsS "https://nodejs.org/dist/$V/SHASUMS256.txt")"
fill() { local s; s="$(sed "s/@V@/$V/g" "$1")"; for k in darwin-arm64 darwin-x64 linux-x64 win-x64 win-arm64; do local h; h="$(awk -v a="node-$V-$k.tar.gz" -v b="node-$V-$k.zip" '$2==a||$2==b{print $1}' <<<"$SUMS")"; [ ${#h} = 64 ]; s="${s//@$k@/$h}"; done; printf '%s\n' "$s"; }
fill desktop/start-mac.command > "$D/Start VaultScope (Mac).command"; chmod +x "$D/Start VaultScope (Mac).command"
fill desktop/start-windows.bat | sed 's/$/\r/' > "$D/Start VaultScope (Windows).bat"
sed 's/$/\r/' desktop/README.txt > "$D/READ ME FIRST.txt"
rm -f "$OUT/VaultScope.zip"; (cd "$W" && zip -qr9 "$OUT/VaultScope.zip" VaultScope)
ls -lh "$OUT/VaultScope.zip"
