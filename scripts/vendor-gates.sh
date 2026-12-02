# shellcheck shell=bash
# Shared gates for the vendor submodule workflows (.github/workflows/vendor-update.yml and
# .github/workflows/upstream-sync.yml). Sourced by bash; defines variables and functions only.
# Tests: tests/vendor-workflows.test.js.

# Held by policy: one submodule path that is never bumped automatically (see docs/UPSTREAMS.md).
# Empty: no submodule is held at present (claude-code-ultimate-guide, the last one, was removed
# on 2026-12-02). A value already in the environment is kept, which is how the tests set a hold.
VENDOR_HOLD="${VENDOR_HOLD:-}"

# Licence-like paths, matched case-insensitively against `git diff --name-only -z` paths:
# - a file named LICENSE, LICENCE, COPYING or NOTICE (optionally plural), alone or followed by
#   any extension or suffix after '.', '-' or '_' (LICENSE.html, LICENSE-MIT, NOTICE.md,
#   COPYING.LESSER). This errs towards holding: license-check.js is held too, licensed.md is not;
# - a prefixed name ending in one of those words plus at most one extension
#   (Font-LICENSE.txt, THREE-LICENSE.txt, foo_NOTICE);
# - any file under a licenses/ or licences/ directory;
# - a font licence named OFL, alone or prefixed (OFL.txt, ArsenalSC-OFL.txt, OFL-1.1.txt).
VENDOR_LICENCE_RE='(^|/)licen[cs]es?/|(^|/)(licen[cs]e|copying|notice)s?([._-][^/]*)?$|(^|/)[^/]*[-_](licen[cs]e|copying|notice)s?(\.[a-z0-9]+)?$|(^|/)([^/]*[-_])?ofl(-1\.1)?(\.[a-z0-9]+)?$'

# vendor_paths: print "<name><TAB><path>" for every submodule in .gitmodules. Records are read
# NUL-delimited, so a submodule name or path containing a space stays intact.
# Fails (non-zero) when .gitmodules cannot be read or lists no submodule, so a broken read
# can never look like "nothing to update".
vendor_paths() {
  local out rec key name
  out="$(
    git config -z -f .gitmodules --get-regexp '^submodule\..*\.path$' | {
      while IFS= read -r -d '' rec; do
        key="${rec%%$'\n'*}"
        name="${key#submodule.}"
        printf '%s\t%s\n' "${name%.path}" "${rec#*$'\n'}"
      done
    }
    exit "${PIPESTATUS[0]}"
  )" || {
    echo "vendor_paths: could not read submodule paths from .gitmodules" >&2
    return 1
  }
  if [ -z "$out" ]; then
    echo "vendor_paths: .gitmodules lists no submodules" >&2
    return 1
  fi
  printf '%s\n' "$out"
}

# vendor_gate <path> <old-sha> <new-sha>: decide whether a bump may be taken.
#   0  fast-forward of the pin with no licence-file change
#   10 not a fast-forward of the pin
#   11 licence files changed (their paths are printed on stdout)
#   2  git could not answer (missing objects, failed diff): treat as an error, never as clean
vendor_gate() {
  local path="$1" old="$2" new="$3" rc=0 changed licence
  git -C "$path" merge-base --is-ancestor "$old" "$new" || rc=$?
  case "$rc" in
    0) ;;
    1) return 10 ;;
    *) return 2 ;;
  esac
  # -z: raw paths. Without it git quotes a path with non-ASCII or special characters
  # ("caf\303\251/LICENSE"), and the closing quote would defeat the end-anchored pattern.
  changed="$(
    git -C "$path" diff --no-renames --name-only -z "$old" "$new" | tr '\0' '\n'
    exit "${PIPESTATUS[0]}"
  )" || return 2
  licence="$(printf '%s\n' "$changed" | grep -iE "$VENDOR_LICENCE_RE" || true)"
  if [ -n "$licence" ]; then
    printf '%s\n' "$licence"
    return 11
  fi
  return 0
}

# vendor_tree_matches <expected-paths> [<since-sha>]: check that the superproject holds exactly
# the reported bumps. With <since-sha>, the gitlinks committed since then must equal the list and
# nothing may be staged or modified; without it, the unstaged gitlink changes must equal the list
# and nothing may be staged. Untracked files fail in both modes, because the PR step commits
# them too. <expected-paths> is newline-separated.
vendor_tree_matches() {
  local expected actual untracked
  expected="$(printf '%s\n' "$1" | sed '/^$/d' | sort)"
  untracked="$(git ls-files --others --exclude-standard)" || return 1
  [ -z "$untracked" ] || return 1
  if [ -n "${2:-}" ]; then
    git diff --quiet || return 1
    git diff --cached --quiet || return 1
    actual="$(git diff --name-only "$2" HEAD | sort)" || return 1
  else
    git diff --cached --quiet || return 1
    actual="$(git diff --name-only | sort)" || return 1
  fi
  [ "$actual" = "$expected" ]
}
