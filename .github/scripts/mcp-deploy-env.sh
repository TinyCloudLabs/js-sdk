#!/usr/bin/env bash

validate_mcp_native_service_credential() {
  local credential=${TC_MCP_NATIVE_SERVICE_CREDENTIAL-}
  [ -n "$credential" ] || { echo "::error::TC_MCP_NATIVE_SERVICE_CREDENTIAL is required" >&2; return 1; }

  case "$credential" in
    *$'\r'*|*$'\n'*)
      echo "::error::TC_MCP_NATIVE_SERVICE_CREDENTIAL must be a single-line value for Phala env-file transport" >&2
      return 1
      ;;
  esac

  local credential_bytes
  credential_bytes=$(LC_ALL=C printf '%s' "$credential" | wc -c | tr -d '[:space:]')
  if [ "$credential_bytes" -lt 32 ]; then
    echo "::error::TC_MCP_NATIVE_SERVICE_CREDENTIAL must contain at least 32 bytes" >&2
    return 1
  fi

  quote_mcp_phala_env_value TC_MCP_NATIVE_SERVICE_CREDENTIAL "$credential" >/dev/null
}

quote_mcp_phala_env_value() {
  local key=$1
  local value=$2

  case "$value" in
    *$'\r'*|*$'\n'*)
      echo "::error::$key must be a single-line value for Phala env-file transport" >&2
      return 1
      ;;
  esac

  case "$value" in
    *"'"*)
      case "$value" in
        *'`'*)
          case "$value" in
            *'"'*|*'\n'*|*'\r'*)
              echo "::error::$key cannot be represented faithfully in a Phala env file" >&2
              return 1
              ;;
          esac
          printf '"%s"' "$value"
          ;;
        *)
          printf "\`%s\`" "$value"
          ;;
      esac
      ;;
    *)
      printf "'%s'" "$value"
      ;;
  esac
}

# The optional erase operator key is a public key, not a secret. Empty or unset leaves the endpoint disabled; a
# value that is not exactly one OpenSSH ssh-ed25519 public key line stops the deploy. The value is never echoed.
validate_mcp_erase_operator_key() {
  local key=${TC_MCP_ERASE_OPERATOR_KEY-}
  local pattern='^ssh-ed25519 [A-Za-z0-9+/]{68}( [^[:cntrl:]]{0,128})?$'
  [ -n "$key" ] || return 0
  # The decoded blob must be the OpenSSH ed25519 public key structure the runtime accepts: a 4-byte length (11) and
  # "ssh-ed25519", then a 4-byte length (32) and the 32 key bytes, 51 bytes in all.
  local blob hex=
  if [[ $key =~ $pattern ]]; then
    blob=${key#ssh-ed25519 }
    blob=${blob%% *}
    hex=$(printf '%s' "$blob" | base64 -d 2>/dev/null | od -An -v -tx1 | tr -d ' \n') || hex=
  fi
  if [[ ! $hex =~ ^0000000b7373682d6564323535313900000020[0-9a-f]{64}$ ]]; then
    echo "::error::TC_MCP_ERASE_OPERATOR_KEY must be one OpenSSH ssh-ed25519 public key line" >&2
    return 1
  fi
  quote_mcp_phala_env_value TC_MCP_ERASE_OPERATOR_KEY "$key" >/dev/null
}

write_mcp_deploy_env_file() {
  local -a keys=(
    TINYCLOUD_MCP_IMAGE
    CLOUDFLARE_API_TOKEN
    TC_MCP_STATE_SECRET
    TC_MCP_INTROSPECTION_CLIENT_ID
    TC_MCP_INTROSPECTION_CLIENT_SECRET
    TC_MCP_NATIVE_SERVICE_CREDENTIAL
    BETTERSTACK_SOURCE_TOKEN
    TC_MCP_ERASE_OPERATOR_KEY
    CERTBOT_EMAIL
  )
  # Optional values are left out when unset or empty, so a missing one never blocks a deploy or a rollback.
  local -a optional_keys=(BETTERSTACK_SOURCE_TOKEN TC_MCP_ERASE_OPERATOR_KEY)
  local -a entries=()
  local key value quoted

  validate_mcp_native_service_credential || return 1
  validate_mcp_erase_operator_key || return 1

  for key in "${keys[@]}"; do
    value=
    if [[ -v $key ]]; then value=${!key}; fi
    if [ -z "$value" ]; then
      case " ${optional_keys[*]} " in
        *" $key "*)
          if [ "$key" = BETTERSTACK_SOURCE_TOKEN ]; then
            echo "::notice::$key is not set: the MCP log shipper stays idle and MCP log status is NOT AVAILABLE" >&2
          else
            echo "::notice::$key is not set: the optional feature it enables stays off" >&2
          fi
          continue
          ;;
      esac
      echo "::error::$key is required for MCP deployment" >&2
      return 1
    fi
    if ! quoted=$(quote_mcp_phala_env_value "$key" "$value"); then
      return 1
    fi
    entries+=("$key=$quoted")
  done

  # Optional public value: written only when set, so an unset variable leaves the file as before.
  local muse_challenge=${TC_MCP_MUSE_CHALLENGE-}
  if [ -n "$muse_challenge" ]; then
    if ! [[ "$muse_challenge" =~ ^(muse-challenge=)?[A-Za-z0-9_-]{1,256}$ ]]; then
      echo "::error::TC_MCP_MUSE_CHALLENGE must be the Muse token or the line muse-challenge=<token>" >&2
      return 1
    fi
    entries+=("TC_MCP_MUSE_CHALLENGE=$(quote_mcp_phala_env_value TC_MCP_MUSE_CHALLENGE "$muse_challenge")")
  fi

  umask 077
  MCP_DEPLOY_ENV_FILE=$(mktemp "${RUNNER_TEMP:-${TMPDIR:-/tmp}}/mcp-deploy-env.XXXXXX") || return 1
  if ! printf '%s\n' "${entries[@]}" > "$MCP_DEPLOY_ENV_FILE" || ! chmod 0600 "$MCP_DEPLOY_ENV_FILE"; then
    rm -f -- "$MCP_DEPLOY_ENV_FILE"
    MCP_DEPLOY_ENV_FILE=
    echo "::error::Could not create the MCP deployment environment file" >&2
    return 1
  fi

  trap 'rm -f -- "$MCP_DEPLOY_ENV_FILE"' EXIT
  unset value quoted entries
}
