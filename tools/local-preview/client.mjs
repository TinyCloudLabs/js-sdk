import { TinyCloudWeb } from '@tinycloud/web-sdk';

// This module is resolved only by the preview build, never the app's normal build.
export async function previewClient(manifest) {
  const endpoint = '/__tinycloud_preview/';
  const wallet = await fetch(`${endpoint}wallet`);
  if (!wallet.ok) throw new Error('Preview wallet is unavailable');
  const { address, host } = await wallet.json();
  const provider = {
    async request({ method, params }) {
      switch (method) {
        case 'eth_accounts':
        case 'eth_requestAccounts': return [address];
        case 'eth_chainId': return '0x1';
        case 'personal_sign': {
          const response = await fetch(`${endpoint}sign`, { method: 'POST', body: params[0] });
          if (!response.ok) throw new Error('Preview wallet refused to sign');
          return response.json();
        }
        default: throw new Error(`Preview wallet does not support ${method}`);
      }
    },
  };
  return TinyCloudWeb.create({ provider, manifest, tinycloudHosts: [host], tinycloudRegistryUrl: location.origin,
    autoDiscoverLocalNode: false, persistSession: true });
}
