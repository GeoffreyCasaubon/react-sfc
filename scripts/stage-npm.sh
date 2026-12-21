#!/usr/bin/env bash
set -euo pipefail

dir=${1:?Usage: bash scripts/stage-npm.sh /path/to/packed/tarballs}
registry=https://registry.npmjs.org
if [[ ${GITHUB_ACTIONS:-} != true || ${GITHUB_REF:-} != refs/heads/main ||
      -z ${ACTIONS_ID_TOKEN_REQUEST_URL:-} ]]; then
  echo "Staging requires the trusted GitHub Actions job on main." >&2
  exit 1
fi

# Resolve and check every candidate first. An absent npm package must be
# bootstrapped interactively; fail before staging any of the packages.
shopt -s nullglob
archives=()
for suffix in core cli typescript-plugin vite-plugin webpack-loader prettier-plugin oxlint; do
  name="@g-casau/rsfc-$suffix"
  pair=("$dir"/g-casau-rsfc-"$suffix"-[0-9]*.tgz)
  if [[ ${#pair[@]} -ne 1 ]]; then
    echo "Expected one tarball for $name." >&2
    exit 1
  fi
  tarball=${pair[0]}
  manifest=$(tar -xOzf "$tarball" package/package.json)
  version=$(jq -er --arg name "$name" '
    select(.name == $name and .private != true)
    | .version | select(test("^[0-9]+\\.[0-9]+\\.[0-9]+$") and . != "0.0.0")
  ' <<<"$manifest")
  if [[ ${PLUGINS_STAGED_LOCALLY:-false} == true &&
        ( "$suffix" == prettier-plugin || "$suffix" == oxlint ) ]]; then
    echo "Skipping $name@$version as explicitly marked staged locally."
    continue
  fi
  if ! versions=$(npm view "$name" versions --json --registry="$registry"); then
    echo "Cannot read $name on npm. Check registry access or bootstrap a new package before retrying." >&2
    exit 1
  fi
  if ! jq -e 'type == "array" or type == "string"' <<<"$versions" >/dev/null; then
    echo "Could not validate registry versions for $name." >&2
    exit 1
  fi
  if jq -e --arg version "$version" '(if type == "array" then . else [.] end) | index($version) != null' <<<"$versions" >/dev/null; then
    echo "$name@$version is already public; skipping."
    continue
  fi
  archives+=("$tarball")
done
if [[ ${#archives[@]} -eq 0 ]]; then
  echo 'No new versions to stage.'
fi
for tarball in "${archives[@]}"; do
  npm stage publish "$tarball" --access public --registry="$registry"
done
