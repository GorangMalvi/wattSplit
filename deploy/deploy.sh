#!/usr/bin/env bash
# Deploy a version of wattSplit's backend on the VM (default: the latest main).
#   bash /opt/wattsplit/app/deploy/deploy.sh [git-ref]
set -euo pipefail
ref="${1:-origin/main}"
cd /opt/wattsplit/app
git fetch -q origin --tags
git checkout -q --detach "$ref"
echo "Deploying $(git log --oneline -1)"
cd deploy
docker compose up -d --build --remove-orphans
docker image prune -f >/dev/null
for _ in $(seq 1 30); do
  if curl -fsS http://127.0.0.1:8000/api/health >/dev/null 2>&1; then
    echo "Backend healthy."
    exit 0
  fi
  sleep 2
done
echo "Backend did not become healthy; recent logs:" >&2
docker compose logs --tail 40 backend >&2
exit 1
