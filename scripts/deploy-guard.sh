#!/usr/bin/env bash
# bash scripts/deploy-guard.sh <previous tag or empty> <seconds> <deploy id>   (started by deploy.sh)
# Waits, then rolls DeskOS back unless .deploy-confirmed exists: to the previous tag, or, on a first
# deploy, stops it and removes its network (docker compose down touches only this job).
# If another deploy started meanwhile (.deploy-id no longer holds this id), that deploy's own guard
# decides, so this one does nothing: before, a second deploy within the wait was undone by the first guard.
set -uo pipefail
cd "$(dirname "$0")/.."
prev="${1:-}"
secs="${2:-180}"
id="${3:-}"
sleep "$secs"
if [ -n "$id" ] && [ "$(cat .deploy-id 2>/dev/null)" != "$id" ]; then
  echo "$(date '+%F %T') guard: a newer deploy started, its own guard decides"
  exit 0
fi
if [ -f .deploy-confirmed ]; then
  echo "$(date '+%F %T') guard: deploy confirmed, nothing to undo"
  exit 0
fi
if [ -n "$prev" ]; then
  echo "$(date '+%F %T') guard: not confirmed, rolling back to deskos:$prev"
  DESKOS_IMAGE_TAG="$prev" docker compose up -d --no-deps app
else
  echo "$(date '+%F %T') guard: not confirmed, stopping DeskOS (first deploy, nothing to go back to)"
  DESKOS_IMAGE_TAG=none docker compose down
fi
