---
"@tinycloud/bootstrap": minor
"@tinycloud/sdk-core": minor
"@tinycloud/share-envelope": minor
"@tinycloud/web-sdk": patch
"@tinycloud/cli": minor
---

Include `credentials`, `files-for-you`, and `messages` in `BOOTSTRAP_SPACE_NAMES` with canonical space manifests so v2 location records and TinyCloud One repair include all first-party spaces (`biometrics` remains excluded until explicit enrollment). Details: TC-4650.

Add `registry-publish` approval request support (`buildRegistryPublishApprovalSpec`, `checkRegistryPublishResultBinding`) to `@tinycloud/share-envelope/links` and wire OpenKey approval-link signing (including `--timeout` and pending-request resumption) into `tinycloud registry publish` so OpenKey profiles can sign and publish v2 location records from the CLI without raw private keys. Details: TC-4651.
