#!/usr/bin/env bash
set -euo pipefail

base=${1:?expected MCP base URL}
probe=$(mktemp -d)
trap 'rm -rf -- "$probe"' EXIT

expect_status() {
  local method=$1 path=$2 expected=$3 status
  status=$(curl --silent --show-error --max-time 5 --request "$method" \
    --dump-header "$probe/headers" --output "$probe/body" --write-out '%{http_code}' "$base$path") || return 1
  if [[ $status != "$expected" ]]; then
    printf '%s %s: expected %s, received %s\n' "$method" "$path" "$expected" "$status" >&2
    return 1
  fi
}

for path in /healthz /health; do
  expect_status GET "$path" 200
  jq -es '. == [{ok: true, mode: "closed"}]' "$probe/body" > /dev/null
done
for path in /mcp /chatgpt/mcp /claude/mcp /grok/mcp /muse/mcp; do
  expect_status POST "$path" 503
  if ! grep -Eiq '^Retry-After:[[:blank:]]*300[[:space:]]*$' "$probe/headers" ||
     ! grep -Eiq '^Cache-Control:[[:blank:]]*no-store[[:space:]]*$' "$probe/headers" ||
     ! grep -Eiq '^Content-Type:[[:blank:]]*text/plain([;[:space:]]|$)' "$probe/headers" ||
     grep -qi '^WWW-Authenticate:' "$probe/headers" ||
     ! cmp -s "$probe/body" <(printf 'TinyCloud MCP is temporarily unavailable.\n'); then
    printf 'POST %s: not the MCP closed response\n' "$path" >&2
    exit 1
  fi
done
printf 'MCP closed readiness verified\n'
