#!/usr/bin/env bash
set -euo pipefail

here=$(cd "$(dirname "$0")" && pwd)
source_compose="$here/../../packages/mcp/docker-compose.phala.yml"
scratch=$(mktemp -d)
trap 'rm -rf -- "$scratch"' EXIT
# A comment at services' indentation must not orphan the MCP fields below it.
# shellcheck disable=SC2016
sed '/^    image: ${TINYCLOUD_MCP_IMAGE}$/a\  # still inside the parsed mcp service' "$source_compose" > "$scratch/comment.yml"
bash "$here/prepare-mcp-close.sh" "$scratch/comment.yml" "$scratch/closed"
grep -Fx '  # still inside the parsed mcp service' "$scratch/closed/compose.yml" >/dev/null
grep -F "CLOUDFLARE_API_TOKEN=\${CLOUDFLARE_API_TOKEN}" "$scratch/closed/compose.yml" >/dev/null
if grep -Eq '^[[:space:]]*docker .*prune' "$scratch/closed/pre-launch.sh"; then
  echo 'Closed pre-launch script still tries to prune Docker data' >&2
  exit 1
fi
# Renaming the target mount in the source must fail before an unsafe close can be submitted.
sed 's|mcp-state:/var/lib/tinycloud-mcp|mcp-state:/wrong-path|' "$source_compose" > "$scratch/mount-drift.yml"
if bash "$here/prepare-mcp-close.sh" "$scratch/mount-drift.yml" "$scratch/rejected"; then
  echo 'Closed Compose accepted a mismatched normal state mount' >&2
  exit 1
fi
echo 'Closed Compose handles an intervening comment, preserves literal variables, and refuses state mount drift.'

# Model the pinned CLI's normalization on `cvms get`; only `api` returns the raw status.
mkdir "$scratch/bin"
cat > "$scratch/bin/phala" <<'PHALA'
#!/usr/bin/env bash
set -euo pipefail
case "$1" in
  api) printf '%s\n' "$MOCK_CVM" ;;
  cvms) jq '.in_progress //= false' <<<"$MOCK_CVM" ;;
  deploy) touch "$CLOSE_SUBMITTED" ;;
  *) exit 2 ;;
esac
PHALA
chmod +x "$scratch/bin/phala"
cvm='{"name":"tinycloud-mcp","status":"running","os":{"is_dev":false,"name":"fixture-os","os_image_hash":"fixture-hash"},"vm_uuid":"12345678-1234-1234-1234-123456789abc"}'
for state in absent null true false; do
  reply=$cvm
  if [[ $state != absent ]]; then
    reply=$(jq -c --argjson state "$state" '.in_progress = $state' <<<"$cvm")
  fi
  marker="$scratch/submitted-$state"
  if PATH="$scratch/bin:$PATH" MOCK_CVM="$reply" CLOSE_SUBMITTED="$marker" \
    PHALA_CLOUD_API_KEY=fixture PHALA_OS_IMAGE=fixture-os PHALA_OS_IMAGE_HASH=fixture-hash \
    bash "$here/deploy-mcp-close.sh" "$scratch/closed"; then
    [[ $state == false && -f $marker ]] || { echo "Close accepted status $state" >&2; exit 1; }
  else
    [[ $state != false && ! -e $marker ]] || { echo "Wrong close result for status $state" >&2; exit 1; }
  fi
done
echo 'Close submits only when the raw CVM response explicitly reports idle.'
