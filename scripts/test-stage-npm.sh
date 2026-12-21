#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
mkdir "$tmp/bin" "$tmp/tarballs" "$tmp/package"
export PATH="$tmp/bin:$PATH" STAGED="$tmp/staged"
cat > "$tmp/bin/npm" <<'MOCK'
#!/usr/bin/env bash
set -eu
case "$1" in
  view)
    if [[ "$2" = "${MISSING_PACKAGE:-}" ]]; then exit 1; fi
    if [[ "$2" = @g-casau/rsfc-core ]]; then echo '["1.2.0"]'
    else echo '["0.0.0-stage"]'; fi
    ;;
  stage)
    test "$2" = publish
    printf '%s\n' "$(basename "$3")" >> "$STAGED"
    ;;
  *) exit 98 ;;
esac
MOCK
chmod +x "$tmp/bin/npm"
for name in core cli typescript-plugin vite-plugin webpack-loader prettier-plugin oxlint; do
  printf '{"name":"@g-casau/rsfc-%s","version":"1.2.0"}\n' "$name" > "$tmp/package/package.json"
  tar -czf "$tmp/tarballs/g-casau-rsfc-$name-1.2.0.tgz" -C "$tmp" package
done

if GITHUB_ACTIONS=false bash scripts/stage-npm.sh "$tmp/tarballs"; then
  echo 'Expected the CI guard to reject.' >&2; exit 1
fi
test ! -e "$STAGED"
export GITHUB_ACTIONS=true GITHUB_REF=refs/heads/main ACTIONS_ID_TOKEN_REQUEST_URL=mock
if MISSING_PACKAGE=@g-casau/rsfc-oxlint bash scripts/stage-npm.sh "$tmp/tarballs"; then
  echo 'Expected preflight to reject before any stage call.' >&2; exit 1
fi
test ! -e "$STAGED"
bash scripts/stage-npm.sh "$tmp/tarballs"
test "$(wc -l < "$STAGED")" -eq 6
! grep -q '^g-casau-rsfc-core-' "$STAGED"
rm "$STAGED"
PLUGINS_STAGED_LOCALLY=true MISSING_PACKAGE=@g-casau/rsfc-oxlint \
  bash scripts/stage-npm.sh "$tmp/tarballs"
test "$(wc -l < "$STAGED")" -eq 4
! grep -Eq '^g-casau-rsfc-(core|prettier-plugin|oxlint)-' "$STAGED"
rm "$STAGED"
if PLUGINS_STAGED_LOCALLY=true MISSING_PACKAGE=@g-casau/rsfc-cli \
    bash scripts/stage-npm.sh "$tmp/tarballs"; then
  echo 'Expected a missing non-plugin to block the whole batch.' >&2; exit 1
fi
test ! -e "$STAGED"
echo 'Staging guards and preflight passed (mock npm; no registry writes).'
