#!/usr/bin/env bash
# Deploys DeskOS on the shared server (192.168.30.41): bash scripts/deploy.sh (as root, in /root/deskos).
# Same steps as the other jobs there: only fast-forward the code, build deskos:<date>-<commit>,
# recreate deskos-app alone, wait until healthy, write one line to deploy.log.
# Roll back: DESKOS_IMAGE_TAG=<older tag> docker compose up -d --no-deps app   (docker image ls deskos)
# Never run docker system/image prune on that server: it deletes every job's rollback images.
set -euo pipefail
cd "$(dirname "$0")/.."

for need in .env.prod secrets/firebase-service-account.json; do
  [ -f "$need" ] || { echo "missing $need (see server-php/README.md)"; exit 1; }
done
[ -z "$(git status --porcelain --untracked-files=no)" ] || { echo "working tree has local changes: stopping"; exit 1; }
git pull --ff-only

TAG=$(date +%Y-%m-%d)-$(git rev-parse --short HEAD)
echo "building deskos:$TAG"
docker build --pull -t "deskos:$TAG" .
DESKOS_IMAGE_TAG=$TAG docker compose up -d --no-deps app

status=starting
for _ in $(seq 1 24); do                    # up to 2 minutes
  status=$(docker inspect -f '{{.State.Health.Status}}' deskos-app)
  [ "$status" = healthy ] && break
  sleep 5
done
echo "$(date '+%F %T') $TAG $status" >> deploy.log
if [ "$status" != healthy ]; then
  echo "deskos-app is $status: see docker logs deskos-app, then roll back with an older tag (docker image ls deskos)"
  exit 1
fi
echo "deskos:$TAG is healthy"
docker exec deskos-app php /var/www/app/selftest.php || echo "selftest reported problems (above)"
