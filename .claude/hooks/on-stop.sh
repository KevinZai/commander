#!/bin/bash
# .claude/hooks/on-stop.sh: Stop hook. In a cloud session, rerun scripts/check.sh before Claude stops; if it
# fails, send Claude back with the failure. After the 3rd failed check in a row, let Claude stop.

# Only do this in a cloud session
[ "$CLAUDE_CODE_REMOTE" = "true" ] || exit 0

# If the hook can't keep its own state safely, it lets Claude stop and says why, so it never sends Claude back
# without a count (which would never end)
give_up() {
  echo "{\"systemMessage\": \"Stop hook skipped scripts/check.sh: $1\"}"
  exit 0
}

# Everything this hook writes is private to you (files 600, folder 700); the check itself runs under your own umask
caller_umask=$(umask)
umask 077

# Key the state by the SHA-256 of the project's physical path, so two projects on one host never share a count
# or a log (cksum was dropped because two real paths can share a cksum)
[ -n "$CLAUDE_PROJECT_DIR" ] || give_up "CLAUDE_PROJECT_DIR is not set"
cd "$CLAUDE_PROJECT_DIR" 2>/dev/null || give_up "can't open the project folder"
project=$(pwd -P)
if command -v sha256sum >/dev/null 2>&1; then
  key=$(printf '%s' "$project" | sha256sum | cut -d' ' -f1)
elif command -v shasum >/dev/null 2>&1; then
  key=$(printf '%s' "$project" | shasum -a 256 | cut -d' ' -f1)
else
  give_up "neither sha256sum nor shasum is installed"
fi
[[ "$key" =~ ^[0-9a-f]{64}$ ]] || give_up "couldn't compute the project key"

# One private folder per user; refuse one that is a link or belongs to someone else
tmp="${TMPDIR:-/tmp}"
state_dir="${tmp%/}/claude-stop-hook-$(id -u)"
mkdir -m 700 "$state_dir" 2>/dev/null
{ [ -d "$state_dir" ] && [ ! -L "$state_dir" ] && [ -O "$state_dir" ] && chmod 700 "$state_dir"; } \
  || give_up "its state folder is not a private folder you own"
log="$state_dir/$key.log"
tries="$state_dir/$key.tries"
max_failures=3

# Your checks pass, so Claude can stop
if (umask "$caller_umask"; bash scripts/check.sh) > "$log" 2>&1 < /dev/null; then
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
