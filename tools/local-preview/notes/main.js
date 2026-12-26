import { OpenKey, OpenKeyProvider } from '@openkey/sdk';
import { TinyCloudWeb } from '@tinycloud/web-sdk';
import { mountNotes } from './notes.js';
import { manifest } from './manifest.js';

mountNotes({
  label: 'Sign in with OpenKey',
  async connect() {
    const openkey = new OpenKey({ host: 'https://openkey.so' });
    const auth = await openkey.connect();
    const client = await TinyCloudWeb.create({ provider: new OpenKeyProvider(openkey, auth), manifest, persistSession: true });
    await client.signIn();
    return client;
  },
});
