#!/bin/bash
# Prints the latest sign-in code that the local PHP server (npm run dev:api) "sent".
#   npm run dev:otp
set -euo pipefail
docker exec deskos-dev-api sh -c 'f=$(ls -t /var/lib/deskos/outbox/*.html 2>/dev/null | head -1); [ -n "$f" ] || { echo "No code yet: ask for one on http://localhost:3000"; exit 1; }; echo "$(basename "$f" | cut -d- -f1-2)  $(basename "$f" .html | cut -d- -f4-)"; sed -n "s/.*class=\"otp-code\"[^>]*>\([0-9]*\)<.*/code: \1/p" "$f"' \
  || { echo "Is npm run dev:api running?" >&2; exit 1; }
