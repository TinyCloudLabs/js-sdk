---
"@tinycloud/sdk-core": minor
"@tinycloud/node-sdk": minor
"@tinycloud/web-sdk": minor
---

Team spaces: a space folder shared with every member of an org. `createTeamSpace({ org: { issuerDid, descriptorDigests: { paid, free } }, claims? })` on `TinyCloudNode` and the web SDK registers a credential policy over `shared/` of an owned space and returns a `TeamSpace` handle. A member calls `joinTeamSpace({ teamSpace, credential })` with their org-membership credential and then reads all of `shared/` and writes under `shared/<their EIP-55 address>/`. The admin keeps access through space ownership; claims such as `role` only narrow who is admitted.

`grantCredentialAccess({ requirement, issuerDid, contentSource, capabilities })` is the general form: it signs a Policy/v2 for any credential requirement, publishes its two owner roots and registers it. Grants default to 30 days.

`@tinycloud/sdk-core` adds `createOrgMembershipRequirement` (profile `tinycloud.org-membership/v1`, credential type `opencredentials.org-membership/v1`, 365-day freshness, paid and free admitted rows), `createXAccountCredentialRequirement` (`tinycloud.x-verification/v2`), the `writer-prefix` capability selector, `teamSpaceCapabilityCeiling`, `teamSpaceMemberCapabilities`, `signUnifiedPolicyV2` and `validateTeamSpace`. A policy's `issuerKid` is optional: without it any key of the issuer the node trusts is accepted. Org-membership credentials are admitted with an account (presentation v3); presentation v4 refuses them with `credential-profile-requires-account`. Capabilities naming one resource merge into one attenuation entry when their caveats match; overlapping actions are refused with `capability-duplicate`. Share recipients include `{ kind: "xAccount", xAccountId }`.

Details: TC-1553
