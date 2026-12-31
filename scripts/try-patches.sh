#!/usr/bin/env bash
set -euo pipefail

# Shows which patches fit another T3 Code version. It works in a temporary folder and changes nothing
# else. It fails if a patch doesn't fit, so a scheduled check can use it.
if [[ $# -ne 1 || "$1" == -* ]]; then
  printf 'Usage: %s <T3 Code tag or branch, such as v0.1.19>\n' "${0##*/}" >&2
  exit 2
fi

root_dir="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
patches=("$root_dir"/patches/*/*.patch)
source_dir="$(mktemp -d)"
trap 'rm -rf -- "$source_dir"' EXIT
cd "$source_dir"
# In a Git hook, these variables point to the repository that runs it, which must stay as it is.
unset $(git rev-parse --local-env-vars)

# Lists the T3 Code files that patches change, without the files that they add.
changed_files() {
  sed -n 's|^--- a/||p' "$@"
}

# Download only the files that the patches need: as they are in this version, and as they were when
# each patch was made. All of T3 Code would take ten times as long. Without "noop", GitHub leaves out
# files that it assumes are already here.
git clone --quiet --depth 1 --filter=blob:none --no-checkout --branch "$1" \
  https://github.com/pingdotgg/t3code.git .
{
  changed_files "${patches[@]}" | xargs git ls-tree --object-only HEAD --
  sed -nE '/^index 0{40}/d; s/^index ([0-9a-f]{40}).*/\1/p' "${patches[@]}"
} | sort -u | git -c fetch.negotiationAlgorithm=noop fetch --quiet --stdin origin

exit_code=0
for patch in "${patches[@]}"; do
  problems=""
  apply=(git apply --3way)
  # Start over from the version's list of files. Git writes the files that it needs from there.
  git rm -r --force --quiet --ignore-unmatch .
  git read-tree HEAD
  while IFS= read -r file; do
    if [[ -z "$(git ls-files -- "$file")" ]]; then
      # Git refuses the whole patch if one of its files is missing, so try the others without it.
      problems+="  missing in this version: $file"$'\n'
      apply+=("--exclude=$file")
    fi
  done < <(changed_files "$patch")

  if ! message="$("${apply[@]}" "$patch" 2>&1)"; then
    conflicted="$(git ls-files --unmerged | cut -f 2 | sort -u)"
    if [[ -z "$conflicted" ]]; then
      problems+="$message"$'\n'
    else
      while IFS= read -r file; do
        problems+="  conflicts in $file: $(grep -c '^<<<<<<< ' "$file" || true)"$'\n'
      done <<<"$conflicted"
    fi
  fi

  if [[ -z "$problems" ]]; then
    printf '%s fits\n' "${patch#"$root_dir/patches/"}"
  else
    printf "%s doesn't fit\n%s" "${patch#"$root_dir/patches/"}" "$problems"
    exit_code=1
  fi
done
exit "$exit_code"
