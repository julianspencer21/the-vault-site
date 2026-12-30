#!/bin/sh
# Hosts mount storage as root. Hand the data folder to the unprivileged "node" user, then run the server as that user.
set -e
export DATA_DIR="${DATA_DIR:-${RAILWAY_VOLUME_MOUNT_PATH:-/data}}"
mkdir -p "$DATA_DIR"
if [ "$(id -u)" = 0 ]; then
  chown -R node:node "$DATA_DIR"
  exec setpriv --reuid=node --regid=node --init-groups node --disable-warning=ExperimentalWarning server/index.js
fi
exec node --disable-warning=ExperimentalWarning server/index.js
