#!/bin/bash
# .claude/hooks/on-stop.sh: Stop hook. In a cloud session, Claude may stop only when scripts/check.sh passes.
# A failed check sends Claude back with the output (exit 2). The 3rd failed check in a row lets Claude stop.
# If the hook can't keep its count safely, it lets Claude stop and says why, so it never loops.
# Canonical copy: every repo carries this file byte for byte. Tests: tests/stop-hook-test.sh <this file>.

# Only do this in a cloud session
[ "$CLAUDE_CODE_REMOTE" = "true" ] || exit 0

# stdout carries only the hook's one answer (fd 3, closed for the check); everything else goes to stderr
exec 3>&1 1>&2
key='' out='' lock='' locked='' fails='' links=''
say() { printf '{"systemMessage": "%s"}\n' "$1" >&3; exit 0; }   # let Claude stop, and say why
skip() { say "Stop hook skipped scripts/check.sh: $1"; }
cleanup() { [ -n "$out" ] && rm -f "$out"; [ -n "$locked" ] && rmdir "$lock"; }   # without rm, a 600 temp file stays
trap cleanup EXIT

# The check runs under your umask; the hook's own files are private (folder 700, files 600)
caller_umask=$(umask)
umask 077
unset CDPATH

# Go to the project's physical folder (./ stops a relative "-" from meaning $OLDPWD)
dir=$CLAUDE_PROJECT_DIR
[ -n "$dir" ] || skip "CLAUDE_PROJECT_DIR is not set"
case "$dir" in /*) ;; *) dir="./$dir" ;; esac
cd -P -- "$dir" 2>/dev/null || skip "the project folder can't be opened"
[ -f scripts/check.sh ] || skip "the project has no scripts/check.sh"

# Name the state by the SHA-256 of the project's exact path (the x keeps trailing newlines; then drop pwd's own)
project=$(pwd -P && printf x) || skip "the project path can't be resolved"
project=${project%x}
project=${project%?}
if command -v sha256sum >/dev/null 2>&1; then
  key=$(printf '%s' "$project" | sha256sum) || key=''
elif command -v shasum >/dev/null 2>&1; then
  key=$(printf '%s' "$project" | shasum -a 256) || key=''
else
  skip "neither sha256sum nor shasum is installed"
fi
key=${key%% *}
case "$key" in *[!0-9a-f]*|'') skip "hashing the project path failed" ;; esac
[ ${#key} -eq 64 ] || skip "hashing the project path failed"

# One private folder per user, in a temp folder others can't swap it out of
uid=$(id -u 2>/dev/null)
case "$uid" in *[!0-9]*|'') skip "the user id is unknown" ;; esac
tmp=${TMPDIR:-/tmp}
case "$tmp" in /*) ;; *) skip "TMPDIR is not an absolute path" ;; esac
case "$(ls -ldL -- "$tmp" 2>/dev/null)" in
  d????????[tT]*) ;;
  d???????w*) skip "TMPDIR is writable by everyone but not sticky" ;;
  d*) ;;
  *) skip "TMPDIR is not a folder" ;;
esac
state_dir="${tmp%/}/claude-stop-hook-$uid"
[ -d "$state_dir" ] || mkdir -m 700 "$state_dir" 2>/dev/null
{ [ -d "$state_dir" ] && [ ! -L "$state_dir" ] && [ -O "$state_dir" ] && chmod 700 "$state_dir"; } 2>/dev/null \
  || skip "its state folder is not a private folder you own"
tries="$state_dir/$key.tries"
lock="$state_dir/$key.lock"

# The counter, if there is one, must be a plain file you own with one link, forced to 600
counter_ok() {
  [ -e "$tries" ] || [ -L "$tries" ] || return 0
  [ -f "$tries" ] && [ ! -L "$tries" ] && [ -O "$tries" ] || return 1
  links=$(ls -ld -- "$tries" 2>/dev/null | { read -r _ n _; echo "$n"; })
  [ "$links" = 1 ] && chmod 600 "$tries" 2>/dev/null
}
# Read, update and reset the counter one run at a time; a lock over a minute old is left from a killed run
take_lock() {
  local n=0
  until mkdir "$lock" 2>/dev/null; do
    n=$((n + 1))
    if [ "$n" -ge 50 ]; then
      [ -n "$(find "$lock" -prune -mmin +1 2>/dev/null)" ] && rmdir "$lock" 2>/dev/null && mkdir "$lock" 2>/dev/null \
        && break
      return 1
    fi
    sleep 0.1
  done
  locked=1
}
reset() { [ ! -e "$tries" ] || { : > "$tries"; } 2>/dev/null; [ ! -s "$tries" ]; }

counter_ok || skip "its fail counter is not a plain private file"
out=$(mktemp "$state_dir/$key.XXXXXX" 2>/dev/null) || { out=''; skip "it can't write the check's output"; }

# Your checks pass, so Claude can stop
if (umask "$caller_umask" && exec bash scripts/check.sh 3>&-) > "$out" 2>&1 < /dev/null; then
  { take_lock && counter_ok && reset; } \
    || say "scripts/check.sh passed, but the Stop hook couldn't reset its fail counter, so a later failure may stop early"
  exit 0
fi

# Count this failure; if the count can't be kept, let Claude stop. The append runs in a subshell, so bash 3.2
# can't keep a failed write's text in its buffer and print it later with the JSON.
take_lock || say "scripts/check.sh failed, and the Stop hook couldn't lock its fail counter, so Claude stopped"
counter_ok && (echo fail >> "$tries") 2>/dev/null \
  || say "scripts/check.sh failed, and the Stop hook couldn't update its fail counter, so Claude stopped"
fails=$(wc -l 2>/dev/null < "$tries") || fails=''
fails=${fails// /}
case "$fails" in *[!0-9]*|''|0) say "scripts/check.sh failed, and the Stop hook couldn't read its fail counter, so Claude stopped" ;; esac

# Third failed check in a row, so let Claude stop
if [ "$fails" -ge 3 ]; then
  reset || say "scripts/check.sh failed 3 times in a row, so Claude stopped; the fail counter couldn't be reset, so the next failure will stop early"
  say "scripts/check.sh failed 3 times in a row, so Claude stopped with the checks still failing"
fi

# Show Claude what failed, and send it back
echo "scripts/check.sh failed (failure $fails of 3):"
tail -c 8000 "$out" | tail -n 80
echo "If a check is wrong or you can't reach something, don't work around it. Say what's blocking you."
printf 'Checks failed\n' >&3
exit 2
