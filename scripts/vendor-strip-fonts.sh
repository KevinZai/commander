#!/usr/bin/env bash
# vendor-strip-fonts.sh <repo-dir>: MIT-only policy for vendor checkouts.
# Vendor repos are MIT or Apache-2.0, but some carry demo font files under the SIL OFL (mengto-skills' Geist
# fonts). Commander never uses them, so every submodule is switched to a sparse checkout without font files, and
# the result is checked: the script exits 1 and names what is left when any font file remains in vendor/.
# Used by install-remote.sh and `ccc --update` (bin/kc.js).
set -u
repo="${1:?usage: vendor-strip-fonts.sh <repo-dir>}"
[[ -d "$repo/vendor" ]] || exit 0
git -C "$repo" submodule foreach --quiet --recursive \
  'git sparse-checkout set --no-cone "/*" "!*.[wW][oO][fF][fF]" "!*.[wW][oO][fF][fF]2" "!*.[tT][tT][fF]" "!*.[oO][tT][fF]" "!*.[eE][oO][tT]" >/dev/null 2>&1 || echo "  ! sparse checkout unavailable in $displaypath" >&2' || true
left="$(find "$repo/vendor" -type f \( -iname '*.woff' -o -iname '*.woff2' -o -iname '*.ttf' -o -iname '*.otf' -o -iname '*.eot' \) -not -path '*/.git/*' 2>/dev/null)"
if [[ -n "$left" ]]; then
  echo "  ! $(printf '%s\n' "$left" | wc -l | tr -d ' ') font file(s) remain under vendor/ (git too old for sparse checkout?). Commander does not use them; delete them by hand if you keep the kit MIT-only." >&2
  exit 1
fi
exit 0
