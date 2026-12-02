#!/usr/bin/env bash
# retired-vendor-notice.sh <kit-dir>
# Vendors dropped for licence reasons (2026-12-02). An update removes their gitlinks, but git can leave the old
# folder on disk. This only reports such folders; it deletes nothing and prints no command. It stays quiet when
# .gitmodules cannot be read or when vendor/ is not a real folder inside the kit.
kit="${1:?usage: retired-vendor-notice.sh <kit-dir>}"
[ -d "$kit/vendor" ] && [ ! -L "$kit/vendor" ] || exit 0
registered="$(git config -f "$kit/.gitmodules" --get-regexp '^submodule\..*\.path$' 2>/dev/null)" || exit 0
for retired in claude-code-ultimate-guide mengto-skills ui-ux-pro-max-skill; do
  leftover="$kit/vendor/$retired"
  [ -d "$leftover" ] && [ ! -L "$leftover" ] || continue
  # Compare the path value only: a submodule can have any name.
  printf '%s\n' "$registered" | sed 's/^[^ ]* //' | grep -qxF "vendor/$retired" && continue
  printf '  vendor/%s is left over from an earlier version (removed for licence reasons; CC Commander no longer uses it).\n' "$retired"
  printf '  You can delete this folder: %s\n\n' "$(printf '%s' "$leftover" | tr -d '\000-\037\177')"
done
exit 0
