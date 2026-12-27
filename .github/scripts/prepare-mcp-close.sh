#!/usr/bin/env bash
set -euo pipefail

here=$(cd "$(dirname "$0")" && pwd)
source_compose=${1:?expected source Compose}
out=${2:?expected output directory}
mkdir -p "$out"
# Splice only the mcp service, leaving the ingress command and literal Compose variables alone.
# Comments do not end a YAML mapping, even if they are less indented than its fields.
awk '
  FNR == NR { replacement = replacement "    " $0 "\n"; next }
  /^[^[:space:]#]/ { services = ($0 == "services:") }
  services && /^  mcp:$/ { print; printf "%s", replacement; skip = 1; count++; next }
  skip && /^    / { next }
  !/^[[:space:]]*(#.*)?$/ { skip = 0 }
  { print }
  END { if (count != 1) exit 1 }
' "$here/mcp-closed-service.yml" "$source_compose" > "$out/compose.yml"

# Validate the actual Compose models, without expanding any variables or reading env files.
model() {
  docker compose --env-file /dev/null -p tinycloud-mcp -f "$1" config \
    --no-interpolate --no-env-resolution --no-path-resolution --format json
}
{
  printf 'services:\n  mcp:\n'
  sed 's/^/    /' "$here/mcp-closed-service.yml"
  printf 'volumes:\n  mcp-state: {}\n'
} > "$out/template.yml"
model "$source_compose" > "$out/source.json"
model "$out/compose.yml" > "$out/closed.json"
model "$out/template.yml" > "$out/template.json"
if ! jq -es '
  .[0] as $source | .[1] as $closed | .[2] as $template |
  ($source | del(.services.mcp)) == ($closed | del(.services.mcp)) and
  $closed.services.mcp == $template.services.mcp and
  any($source.services.mcp.volumes[]; .type == "volume" and .source == "mcp-state" and
      .target == "/var/lib/tinycloud-mcp" and .read_only != true)
' "$out/source.json" "$out/closed.json" "$out/template.json" >/dev/null; then
  echo 'Closed Compose differs outside services.mcp, differs from the responder template, or lost its state mount' >&2
  exit 1
fi

# Strip the vendored cleanup function and call for close only. Keep the normal entrypoint untouched.
awk '
  /^# Function: Perform Docker cleanup$/ { next }
  /^perform_cleanup\(\) \{$/ { skip = 1; functions++; next }
  skip && /^\}$/ { skip = 0; next }
  skip { next }
  /^perform_cleanup$/ { calls++; next }
  { print }
  END { if (skip || functions != 1 || calls != 1) exit 1 }
' "$here/phala-prelaunch.sh" > "$out/pre-launch.sh"
bash -n "$out/pre-launch.sh"
if (( $(wc -c < "$out/compose.yml") + $(wc -c < "$out/pre-launch.sh") > 204800 )); then
  echo 'Closed Compose and pre-launch script exceed the Phala upload limit' >&2
  exit 1
fi
