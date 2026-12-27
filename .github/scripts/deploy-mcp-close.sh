#!/usr/bin/env bash
set -euo pipefail

out=$(realpath "${1:?expected checked closed Compose directory}")
test -s "$out/compose.yml" && test -s "$out/pre-launch.sh" || {
  echo 'Close not submitted: prepared Compose or pre-launch script missing' >&2
  exit 1
}
: "${PHALA_CLOUD_API_KEY:?Phala credential required}"
: "${PHALA_OS_IMAGE:?pinned production OS required}"
: "${PHALA_OS_IMAGE_HASH:?pinned production OS hash required}"

# No inherited project configuration or .env, even if the checkout has one.
scratch=$(mktemp -d)
trap 'rm -rf -- "$scratch"' EXIT
export HOME="$scratch/home" PHALA_CLOUD_DIR="$scratch/home"
mkdir -p "$HOME" "$scratch/work"
cd "$scratch/work"
unset ENV_FILE PHALA_ENV_FILE MCP_DEPLOY_ENV_FILE

# Read the raw response: `cvms get --json` defaults a missing in_progress to false.
if ! cvm=$(timeout 30s phala api -X GET /cvms/tinycloud-mcp); then
  echo 'Close not submitted: CVM look-up failed or timed out' >&2
  exit 1
fi
if ! id=$(jq -er --arg name "$PHALA_OS_IMAGE" --arg hash "$PHALA_OS_IMAGE_HASH" '
  select(.name == "tinycloud-mcp" and .status == "running" and .in_progress == false and
    .os.is_dev == false and .os.name == $name and .os.os_image_hash == $hash) |
  .vm_uuid | select(type == "string" and test("^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$"))
' <<< "$cvm"); then
  echo 'Close not submitted: expected the existing, idle CVM on the pinned production OS' >&2
  exit 1
fi

# Do not replay a possibly accepted PATCH. The waiter can fail after Phala starts the update.
echo "Submitting one Compose-only update to CVM $id; a failed waiter does not cancel the update"
if ! timeout 180s phala deploy --cvm-id "$id" --compose "$out/compose.yml" \
  --pre-launch-script "$out/pre-launch.sh" --wait; then
  echo 'Close outcome uncertain: halt dispatches and reconcile the Phala operation before another update' >&2
  exit 1
fi
