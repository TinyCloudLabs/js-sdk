---
"@tinycloud/mcp": minor
---

Reduce `tools/list` payload size by ~95% and streamline the hosted `/mcp` and local `stdio` tool surfaces.

- Omit verbose result `outputSchema` definitions from `tools/list` while preserving `structuredContent` on every `tools/call` response across all surfaces.
- Consolidate hosted `/mcp` and local `stdio` tools into strict, flat, `verb_noun` toolsets (`get_auth_status`, `request_read_scope`, `list_account`, `list_kv`, `get_kv`, `put_kv`, `delete_kv`, `read_page`, `list_knowledge`, `read_knowledge`, `query_sql`, `execute_sql`, `get_secret`, `get_apps_context`, `read_app_records`, `write_app_records`, `query_app_records`, plus local-only `import_auth_grant`, `check_secrets_status`, and `share_email`), with `<= 220`-character descriptions, `additionalProperties: false`, and zero root `anyOf`.
- Make `get_apps_context` pure read-only (`readOnlyHint: true`) by moving optional IANA timezone updates to `write_app_records`, and automatically hide `connect_account` from `tools/list` once a tenant is connected while keeping cached pre-approval calls working.
- Preserve reviewed `tinycloud_*` tool names on public assistant directory endpoints (`/chatgpt/mcp`, `/claude/mcp`, `/grok/mcp`, `/muse/mcp`) and the native connector surface.
- Add per-caller narrowing via `?read_only=true` and `?toolsets=...` on HTTP and `--read-only` / `--toolsets` on `tinycloud-mcp`, with dynamically generated server `instructions` matching only registered tools.
- Skip the process-scoped registry verdict cache on native grant-checked calls so location-record changes take effect on the next call.

Details: TC-4783
