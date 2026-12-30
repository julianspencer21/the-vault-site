#!/bin/bash
# Double-click to start VaultScope. The first start downloads Node.js from nodejs.org and checks it before use.
cd "$(dirname "$0")" || exit 1
V=@V@
stop() { echo; echo "$1"; read -r -p "Press Return to close." _; exit 1; }
[ -f app/desktop/launch.mjs ] || stop "The app folder is missing. Unzip the whole download, then open this file again."
case "$(uname -s)-$(uname -m)" in
  Darwin-arm64) K=darwin-arm64; H=@darwin-arm64@;;
  Darwin-x86_64) K=darwin-x64; H=@darwin-x64@;;
  Linux-x86_64) K=linux-x64; H=@linux-x64@;;
  *) stop "This computer is not supported.";;
esac
if [ "$(uname -s)" = Darwin ]; then R="$HOME/Library/Application Support/VaultScope"; else R="$HOME/.local/share/VaultScope"; fi
N="$R/node-$V-$K/bin/node"
if [ ! -x "$N" ]; then
  echo "Getting VaultScope ready. This happens once and takes about a minute."
  mkdir -p "$R" && T="$R/download.tar.gz"
  curl -fL --progress-bar -o "$T" "https://nodejs.org/dist/$V/node-$V-$K.tar.gz" || stop "The download failed. Check your internet connection and try again."
  if command -v shasum >/dev/null; then G=$(shasum -a 256 "$T"); else G=$(sha256sum "$T"); fi
  [ "${G%% *}" = "$H" ] || { rm -f "$T"; stop "The download was damaged. Please try again."; }
  tar -xzf "$T" -C "$R" || stop "Could not unpack the download."
  rm -f "$T"
fi
"$N" --disable-warning=ExperimentalWarning app/desktop/launch.mjs || stop "VaultScope stopped unexpectedly. Send the text above and we can fix it."
