#!/bin/bash
# scripts/check.sh: the fast checks. No browser, about 10 seconds.
# Runs by itself when a cloud session tries to finish (the Stop hook in .claude/settings.json), and in CI.
# The browser tests are in the full harness (scripts/harness.js), which CI runs on every pull request.
cd "$(dirname "$0")/.." || exit 1
export NODE_PATH="${NODE_PATH:-$(npm root -g 2>/dev/null)}"

failed=()
check() {
  local label="$1"; shift
  echo "== $label"
  if "$@"; then echo "   ok"; else failed+=("$label"); fi
}

# Same two checks the harness makes on index.html.
no_direct_calls() {
  node -e '
    const html = require("fs").readFileSync("index.html", "utf8");
    const direct = (html.match(/api\.anthropic\.com/g) || []).length;
    const forced = (html.match(/(tool_choice|toolChoice)\s*:\s*\{\s*type\s*:\s*["\x27](tool|any)["\x27]/g) || []).length;
    if (direct || forced) {
      console.log(`   direct api.anthropic.com calls: ${direct}, forced tool_choice: ${forced}`);
      process.exit(1);
    }'
}

# The repo is public, so keys and tokens can't be committed. Prints file names only, never the value.
no_secrets() {
  local hits
  hits=$(git grep --untracked -lE 'BEGIN (RSA |EC |OPENSSH )?PRIVATE KEY|"private_key"[[:space:]]*:[[:space:]]*"-----|ghp_[A-Za-z0-9]{36}|github_pat_[A-Za-z0-9_]{30,}|sk-ant-[A-Za-z0-9_-]{20,}|AKIA[0-9A-Z]{16}' -- . ':(exclude)scripts/check.sh')
  [ -z "$hits" ] && return 0
  echo "   Something that looks like a key or token is in: $hits"
  echo "   Take it out of the file (and out of git history if it was committed). Don't print its value."
  return 1
}

check "index.html: no direct API calls, no forced tool choice" no_direct_calls
check "no keys or tokens in the repo" no_secrets
check "storage layer: no writes outside it" node scripts/storage-layer-check.js
check "capture storage" node scripts/capture-storage-test.js
check "capture delivery" node scripts/capture-delivery-test.js
check "NW Inbox: no function missing or defined twice" node scripts/gs-refs-check.js
check "NW Inbox scripts (voice memos, Fireflies)" node scripts/inbox-test.js all
check "NW Inbox consolidator" node scripts/consolidate-test.js all
check "NW Inbox private review and handoff" node scripts/private-review-test.js
check "NW Inbox Brain Dump lines and deletes" node scripts/bd-send-test.js all

check "prediction guesses, evidence and calibration" node scripts/pred-logic-test.js
check "predictions and outcomes in Brain Dump and chats" node scripts/pred-detection-test.js
check "predictions in app entries" node scripts/pred-app-source-test.js
check "prediction backups and conditional saves" node scripts/pred-storage-test.js
check "prediction replay, existing entries and voice" node scripts/pred-integration-test.js

echo
if [ ${#failed[@]} -gt 0 ]; then
  echo "Failed:"
  printf '  - %s\n' "${failed[@]}"
  exit 1
fi
echo "All fast checks passed. The browser tests run in CI (scripts/harness.js)."
