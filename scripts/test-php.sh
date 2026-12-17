#!/bin/bash
# Runs server-php/tests inside the app's own Docker image (PHP 8.3 with sqlsrv, as on the server).
#   bash scripts/test-php.sh       in-memory store only
#   bash scripts/test-php.sh db    also against SQL Server in Docker (docker-compose.dev-db.yml + .env.dev-db)
# On Windows use npm run test:php / test:php:db, which runs this inside WSL.
set -euo pipefail
cd "$(dirname "$0")/.."

IMAGE=eservice:local-test
echo "Building $IMAGE (cached after the first time)..."
docker build -q -t "$IMAGE" . >/dev/null

ENVS=()
if [ "${1:-}" = "db" ]; then
  if [ ! -f .env.dev-db ]; then
    echo "No .env.dev-db: create it with one line, MSSQL_SA_PASSWORD=<long password with upper, lower, digit, symbol>" >&2
    exit 1
  fi
  set -a; . ./.env.dev-db; set +a
  echo "Starting the local SQL Server..."
  docker compose -f docker-compose.dev-db.yml --env-file .env.dev-db up -d --wait >/dev/null
  ENVS=(-e TEST_DB_SERVER=127.0.0.1,1433 -e TEST_DB_NAME=EService_Test -e TEST_DB_USER=sa -e TEST_DB_PASS="$MSSQL_SA_PASSWORD")
fi

# The image leaves the tests out, so mount this checkout's server-php over it (read-only)
docker run --rm --network host --user 10001:10001 "${ENVS[@]}" \
  -v "$PWD/server-php:/src:ro" -w /src "$IMAGE" php tests/run.php
