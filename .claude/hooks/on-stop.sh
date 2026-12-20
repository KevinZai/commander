#!/bin/bash
# .claude/hooks/on-stop.sh: Stop hook. In a cloud session, rerun scripts/check.sh before Claude stops; if it
# fails, send Claude back with the failure. After the 3rd failed check in a row, let Claude stop.

# Only do this in a cloud session
[ "$CLAUDE_CODE_REMOTE" = "true" ] || exit 0
cd "$CLAUDE_PROJECT_DIR" || exit 2

# The try counter and the log are keyed by project, so two projects on one host never share them
state_dir="${TMPDIR:-/tmp}"; state_dir="${state_dir%/}/claude-on-stop"
mkdir -p "$state_dir" || exit 2
key=$(printf '%s' "$CLAUDE_PROJECT_DIR" | cksum | cut -d' ' -f1)
log="$state_dir/$key.log"
tries="$state_dir/$key.tries"
max_failures=3

# Your checks pass, so Claude can stop
if bash scripts/check.sh > "$log" 2>&1 < /dev/null; then
  rm -f "$tries"; exit 0
fi

# Third failed check in a row, so let Claude stop
echo fail >> "$tries"
if [ "$(wc -l < "$tries" | tr -d ' ')" -ge "$max_failures" ]; then
  rm -f "$tries"
  echo '{"systemMessage": "scripts/check.sh failed 3 times in a row, so Claude was allowed to stop"}'
  exit 0
fi

# Show Claude what failed, and send it back
echo "scripts/check.sh failed:" >&2
tail -n 80 "$log" | tail -c 8000 >&2
echo "If a check is wrong or you can't reach something, don't work around it. Say what's blocking you." >&2
echo "Checks failed"
exit 2
