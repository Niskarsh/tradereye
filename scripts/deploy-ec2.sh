#!/bin/bash
# Build and (re)start tradereye on its EC2 machine. Run as user ubuntu from a ~/tradereye that already has the newest
# main pulled (~/deploy.sh and the GitHub Actions deploy both pull first, then run this).
# Not during market hours: the build briefly breaks the running app and the restart cuts it off for a few seconds.
set -euo pipefail
cd "$(dirname "$0")/.."

if [ ! -s .env.local ]; then echo "Missing ~/tradereye/.env.local (the app's environment variables)"; exit 1; fi

echo "Deploying $(git log -1 --format='%h %s')"
npm ci --no-audit --no-fund
NODE_OPTIONS=--max-old-space-size=3072 npm run build

if pm2 describe tradereye > /dev/null 2>&1; then
  pm2 reload tradereye --update-env
else
  pm2 start npm --name tradereye --max-memory-restart 1500M -- start
fi
pm2 save

# Next needs a few seconds before it answers
code=000
for _ in $(seq 1 12); do
  sleep 5
  code=$(curl -s -o /dev/null -w '%{http_code}' http://localhost:3000/ || true)
  case "$code" in 200|307) echo "tradereye is up: $code"; exit 0 ;; esac
done
echo "tradereye did not come up (last answer: $code). Check: pm2 logs tradereye --lines 50"
exit 1
