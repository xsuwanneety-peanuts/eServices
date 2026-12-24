#!/usr/bin/env bash
# Tests for scripts/deploy-guard.sh with a fake docker: bash scripts/deploy-guard.test.sh
set -uo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
pass=0
fail=0

# A fresh copy of the guard in its own folder, with a docker that only writes down how it was called
setup() {
  work=$(mktemp -d)
  mkdir -p "$work/scripts" "$work/bin"
  cp "$here/deploy-guard.sh" "$work/scripts/"
  cat > "$work/bin/docker" <<'EOF'
#!/usr/bin/env bash
echo "DESKOS_IMAGE_TAG=${DESKOS_IMAGE_TAG:-} docker $*" >> "$(dirname "$0")/../docker.log"
EOF
  chmod +x "$work/bin/docker"
  : > "$work/docker.log"
}
guard() { PATH="$work/bin:$PATH" bash "$work/scripts/deploy-guard.sh" "$@" > "$work/out.log" 2>&1; }
check() {
  if [ "$2" = "$3" ]; then pass=$((pass + 1)); echo "PASS  $1"
  else fail=$((fail + 1)); echo "FAIL  $1"; echo "      expected: $3"; echo "      got:      $2"; fi
}

setup
echo d1 > "$work/.deploy-id"; touch "$work/.deploy-confirmed"
guard old 0 d1
check "confirmed deploy is kept" "$(cat "$work/docker.log")" ""

setup
echo d1 > "$work/.deploy-id"
guard old 0 d1
check "unconfirmed deploy rolls back to the previous tag" "$(cat "$work/docker.log")" "DESKOS_IMAGE_TAG=old docker compose up -d --no-deps app"

setup
echo d1 > "$work/.deploy-id"
guard "" 0 d1
check "unconfirmed first deploy stops DeskOS" "$(cat "$work/docker.log")" "DESKOS_IMAGE_TAG=none docker compose down"

setup
echo d2 > "$work/.deploy-id"        # a newer deploy started after this guard; it is not confirmed yet
guard old 0 d1
check "guard of an older deploy leaves a newer deploy alone" "$(cat "$work/docker.log")" ""
check "it says why" "$(grep -c 'newer deploy' "$work/out.log")" "1"

echo "PASS $pass / FAIL $fail"
[ "$fail" = 0 ]
