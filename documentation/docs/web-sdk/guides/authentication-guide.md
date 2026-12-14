---
sidebar_position: 4
---

<img src="/img/tinycloudheader.png" alt="TinyCloud" width="100%" />

# Authentication

This guide covers how to use the authentication functionality provided by the TinyCloud Web SDK.

## Overview

The TinyCloud Web SDK provides a simple way to authenticate users using Ethereum wallets through Sign-In with Ethereum (SIWE). This allows you to verify user identity and manage permissions securely.

## Initializing Authentication

Authentication is handled by the `UserAuthorization` module, which is automatically initialized when you create a TinyCloudWeb instance:

```typescript
import { TinyCloudWeb, type Manifest } from '@tinycloud/web-sdk';

const manifest: Manifest = { app_id: 'com.example.notes', name: 'Notes' };

// Initialize the SDK
const tc = new TinyCloudWeb({
  manifest,
  siweConfig: {
    domain: 'example.com',
    statement: 'Sign in to Example App',
  }
});
```

## Connecting to a Wallet

To authenticate a user, first connect to their wallet:

```typescript
// Connect to the user's wallet
await tc.connect();

// Check if connected
const isConnected = tc.isConnected();
console.log('Connected:', isConnected);
```

The `connect` method will detect available wallets (such as MetaMask) and prompt the user to connect if necessary.

## Signing In

After connecting to a wallet, you can sign the user in:

```typescript
const nonce = await fetch('/api/siwe/nonce').then((response) => response.text());

// Sign in the user
await tc.signIn({ nonce });

// Check if signed in
const isSignedIn = tc.isSignedIn();
console.log('Signed in:', isSignedIn);
```

The `signIn` method will:
1. Generate a SIWE (Sign-In with Ethereum) message
2. Prompt the user to sign the message with their wallet
3. Verify the signature
4. Create a session for the user

If you pass `nonce` to `signIn()`, that value overrides `siweConfig.nonce` for that one call.

The nonce must come from your server or relying party backend. It should be stored server-side, verified on sign-in, and invalidated after use. Do not generate the SIWE nonce in the browser for production authentication flows.

## Signing in with OpenKey

Use `@openkey/sdk` 0.13.0-beta.8 or later. Pass the OpenKey client to TinyCloudWeb and call `signIn()` in the click handler:

```typescript
import { OpenKey } from '@openkey/sdk';
import { TinyCloudWeb, type Manifest } from '@tinycloud/web-sdk';

const manifest: Manifest = { app_id: 'com.example.notes', name: 'Notes' };

const openkey = new OpenKey({ appName: 'Example App' });
const tc = new TinyCloudWeb({ openkey: { client: openkey }, manifest });

signInButton.addEventListener('click', () => { void tc.signIn(); });
```

`signIn()` opens OpenKey in a top-level popup (`popup` mode) by default, which shares the user's `openkey.so` session cookie across tabs and apps. The user signs in to OpenKey and picks a key there, then approves the app's request in the same window. Don't call `openkey.connect()` before `signIn()`: it is handled in one flow. TinyCloudWeb checks the signed result against the request it prepared before it builds the session. If the popup can't open, `signIn()` rejects with code `POPUP_BLOCKED`; show a button that calls `signIn()` again from its own click.

An app that has already connected OpenKey (`const account = await openkey.connect()`, then `provider: new OpenKeyProvider(openkey, account)` in the config) can call `await tc.prepareSignIn()` before the click. `signIn()` then shows only the approval, starting in the click handler as Safari requires when using popups. A prepared request is used once and expires after five minutes. Call `prepareSignIn()` again after every sign-in attempt, including a canceled approval or a failed sign-in, and before the next click. Preparation also needs to be repeated if the button remains visible for more than five minutes.

OpenKey approval uses `popup` mode by default. You can set `openkey: { client: openkey, mode: 'iframe' }` for an embedded in-page dialog (or `mode: 'redirect'` for redirect flows); `redirect` mode uses the separate approval described above, and in an embedded app webview where popups don't open, `iframe` mode keeps the flow in-page.

### Asking for a voiceprint

Add a `biometrics` block to the manifest. OpenKey then shows a voiceprint screen in the same window, after the approval, where the user also sees which storage node keeps their voiceprint. Declining it doesn't fail the sign-in. The app computes the voiceprint on the device and sends only the voiceprint, never audio.

```typescript
const tc = new TinyCloudWeb({
  openkey: { client: openkey },
  manifest: {
    app_id: 'xyz.tinycloud.voiceprints',
    name: 'TinyCloud Voiceprints',
    biometrics: {
      modality: 'voiceprint',
      actions: ['enroll', 'match'],
      purpose: 'Sign in with your voice',
      retention: 'Until you revoke access or delete it in OpenKey',
      exported: false,
      audioStored: false,
      durationSeconds: 30 * 86400, // 60 seconds to one year; 30 days by default
    },
  },
});

signInButton.addEventListener('click', async () => {
  await tc.signIn();
  const grant = tc.biometricsGrant; // undefined when the user declined the voiceprint screen
  if (!grant) return;
  const voice = tc.biometrics(grant);

  const { enrolled, storageHost } = await voice.status();
  // Use the same model_id for enroll and match.
  const embedding: Float32Array = await embedOnDevice(audio); // then discard the audio
  if (!enrolled) {
    await voice.enroll({
      schema: 'tinycloud.biometrics.voiceprint/v1',
      embedding_fp32_b64: embedding, // a Float32Array; dim defaults to its length
      model_id: 'sherpa-onnx-nemo-en-titanet-large',
      model_version: 'sherpa-onnx-nemo-en-titanet-large',
      enrolled_speech_secs: 8,
    });
  }
  const matched: boolean = await voice.match({
    embedding_fp32_b64: await embedOnDevice(probeAudio),
    model_id: 'sherpa-onnx-nemo-en-titanet-large',
  });
  // voice.revoke() ends this app's access. The user deletes the voiceprint in OpenKey: Settings, then Biometrics.
});
```

`embedding_fp32_b64` also takes standard base64 of little-endian float32 values; pass `dim` with it. `dim` is at least 64. `enroll` creates a voiceprint and never replaces one: when one exists it is refused with `409 template_exists`. A request that fails is a `BiometricsRequestError`.

### Letting the user change the session expiry

Pass `openkey: { client: openkey, expiryChangeable: true }` to let the user change the session expiry in the OpenKey approval. TinyCloudWeb then accepts the changed expiry and builds the session with the value the user signed, so `session.siwe`, the stored session and the delegations you issue all use that expiry. Every other field of the signed message must still match the request, and the SDK refuses an expiry that is within 60 seconds of now, not after the message was issued, or later than 9999-12-31.

The option is a pass-through. `@openkey/sdk` >= 0.13.0 (beta: 0.13.0-beta.0) forwards `expiryChangeable` to the approval. `@openkey/sdk` 0.12.x ignores the option, so the user cannot change the expiry and the session keeps the requested one.

To limit how long a session the user can choose, add `maxExpiresAt`: `openkey: { client: openkey, expiryChangeable: true, maxExpiresAt: () => Date.now() + 7 * 24 * 60 * 60 * 1000 }`. It is the latest signed expiry you accept, as epoch milliseconds, a `Date`, or a function returning either. A function is called when the approval comes back, so the time the user spends on the approval page does not count against it. A signed expiry beyond it is refused before the session is built, stored or activated, with `OpenKey signedMessage expiry is later than the maximum for this request (the latest allowed is <time>); choose an earlier expiry`. `maxExpiresAt` is never sent to OpenKey and is never stored. It limits a changed expiry only: an expiry equal to the one the SDK requested is accepted, so keep `sessionExpirationMs` within it.

Two limits sit at the edges. The signed expiry must be more than 60 seconds away when the approval comes back, so the shortest pick OpenKey offers (one minute) is always refused, with `OpenKey signedMessage expiry must be more than 60 seconds from now; choose a longer expiry`. The latest expiry is 9999-12-31T23:59:59Z, the latest date a sign-in message can carry; there is no shorter limit. A later date is refused with `OpenKey signedMessage expiry is later than 9999-12-31, the latest date a TinyCloud signed message can carry; choose an earlier expiry`. OpenKey itself signs any expiry the user picks; the SDK is what refuses these, and each refusal says what to pick instead.

## Working with Sessions

The SDK manages user sessions automatically, but you can access session information if needed:

```typescript
// Get the current session
const session = tc.session;

// Access session properties
console.log('User address:', session.address);
console.log('Chain ID:', session.chainId);
```

Sessions are used to authorize operations like storage access without requiring the user to sign every request.

## Signing Out

To sign the user out:

```typescript
// Sign out the user
await tc.signOut();

// Verify signed out
console.log('Signed in:', tc.isSignedIn()); // false
```

Sign-out finishes on this device without waiting for the TinyCloud nodes. It also asks each node the session used to stop accepting its session key and the keys created while setting up the account; `nodeSignOutStatus()` reports which did:

```typescript
const status = await tc.nodeSignOutStatus();
if (status && status.nothingToRecord.length === 0 && status.notConfirmed.length === 0) {
  // Every node the session used confirmed it stopped accepting the key.
}
```

Each `notConfirmed` entry names the node and a reason (`unreachable`, `refused`, `unsupported` or `failed`). A node counts as done only when it confirms it recorded this. A node that can't be reached or doesn't support it keeps accepting those keys until the latest grant they hold ends, which can be after the session expires if the session was renewed or holds a longer delegation. A node refuses the whole retire when one root sent with it fails its checks, and names that root. Sign-out then sends that request once more without that root, so the node can still record the retire for the key's other grants. Other requests to that node go ahead. The node stays in `notConfirmed` as `refused` with that root's index, because it can still accept that root. If the second request is refused too, that refusal is reported and the node gets no further requests. A node's first request uses `keepalive` only while the sign-out's request bodies stay under 48 KiB in total (browsers allow 64 KiB per page). A page that unloads right after sign-out can lose the other requests and every retry.

The code that sends these requests loads when the session starts (sign-in or a restored session). A sign-out before it has loaded sends them once it loads, so a page that unloads first sends none. If it can't load, `nodeSignOutStatus()` lists every node in `notConfirmed` as `failed`.

Only the instance that set up the account holds its setup keys. After a reload, sign-out can't send them, and they expire on their own (7 days by default). Roots signed but never posted are held in memory only. After a reload, sign-out can't send them, so a node that receives one later accepts it until it expires. Signing in again while a session is live replaces it without retiring the old key, by design. Sign out first to retire it. Access the user gave apps and agents before signing out stays until they remove it in Settings.

## Custom Authorization

You can customize the authorization process with additional configuration:

```typescript
const manifest = { app_id: 'com.example.notes', name: 'Notes' };
const tc = new TinyCloudWeb({
  manifest,
  siweConfig: {
    domain: 'example.com',
    statement: 'Sign in to Example App with your Ethereum account.',
    uri: 'https://example.com',
    version: '1',
    chainId: 1, // Ethereum Mainnet
    resources: [
      'https://example.com/terms-of-service',
    ],
  }
});
```

When your backend issues the nonce before sign-in, pass it per call instead of hard-coding it in the constructor:

```typescript
const nonce = await fetch('/api/siwe/nonce').then((response) => response.text());
await tc.signIn({ nonce });
```

## Error Handling

Always handle potential errors during authentication:

```typescript
try {
  await tc.connect();
  await tc.signIn();
} catch (error) {
  console.error('Authentication error:', error);
  
  // Handle specific error cases
  if (error.code === 4001) {
    console.log('User rejected the connection request');
  } else if (error.code === 4902) {
    console.log('The requested chain is not added to the user\'s wallet');
  }
}
```

## Next Steps

Now that you understand how to authenticate users, you might want to explore:

- [Working with Storage](./storage-guide.md) - Learn how to securely store and retrieve data
- [API Reference](../api/) - Detailed reference for all SDK methods
