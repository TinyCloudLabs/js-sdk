import { previewClient } from './client.mjs';
import { mountNotes } from './notes.js';
import { manifest } from './manifest.js';

const client = previewClient(manifest);
mountNotes({
  label: 'Sign in as test user',
  async connect() { const sdk = await client; await sdk.signIn(); return sdk; },
  async restore() { const sdk = await client; return (await sdk.restoreSession()).status === 'restored' ? sdk : null; },
});
