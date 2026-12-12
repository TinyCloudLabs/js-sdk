---
"@tinycloud/cli": minor
"@tinycloud/sdk-services": minor
"@tinycloud/sdk-core": minor
"@tinycloud/node-sdk": minor
"@tinycloud/operations": minor
"@tinycloud/web-sdk": patch
---

Add self-hosted onboarding and friend-hosting operator tooling alongside machine storage quota handling:

- **CLI `tinycloud node add-host`**: Register a local or `--url` `tinycloud-node` in your Registry v2 location record while keeping existing hosts and `encryptionNode` intact (and pairing with TinyCloud Hosted on initial publication). Leaving TinyCloud hosting later happens in `tinycloud.one` under `Settings -> Where your data lives`.
- **CLI `tinycloud node hosting`**: Added `allow`, `deny`, `quota`, `list`, `evict`, `purge`, and `limit` subcommands with `--config` and `--json` support.
- **Storage `507` & `manageUrl`**: Map HTTP `507` (`node_storage_full` / `sql_database_size_limit`) to `ErrorCodes.NODE_STORAGE_FULL` (`NODE_STORAGE_FULL_MESSAGE`) across `@tinycloud/sdk-services`, `@tinycloud/operations`, `@tinycloud/node-sdk`, and `@tinycloud/cli`; make `StorageStatus.manageUrl` / `StorageUsage.manageUrl` optional so self-hosted nodes omit billing links; remove billing upgrade copy from storage-full messages where no billing portal applies.
- **Hosted space discovery helpers**: Export `listHostedSpacesPage`, `listAllHostedSpaces`, and `createPkhSpaceListAuthorizer` for `POST /space/list` discovery (with graceful `404` fallback).

Details: TC-1446
