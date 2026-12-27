#!/bin/sh
# Playwright starts Chromium in its own process group. Tell the launcher which one.
set -eu
printf '%s\n' "$$" > "$TMPDIR/browser.pid"
exec setpriv --pdeathsig KILL /bin/sh -c '[ "$PPID" = "$1" ] || exit 1; shift; exec "$@"' chromium "$TC_WORKER_PID" "${0%/*}/chromium" "$@"
