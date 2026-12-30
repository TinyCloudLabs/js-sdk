#!/usr/bin/env bash
set -euo pipefail

# Give every test process a disposable fallback home before Bun imports tests.
# Normal CLI/build/release invocations do not use this test-only launcher.
home="$(mktemp -d "${TMPDIR:-/tmp}/tinycloud-bun-tests.XXXXXX")"
trap 'status=$?; rm -rf -- "$home"; exit "$status"' EXIT
export HOME="$home" TC_HOME="$home" USERPROFILE="$home"
export XDG_CONFIG_HOME="$home/.config" XDG_DATA_HOME="$home/.local/share" XDG_STATE_HOME="$home/.local/state" XDG_CACHE_HOME="$home/.cache"
# No session bus: `systemctl --user` in a test reaches no running service manager.
mkdir -m 700 "$home/.run"
export XDG_RUNTIME_DIR="$home/.run"
unset DBUS_SESSION_BUS_ADDRESS COURIER_HOME COURIER_MLS_HOME

"$@"
