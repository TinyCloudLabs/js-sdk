#!/usr/bin/env bash
# Interleaved runs of the CLI stamp test at the PR head and at master; prints pass/fail and duration per run.
set -u
BASE=/home/tinycloud/github/tinycloud-dev/worktrees/js-sdk/skgbafa
N=${1:-8}
for i in $(seq 1 "$N"); do
  for tree in tc-2936-restore-races tc-2936-master-check; do
    H=$(mktemp -d)
    out=$(cd "$BASE/$tree/packages/cli" && HOME=$H TC_HOME=$H timeout 120 bun test ./src/commands/auth-signin-stamp.integration.test.ts -t "beside the owner session" 2>&1)
    line="$(echo "$out" | grep -oE '^ [0-9]+ (pass|fail)' | tr -d ' ' | tr '\n' ' ')$(echo "$out" | grep -oE 'timed out after [0-9]+ms' | head -1) $(echo "$out" | grep -oE '\[[0-9.]+m?s\]$' | tail -1)"
    rm -rf "$H"
    echo "$i $tree ${line:-NO-RESULT}"
  done
done
