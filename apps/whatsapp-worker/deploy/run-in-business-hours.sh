#!/usr/bin/env bash
set -euo pipefail

while true; do
  weekday=$(date +%u)
  hour=$(date +%H)
  hour=$((10#$hour))

  if [[ "$weekday" -ge 1 && "$weekday" -le 5 && "$hour" -ge 7 && "$hour" -lt 19 ]]; then
    exec /usr/local/bin/npm run start --workspace=apps/whatsapp-worker
  fi

  sleep 60
done
