# Hosted MCP: the requester DIDs OpenKey must list (TC-3617)

OpenKey names the hosted MCP ("TinyCloud MCP", "ChatGPT via TinyCloud", ...) only when the approval request is signed by a key listed in `apps/web/src/lib/delegate-link-policy.ts` (`TINYCLOUD_MCP_REQUESTER_DIDS`). Those keys are derived from `TC_MCP_STATE_SECRET` (`packages/mcp/src/requester-keys.ts`), so the DIDs are public values that only someone with the secret can compute. They are not secret and need no new credential.

The production CVM runs a production OS image with no SSH and no exec, so the DIDs are not read from the container. The same secret is a GitHub Actions secret of the `production` environment (`mcp-image.yml` writes it into the deploy environment), so a workflow derives them.

## Print the DIDs

```bash
gh workflow run mcp-image.yml --ref master -f print_requester_dids=true
gh run watch   # then read the "Print the requester DIDs" step
```

- It runs from `master` only; a dispatch from another ref runs nothing that reads the secret.
- It is exclusive: `package_version`, `image_digest` and `preflight_only` must be empty. It builds and deploys nothing and uses no Phala, Cloudflare, registry or log-shipping credential; only the `production` environment approval and `TC_MCP_STATE_SECRET`.
- The step prints exactly five `label did` lines and nothing else (`.github/scripts/print-requester-dids.mjs`, held equal to `requesterDidLines` by `requester-keys.test.ts`). It never prints the secret, a seed or a key; the secret is a masked Actions secret.

Use the five lines for `TINYCLOUD_MCP_REQUESTER_DIDS` (`hosted`, `chatgpt`, `claude`, `grok`, `muse`).

## Cross-check after deploy

A 0.12.1 server logs one line at start with the DIDs it signs with: `[tinycloud-mcp-http] requester dids: hosted=did:key:... chatgpt=did:key:... ...`. Compare it with `TINYCLOUD_MCP_REQUESTER_DIDS`; they must be equal. (Where a container shell is available, `tinycloud-mcp-http --print-requester-dids` prints the same lines and starts no server.) The line is free text, so the log shipper's allowlist drops it; read it from the CVM's logs.

For the test secret `test-secret-that-is-at-least-thirty-two-bytes` the output starts `hosted did:key:z6MksBJXNyUpE9XueJfoi6vqJroFN59QxbMdS7MwzZxbG1Fq` (all five are pinned in OpenKey's tests; they are never production values).

## When the DIDs change

Rotating `TC_MCP_STATE_SECRET`, or changing a label in `requester-keys.ts`, changes the DIDs. OpenKey then shows "Not verified" for new approvals until `TINYCLOUD_MCP_REQUESTER_DIDS` is updated and the web is published. Existing connected accounts are not affected.
