#!/usr/bin/env bash
# Moves a CVM from the previous production dstack OS to the pinned one as part of a normal deploy.
#
# Usage:  phala-os-switch.sh preflight < "$(phala cvms get <cvm> --json)"
#           Passes a CVM that is exactly on the previous production image (PHALA_OS_SWITCH_FROM and its hash), which
#           the deploy will move. Anything else goes to phala-os-guard.sh unchanged.
#         phala-os-switch.sh switch <cvm>
#           Run right after `phala deploy`, so the CVM already has the new pre-launch script. A CVM exactly on the
#           previous production image is moved to PHALA_OS_IMAGE, and the script waits until it runs that image.
#           Any other CVM is left alone: the guard step that follows decides whether it may stay.
# Env:    PHALA_OS_IMAGE, PHALA_OS_IMAGE_HASH              the pinned production image (required)
#         PHALA_OS_SWITCH_FROM, PHALA_OS_SWITCH_FROM_HASH  the previous production image; both empty: no move
#         PHALA_BIN                                       Phala CLI (default: phala)
#         PHALA_OS_SWITCH_TIMEOUT, PHALA_OS_SWITCH_INTERVAL  seconds to wait in total and between reads (1200, 20)
#
# Phala moves a CVM forward only (a CVM on dstack 0.6.x cannot go back to 0.5.x), so there is no move back.
set -euo pipefail

fail() {
  echo "::error::$*"
  exit 1
}

: "${PHALA_OS_IMAGE:?PHALA_OS_IMAGE is not set}"
: "${PHALA_OS_IMAGE_HASH:?PHALA_OS_IMAGE_HASH is not set}"
from="${PHALA_OS_SWITCH_FROM:-}"
from_hash="${PHALA_OS_SWITCH_FROM_HASH:-}"
phala_bin="${PHALA_BIN:-phala}"
here="$(dirname "${BASH_SOURCE[0]}")"
if [ -n "${from}" ] || [ -n "${from_hash}" ]; then
  [ -n "${from}" ] && [[ "${from_hash}" =~ ^[0-9a-f]{64}$ ]] ||
    fail "PHALA_OS_SWITCH_FROM and PHALA_OS_SWITCH_FROM_HASH must be set together, with a 64 hex character hash"
fi

# on_image <cvm-json> <name> <hash>: the CVM runs this production (non-dev) image.
on_image() {
  [ -n "$2" ] || return 1
  jq -e --arg name "$2" --arg hash "$3" \
    '.os | type == "object" and .is_dev == false and .name == $name and .os_image_hash == $hash' <<<"$1" >/dev/null 2>&1
}

read_cvm() {
  local cvm
  # stderr: this runs in a command substitution, whose stdout is captured.
  cvm="$("${phala_bin}" cvms get "$1" --json)" || { echo "::error::Phala could not read CVM $1" >&2; return 1; }
  printf '%s' "${cvm}"
}

case "${1:-}" in
  preflight)
    cvm="$(cat)"
    if on_image "${cvm}" "${from}" "${from_hash}"; then
      echo "The CVM runs the previous production OS image ${from}; this deploy moves it to ${PHALA_OS_IMAGE}"
      exit 0
    fi
    bash "${here}/phala-os-guard.sh" <<<"${cvm}"
    ;;
  switch)
    target="${2:?usage: phala-os-switch.sh switch <cvm>}"
    timeout="${PHALA_OS_SWITCH_TIMEOUT:-1200}"
    interval="${PHALA_OS_SWITCH_INTERVAL:-20}"
    cvm="$(read_cvm "${target}")"
    if ! on_image "${cvm}" "${from}" "${from_hash}"; then
      echo "CVM ${target} is not on ${from:-a previous production image}; no OS move"
      exit 0
    fi
    echo "Moving CVM ${target} from ${from} to ${PHALA_OS_IMAGE}; Phala stops it, swaps the image and starts it again"
    "${phala_bin}" api -X PATCH "/cvms/${target}/os-image" -F "os_image_name=${PHALA_OS_IMAGE}" >/dev/null ||
      fail "Phala refused to move CVM ${target} to ${PHALA_OS_IMAGE}"
    waited=0
    while :; do
      sleep "${interval}"
      waited=$((waited + interval))
      status=unreadable
      if cvm="$("${phala_bin}" cvms get "${target}" --json 2>/dev/null)"; then
        status="$(jq -r '.status // .cvm_status // "unknown"' <<<"${cvm}" 2>/dev/null || echo unparsed)"
        if [ "${status}" = running ] && on_image "${cvm}" "${PHALA_OS_IMAGE}" "${PHALA_OS_IMAGE_HASH}"; then
          echo "CVM ${target} runs ${PHALA_OS_IMAGE} after ${waited}s"
          exit 0
        fi
      fi
      echo "CVM ${target}: status=${status} after ${waited}s"
      [ "${waited}" -lt "${timeout}" ] ||
        fail "CVM ${target} did not come back running on ${PHALA_OS_IMAGE} within ${timeout}s (last status ${status})"
    done
    ;;
  *)
    fail "usage: phala-os-switch.sh preflight|switch <cvm>"
    ;;
esac
