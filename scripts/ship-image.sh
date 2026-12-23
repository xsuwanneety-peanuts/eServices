#!/usr/bin/env bash
# Builds the DeskOS image on this PC (WSL) and loads it on the server, so the shared server never
# builds (a build there takes its 2 CPUs and RAM from LeaveOS and Daily Dashboard).
#   bash scripts/ship-image.sh [ssh-host]        default host: deskos (an entry in ~/.ssh/config)
#   OTP_FLOW=core bash scripts/ship-image.sh     web pages use the new OTP (the server needs OTP_FLOW=core too)
#   BACKEND=server OTP_FLOW=core bash scripts/ship-image.sh   data from this server, not Firebase (AUTH_MODE=session)
#   APP_ENV=uat ... bash scripts/ship-image.sh     web shows the UAT badge (default production: no badge)
# Then on the server: cd /root/deskos && bash scripts/deploy.sh
# The tag is deskos:<date>-<commit> of this checkout, which must be clean and pushed, so the server's
# git pull lands on the same commit and deploy.sh finds the image by the same tag.
# DESKOS_SSH replaces the ssh command (tests run the "server" side locally).
set -euo pipefail
cd "$(dirname "$0")/.."
host="${1:-deskos}"
ssh_cmd="${DESKOS_SSH:-ssh}"

[ -z "$(git status --porcelain --untracked-files=no)" ] || { echo "this checkout has local changes: commit or stash them first"; exit 1; }
git fetch -q origin
head=$(git rev-parse HEAD)
if ! git branch -r --contains "$head" | grep -q 'origin/'; then
  echo "commit $(git rev-parse --short HEAD) is not pushed: the server could not git pull it"; exit 1
fi

TAG=$(date +%Y-%m-%d)-$(git rev-parse --short HEAD)
echo "building deskos:$TAG on this PC"
docker build --pull -q --build-arg "VITE_OTP_FLOW=${OTP_FLOW:-backoffice}" --build-arg "VITE_BACKEND=${BACKEND:-firebase}" --build-arg "VITE_APP_ENV=${APP_ENV:-production}" -t "deskos:$TAG" . >/dev/null
size=$(docker image inspect -f '{{.Size}}' "deskos:$TAG")
echo "sending deskos:$TAG ($((size / 1048576)) MB before compression) to $host"
docker save "deskos:$TAG" | gzip -1 | $ssh_cmd "$host" 'gunzip | docker load'
echo "loaded on $host. Next, on the server: cd /root/deskos && bash scripts/deploy.sh"
