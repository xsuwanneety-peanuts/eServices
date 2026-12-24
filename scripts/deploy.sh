#!/usr/bin/env bash
# Deploys DeskOS on the shared server (192.168.30.41): bash scripts/deploy.sh (as root, in /root/deskos).
# The image is built on a PC and loaded here first (scripts/ship-image.sh): this server never builds.
# Steps: only fast-forward the code, find deskos:<date>-<commit> for this commit, check the network
# range clashes with nothing, recreate deskos-app alone, wait until healthy, then arm a guard that
# rolls back unless someone confirms within DESKOS_CONFIRM_SECONDS (180) from office Wi-Fi:
#   ssh deskos bash /root/deskos/scripts/confirm-deploy.sh
# (if a deploy cuts the server off from Wi-Fi, as on 2026-12-17, nobody can confirm, so it undoes itself).
# Never run docker system/image prune on that server: it deletes every job's rollback images.
set -euo pipefail
cd "$(dirname "$0")/.."

for need in .env.prod .env; do
  [ -f "$need" ] || { echo "missing $need (see server-php/README.md)"; exit 1; }
done
[ -z "$(git status --porcelain --untracked-files=no)" ] || { echo "working tree has local changes: stopping"; exit 1; }
[ "${DESKOS_SKIP_PULL:-}" = 1 ] || git pull --ff-only

commit=$(git rev-parse --short HEAD)
# The newest image for this commit (several can exist, e.g. rebuilt with other settings): by build time, not by name
TAG=$(docker image ls deskos --format '{{.CreatedAt}}|{{.Tag}}' | grep -E -- "-${commit}\$" | sort | tail -1 | cut -d'|' -f2 || true)
[ -n "$TAG" ] || { echo "no image deskos:*-$commit here: on a PC run  bash scripts/ship-image.sh  first"; exit 1; }

subnet=$(grep -E '^DESKOS_SUBNET=' .env | cut -d= -f2- || true)
[ -n "$subnet" ] || { echo "set DESKOS_SUBNET in .env to a range IT confirms is unused"; exit 1; }
bash scripts/check-subnet.sh "$subnet"

prev=$(docker inspect -f '{{.Config.Image}}' deskos-app 2>/dev/null | sed 's/^deskos://' || true)
rm -f .deploy-confirmed
id="$(date +%s)-$$"                       # this deploy; an older guard still waiting leaves it alone
echo "$id" > .deploy-id
echo "starting deskos:$TAG (previous: ${prev:-none})"
DESKOS_IMAGE_TAG=$TAG docker compose up -d --no-deps app

status=starting
for _ in $(seq 1 24); do                    # up to 2 minutes
  status=$(docker inspect -f '{{.State.Health.Status}}' deskos-app)
  [ "$status" = healthy ] && break
  sleep 5
done
echo "$(date '+%F %T') $TAG $status" >> deploy.log
if [ "$status" != healthy ]; then
  echo "deskos-app is $status: rolling back now (docker logs deskos-app shows why)"
  bash scripts/deploy-guard.sh "$prev" 0 "$id"
  exit 1
fi

secs=${DESKOS_CONFIRM_SECONDS:-180}
# setsid + nohup: the guard keeps running even if this SSH connection drops
setsid nohup bash scripts/deploy-guard.sh "$prev" "$secs" "$id" >> deploy.log 2>&1 < /dev/null &
echo "deskos:$TAG is healthy. Within $secs seconds, from a PC on office Wi-Fi:"
echo "  1. open LeaveOS and Daily Dashboard"
echo "  2. ssh deskos bash /root/deskos/scripts/confirm-deploy.sh"
echo "Without that, it rolls back to ${prev:-nothing (DeskOS stopped)}."
docker exec deskos-app php /var/www/app/selftest.php || echo "selftest reported problems (above)"
