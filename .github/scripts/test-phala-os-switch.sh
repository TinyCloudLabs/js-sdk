#!/usr/bin/env bash
# Tests phala-os-switch.sh with a stubbed `phala`: no network, no Phala account. Also checks that the vendored
# pre-launch script is byte for byte Phala's official one.
# Usage: test-phala-os-switch.sh   (from anywhere)
set -euo pipefail

here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
switch="${here}/phala-os-switch.sh"
root="$(mktemp -d -p "${TMPDIR:-/var/tmp}")"
trap 'rm -rf "${root}"' EXIT
mkdir "${root}/bin"

# Phala's official pre-launch script v0.0.22 (Dstack-TEE/dstack-examples, phala-cloud-prelaunch-script/prelaunch.sh).
PRELAUNCH_SHA256=c452d7122315255914858880fa3d7931f965f57d04631ead4b7164736bcd0765

NEW_NAME=dstack-0.6.6
NEW_HASH=5aa762ee7cddc62174c13e1081d56f7ab2a9aebc513973a1d63b3775fda250ec
OLD_NAME=dstack-0.5.15
OLD_HASH=4597735f1a38ad8ec9f781356b88737fc052062deb7c9aaa4be89bf1b35643ca

# The stub answers `cvms get` from numbered files in STUB_DIR (get.1, get.2, ...; the last one repeats) and logs
# every `api` call. STUB_API=fail makes the os-image request fail.
cat >"${root}/bin/phala" <<'STUB'
#!/usr/bin/env bash
case "$1" in
  cvms)
    n=$(( $(cat "${STUB_DIR}/count" 2>/dev/null || echo 0) + 1 ))
    echo "${n}" >"${STUB_DIR}/count"
    f="${STUB_DIR}/get.${n}"
    [ -f "${f}" ] || f="$(ls "${STUB_DIR}"/get.* | sort -t. -k2 -n | tail -1)"
    [ "$(cat "${f}")" != fail ] || exit 1
    cat "${f}"
    ;;
  api)
    echo "api $*" >>"${STUB_DIR}/api.log"
    [ "${STUB_API:-ok}" != fail ] || exit 1
    echo '{}'
    ;;
  *) exit 2 ;;
esac
STUB
chmod +x "${root}/bin/phala"

os_json() { # <is_dev> <name> <hash> [status]
  jq -nc --argjson dev "$1" --arg name "$2" --arg hash "$3" --arg status "${4:-running}" \
    '{name: "cvm", status: $status, os: {is_dev: $dev, name: $name, os_image_hash: $hash}}'
}

failures=0
case_no=0
# setup <get-response> ...: one `cvms get` answer per argument, in order.
setup() {
  case_no=$((case_no + 1))
  STUB_DIR="${root}/case${case_no}"
  mkdir "${STUB_DIR}"
  local i=0 answer
  for answer in "$@"; do
    i=$((i + 1))
    printf '%s' "${answer}" >"${STUB_DIR}/get.${i}"
  done
}
# run <mode> [VAR=value ...]: sets $out and $code from the switch script.
run() {
  local mode="$1"; shift
  set +e
  if [ "${mode}" = preflight ]; then
    out="$(env -i PATH="${root}/bin:/usr/bin:/bin" STUB_DIR="${STUB_DIR}" \
      PHALA_OS_IMAGE="${NEW_NAME}" PHALA_OS_IMAGE_HASH="${NEW_HASH}" \
      PHALA_OS_SWITCH_FROM="${OLD_NAME}" PHALA_OS_SWITCH_FROM_HASH="${OLD_HASH}" \
      "$@" bash -c 'phala cvms get cvm --json | bash "$0" preflight' "${switch}" 2>&1)"
  else
    out="$(env -i PATH="${root}/bin:/usr/bin:/bin" STUB_DIR="${STUB_DIR}" \
      PHALA_OS_IMAGE="${NEW_NAME}" PHALA_OS_IMAGE_HASH="${NEW_HASH}" \
      PHALA_OS_SWITCH_FROM="${OLD_NAME}" PHALA_OS_SWITCH_FROM_HASH="${OLD_HASH}" \
      PHALA_OS_SWITCH_INTERVAL=0 PHALA_OS_SWITCH_TIMEOUT=0 \
      "$@" bash "${switch}" "${mode}" my-cvm 2>&1)"
  fi
  code=$?
  set -e
}
expect() { # <name> <exit code> <output regex>
  if [ "${code}" != "$2" ] || ! grep -Eq -- "$3" <<<"${out}"; then
    echo "FAIL: $1 (exit ${code}, wanted $2 matching /$3/)"; echo "${out}" | sed 's/^/    /'
    failures=$((failures + 1))
  else
    echo "ok: $1"
  fi
}
api_calls() { [ -f "${STUB_DIR}/api.log" ] && wc -l <"${STUB_DIR}/api.log" | tr -d ' ' || echo 0; }
expect_api() { # <name> <count>
  local got; got="$(api_calls)"
  [ "${got}" = "$2" ] || { echo "FAIL: $1 made ${got} os-image request(s), wanted $2"; failures=$((failures + 1)); }
}

got_sha="$(sha256sum "${here}/phala-prelaunch.sh" | cut -d' ' -f1)"
if [ "${got_sha}" = "${PRELAUNCH_SHA256}" ]; then
  echo "ok: phala-prelaunch.sh is Phala's official pre-launch script"
else
  echo "FAIL: phala-prelaunch.sh hashes to ${got_sha}, not ${PRELAUNCH_SHA256}"; failures=$((failures + 1))
fi
bash -n "${here}/phala-prelaunch.sh" || { echo "FAIL: phala-prelaunch.sh does not parse"; failures=$((failures + 1)); }

# preflight
setup "$(os_json false "${OLD_NAME}" "${OLD_HASH}")"
run preflight
expect "preflight passes the previous production image" 0 "this deploy moves it to ${NEW_NAME}"

setup "$(os_json false "${NEW_NAME}" "${NEW_HASH}")"
run preflight
expect "preflight passes the pinned image through the guard" 0 "runs the production OS image ${NEW_NAME}"

setup "$(os_json false "${OLD_NAME}" "$(printf 'a%.0s' {1..64})")"
run preflight
expect "preflight refuses the previous name with another hash" 1 "not on the production OS image"

setup "$(os_json true "${OLD_NAME}" "${OLD_HASH}")"
run preflight
expect "preflight refuses a dev image that claims the previous name" 1 "not in the pinned allowlist"

setup "$(os_json false "dstack-0.5.12" "8db40cb23008d6213668b5816702d100b37b859a8a5bfd18d938ae3a1b3715bd")"
run preflight
expect "preflight refuses an older production image" 1 "not on the production OS image"

setup "$(os_json false "${OLD_NAME}" "${OLD_HASH}")"
run preflight PHALA_OS_SWITCH_FROM= PHALA_OS_SWITCH_FROM_HASH=
expect "preflight refuses the previous image once no move is configured" 1 "not on the production OS image"

setup "$(os_json false "${OLD_NAME}" "${OLD_HASH}")"
run preflight PHALA_OS_SWITCH_FROM_HASH=
expect "a move image without a hash is refused" 1 "must be set together"

# switch
setup "$(os_json false "${NEW_NAME}" "${NEW_HASH}")"
run switch
expect "a CVM already on the pinned image is left alone" 0 "no OS move"; expect_api "pinned image" 0

setup "$(os_json false "${OLD_NAME}" "${OLD_HASH}")" \
  "$(os_json false "${OLD_NAME}" "${OLD_HASH}" stopping)" \
  "$(os_json false "${NEW_NAME}" "${NEW_HASH}" starting)" \
  "$(os_json false "${NEW_NAME}" "${NEW_HASH}" running)"
run switch PHALA_OS_SWITCH_TIMEOUT=60 PHALA_OS_SWITCH_INTERVAL=1
expect "a CVM on the previous image is moved and waited for" 0 "runs ${NEW_NAME} after"
expect_api "move" 1
grep -q "api api -X PATCH /cvms/my-cvm/os-image -F os_image_name=${NEW_NAME}" "${STUB_DIR}/api.log" ||
  { echo "FAIL: wrong os-image request: $(cat "${STUB_DIR}/api.log")"; failures=$((failures + 1)); }

setup "$(os_json false "${OLD_NAME}" "${OLD_HASH}")" fail "$(os_json false "${NEW_NAME}" "${NEW_HASH}" running)"
run switch PHALA_OS_SWITCH_TIMEOUT=60 PHALA_OS_SWITCH_INTERVAL=1
expect "an unreadable CVM while it restarts is read again" 0 "runs ${NEW_NAME} after"

setup "$(os_json false "${OLD_NAME}" "${OLD_HASH}")" "$(os_json false "${OLD_NAME}" "${OLD_HASH}" stopped)"
run switch PHALA_OS_SWITCH_TIMEOUT=2 PHALA_OS_SWITCH_INTERVAL=1
expect "a CVM that does not come back on the pinned image fails" 1 "did not come back running on ${NEW_NAME}"

setup "$(os_json false "${OLD_NAME}" "${OLD_HASH}")" "$(os_json false "${NEW_NAME}" "${NEW_HASH}" stopped)"
run switch PHALA_OS_SWITCH_TIMEOUT=2 PHALA_OS_SWITCH_INTERVAL=1
expect "the pinned image is not enough until the CVM runs" 1 "last status stopped"

setup "$(os_json false "${OLD_NAME}" "${OLD_HASH}")"
run switch STUB_API=fail
expect "a refused os-image request fails" 1 "Phala refused to move"

setup "$(os_json true "dstack-dev-0.5.12" "e866e987221db357129ebc3f066b6706ef955889ea95e5510acbdf3d3055186b")"
run switch
expect "a dev image is left to the guard" 0 "no OS move"; expect_api "dev image" 0

setup "$(os_json false "${OLD_NAME}" "${OLD_HASH}")"
run switch PHALA_OS_SWITCH_FROM= PHALA_OS_SWITCH_FROM_HASH=
expect "no move is made once no move is configured" 0 "no OS move"; expect_api "no move configured" 0

setup fail
run switch
expect "an unreadable CVM before the move fails" 1 "could not read CVM my-cvm"; expect_api "unreadable" 0

run nonsense
expect "an unknown mode is refused" 1 "usage"

[ "${failures}" = 0 ] || { echo "${failures} failure(s)"; exit 1; }
echo "all phala-os-switch tests passed"
