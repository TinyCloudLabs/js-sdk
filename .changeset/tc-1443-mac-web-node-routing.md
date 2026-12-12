---
"@tinycloud/sdk-core": minor
"@tinycloud/sdk-services": minor
"@tinycloud/node-sdk": minor
"@tinycloud/web-sdk": minor
"@tinycloud/operations": patch
---

Align local-node defaults and fail-closed personal-node routing for web and desktop apps:

- Change `DEFAULT_LOCAL_NODE_URL` to `http://127.0.0.1:8081` and add LAN HTTPS derivation and ranking helpers (`deriveLocalLinkCandidatesFromRemoteUrl`, `extractLocalLinkCandidatesFromRecordV2`, `rankReachableDestinations`, `classifyNodeTransport`, `DEFAULT_LOCAL_LINK_PORT`) for `*.tinycloud.link` and `*.local.tinycloud.link` nodes, plus v2 registry record discovery in `discoverLocalTinyCloudNode`.
- Add `NodeUnreachableError` (`code: "node_unreachable"`) and `onChainResolver` support on registry lookup policy so registered owners and explicit local-node configurations fail closed when reachable hosts are offline instead of falling back to `node.tinycloud.xyz`.
- Prefer verified `*.local.tinycloud.link` LAN HTTPS over remote `*.tinycloud.link` at sign-in and resource routing, allow multi-host sign-in when at least one verified host responds, evict stale LAN shortcuts on failure, and expose `activeNodeInfo` across `NodeUserAuthorization`, `TinyCloudNode`, and `TinyCloudWeb`.
- Activate a session on every node it needs: redundant hosts of the same space fail over to each other (and a LAN shortcut falls back to its remote origin), each requested space and the encryption node must activate, a node serving several spaces is activated once, and a required space or encryption node that cannot be reached surfaces `PartialNodeWriteError`. Derived `*.local.tinycloud.link` probes are bounded by `LOCAL_LINK_PROBE_TIMEOUT_MS` at both sign-in and session activation.

Details: TC-1443, TC-1444
