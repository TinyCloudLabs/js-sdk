import {writeFileSync} from 'node:fs';
const originalFetch=globalThis.fetch;
globalThis.fetch=Object.assign(async(...args:Parameters<typeof fetch>)=>{
 const response=await originalFetch(...args);
 const input=args[0]; const url=typeof input==='string'?input:input instanceof URL?input.href:input.url;
 if(new URL(url).pathname==='/hooks/events'&&response.ok&&response.body){
  const copy=response.clone();
  void(async()=>{let buffer='';const reader=copy.body!.getReader();const decoder=new TextDecoder();try{for(;;){const {done,value}=await reader.read();if(done)break;buffer+=decoder.decode(value,{stream:true}).replace(/\r\n/g,'\n');for(let at;(at=buffer.indexOf('\n\n'))>=0;){const frame=buffer.slice(0,at);buffer=buffer.slice(at+2);const line=frame.split('\n').find(line=>line.startsWith('data:'));if(!line)continue;const event=JSON.parse(line.slice(5));console.log('RAW_HOOK',JSON.stringify({at:new Date().toISOString(),type:event.type,space:event.space,service:event.service,path:event.path,databasePath:event.databasePath}));}}}catch{}finally{reader.releaseLock();}})();
 }
 return response;
},originalFetch);
// Diagnostic module-loading boundary: the fetch observer must precede SDK module initialization.
const {ProfileManager}=await import('../packages/cli/src/config/profiles');
const {ensureAuthenticated}=await import('../packages/cli/src/lib/sdk');
const node=await ensureAuthenticated(await ProfileManager.resolveContext({profile:'feed-agent'}));
const abort=new AbortController();const timer=setTimeout(()=>abort.abort(),30000);
const space=node.spaceId;if(!space)throw new Error('Fixture agent has no authenticated primary space');
const subscription={space,service:'sql',pathPrefix:'xyz.tinycloud.tinychat/feed/feed_responses_fixture'};
console.log('SUBSCRIPTION',JSON.stringify(subscription));
try{for await(const event of node.hooks.subscribe([subscription],{signal:abort.signal,onReady(){console.log('HOOK_READY',new Date().toISOString());writeFileSync('/tmp/tc2204-node-224dd.2tuglJ/hook-wire-ready.json',JSON.stringify({at:new Date().toISOString(),subscription}));}})){console.log('MATCHED_HOOK',JSON.stringify({at:new Date().toISOString(),space:event.space,path:event.path,databasePath:event.databasePath}));}}finally{clearTimeout(timer);}
