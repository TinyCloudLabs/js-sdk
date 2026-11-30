import assert from 'node:assert/strict';
import fs from 'node:fs';
const web=fs.readFileSync('packages/web-sdk/src/modules/tcw.ts','utf8');
const node=fs.readFileSync('packages/node-sdk/src/TinyCloudNode.ts','utf8');
assert(web.includes('if (fencing.isSignedOut?.(restoreAddress, loaded.data.signature))'));
assert(node.includes('await this.accountRegistryTail;'));
// Minimal scheduling models of the observed source paths, not full SDK integration tests.
let fenced=false, committed=false;
let release; const barrier=new Promise(r=>release=r);
const restore=(async()=>{if(fenced)return; await barrier; committed=true;})();
fenced=true; release(); await restore;
assert(fenced && committed);
let now=1, expiry=2; committed=false;
let resume; const tail=new Promise(r=>resume=r);
const renew=(async()=>{if(expiry<=now)return; await tail; committed=true;})();
now=3; resume(); await renew;
assert(expiry<=now && committed);
console.log('PASS scheduling models: fence changes during await; expiry passes during accountRegistryTail. Full SDK repro still required.');
