#!/bin/bash
# The PHP server for local development, so `npm run dev` signs in without Cloudflare.
#   npm run dev:api     (keep it running in its own terminal; Ctrl+C stops it)
# It runs the DeskOS image on http://127.0.0.1:8091 with this checkout's server-php mounted
# (PHP edits apply at once), the new OTP (OTP_FLOW=core) and no real mail: each code is written
# to the container's outbox instead. `npm run dev:otp` prints the latest code.
# Needs secrets/dev-firebase-service-account.json: the Firebase dev project's service-account key
# (Firebase console > e-service-mockup > Project settings > Service accounts > Generate new private key).
set -euo pipefail
cd "$(dirname "$0")/.."

KEY=secrets/dev-firebase-service-account.json
[ -f "$KEY" ] || { echo "Missing $KEY (the Firebase dev project's service-account key, see the top of this script)" >&2; exit 1; }

# Local settings, made once (not in git: .env* is ignored). Only test values: no real mail goes out.
if [ ! -f .env.dev-api ]; then
  cat > .env.dev-api <<EOF
AUTH_MODE=firebase
OTP_FLOW=core
APP_ENV=development
MAIL_MODE=outbox
ALLOWED_EMAIL_DOMAIN=jaymartinsurance.co.th
ALLOWED_ORIGINS=http://localhost:3000
OTP_HMAC_SECRET=$(openssl rand -hex 32)
EOF
  echo "Made .env.dev-api (local only)"
fi

IMAGE=deskos:local-test
echo "Building $IMAGE (cached after the first time)..."
docker build -q -t "$IMAGE" . >/dev/null

docker rm -f deskos-dev-api >/dev/null 2>&1 || true
echo "PHP for localhost on http://127.0.0.1:8091 (Ctrl+C to stop). Codes: npm run dev:otp"
exec docker run --rm --name deskos-dev-api -p 127.0.0.1:8091:8080 --env-file .env.dev-api \
  -v "$PWD/$KEY:/run/secrets/firebase-service-account.json:ro" \
  -v "$PWD/server-php:/var/www/app:ro" \
  -v deskos-dev-api-data:/var/lib/deskos \
  "$IMAGE"
