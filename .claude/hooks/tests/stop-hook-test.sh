#!/bin/bash
# tests/stop-hook-test.sh: regression tests for the Claude Code Stop hook.
# Usage: bash tests/stop-hook-test.sh path/to/.claude/hooks/on-stop.sh   (exit 0 = all passed)
# Each case builds throwaway projects whose scripts/check.sh is a stub that passes or fails on demand and
# records each run, then runs the real hook with a clean environment and a private TMPDIR under one mktemp
# folder. Nothing here runs a real check or touches the checkout. Plain bash 3.2+; macOS and Linux.

[ -f "$1" ] || { echo "usage: bash $0 path/to/on-stop.sh" >&2; exit 2; }
unset CDPATH
# This script, by absolute path, so CODEX5-1 can run it again from another folder
case "$0" in /*) SELF=$0 ;; *) SELF=$PWD/$0 ;; esac
# Resolve the hook's folder physically, the way the OS opens the file: in dir/link/../on-stop.sh the .. leaves the
# link's target, not dir. The filename is kept exactly as given. A relative folder gets ./ so one named - is not OLDPWD.
case "$1" in */*) HOOK_DIR=${1%/*}; HOOK_NAME=${1##*/} ;; *) HOOK_DIR=.; HOOK_NAME=$1 ;; esac
[ -n "$HOOK_DIR" ] || HOOK_DIR=/
case "$HOOK_DIR" in /*) ;; *) HOOK_DIR=./$HOOK_DIR ;; esac
HOOK_DIR=$(cd -P -- "$HOOK_DIR" && pwd -P && printf x) || exit 2
HOOK_DIR=${HOOK_DIR%?x}
case "$HOOK_DIR" in /) HOOK=/$HOOK_NAME ;; *) HOOK=$HOOK_DIR/$HOOK_NAME ;; esac
# STOP_HOOK_SHOW_PATH=1 prints the resolved hook and runs no tests; it exits 3, so it can never pass as a test run
if [ "$STOP_HOOK_SHOW_PATH" = 1 ]; then printf 'hook=%s\n' "$HOOK"; exit 3; fi
SYS_PATH=/usr/bin:/bin:/usr/sbin:/sbin # cp-secret-ok
UID_NOW=$(id -u)
# One work folder, made by mktemp in the temp root with a fixed prefix; cleanup deletes only that folder
if [ -n "$TMPDIR" ]; then WORK=$(mktemp -d "$TMPDIR/stop-hook-test.XXXXXX") || exit 2
else WORK=$(mktemp -d "/tmp/stop-hook-test.XXXXXX") || exit 2; fi
WORK_ID=${WORK##*/stop-hook-test.}
WORK_MADE=$WORK
cleanup() {
  case "$WORK_ID" in ''|*[!A-Za-z0-9]*) echo "stop-hook-test: not removing $WORK_MADE (unexpected name)" >&2; return ;; esac
  case "$WORK_MADE" in "${TMPDIR:-/tmp}/stop-hook-test.$WORK_ID") ;;
    *) echo "stop-hook-test: not removing $WORK_MADE (not in the temp root)" >&2; return ;; esac
  if [ -n "$TMPDIR" ]; then
    if [ -d "$TMPDIR/stop-hook-test.$WORK_ID" ] && [ ! -L "$TMPDIR/stop-hook-test.$WORK_ID" ]; then
      chmod -R u+rwx "$TMPDIR/stop-hook-test.$WORK_ID" 2>/dev/null
      rm -rf "$TMPDIR/stop-hook-test.$WORK_ID"
    else echo "stop-hook-test: not removing $WORK_MADE (not a plain folder)" >&2; fi
  else
    if [ -d "/tmp/stop-hook-test.$WORK_ID" ] && [ ! -L "/tmp/stop-hook-test.$WORK_ID" ]; then
      chmod -R u+rwx "/tmp/stop-hook-test.$WORK_ID" 2>/dev/null
      rm -rf "/tmp/stop-hook-test.$WORK_ID"
    else echo "stop-hook-test: not removing $WORK_MADE (not a plain folder)" >&2; fi
  fi
}
trap cleanup EXIT
WORK=$(cd -- "$WORK" && pwd -P) || exit 2
# STOP_HOOK_PATH_PREFIX=/dir[:/dir] puts tools (e.g. GNU coreutils) first on the hook's PATH
[ -n "$STOP_HOOK_PATH_PREFIX" ] && SYS_PATH="$STOP_HOOK_PATH_PREFIX:$SYS_PATH"
# STOP_HOOK_BASH=/path/to/bash runs the hook with that bash instead of the system one
if [ -n "$STOP_HOOK_BASH" ]; then
  mkdir "$WORK/.bash" && ln -s "$STOP_HOOK_BASH" "$WORK/.bash/bash" && SYS_PATH="$WORK/.bash:$SYS_PATH"
fi
echo "hook runs with: $(PATH=$SYS_PATH bash -c 'echo "$BASH_VERSION"')"
PASSED=0
FAILED=0
SKIPPED=0
SKIP_MSG='Stop hook skipped scripts/check.sh: '
THIRD='scripts/check.sh failed 3 times in a row, so Claude stopped with the checks still failing'

# ---------- helpers ----------
check() { # check <status> <name> <detail shown on failure>
  if [ "$1" -eq 0 ]; then PASSED=$((PASSED + 1)); echo "ok    $2"
  else FAILED=$((FAILED + 1)); echo "FAIL  $2: $3"; fi
}
skip() { SKIPPED=$((SKIPPED + 1)); echo "skip  $1: $2"; }

sha() { # SHA-256 of the exact bytes of $1
  if command -v sha256sum >/dev/null 2>&1; then printf '%s' "$1" | sha256sum | cut -d ' ' -f 1
  else printf '%s' "$1" | shasum -a 256 | cut -d ' ' -f 1; fi
}
mode() { stat -c %a "$1" 2>/dev/null || stat -f %Lp "$1"; }

STUB='#!/bin/bash
echo "stub check output"
echo run >> calls
exit "$(cat result)"
'

new_case() { # new_case <name>: a fresh folder with its own TMPDIR
  CASE="$WORK/$1"
  STATE="$CASE/state"
  SD="$STATE/claude-stop-hook-$UID_NOW"
  mkdir -p "$STATE"
}

project() { # project <path> <result>: a project whose check exits <result> and records each run in ./calls
  mkdir -p "$1/scripts"
  printf '%s' "$STUB" > "$1/scripts/check.sh"
  echo "$2" > "$1/result"
}

calls() { if [ -f "$1/calls" ]; then wc -l < "$1/calls" | tr -d ' '; else echo 0; fi; }
tries() { if [ -f "$SD/$(sha "$1").tries" ]; then wc -l < "$SD/$(sha "$1").tries" | tr -d ' '; else echo 0; fi; }

# run <project> [NAME=VALUE | -NAME ...]: run the hook; -NAME drops NAME from the environment.
# Sets RC (124 = timed out after 20s), OUT and ERR (file paths). Runs under umask 022.
run() {
  local proj=$1 a i n; shift
  local envs=("PATH=$SYS_PATH" "TMPDIR=$STATE" "CLAUDE_CODE_REMOTE=true" "CLAUDE_PROJECT_DIR=$proj")
  for a in "$@"; do
    case "$a" in
      -*=*) envs+=("$a") ;;
      -*) n=${a#-}; for i in "${!envs[@]}"; do case "${envs[$i]}" in "$n="*) unset 'envs[i]' ;; esac; done ;;
      *) envs+=("$a") ;;
    esac
  done
  OUT="$CASE/out"; ERR="$CASE/err"
  ( cd "$CASE" && umask 022 && exec env -i "${envs[@]}" bash "$HOOK" ) > "$OUT" 2> "$ERR" < /dev/null &
  local pid=$! t=0
  while kill -0 "$pid" 2>/dev/null && [ "$t" -lt 200 ]; do sleep 0.1; t=$((t + 1)); done
  if kill -0 "$pid" 2>/dev/null; then kill -9 "$pid" 2>/dev/null; wait "$pid" 2>/dev/null; RC=124; return; fi
  wait "$pid"; RC=$?
}

# steps <n> <project>: n runs; prints "exit:counter" for each, e.g. "2:1 2:2 0:0"
steps() {
  local n=$1 proj=$2 out="" k
  for ((k = 0; k < n; k++)); do run "$proj"; out+="$RC:$(tries "$proj") "; done
  echo "${out% }"
}

# The last run let Claude stop with exactly one valid JSON line whose message is exactly $1
said_exactly() {
  [ "$RC" -eq 0 ] && [ "$(wc -l < "$OUT" | tr -d ' ')" = 1 ] \
    && grep -q '^{"systemMessage": "[^"\\]*"}$' "$OUT" && [ "$(cat "$OUT")" = "{\"systemMessage\": \"$1\"}" ]
}
# ... or one valid JSON line whose message starts with $1
said_start() {
  [ "$RC" -eq 0 ] && [ "$(wc -l < "$OUT" | tr -d ' ')" = 1 ] \
    && grep -q '^{"systemMessage": "[^"\\]*"}$' "$OUT" && case "$(cat "$OUT")" in "{\"systemMessage\": \"$1"*) ;; *) false ;; esac
}
skipped() { said_start "$SKIP_MSG"; }
sent_back() { [ "$RC" -eq 2 ] && [ "$(cat "$OUT")" = "Checks failed" ] && grep -q "stub check output" "$ERR"; }
state_files() { if [ -d "$SD" ]; then (cd "$SD" && ls -A); fi; }
said() { cat "$OUT"; }

# ---------- the 7 original cases ----------
new_case ac1; p="$CASE/local"; project "$p" 1; r=""
for env in -CLAUDE_CODE_REMOTE CLAUDE_CODE_REMOTE=false CLAUDE_CODE_REMOTE=; do run "$p" "$env"; r+="$RC:$(wc -c < "$OUT" | tr -d ' ') "; done
[ "$r,$(calls "$p"),$(ls -A "$STATE")" = "0:0 0:0 0:0 ,0," ]
check $? "AC-1 a local session skips the check and writes nothing" "got [$r], calls $(calls "$p"), state [$(ls -A "$STATE")]"

new_case ac2; p="$CASE/pass"; project "$p" 0; run "$p"
[ "$RC,$(wc -c < "$OUT" | tr -d ' '),$(calls "$p"),$(state_files)" = "0,0,1," ]
check $? "AC-2 a cloud pass exits 0 silently after one run and leaves no files" \
  "rc $RC, stdout $(wc -c < "$OUT"), calls $(calls "$p"), files [$(state_files)]"

new_case ac3; p="$CASE/fail"; project "$p" 1
run "$p"; r="$RC:$(tries "$p")"; sent_back && grep -q "failure 1 of 3" "$ERR" && r+="+msg"
run "$p"; r+=" $RC:$(tries "$p")"; sent_back && grep -q "failure 2 of 3" "$ERR" && r+="+msg"
run "$p"; r+=" $RC:$(tries "$p")"; said_exactly "$THIRD" && r+="+msg"
run "$p"; r+=" $RC:$(tries "$p")"
[ "$r,$(calls "$p")" = "2:1+msg 2:2+msg 0:0+msg 2:1,4" ]
check $? "AC-3 failures 1-2 send Claude back, failure 3 lets it stop (exact JSON), then it starts over" "got [$r], calls $(calls "$p")"

new_case ac4; p="$CASE/reset"; project "$p" 1
r="$(steps 2 "$p")"; echo 0 > "$p/result"; r+=" / $(steps 1 "$p")"; echo 1 > "$p/result"; r+=" / $(steps 3 "$p")"
[ "$r,$(calls "$p")" = "2:1 2:2 / 0:0 / 2:1 2:2 0:0,6" ]
check $? "AC-4 a pass resets the counter" "got [$r] calls $(calls "$p")"

new_case ac5; a="$CASE/a"; b="$CASE/b"; project "$a" 1; project "$b" 1
r="$(steps 2 "$a") / $(steps 1 "$b") / $(steps 1 "$a")"
echo 0 > "$b/result"; r+=" / $(steps 1 "$b")"; echo 1 > "$b/result"; r+=" / $(steps 3 "$b")"
[ "$r" = "2:1 2:2 / 2:1 / 0:0 / 0:0 / 2:1 2:2 0:0" ]
check $? "AC-5 two projects keep separate counters" "got [$r]"

new_case ac5b; a="$CASE/project-40d16f315862"; b="$CASE/project-f138f089f215"; project "$a" 1; project "$b" 1
ca=$(printf '%s' "$a" | cksum); cb=$(printf '%s' "$b" | cksum)
r="$(steps 2 "$a") / $(steps 1 "$b") / $(steps 1 "$a") / $(steps 1 "$b")"
[ "$r" = "2:1 2:2 / 2:1 / 0:0 / 2:2" ]
check $? "AC-5b paths with the same cksum stay separate" "got [$r] (cksums $ca / $cb)"

new_case ac8; p="$CASE/private"; project "$p" 1; run "$p"
m="$(mode "$SD") $(mode "$SD/$(sha "$p").tries")"
[ "$RC $m,$(state_files)" = "2 700 600,$(sha "$p").tries" ]
check $? "AC-8 under umask 022 the folder is 700, the counter 600, and nothing else is left" "rc $RC, modes [$m] files [$(state_files)]"

# ---------- the Codex findings, round 1 ----------
new_case triesdir; p="$CASE/p"; project "$p" 1; mkdir -p "$SD/$(sha "$p").tries"; run "$p"
skipped && [ "$(calls "$p")" = 0 ]
check $? "CODEX-1 an unusable .tries path lets Claude stop with a message" "rc $RC [$(said)]"

new_case old644; p="$CASE/p"; project "$p" 1; mkdir -m 700 "$SD"
k=$(sha "$p"); echo fail > "$SD/$k.tries"; chmod 644 "$SD/$k.tries"; run "$p"
[ "$RC $(mode "$SD/$k.tries") $(tries "$p")" = "2 600 2" ]
check $? "CODEX-2 an existing 0644 counter is forced to 600" "rc $RC, mode $(mode "$SD/$k.tries")"

new_case newline; a="$CASE/nl"; b="$CASE/nl
"; project "$a" 1; project "$b" 1
r="$(steps 2 "$a") / $(steps 1 "$b")"; f=""; [ -f "$SD/$(sha "$b").tries" ] && f=keyed
[ "$r $f" = "2:1 2:2 / 2:1 keyed" ]
check $? "CODEX-3 paths that differ by a trailing newline keep separate state" "got [$r] [$f]"

# ---------- the Codex findings, round 2 ----------
new_case hardlink; p="$CASE/p"; project "$p" 1; mkdir -m 700 "$SD"; : > "$SD/other"; ln "$SD/other" "$SD/$(sha "$p").tries"
run "$p"; skipped && [ "$(calls "$p")" = 0 ]
check $? "CODEX2-1 a counter with more than one link is refused" "rc $RC [$(said)] calls $(calls "$p")"

new_case barrier; p="$CASE/p"; project "$p" 1; mkdir -m 700 "$SD"; printf 'fail\nfail\n' > "$SD/$(sha "$p").tries"
cat > "$p/scripts/check.sh" <<'EOF'
#!/bin/bash
echo "stub check output"
echo run >> calls
: > "arrived.$$"
i=0
while [ "$(ls arrived.* | wc -l)" -lt "$(cat want)" ] && [ "$i" -lt 100 ]; do sleep 0.1; i=$((i + 1)); done
exit 1
EOF
bg_runs() { # bg_runs <n>: n hook runs at once; their checks wait for each other. Sets R to the sorted exits.
  local k
  echo "$1" > "$p/want"; rm -f "$p"/arrived.*
  for ((k = 1; k <= $1; k++)); do
    ( cd "$CASE" && umask 022 && env -i "PATH=$SYS_PATH" "TMPDIR=$STATE" CLAUDE_CODE_REMOTE=true \
        "CLAUDE_PROJECT_DIR=$p" bash "$HOOK" > "$CASE/out$k" 2> "$CASE/err$k" < /dev/null; echo $? > "$CASE/rc$k" ) &
  done
  wait
  R=$(cat "$CASE"/rc* | sort | tr '\n' ' '); rm -f "$CASE"/rc*
  for ((k = 1; k <= $1; k++)); do
    case "$(cat "$CASE/out$k")" in "Checks failed"|"{\"systemMessage\": \"$THIRD\"}") ;; *) R+="bad-output-$k " ;; esac
  done
}
bg_runs 2; r="$R/$(tries "$p")"
rm -f "$SD/$(sha "$p").tries"; bg_runs 6; r+=" $R/$(tries "$p")/$(calls "$p")"
[ "$r" = "0 2 /1 0 0 2 2 2 2 /0/8" ]
check $? "CODEX2-2 concurrent failures count once each: 2 seeded + 2 at once = one stop; 6 at once = two stops" "got [$r]"

new_case resetfail; p="$CASE/p"; project "$p" 1
r="$(steps 2 "$p")"; k="$SD/$(sha "$p").tries"
printf '#!/bin/bash\necho run >> calls\nln "%s" extra-link\nexit 0\n' "$k" > "$p/scripts/check.sh"
run "$p"; said_exactly "scripts/check.sh passed, but the Stop hook couldn't reset its fail counter, so a later failure may stop early"
[ "$? $r $(calls "$p") $(tries "$p")" = "0 2:1 2:2 3 2" ]
check $? "CODEX2-3 a reset that fails after a pass is reported, not silent (portable: the check hard-links the counter)" \
  "got [$r] rc $RC [$(said)] calls $(calls "$p")"

new_case nohash; a="$CASE/a"; b="$CASE/b"; project "$a" 1; project "$b" 1; mkdir -p "$CASE/bin" "$CASE/badbin"
for t in bash env cat id mkdir chmod wc tr tail rm rmdir cut ls mktemp find sleep; do
  ln -s "$(command -v "$t")" "$CASE/bin/$t"; ln -s "$(command -v "$t")" "$CASE/badbin/$t"
done
printf '#!/bin/sh\nexit 1\n' > "$CASE/badbin/sha256sum"; chmod 755 "$CASE/badbin/sha256sum"
hex=0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef
run "$a" "PATH=$CASE/bin" "key=$hex"; said_exactly "${SKIP_MSG}neither sha256sum nor shasum is installed"; g1=$?
run "$b" "PATH=$CASE/bin" "key=$hex"; said_exactly "${SKIP_MSG}neither sha256sum nor shasum is installed"; g2=$?
run "$a" "PATH=$CASE/badbin" "key=$hex"; said_exactly "${SKIP_MSG}hashing the project path failed"; g3=$?
[ "$g1 $g2 $g3,$(calls "$a"),$(calls "$b"),$(state_files)" = "0 0 0,0,0," ]
check $? "CODEX2-4 no hasher or a failing hasher is refused, even with an inherited key" "got [$g1 $g2 $g3] [$(said)]"

new_case dash; p="$CASE/-"; project "$p" 0; project "$CASE/decoy" 0; run "-" "OLDPWD=$CASE/decoy"
[ "$RC,$(wc -c < "$OUT" | tr -d ' '),$(calls "$p"),$(calls "$CASE/decoy")" = "0,0,1,0" ]
check $? "CODEX2-5 a project path of - is a folder, not \$OLDPWD" "rc $RC stdout [$(said)] calls $(calls "$p") decoy $(calls "$CASE/decoy")"

new_case dotdot; project "$CASE/a" 0; project "$CASE" 0; mkdir -p "$CASE/a/real"; ln -s "$CASE/a/real" "$CASE/link"
run "$CASE/link/.."
[ "$RC,$(calls "$CASE/a"),$(calls "$CASE")" = "0,1,0" ]
check $? "CODEX2-6 link/.. resolves physically" "rc $RC calls physical $(calls "$CASE/a") logical $(calls "$CASE")"

new_case wwtmp; p="$CASE/p"; project "$p" 0; chmod 777 "$STATE"; run "$p"
said_exactly "${SKIP_MSG}TMPDIR is writable by everyone but not sticky"; g=$?
chmod 1777 "$STATE"; run "$p"
[ "$g $RC $(calls "$p")" = "0 0 1" ]
check $? "CODEX2-7 a world-writable TMPDIR is refused unless sticky" "got [$g $RC] calls $(calls "$p")"

# ---------- edge cases ----------
new_case nodir; p="$CASE/p"; project "$p" 1; run "$p" -CLAUDE_PROJECT_DIR
said_exactly "${SKIP_MSG}CLAUDE_PROJECT_DIR is not set"
check $? "E01 CLAUDE_PROJECT_DIR unset: stop with a message" "rc $RC [$(said)]"
run "$CASE/missing"
said_exactly "${SKIP_MSG}the project folder can't be opened" && [ -z "$(ls -A "$STATE")" ]
check $? "E02 project folder missing: stop with a message, no state" "rc $RC [$(said)] [$(ls -A "$STATE")]"

new_case nocheck; p="$CASE/p"; mkdir -p "$p"; run "$p"
said_exactly "${SKIP_MSG}the project has no scripts/check.sh"
check $? "E03 no scripts/check.sh: stop with a message" "rc $RC [$(said)]"

new_case dirlink; p="$CASE/p"; project "$p" 1; mkdir -p "$CASE/elsewhere"; ln -s "$CASE/elsewhere" "$SD"; run "$p"
skipped && [ -z "$(ls -A "$CASE/elsewhere")" ] && [ "$(calls "$p")" = 0 ]
check $? "E05 state folder is a symlink: stop with a message, nothing written through it" "rc $RC [$(said)]"

new_case dirfile; p="$CASE/p"; project "$p" 1; echo x > "$SD"; run "$p"
skipped && [ "$(calls "$p")" = 0 ]
check $? "E05b state path is a plain file: stop with a message" "rc $RC [$(said)]"

new_case dir755; p="$CASE/p"; project "$p" 0; mkdir -m 755 "$SD"; run "$p"
[ "$RC $(mode "$SD")" = "0 700" ]
check $? "E06 an existing 0755 state folder is forced to 700" "rc $RC mode $(mode "$SD")"

if [ "$UID_NOW" = 0 ]; then
  new_case foreign; p="$CASE/p"; project "$p" 1; mkdir -m 700 "$SD"; chown 65534 "$SD"; run "$p"
  skipped
  check $? "E07 state folder owned by another user: stop with a message" "rc $RC [$(said)]"
else
  skip "E07 state folder owned by another user" "needs root to create one (same refusal as E05)"
fi

new_case notmp; p="$CASE/p"; project "$p" 1; run "$p" "TMPDIR=$CASE/no-such-dir"
said_exactly "${SKIP_MSG}TMPDIR is not a folder"
check $? "E08 TMPDIR missing: stop with a message" "rc $RC [$(said)]"

if [ "$UID_NOW" != 0 ]; then
  new_case rotmp; p="$CASE/p"; project "$p" 1; chmod 555 "$STATE"; run "$p"
  skipped
  check $? "E09 TMPDIR read-only: stop with a message" "rc $RC [$(said)]"
  chmod 755 "$STATE"
  new_case rostate; p="$CASE/p"; project "$p" 1
  printf '#!/bin/bash\necho run >> calls\nchmod 500 "$TMPDIR/claude-stop-hook-%s"\nexit 1\n' "$UID_NOW" > "$p/scripts/check.sh"
  run "$p"; said_start "scripts/check.sh failed, and the Stop hook couldn't"; g=$?; chmod 700 "$SD"
  [ "$g $(calls "$p")" = "0 1" ]
  check $? "E10 the counter can't be kept after the check ran: stop, and say the check failed (not skipped)" "rc $RC [$(said)]"
else
  skip "E09 TMPDIR read-only" "root ignores mode bits"; skip "E10 read-only state folder" "root ignores mode bits"
fi

new_case reltmp; p="$CASE/p"; project "$p" 1; run "$p" "TMPDIR=relative"
said_exactly "${SKIP_MSG}TMPDIR is not an absolute path" && [ ! -e "$p/relative" ]
check $? "E11 relative TMPDIR: stop with a message, nothing written in the project" "rc $RC [$(said)]"

new_case slashtmp; p="$CASE/p"; project "$p" 1; run "$p" "TMPDIR=$STATE/"
[ "$RC,$(state_files)" = "2,$(sha "$p").tries" ]
check $? "E12 TMPDIR with a trailing slash uses the same folder" "rc $RC [$(state_files)]"

new_case trieslink; p="$CASE/p"; project "$p" 1; mkdir -m 700 "$SD"; echo keep > "$CASE/outside"
ln -s "$CASE/outside" "$SD/$(sha "$p").tries"; run "$p"
skipped && [ "$(cat "$CASE/outside")" = keep ] && [ "$(calls "$p")" = 0 ]
check $? "E13 the counter is a symlink: stop with a message, target untouched" "rc $RC [$(said)] target [$(cat "$CASE/outside")]"

new_case fifo; p="$CASE/p"; project "$p" 1; mkdir -m 700 "$SD"; mkfifo "$SD/$(sha "$p").tries"; run "$p"
skipped
check $? "E16 the counter is a FIFO: stop with a message, no hang" "rc $RC [$(said)]"

new_case umask; p="$CASE/p"; project "$p" 0
printf '#!/bin/bash\n: > made\nexit 0\n' > "$p/scripts/check.sh"; run "$p"
m=$(mode "$p/made" 2>&1)
[ "$RC $m" = "0 644" ]
check $? "E17 the check runs under the caller's umask (022 gives 644)" "rc $RC mode $m"

new_case huge; p="$CASE/p"; project "$p" 1
cat > "$p/scripts/check.sh" <<'EOF'
#!/bin/bash
i=0; while [ "$i" -lt 100000 ]; do echo "line $i"; i=$((i + 1)); done
head -c 2000000 /dev/zero | tr '\0' x
echo
echo LAST-LINE
exit 1
EOF
run "$p"; e=$(wc -c < "$ERR" | tr -d ' ')
[ "$RC" = 2 ] && [ "$e" -lt 8500 ] && grep -q LAST-LINE "$ERR" && [ "$(state_files)" = "$(sha "$p").tries" ]
check $? "E18 a huge output shows only its tail (8 KB) and leaves no log behind" "rc $RC, stderr $e bytes, files [$(state_files)]"

new_case odd; p="$CASE/-odd 'q\" \$x \\b é
mid"; project "$p" 1
r="$(steps 3 "$p")"
[ "$r,$(calls "$p")" = "2:1 2:2 0:0,3" ]
check $? "E19 an odd project path (space, quotes, \$, backslash, leading dash, UTF-8, newline) works" "got [$r]"

new_case cdpath; p="$CASE/rel"; project "$p" 0; project "$CASE/decoy/rel" 0; run "rel" "CDPATH=$CASE/decoy"
[ "$RC,$(wc -c < "$OUT" | tr -d ' '),$(calls "$p"),$(calls "$CASE/decoy/rel")" = "0,0,1,0" ]
check $? "E20 CDPATH can't redirect cd or print to stdout" \
  "rc $RC stdout [$(said)] calls real $(calls "$p") decoy $(calls "$CASE/decoy/rel")"

new_case oldfmt; p="$CASE/p"; project "$p" 1; mkdir -m 700 "$SD"; printf 'fail\nfail\n' > "$SD/$(sha "$p").tries"; run "$p"
said_exactly "$THIRD" && [ "$(calls "$p"),$(tries "$p")" = "1,0" ]
check $? "E21 a counter left by an earlier hook (2 lines) ends at the 3rd failure, after running the check" \
  "rc $RC [$(said)] calls $(calls "$p") counter $(tries "$p")"

new_case exitcodes; p="$CASE/p"; project "$p" 127; r="$(steps 1 "$p")"; echo 2 > "$p/result"; r+=" $(steps 2 "$p")"
[ "$r" = "2:1 2:2 0:0" ]
check $? "E22 any non-zero check exit (127, 2) counts as a failure" "got [$r]"

new_case link; p="$CASE/real"; project "$p" 1; ln -s "$p" "$CASE/link"
run "$CASE/link"; r="$RC:$(tries "$p")"; run "$CASE/link"; r+=" $RC:$(tries "$p") $(steps 1 "$p")"
[ "$r,$(calls "$p")" = "2:1 2:2 0:0,3" ]
check $? "E23 a symlinked project path shares state with its real path" "got [$r]"

new_case lockbusy; p="$CASE/p"; project "$p" 1; mkdir -m 700 "$SD"; mkdir "$SD/$(sha "$p").lock"; run "$p"
said_exactly "scripts/check.sh failed, and the Stop hook couldn't lock its fail counter, so Claude stopped" \
  && [ "$(calls "$p"),$(tries "$p")" = "1,0" ]
check $? "E24 a busy lock lets Claude stop and says why" "rc $RC [$(said)]"
touch -t 202001010000 "$SD/$(sha "$p").lock"; run "$p"
[ "$RC,$(tries "$p"),$(state_files)" = "2,1,$(sha "$p").tries" ]
check $? "E25 a stale lock (over a minute old) is taken over and released" "rc $RC counter $(tries "$p") files [$(state_files)]"

# ---------- the Codex findings, round 3 ----------
new_case badwc; p="$CASE/p"; project "$p" 1
# Fake wc: failwc prints 0 and fails, partwc prints a partial count of 1 and fails (GNU wc on an I/O error),
# zerowc prints 0 and succeeds
for w in failwc partwc zerowc; do
  mkdir -p "$CASE/$w"
  # every tool the hook uses, plus tr, cut and head so a mutant that pipes the count isn't saved by a missing tool
  for t in bash env cat id ls mkdir chmod mktemp find sleep rmdir rm tail tr cut head sha256sum shasum; do
    t_path=$(PATH=$SYS_PATH command -v "$t") && ln -s "$t_path" "$CASE/$w/$t"
  done
done
printf '#!/bin/sh\necho 0\nexit 1\n' > "$CASE/failwc/wc"; printf '#!/bin/sh\necho 1\nexit 1\n' > "$CASE/partwc/wc"
printf '#!/bin/sh\necho 0\n' > "$CASE/zerowc/wc"
chmod 755 "$CASE/failwc/wc" "$CASE/partwc/wc" "$CASE/zerowc/wc"
READ_MSG="scripts/check.sh failed, and the Stop hook couldn't read its fail counter, so Claude stopped"
r=""
for w in failwc partwc zerowc; do
  r+="$w:"
  for k in 1 2 3; do run "$p" "PATH=$CASE/$w"; if said_exactly "$READ_MSG"; then r+="y"; else r+="n$RC"; fi; done
  r+=" "
done
[ "$r,$(calls "$p")" = "failwc:yyy partwc:yyy zerowc:yyy ,9" ]
check $? "CODEX3-1 a counter read that fails (even with a partial count) or reads 0 after an append lets Claude stop" \
  "got [$r] [$(said)] calls $(calls "$p")"

new_case fd3; p="$CASE/p"; project "$p" 1
printf '#!/bin/bash\necho run >> calls\nprintf "progress\\n" >&3\nexit "$(cat result)"\n' > "$p/scripts/check.sh"
r=""
for k in 1 2; do run "$p"; [ "$(said)" = "Checks failed" ] && r+="2ok "; done
run "$p"; said_exactly "$THIRD" && r+="3ok "
echo 0 > "$p/result"; run "$p"; [ "$RC,$(wc -c < "$OUT" | tr -d ' ')" = "0,0" ] && r+="pass-ok"
[ "$r,$(calls "$p")" = "2ok 2ok 3ok pass-ok,4" ]
check $? "CODEX4-1 a check can't write to the hook's stdout (fd 3 is closed for it)" "got [$r] stdout [$(said)] calls $(calls "$p")"

new_case fsize; p="$CASE/p"; project "$p" 1; printf '#!/bin/bash\nexit 1\n' > "$p/scripts/check.sh"
( cd "$CASE" && ulimit -f 0 && trap '' XFSZ && env -i "PATH=$SYS_PATH" "TMPDIR=$STATE" CLAUDE_CODE_REMOTE=true \
    "CLAUDE_PROJECT_DIR=$p" bash "$HOOK" < /dev/null 2> /dev/null; echo "rc=$?" ) | cat > "$CASE/out"
[ "$(cat "$CASE/out")" = '{"systemMessage": "scripts/check.sh failed, and the Stop hook couldn'"'"'t update its fail counter, so Claude stopped"}
rc=0' ]
check $? "CODEX3-2 with writes failing (ulimit -f 0, SIGXFSZ ignored) stdout is still exactly one JSON line" "got [$(cat "$CASE/out")]"

# The same case again on bash 3.2 (/bin/bash on macOS), whatever bash the rest of the suite uses: only bash 3.2 can
# keep a failed write's text and print it later with the JSON
if [ -x /bin/bash ] && [ "$(/bin/bash -c 'echo "$BASH_VERSINFO"')" = 3 ]; then
  new_case fsize32; p="$CASE/p"; project "$p" 1; printf '#!/bin/bash\nexit 1\n' > "$p/scripts/check.sh"
  ( cd "$CASE" && ulimit -f 0 && trap '' XFSZ && env -i "PATH=$SYS_PATH" "TMPDIR=$STATE" CLAUDE_CODE_REMOTE=true \
      "CLAUDE_PROJECT_DIR=$p" /bin/bash "$HOOK" < /dev/null 2> /dev/null; echo "rc=$?" ) | cat > "$CASE/out"
  [ "$(cat "$CASE/out")" = '{"systemMessage": "scripts/check.sh failed, and the Stop hook couldn'"'"'t update its fail counter, so Claude stopped"}
rc=0' ]
  check $? "CODEX3-2b the same on bash 3.2 (/bin/bash)" "got [$(cat "$CASE/out")]"
else
  skip "CODEX3-2b the same on bash 3.2" "no bash 3.2 at /bin/bash (Linux)"
fi

new_case twoproj; a="$CASE/a"; b="$CASE/b"; mkdir -p "$CASE/barrier"
for x in a b; do
  mkdir -p "$CASE/$x/scripts"
  cat > "$CASE/$x/scripts/check.sh" <<EOF
#!/bin/bash
echo "MARK-$x-begin"
: > "$CASE/barrier/$x"
i=0
while [ "\$(ls "$CASE/barrier" | wc -l)" -lt 2 ] && [ "\$i" -lt 100 ]; do sleep 0.1; i=\$((i + 1)); done
echo "MARK-$x-end"
exit 1
EOF
done
for x in a b; do
  ( cd "$CASE" && umask 022 && env -i "PATH=$SYS_PATH" "TMPDIR=$STATE" CLAUDE_CODE_REMOTE=true \
      "CLAUDE_PROJECT_DIR=$CASE/$x" bash "$HOOK" > "$CASE/out-$x" 2> "$CASE/err-$x" < /dev/null; echo $? > "$CASE/rc-$x" ) &
done
wait
r=""
for x in a b; do
  y=b; [ "$x" = b ] && y=a
  r+="$x:$(cat "$CASE/rc-$x")"
  grep -q "^MARK-$x-begin$" "$CASE/err-$x" && grep -q "^MARK-$x-end$" "$CASE/err-$x" && r+="+own"
  grep -q "MARK-$y" "$CASE/err-$x" && r+="+LEAK"
  r+=" "
done
[ "$r" = "a:2+own b:2+own " ]
check $? "CODEX3-3 two projects failing at once each see only their own check output" "got [$r]"

# CODEX5-1: the runner must test the hook the OS would open. link -> a/sub, so link/../hooks is a/hooks (a broken
# hook), not the passing sibling hooks/ that a logical cd would pick. A folder named - must not mean OLDPWD.
new_case resolve
mkdir -p "$CASE/a/sub" "$CASE/a/hooks" "$CASE/hooks" "$CASE/-"
ln -s a/sub "$CASE/link"
printf '#!/bin/bash\nexit 7\n' > "$CASE/a/hooks/on-stop.sh"
cp "$HOOK" "$CASE/hooks/on-stop.sh"
cp "$HOOK" "$CASE/-/on stop.sh"
r1=$(STOP_HOOK_SHOW_PATH=1 bash "$SELF" "$CASE/link/../hooks/on-stop.sh" 2>&1; echo "rc$?")
r2=$(cd -- "$CASE" && STOP_HOOK_SHOW_PATH=1 bash "$SELF" link/../hooks/on-stop.sh 2>&1; echo "rc$?")
r3=$(cd -- "$CASE" && STOP_HOOK_SHOW_PATH=1 bash "$SELF" "-/on stop.sh" 2>&1; echo "rc$?")
[ "$r1" = "hook=$CASE/a/hooks/on-stop.sh
rc3" ] && [ "$r2" = "hook=$CASE/a/hooks/on-stop.sh
rc3" ] && [ "$r3" = "hook=$CASE/-/on stop.sh
rc3" ]
check $? "CODEX5-1 the runner resolves the hook path physically and keeps the filename" "got [$r1] [$r2] [$r3]"

# ---------- summary ----------
echo "stop-hook-test: $PASSED passed, $FAILED failed, $SKIPPED skipped ($HOOK)"
[ "$FAILED" -eq 0 ]
