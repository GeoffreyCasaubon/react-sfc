#!/usr/bin/env bash
set -euo pipefail

out=${1:?Usage: bash scripts/pack-npm.sh /absolute/output/directory}
mkdir -p "$out"
out=$(cd "$out" && pwd)
if compgen -G "$out/*.tgz" >/dev/null; then
  echo "Use an empty artifact directory: $out" >&2
  exit 1
fi
cd "$(dirname "$0")/.."
# Keep the private VS Code extension out of npm.
for package in core cli typescript-plugin vite-plugin webpack-loader prettier-plugin oxlint; do
  pnpm --dir "packages/$package" pack --pack-destination "$out"
done
