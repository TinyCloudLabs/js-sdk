import { TinyCloudNode } from '../../packages/node-sdk/src/TinyCloudNode';
import { NodeWasmBindings } from '../../packages/node-sdk/src/NodeWasmBindings';
import { signedRestorableSession } from '../../packages/node-sdk/src/test-support/signed-restorable-session';
const proof=await signedRestorableSession();
globalThis.fetch=async()=>{throw Error('Network forbidden');};
const node:any=new TinyCloudNode({host:'https://synthetic.invalid',wasmBindings:new NodeWasmBindings(),autoDiscoverLocalNode:false});
let release:any; node.accountRegistryTail=new Promise(r=>release=r);
const original=Date.now; let time=original(); Date.now=()=>time;
const pending=node.restoreSession({...proof,tinycloudHosts:['https://synthetic.invalid']});
await new Promise(r=>setTimeout(r,25));
time=Date.parse(proof.expiresAt)+1000; release();
try {await pending;console.log(JSON.stringify({restored:true,expired:Date.now()>Date.parse(proof.expiresAt),active:!!node.restorableSession}));} finally {Date.now=original;}
