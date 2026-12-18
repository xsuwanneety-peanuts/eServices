#!/usr/bin/env bash
# bash scripts/deploy-guard.sh <previous tag or empty> <seconds>   (started by deploy.sh)
# Waits, then rolls DeskOS back unless .deploy-confirmed exists: to the previous tag, or, on a first
# deploy, stops it and removes its network (docker compose down touches only this job).
set -uo pipefail
cd "$(dirname "$0")/.."
prev="${1:-}"
secs="${2:-180}"
sleep "$secs"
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
