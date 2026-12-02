#!/usr/bin/env bash
# vendor-strip-fonts.sh <repo-dir>: MIT-only policy for vendor checkouts.
# Vendor repos are MIT or Apache-2.0, but some carry demo font files under the SIL OFL (mengto-skills' Geist
# fonts). Commander never uses them, so every submodule is switched to a sparse checkout without font files, and
# the result is checked: the script exits 1 and names what is left when any font file remains in vendor/.
# Used by install-remote.sh and `ccc --update` (bin/kc.js).
set -u
repo="${1:?usage: vendor-strip-fonts.sh <repo-dir>}"
[[ -d "$repo/vendor" ]] || exit 0
status=0
# Only submodules under vendor/ are touched.
while IFS= read -r sub; do
  [[ -n "$sub" ]] || continue
  case "$sub" in vendor/*) ;; *) continue ;; esac
  [[ -e "$repo/$sub/.git" ]] || continue
  git -C "$repo/$sub" sparse-checkout set --no-cone "/*" "!*.[wW][oO][fF][fF]" "!*.[wW][oO][fF][fF]2" "!*.[tT][tT][fF]" "!*.[oO][tT][fF]" "!*.[eE][oO][tT]" >/dev/null 2>&1 \
    || { echo "  ! sparse checkout unavailable in $sub" >&2; status=1; }
done < <(git -C "$repo" config --file .gitmodules --get-regexp '^submodule\..*\.path$' 2>/dev/null | awk '{print $2}')
if ! left="$(find "$repo/vendor" -type f \( -iname '*.woff' -o -iname '*.woff2' -o -iname '*.ttf' -o -iname '*.otf' -o -iname '*.eot' \) -not -path '*/.git/*' 2>&1)"; then
  echo "  ! could not scan vendor/ for font files:" >&2; printf '%s\n' "$left" >&2; exit 1
fi
if [[ -n "$left" ]]; then
  echo "  ! $(printf '%s\n' "$left" | wc -l | tr -d ' ') font file(s) remain under vendor/; Commander does not use them, delete them by hand to keep the kit MIT-only:" >&2
  printf '    %s\n' "${left//$repo\//}" >&2
  exit 1
fi
exit "$status"
