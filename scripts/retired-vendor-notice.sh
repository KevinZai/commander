#!/usr/bin/env bash
# retired-vendor-notice.sh <kit-dir>
# Vendors dropped for licence reasons (2026-12-02). An update removes their gitlinks, but git can leave the old
# folder on disk. This only reports such folders; it deletes nothing and prints no command. It stays quiet when
# .gitmodules cannot be read or when vendor/ is not a real folder inside the kit. Works with macOS bash 3.2.
export LC_ALL=C
kit="${1:?usage: retired-vendor-notice.sh <kit-dir>}"
[ -d "$kit/vendor" ] && [ ! -L "$kit/vendor" ] || exit 0
git config -f "$kit/.gitmodules" --get-regexp '^submodule\..*\.path$' >/dev/null 2>&1 || exit 0

# True when any submodule (whatever its name) has path value exactly $1. -z gives "key\nvalue\0" records,
# so names with spaces and values with newlines are read whole.
registered() {
  local rec
  while IFS= read -r -d '' rec; do
    [ "${rec#*$'\n'}" = "$1" ] && return 0
  done < <(git config -z -f "$kit/.gitmodules" --get-regexp '^submodule\..*\.path$' 2>/dev/null)
  return 1
}

for retired in claude-code-ultimate-guide mengto-skills ui-ux-pro-max-skill rtk; do
  leftover="$kit/vendor/$retired"
  [ -d "$leftover" ] && [ ! -L "$leftover" ] || continue
  registered "vendor/$retired" && continue
  printf '  vendor/%s is left over from an earlier version (removed for licence reasons; CC Commander no longer uses it).\n' "$retired"
  case "$leftover" in
    *[[:cntrl:]]*) printf '  You can delete that folder inside your CC Commander folder.\n\n' ;;
    *) printf '  You can delete this folder: %s\n\n' "$leftover" ;;
  esac
done
exit 0
