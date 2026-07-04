#!/usr/bin/env bash
# First-time setup on the server (Debian LXC with Docker installed).
# Safe to re-run; it skips anything already done.
set -euo pipefail
cd "$(dirname "$0")/.."

COMPOSE="docker compose -f docker-compose.prod.yml"

echo "=== HabitGrid — first-time setup ==="

# 1) prerequisites
command -v docker >/dev/null || { echo "ERROR: docker not found."; exit 1; }
docker compose version >/dev/null 2>&1 || { echo "ERROR: docker compose plugin not found."; exit 1; }

# 2) .env with the Cloudflare tunnel token
if [ ! -f .env ]; then
  read -r -p "Paste your Cloudflare tunnel token (eyJ...): " token
  [ -n "$token" ] || { echo "ERROR: empty token"; exit 1; }
  echo "TUNNEL_TOKEN=$token" > .env
  chmod 600 .env
  echo "Wrote .env"
else
  echo ".env already exists — keeping it"
fi

# 3) data directory
mkdir -p pb_data

# 4) build + start
$COMPOSE up -d --build

echo
echo "Waiting for PocketBase to become healthy..."
for i in $(seq 1 30); do
  if $COMPOSE exec -T habitgrid wget -q --spider http://127.0.0.1:8090/api/health 2>/dev/null; then
    echo "PocketBase is up."
    break
  fi
  sleep 2
  [ "$i" -eq 30 ] && { echo "ERROR: PocketBase did not become healthy. Check: $COMPOSE logs habitgrid"; exit 1; }
done

# 5) superuser (PocketBase dashboard login at /_/) — prompts each run; upsert is idempotent
echo
echo "Create/update the PocketBase superuser (dashboard login at /_/):"
read -r -p "  Superuser email: " su_email
read -r -s -p "  Superuser password (min 10 chars): " su_pass
echo
$COMPOSE exec -T habitgrid /pb/pocketbase superuser upsert "$su_email" "$su_pass"

echo
echo "=== Done. Next steps ==="
echo "  1. Cloudflare: point the tunnel's public hostname to  http://habitgrid:8090  (HTTP)"
echo "  2. Visit https://habits.jake-nguyen.me  (and /_/ for the dashboard)"
