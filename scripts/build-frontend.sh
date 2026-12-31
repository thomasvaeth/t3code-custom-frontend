#!/usr/bin/env bash
set -euo pipefail

root_dir="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
# Change these together. The version also picks the folder in patches/. See "Update to a new T3 Code
# release" in the README.
t3code_version="0.1.18"
t3code_commit="54edf6af83e72fefa86c2977afdd762b9075101c"
keep_staging=false
if [[ "${1:-}" == "--keep-staging" ]]; then
  keep_staging=true
  shift
fi
if [[ $# -gt 1 || "${1:-}" == -* ]]; then
  printf 'Usage: %s [--keep-staging] [local-t3code-checkout]\n' "${0##*/}" >&2
  exit 2
fi
local_t3code_checkout="${1:-}"
vite_plus="${T3CODE_VP_BIN:-vp}"

if ! command -v "$vite_plus" >/dev/null 2>&1; then
  printf 'Vite+ is required. Set T3CODE_VP_BIN to the absolute path to vp or add vp to PATH.\n' >&2
  exit 1
fi

temp_dir="$(cd -- "${TMPDIR:-/tmp}" && pwd -P)"
build_dir="$(mktemp -d "$temp_dir/t3code-frontend-v$t3code_version.XXXXXX")"
source_dir="$build_dir/source"
dist_dir="$root_dir/dist"

cleanup() {
  if [[ "$keep_staging" == true ]]; then
    printf '\nStaged T3 Code source\n%s\n' "$source_dir"
  else
    rm -rf -- "$build_dir"
  fi
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

mkdir "$source_dir"

if [[ -n "$local_t3code_checkout" ]]; then
  git -C "$local_t3code_checkout" archive "$t3code_commit" | tar -xf - -C "$source_dir"
else
  curl -fLsS "https://codeload.github.com/pingdotgg/t3code/tar.gz/$t3code_commit" |
    tar -xzf - --strip-components=1 -C "$source_dir"
fi

(
  cd "$source_dir"
  export GIT_CEILING_DIRECTORIES="$build_dir"
  git apply "$root_dir/patches/t3code-v$t3code_version/"*.patch
  cp -R "$root_dir/frontend" apps/web/src/custom
  "$vite_plus" install --frozen-lockfile --filter '@t3tools/web...'
)

(
  cd "$source_dir/apps/web"
  T3CODE_WEB_SOURCEMAP=0 "$vite_plus" build --outDir "$build_dir/dist"
)

# Replace dist only after a complete build, so a failed build leaves the current one in place.
test -f "$build_dir/dist/index.html"
if [[ -e "$dist_dir" || -L "$dist_dir" ]]; then
  mv "$dist_dir" "$build_dir/previous-dist"
fi
mv "$build_dir/dist" "$dist_dir"
printf '\nCustom frontend folder\n%s\n' "$dist_dir"
