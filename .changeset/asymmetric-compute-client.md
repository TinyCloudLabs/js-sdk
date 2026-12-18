---
"@tinycloud/sdk-core": minor
"@tinycloud/sdk-services": minor
---

Add TinyCloud Asymmetric Compute (`tinycloud.compute/*` and credential-bound compute routes) client helpers in `@tinycloud/sdk-services/compute` and re-export them from `@tinycloud/sdk-core`: `ComputeClient` (`deployArtifact`, `putBinding`, `listBindings`, `getBinding`, `invokeBinding`, `createAlias`, `putCredentialBinding`, `presentCredential`), canonical Blake3 `FunctionCid` helpers (`functionCidFromWasm`, `parseFunctionCid`, `verifyFunctionCid`), schema digest and Half A binding-root fact helpers (`hashOutputSchemaHex`, `buildComputeBindingRootFacts`), and strict Ed25519 receipt verifiers (`verifyComputeExecutionReceipt`, `verifySignedComputeReceipt`).

Details: TC-4722
