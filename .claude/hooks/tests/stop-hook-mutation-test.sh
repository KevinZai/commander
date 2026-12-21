#!/bin/bash
# tests/stop-hook-mutation-test.sh: proves stop-hook-test.sh catches broken hooks.
# Usage: bash tests/stop-hook-mutation-test.sh path/to/on-stop.sh   (exit 0 = every mutant was caught)
# Each mutant is the hook with one deliberate bug. The suite must pass on the real hook and fail on every mutant.
# A mutant counts as caught only when the suite ran to its summary line with at least one failed case; a suite that
# stops early (a setup error) is an ERROR, and any ERROR makes this script fail.

[ -f "$1" ] || { echo "usage: bash $0 path/to/on-stop.sh" >&2; exit 2; }
unset CDPATH
TESTS=$(cd -P -- "$(dirname -- "$0")" && pwd -P) || exit 2
# One work folder, made by mktemp in the temp root with a fixed prefix; cleanup deletes only that folder
if [ -n "$TMPDIR" ]; then WORK=$(mktemp -d "$TMPDIR/stop-hook-mutants.XXXXXX") || exit 2
else WORK=$(mktemp -d "/tmp/stop-hook-mutants.XXXXXX") || exit 2; fi
WORK_ID=${WORK##*/stop-hook-mutants.}
cleanup() {
  case "$WORK_ID" in ''|*[!A-Za-z0-9]*) echo "stop-hook-mutation-test: not removing $WORK (unexpected name)" >&2; return ;; esac
  case "$WORK" in "${TMPDIR:-/tmp}/stop-hook-mutants.$WORK_ID") ;;
    *) echo "stop-hook-mutation-test: not removing $WORK (not in the temp root)" >&2; return ;; esac
  if [ -n "$TMPDIR" ]; then
    if [ -d "$TMPDIR/stop-hook-mutants.$WORK_ID" ] && [ ! -L "$TMPDIR/stop-hook-mutants.$WORK_ID" ]; then
      rm -rf "$TMPDIR/stop-hook-mutants.$WORK_ID"
    else echo "stop-hook-mutation-test: not removing $WORK (not a plain folder)" >&2; fi
  else
    if [ -d "/tmp/stop-hook-mutants.$WORK_ID" ] && [ ! -L "/tmp/stop-hook-mutants.$WORK_ID" ]; then
      rm -rf "/tmp/stop-hook-mutants.$WORK_ID"
    else echo "stop-hook-mutation-test: not removing $WORK (not a plain folder)" >&2; fi
  fi
}
trap cleanup EXIT
ORIG=$(cat "$1"; printf x)
ORIG=${ORIG%x}
CAUGHT=0
MISSED=0
ERRORS=0

# failed_count <file>: the failed count from the suite's summary line, only when it is the last line of the file
failed_count() {
  tail -n 1 "$1" | sed -n 's/^stop-hook-test: [0-9][0-9]* passed, \([0-9][0-9]*\) failed, [0-9][0-9]* skipped (.*)$/\1/p'
}

# mutant <name> <old text> <new text> [<old text> <new text> ...]: write the hook with each old text replaced
mutant() {
  local name=$1 text=$ORIG; shift
  while [ $# -ge 2 ]; do
    case "$text" in *"$1"*) ;; *) echo "ERROR $name: text not found: $1"; ERRORS=$((ERRORS + 1)); return ;; esac
    text=${text/"$1"/"$2"}
    shift 2
  done
  printf '%s' "$text" > "$WORK/$name.sh"
  bash "$TESTS/stop-hook-test.sh" "$WORK/$name.sh" > "$WORK/$name.out" 2>&1
  rc=$?
  f=$(failed_count "$WORK/$name.out")
  n=$(grep -c '^FAIL' "$WORK/$name.out")
  if [ "$rc" -eq 0 ]; then
    echo "MISS  $name: the suite still passed"; MISSED=$((MISSED + 1))
  elif [ "$rc" -eq 1 ] && [ -n "$f" ] && [ "$f" -ge 1 ] && [ "$n" = "$f" ]; then
    echo "caught $name: $n failing cases, e.g. $(grep -m 1 '^FAIL' "$WORK/$name.out" | cut -c7-70)"
    CAUGHT=$((CAUGHT + 1))
  else
    echo "ERROR $name: the suite did not finish with failed cases (exit $rc, summary failed [$f], FAIL lines $n): $(tail -n 1 "$WORK/$name.out")"
    ERRORS=$((ERRORS + 1))
  fi
}

if ! bash "$TESTS/stop-hook-test.sh" "$1" > "$WORK/real.out" 2>&1 || [ "$(failed_count "$WORK/real.out")" != 0 ]; then
  echo "the suite does not pass cleanly on the real hook; fix that first"; tail -3 "$WORK/real.out"; exit 1
fi
echo "real hook: $(tail -1 "$WORK/real.out")"

mutant limit-4 '"$fails" -ge 3' '"$fails" -ge 4'
mutant bad-json "printf '{\"systemMessage\": \"%s\"}\n'" "printf '{\"systemMessage\": \"%s\"\n'"
mutant fd3-open-for-check 'exec bash scripts/check.sh 3>&-' 'exec bash scripts/check.sh'
mutant check-not-run 'exec bash scripts/check.sh' 'exit 1'
mutant no-link-check '[ "$links" = 1 ]' 'true'
mutant no-lock 'until mkdir "$lock" 2>/dev/null; do' 'until true; do'
mutant silent-reset-failure \
  '|| say "scripts/check.sh passed, but the Stop hook couldn'"'"'t reset its fail counter, so a later failure may stop early"' '|| true'
mutant no-dot-prefix 'dir="./$dir"' 'dir="$dir"'
mutant logical-cd 'cd -P -- "$dir"' 'cd -- "$dir"'
mutant no-sticky-check 'skip "TMPDIR is writable by everyone but not sticky"' ':'
mutant uninitialized-key "key='' out=''" "out=''" 'skip "neither sha256sum nor shasum is installed"' ':'
mutant newline-stripped 'project=${project%?}' 'project=$(printf %s "$project")'
mutant check-umask-077 '(umask "$caller_umask" && exec bash' '(exec bash'
mutant no-symlink-refusal '[ -f "$tries" ] && [ ! -L "$tries" ]' '[ -f "$tries" ]'
mutant shared-log 'out=$(mktemp "$state_dir/$key.XXXXXX" 2>/dev/null) || { out='"''"'; skip "it can'"'"'t write the check'"'"'s output"; }' \
  'out="$tmp/check.log"'
mutant piped-count-read 'fails=$(wc -l 2>/dev/null < "$tries") || fails='"''" "fails=\$(wc -l 2>/dev/null < \"\$tries\" | tr -d ' ')"
mutant zero-count-accepted "*[!0-9]*|''|0)" "*[!0-9]*|'')"
mutant append-in-main-shell '(echo fail >> "$tries") 2>/dev/null' '{ echo fail >> "$tries"; } 2>/dev/null'
mutant stdout-not-isolated 'exec 3>&1 1>&2' 'exec 3>&1'
mutant silent-read-failure \
  'say "scripts/check.sh failed, and the Stop hook couldn'"'"'t read its fail counter, so Claude stopped"' 'exit 0'
mutant no-remote-gate '[ "$CLAUDE_CODE_REMOTE" = "true" ] || exit 0' ':'

echo "stop-hook-mutation-test: $CAUGHT caught, $MISSED missed, $ERRORS errors"
[ "$MISSED" -eq 0 ] && [ "$ERRORS" -eq 0 ]
