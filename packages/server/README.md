# @tinycloud/server

Reusable server and agent helpers for TinyCloud backends.

Servers use a raw Ethereum private key as a stable `did:pkh` identity. OpenKey is
for browser and human-owner sign-in flows; it is not the backend identity.

```ts
import {
  createServerDelegateClient,
  createServerIdentity,
  createSiweSession,
} from "@tinycloud/server";

const manifest = { app_id: 'com.example.notes', name: 'Notes' };

const identity = await createServerIdentity({
  privateKey: process.env.TC_SERVER_PRIVATE_KEY!,
  host: process.env.TC_HOST,
  manifest,
});

console.log(identity.did);

const delegated = createServerDelegateClient({
  privateKey: process.env.TC_SERVER_PRIVATE_KEY!,
  host: process.env.TC_HOST,
  delegation: ownerDelegation,
});

const githubToken = await delegated.getSecret("GITHUB_TOKEN", { scope: "githaiku" });

const auth = createSiweSession({
  jwtSecret: process.env.TC_SERVER_PRIVATE_KEY!,
  allowedOrigins: ["https://app.example.com"], // required: the origins you sign people in for
});
const nonce = auth.issueNonce(ownerAddress);
const session = await auth.verify(siweMessage, signature);
const owner = auth.verifyToken(session.token);
```

For dstack TEEs, derive the server key from the guest-agent client and pass it to
`createServerIdentity`:

```ts
import { deriveDstackPrivateKey } from "@tinycloud/server";

const privateKey = await deriveDstackPrivateKey({
  client: dstackClient,
  path: "my-app/keys/server",
  purpose: "server",
});
```

`createServerDelegateClient` activates the whole PortableDelegation before
reading secrets. That keeps both the delegated KV-get and
`tinycloud.encryption/decrypt` proof in the activation chain.

## SIWE sign-in policy

`createSiweSession` needs `allowedOrigins`, a non-empty list of bare origins
(`https://host[:port]`, no path, no trailing slash). It throws at construction
without one; there is no default that accepts anything. `verify` refuses, with
a `SiwePolicyError` (a `ServerAuthError`) and before spending the nonce, a message whose:

- domain (line 1) is not the host of an allowed origin (`siwe_domain`);
- `URI:` line is not that same origin, or appears more than once (`siwe_uri`, `siwe_malformed`);
- `Expiration Time` is missing, past or not a date (`siwe_expired`, `siwe_malformed`);
- `Not Before` is not a date, or is more than 60 s ahead (`siwe_malformed`, `siwe_not_yet_valid`).

The validity window is not capped. `verifySiweMessage` checks the signature
only; call `checkSiwePolicy` yourself if you use it without `createSiweSession`.
