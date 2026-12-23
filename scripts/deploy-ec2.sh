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
# (23 Dec 2026) the server job (scripts/worker.ts): the market-day steps without a browser, and the 16:00 posts.
# Its Chromium for the posts (once; the system libraries it needs come from apt, once, marked by a file)
npx playwright-core install chromium > /dev/null
if [ ! -f "$HOME/.tradereye-chromium-deps" ]; then
  if sudo -n npx playwright-core install-deps chromium > /dev/null; then touch "$HOME/.tradereye-chromium-deps"; else echo "WARNING: Chromium's libraries were not installed (needs sudo): the 16:00 posts will fail until 'sudo npx playwright-core install-deps chromium' is run once"; fi
fi
if pm2 describe tradereye-worker > /dev/null 2>&1; then
  pm2 reload tradereye-worker --update-env
else
  # kill-timeout: on a restart it saves the order book's last minutes first
  pm2 start node_modules/.bin/tsx --name tradereye-worker --kill-timeout 30000 --max-memory-restart 1200M -- --env-file=.env.local scripts/worker.ts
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
