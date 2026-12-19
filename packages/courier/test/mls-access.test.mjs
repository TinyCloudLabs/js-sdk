// SDK adapter tests. The SDK objects below are test-only stand-ins with the TinyCloud SDK result shapes;
// production code receives the real TinyCloudWeb / TinyCloudNode. Set ACCESS_BUILD to test an isolated build.
import test from 'node:test'
import assert from 'node:assert/strict'
import {ed25519} from '@noble/curves/ed25519.js'
import {base58} from '@scure/base'
import {createHash} from 'node:crypto'
const dir=process.env.ACCESS_BUILD??'../dist/mls'
const {agentAccess}=await import(`${dir}/node-access.js`)
const {ownerAccess,agentAccessWith,decodeDelegation,STATUS_TTL_MS,GRANT_EXPIRY_MS,MIN_GRANT_MS}=await import(`${dir}/access.js`)
const {STREAM,AUTH}=await import(`${dir}/ports.js`)

const addr='0x'+'ab'.repeat(20)
const account=`did:pkh:eip155:1:${addr}`
const spaceId=`tinycloud:pkh:eip155:1:${addr}:agents`
const host='https://node.tinycloud.xyz'
const keypair=()=>{const d=ed25519.utils.randomSecretKey(),x=ed25519.getPublicKey(d)
  return {did:`did:key:z${base58.encode(Uint8Array.from([0xed,1,...x]))}`,jwk:{kty:'OKP',crv:'Ed25519',x:Buffer.from(x).toString('base64url'),d:Buffer.from(d).toString('base64url')}}}
const cidOf=a=>'b'+createHash('sha256').update(a).digest('hex')
const ok=data=>({ok:true,data})

const ownerDid=keypair().did
const flags=s=>({status:s,exists:s!=='not_found',active:s==='active',revoked:s==='revoked',expired:s==='expired'})
function hostSim(){
  const st=new Map(),kv=new Map()
  const kvApi={async get(k){return kv.has(k)?ok({data:kv.get(k),headers:{}}):{ok:false,error:{code:'KV_NOT_FOUND'}}},
    async put(k,v,o){if(o?.ifNoneMatch==='*'&&kv.has(k))return {ok:false,error:{code:'KV_PRECONDITION_FAILED'}};kv.set(k,v);return ok(undefined)}}
  const statusOf=async cid=>ok({cid,...flags(st.get(cid)??'not_found')})
  return {st,kv,kvApi,statusOf,statusCalls:0}
}
// SDK delegateTo shape: compact UCAN bytes carry the signed attenuation; resources mirror it as tinycloud.kv/<action>.
// Like TinyCloudNode.delegateTo, the child expiry is clamped to the owner session's expiry (sessionMs from now).
function owner(h,{tamper,sessionMs=30*86400000,nodeHost=host,grantSpace=spaceId}={}){
  const sessionEnd=Date.now()+sessionMs
  return {address:addr,sessionDid:ownerDid,calls:0,minted:0,
    async delegateTo(did,perms,o){
      assert.equal(o.disableSubDelegation,true);assert.equal(o.requireActivation,true);assert.equal(o.expiry,7*86400000)
      this.minted++
      const exp=new Date(Math.min(Date.now()+o.expiry,sessionEnd))
      const auth=`h.${Buffer.from(JSON.stringify({iss:this.sessionDid+'#key',aud:did,exp:exp.getTime(),perms,n:Math.random()})).toString('base64url')}.s`
      let d={cid:cidOf(auth),delegationHeader:{Authorization:auth},ownerAddress:addr,chainId:1,host:nodeHost,spaceId:grantSpace,path:perms[0].path,actions:perms[0].actions.map(a=>`${perms[0].service}/${a}`),
        expiry:exp,delegateDID:did,delegatorDID:account,disableSubDelegation:true,
        resources:perms.map(p=>({service:p.service.replace(/^tinycloud\./,''),space:p.space,path:p.path,actions:p.actions.map(a=>a.includes('/')?a:`${p.service}/${a}`)}))}
      if(tamper)d=tamper(d)
      await o.onPrepared?.(d)
      h.st.set(d.cid,'active');return {delegation:d,prompted:false}},
    async revokeDelegation(cid){this.calls++;if(this.calls===1)return {ok:false,error:{code:'NETWORK'}};h.st.set(cid,'revoked');return ok({revoked:true,cid})},
    getDelegationStatus:h.statusOf}
}
// Mirrors activateValidatedRuntimeDelegation: cid from bytes, signed audience/expiry/attenuation, authorize before install.
// Same SDK stand-in, activating on a non-default node origin.
const sdkActivateAt=want=>async(node,d,o)=>{assert.equal(o.host,want);return {...(await sdkActivate(node,d,{...o,host})),host:want}}
async function sdkActivate(node,d,o){
  assert.equal(o.host,host)
  if(node.computeDelegationCid(d.delegationHeader.Authorization)!==d.cid)throw Object.assign(new Error('cid'),{reason:'cid_mismatch'})
  const p=JSON.parse(Buffer.from(d.delegationHeader.Authorization.split('.')[1],'base64url'))
  if(p.aud!==node.sessionDid.split('#')[0]||p.exp!==d.expiry.getTime())throw Object.assign(new Error('aud'),{reason:'audience_mismatch'})
  const eff=p.perms.map(x=>({service:x.service,space:x.space,path:x.path,actions:x.actions.map(a=>a.includes('/')?a:`${x.service}/${a}`).sort()}))
  if(!o.authorize(eff))throw new Error('Runtime delegation is not authorized for this runtime.')
  node.installed.push(d.cid)
  return {cid:d.cid,delegation:d,effectivePermissions:eff,expiry:new Date(p.exp),audience:p.aud,host:o.host}
}
const restored=(h,ses)=>({did:account,sessionDid:`${ses.did}#${ses.did.slice(8)}`,credentialHolderDid:ses.did,installed:[],
  computeDelegationCid:cidOf,getDelegationStatus:async c=>{h.statusCalls++;return h.statusOf(c)},kvForSpace(s){assert.equal(s,spaceId);return h.kvApi},
  async useDelegation(){throw new Error('main session must not install channel grants')}})
const setup=(activate=sdkActivate,opts={})=>{const h=hostSim(),agent=keypair().did,ses=keypair(),od=keypair().did
  const client=owner(h,opts),own=ownerAccess(client,h.kvApi,account,spaceId,host),fresh=[]
  const main=restored(h,ses)
  const mkAgent=()=>agentAccessWith(activate,main,h.kvApi,account,spaceId,ses.did,agent,host,ses.jwk,async()=>{const n=restored(h,ses);fresh.push(n);return n})
  const ag=mkAgent()
  return {h,agent,ses,od,own,ag,main,fresh,client,mkAgent}}
const later=async(ms,f)=>{const real=Date.now;Date.now=()=>real()+ms;try{return await f()}finally{Date.now=real}}
const mutate=(t,f)=>{const g=JSON.parse(t.wire);f(g);return {...t,wire:JSON.stringify(g)}}

test('issue grants exact channel scope; agent activates on a fresh node and reads authority via session kv', async()=>{
  const {h,agent,ses,od,own,ag,main,fresh}=setup()
  await own.bind(od);await own.bind(od)
  await assert.rejects(own.bind(keypair().did),{code:'conflict'})
  assert.equal(await ag.authority(),od)
  const t=await own.issue('room1',agent,ses.did)
  const g=decodeDelegation(t.wire)
  assert.deepEqual(g.resources.map(r=>[r.service,r.path,r.actions.join()]).sort(),[
    ['hooks',`kv/${STREAM}room1`,'tinycloud.hooks/subscribe'],
    ['kv','xyz.tinycloud.courier/revocations/','tinycloud.kv/get,tinycloud.kv/list'],
    ['kv',`${STREAM}room1/`,'tinycloud.kv/get,tinycloud.kv/list,tinycloud.kv/sync'],
    ['kv',`${STREAM}room1/msg/${agent}/`,'tinycloud.kv/put'],
  ])
  assert.ok(!t.wire.includes(AUTH))
  await assert.rejects(own.issue('room1',agent,ses.did),{code:'conflict'})
  await ag.accept(t,agent);await ag.accept(t,agent)
  assert.equal(fresh.length,1);assert.deepEqual(fresh[0].installed,[t.cid]);assert.deepEqual(main.installed,[])
  const before=h.statusCalls
  assert.ok(await ag.kv('room1'));assert.ok(await ag.kv('room1'))
  assert.equal(h.statusCalls,before,'no status roundtrip per request within TTL')
  await assert.rejects(ag.kv('room2'),{code:'forbidden'})
  assert.ok(!t.wire.includes(ses.jwk.d))
  await own.revoke(t)
  assert.equal(h.st.get(t.cid),'revoked')
  const real=Date.now;Date.now=()=>real()+STATUS_TTL_MS+1
  try{await assert.rejects(ag.kv('room1'),{code:'revoked'});await assert.rejects(ag.kv('room1'),{code:'forbidden'})}finally{Date.now=real}
})

test('status outage fails closed and revalidates on the next request', async()=>{
  const {h,agent,ses,own,ag,fresh}=setup()
  const t=await own.issue('room1',agent,ses.did);await ag.accept(t,agent)
  const real=Date.now;Date.now=()=>real()+STATUS_TTL_MS+1
  try{
    fresh[0].getDelegationStatus=async()=>({ok:false,error:{code:'NETWORK'}})
    await assert.rejects(ag.kv('room1'),{code:'unavailable'})
    fresh[0].getDelegationStatus=h.statusOf
    assert.ok(await ag.kv('room1'))
    fresh[0].getDelegationStatus=async c=>ok({cid:c,status:'active',exists:true,active:true,revoked:true,expired:false})
    Date.now=()=>real()+2*STATUS_TTL_MS+2
    await assert.rejects(ag.kv('room1'),{code:'revoked'})
  }finally{Date.now=real}
})

test('agent rejects tampered, foreign, malformed, or wrong-agent grants', async()=>{
  const {h,agent,ses,own,ag,fresh}=setup()
  const t=await own.issue('room1',agent,ses.did)
  await assert.rejects(ag.accept(t,keypair().did),{code:'forbidden'})
  await assert.rejects(ag.accept(mutate(t,g=>{g.resources[0].path=STREAM}),agent),{code:'forbidden'})
  await assert.rejects(ag.accept(mutate(t,g=>{g.resources[0].actions.push('tinycloud.kv/del')}),agent),{code:'forbidden'})
  await assert.rejects(ag.accept(mutate(t,g=>{g.resources.push({service:'kv',space:spaceId,path:AUTH,actions:['tinycloud.kv/get']})}),agent),{code:'forbidden'})
  await assert.rejects(ag.accept(mutate(t,g=>{g.delegationHeader.Authorization+='x'}),agent),{code:'forbidden'})
  await assert.rejects(ag.accept(mutate(t,g=>{g.spaceId=spaceId.replace('agents','other')}),agent),{code:'forbidden'})
  await assert.rejects(ag.accept(mutate(t,g=>{g.host='https://evil.example'}),agent),{code:'forbidden'})
  await assert.rejects(ag.accept(mutate(t,g=>{delete g.disableSubDelegation}),agent),{code:'forbidden'})
  await assert.rejects(ag.accept({...t,wire:'{not json'},agent),{code:'invalid-input'})
  await assert.rejects(ag.accept({...t,wire:'x'.repeat(70000)},agent),{code:'invalid-input'})
  await assert.rejects(ag.accept(mutate(t,g=>{g.expiry='soon'}),agent),{code:'invalid-input'})
  await assert.rejects(ag.accept({...t,expires:t.expires+1},agent),{code:'forbidden'})
  await assert.rejects(ag.accept(null,agent),{code:'forbidden'})
  h.st.set(t.cid,'revoked')
  await assert.rejects(ag.accept(t,agent),{code:'revoked'})
  h.st.set(t.cid,'active');await ag.accept(t,agent)
  assert.ok(fresh.every((n,i)=>i===fresh.length-1||n.installed.length<=1))
})

test('activation refusal and signed-scope mismatch fail closed without registering the channel', async()=>{
  const narrowSigned=async(node,d,o)=>{const r=await sdkActivate(node,d,{...o,authorize:()=>true});return {...r,effectivePermissions:r.effectivePermissions.slice(0,1)}}
  let s=setup(narrowSigned);let t=await s.own.issue('room1',s.agent,s.ses.did)
  await assert.rejects(s.ag.accept(t,s.agent),{code:'forbidden'});await assert.rejects(s.ag.kv('room1'),{code:'forbidden'})
  s=setup(async()=>{throw Object.assign(new Error('nope'),{reason:'audience_mismatch'})});t=await s.own.issue('room1',s.agent,s.ses.did)
  await assert.rejects(s.ag.accept(t,s.agent),{code:'forbidden'})
  s=setup(async(n,d,o)=>({...(await sdkActivate(n,d,o)),audience:keypair().did}));t=await s.own.issue('room1',s.agent,s.ses.did)
  await assert.rejects(s.ag.accept(t,s.agent),{code:'forbidden'})
})

test('constructor checks: session holder, key, fresh factory, agents space, owner account', async()=>{
  const h=hostSim(),agent=keypair().did,ses=keypair(),f=async()=>restored(h,ses)
  const bad=ownerAccess(owner(h,{tamper:d=>({...d,disableSubDelegation:false})}),h.kvApi,account,spaceId,host)
  await assert.rejects(bad.issue('room1',agent,ses.did),{code:'forbidden'})
  assert.throws(()=>ownerAccess({...owner(h),address:'0x'+'cd'.repeat(20)},h.kvApi,account,spaceId,host),{code:'forbidden'})
  assert.throws(()=>ownerAccess(owner(h),h.kvApi,account,`tinycloud:pkh:eip155:1:0x${'cd'.repeat(20)}:agents`,host),{code:'forbidden'})
  assert.throws(()=>ownerAccess(owner(h),h.kvApi,account,`tinycloud:pkh:eip155:1:${addr}:default`,host),{code:'forbidden'})
  assert.throws(()=>agentAccess(restored(h,ses),h.kvApi,account,spaceId,ses.did,agent,host,keypair().jwk,f),{code:'forbidden'})
  // did is the PKH/fragment form on a restored session; only credentialHolderDid identifies the key
  assert.throws(()=>agentAccess({...restored(h,ses),credentialHolderDid:undefined,did:ses.did},h.kvApi,account,spaceId,ses.did,agent,host,ses.jwk,f),{code:'forbidden'})
  assert.throws(()=>agentAccess(restored(h,ses),h.kvApi,account,spaceId,ses.did,agent,host,ses.jwk),{code:'invalid-input'})
  assert.throws(()=>agentAccess(restored(h,ses),null,account,spaceId,ses.did,agent,host,ses.jwk,f),{code:'invalid-input'})
  const other=keypair()
  const ag=agentAccessWith(sdkActivate,restored(h,ses),h.kvApi,account,spaceId,ses.did,agent,host,ses.jwk,async()=>restored(h,other))
  const t=await ownerAccess(owner(h),h.kvApi,account,spaceId,host).issue('room1',agent,ses.did)
  await assert.rejects(ag.accept(t,agent),{code:'forbidden'})
})

test('authority record from another account or malformed is refused', async()=>{
  const {h,ag}=setup()
  h.kv.set(AUTH,JSON.stringify({v:1,account:'did:pkh:eip155:1:0x'+'cd'.repeat(20),owner:keypair().did}))
  await assert.rejects(ag.authority(),{code:'forbidden'})
  h.kv.set(AUTH,'{bad');await assert.rejects(ag.authority(),{code:'forbidden'})
  h.kv.delete(AUTH);assert.equal(await ag.authority(),undefined)
})
test('a lost activation response resumes from the pre-activation receipt without minting another grant',async()=>{
 const {h,agent,ses}=setup()
 const client=owner(h),issue=client.delegateTo.bind(client)
 let receipt
 client.delegateTo=async(...args)=>{await issue(...args);throw Error('response lost')}
 const store=ownerAccess(client,h.kvApi,account,spaceId,host)
 await assert.rejects(store.issue('team',agent,ses.did,async t=>{assert(!h.st.has(t.cid));receipt=t}),/response lost/)
 assert(receipt)
 const restored=ownerAccess(client,h.kvApi,account,spaceId,host)
 const ticket=await restored.issue('team',agent,ses.did,async()=>assert.fail('issued twice'),receipt)
 assert.equal(ticket.cid,receipt.cid)
 assert.equal(h.st.size,1)
 await restored.revoke(ticket)
 assert.equal(h.st.get(ticket.cid),'revoked')
})
test('a removed device can rejoin with a new ticket without keeping an old client',async()=>{
 const {agent,ses,own,ag}=setup()
 const first=await own.issue('team',agent,ses.did)
 await ag.accept(first,agent)
 await own.revoke(first)
 ag.forget('team')
 await assert.rejects(ag.kv('team'))
 const second=await own.issue('team',agent,ses.did)
 assert.notEqual(first.cid,second.cid)
 await ag.accept(second,agent)
 assert.ok(await ag.kv('team'))
})

test('SDK clamp: a 30-day owner session issues full 7-day grants; a session ending too soon is refused, not silently clamped',async()=>{
  const s=setup()
  const before=Date.now()
  const t=await s.own.issue('room1',s.agent,s.ses.did,async()=>{})
  assert.ok(t.expires>=before+GRANT_EXPIRY_MS&&t.expires<=Date.now()+GRANT_EXPIRY_MS,'full 7 days, not clamped to the session')
  assert.equal(decodeDelegation(t.wire).expiry.getTime(),t.expires)
  await s.ag.accept(t,s.agent);assert.ok(await s.ag.kv('room1'))
  // A 1-hour Share session: TinyCloudNode.delegateTo would clamp the child grant to under an hour.
  const short=setup(sdkActivate,{sessionMs:3600_000})
  let journaled=false
  await assert.rejects(short.own.issue('room1',short.agent,short.ses.did,async()=>{journaled=true}),{code:'not-ready'})
  assert.equal(journaled,false);assert.equal(short.h.st.size,0,'refused before activation')
  // Without a journal the SDK has already activated the clamped grant: it is revoked before failing.
  await assert.rejects(short.own.issue('room1',short.agent,short.ses.did),{code:'not-ready'})
  assert.deepEqual([...short.h.st.values()],['revoked'])
  // Just above the floor a clamped grant is still issued (the session's remaining lifetime).
  const edge=setup(sdkActivate,{sessionMs:MIN_GRANT_MS+60_000})
  const e=await edge.own.issue('room1',edge.agent,edge.ses.did,async()=>{})
  assert.ok(e.expires<Date.now()+GRANT_EXPIRY_MS&&e.expires>=Date.now()+MIN_GRANT_MS)
})

test('owner access requires the expected node host and refuses grants or receipts for another host',async()=>{
  const h=hostSim()
  assert.throws(()=>ownerAccess(owner(h),h.kvApi,account,spaceId),{code:'invalid-input'})
  assert.throws(()=>ownerAccess(owner(h),h.kvApi,account,spaceId,'not a url'),{code:'invalid-input'})
  assert.throws(()=>ownerAccess(owner(h),h.kvApi,account,spaceId,'ftp://node.tinycloud.xyz'),{code:'invalid-input'})
  const agent=keypair().did,ses=keypair()
  const other=ownerAccess(owner(h),h.kvApi,account,spaceId,'https://other.example')
  await assert.rejects(other.issue('room1',agent,ses.did,async()=>assert.fail('journaled a foreign-host grant')),{code:'forbidden'})
  assert.equal(h.st.size,0)
  const missing=ownerAccess(owner(h,{tamper:d=>({...d,host:undefined})}),h.kvApi,account,spaceId,host)
  await assert.rejects(missing.issue('room1',agent,ses.did,async()=>assert.fail('journaled a grant without host')),{code:'forbidden'})
  const evil=ownerAccess(owner(h,{tamper:d=>({...d,host:'https://evil.example'})}),h.kvApi,account,spaceId,host)
  await assert.rejects(evil.issue('room1',agent,ses.did),{code:'forbidden'})
  assert.deepEqual([...h.st.values()],['revoked'])
  const t=await ownerAccess(owner(h),h.kvApi,account,spaceId,host+'/').issue('room1',agent,ses.did)
  assert.equal(h.st.get(t.cid),'active')
  await assert.rejects(other.issue('room1',agent,ses.did,undefined,t),{code:'forbidden'})
})

test('owner renewal: replace mints a successor; revoking the superseded grant keeps it; active() reports host state',async()=>{
  const {h,agent,ses,own,client,ag}=setup()
  const t1=await own.issue('room1',agent,ses.did)
  assert.equal(await own.active(t1),true)
  await assert.rejects(own.issue('room1',agent,ses.did),{code:'conflict'})
  await assert.rejects(own.issue('room1',agent,ses.did,undefined,undefined,{...t1,channel:'room2'}),{code:'invalid-input'})
  await assert.rejects(own.issue('room1',agent,ses.did,undefined,undefined,{...t1,wire:'{bad'}),{code:'invalid-input'})
  await assert.rejects(own.issue('room1',agent,ses.did,undefined,undefined,mutate(t1,g=>{g.ownerAddress='0x'+'cd'.repeat(20)})),{code:'forbidden'})
  const t2=await own.issue('room1',agent,ses.did,undefined,undefined,t1)
  assert.notEqual(t2.cid,t1.cid)
  assert.equal(h.st.get(t1.cid),'active','the caller revokes the predecessor after delivering the successor')
  await own.revoke(t1)
  assert.equal(await own.active(t1),false)
  assert.equal(await own.active(t2),true)
  await assert.rejects(own.issue('room1',agent,ses.did),{code:'conflict'},'revoking the predecessor did not forget the successor')
  // Definitive states are false; transient ones throw so callers do not churn.
  h.st.set(t2.cid,'expired');assert.equal(await own.active(t2),false)
  h.st.delete(t2.cid);assert.equal(await own.active(t2),false)
  h.st.set(t2.cid,'unavailable');await assert.rejects(own.active(t2),{code:'unavailable'})
  h.st.set(t2.cid,'pending');await assert.rejects(own.active(t2),{code:'unavailable'})
  const status=client.getDelegationStatus
  client.getDelegationStatus=async()=>({ok:false,error:{code:'NETWORK'}})
  await assert.rejects(own.active(t2),{code:'unavailable'})
  client.getDelegationStatus=async()=>({ok:false,error:{code:'DELEGATION_NOT_FOUND'}})
  assert.equal(await own.active(t2),false)
  client.getDelegationStatus=async()=>assert.fail('locally expired tickets need no status call')
  assert.equal(await later(GRANT_EXPIRY_MS+1,()=>own.active(t2)),false)
  client.getDelegationStatus=status
  await assert.rejects(own.active({...t2,wire:'{bad'}),{code:'invalid-input'})
  await assert.rejects(ag.active(t2),{code:'forbidden'})
})

test('renewal survives a lost activation response and a restart; an unrecorded successor is revoked, not leaked',async()=>{
  const {h,agent,ses,client}=setup()
  const own=ownerAccess(client,h.kvApi,account,spaceId,host)
  const t1=await own.issue('team',agent,ses.did)
  const issue=client.delegateTo.bind(client);let receipt
  client.delegateTo=async(...a)=>{await issue(...a);client.delegateTo=issue;throw Error('response lost')}
  await assert.rejects(own.issue('team',agent,ses.did,async t=>{assert(!h.st.has(t.cid));receipt=t},undefined,t1),/response lost/)
  assert.ok(receipt)
  const restarted=ownerAccess(client,h.kvApi,account,spaceId,host),minted=client.minted
  const t2=await restarted.issue('team',agent,ses.did,async()=>assert.fail('issued twice'),receipt,t1)
  assert.equal(t2.cid,receipt.cid)
  assert.equal((await restarted.issue('team',agent,ses.did,async()=>assert.fail('issued twice'),receipt,t1)).cid,t2.cid)
  assert.equal(client.minted,minted)
  await assert.rejects(restarted.issue('team',agent,ses.did,undefined,t1,t1),{code:'invalid-input'})
  // The caller lost t2 and renews t1 again: t2 is superseded by t3 and revoked; t1 is left to the caller.
  const t3=await restarted.issue('team',agent,ses.did,async()=>{},undefined,t1)
  assert.equal(h.st.get(t2.cid),'revoked');assert.equal(h.st.get(t1.cid),'active');assert.equal(h.st.get(t3.cid),'active')
  await restarted.revoke(t1)
  assert.equal(await restarted.active(t3),true)
  await assert.rejects(restarted.issue('team',agent,ses.did),{code:'conflict'})
})

test('agent swaps to a renewed grant only once it is confirmed active; stale replays and old-grant checks cannot erase it',async()=>{
  const {h,agent,ses,own,ag,fresh,mkAgent}=setup()
  const t1=await own.issue('room1',agent,ses.did);await ag.accept(t1,agent)
  await assert.rejects(ag.accept(mutate(t1,g=>{delete g.host}),agent),{code:'forbidden'})
  await assert.rejects(ag.accept(mutate(t1,g=>{g.host='https://other.invalid'}),agent),{code:'forbidden'})
  const t2=await own.issue('room1',agent,ses.did,undefined,undefined,t1)
  await assert.rejects(ag.accept(t2,agent,{...t1,channel:'room2'}),{code:'invalid-input'})
  await assert.rejects(ag.accept(t2,agent,t2),{code:'invalid-input'})
  await assert.rejects(ag.accept(t2,agent,{...t1,wire:'{bad'}),{code:'invalid-input'})
  await assert.rejects(ag.accept(t2,keypair().did,t1),{code:'forbidden'})
  // A successor that is not active leaves the current grant in place.
  h.st.set(t2.cid,'revoked')
  await assert.rejects(ag.accept(t2,agent,t1),{code:'revoked'})
  assert.ok(await ag.kv('room1'))
  h.st.set(t2.cid,'active')
  await ag.accept(t2,agent,t1);await ag.accept(t2,agent,t1) // redelivery is idempotent
  assert.deepEqual(fresh.at(-1).installed,[t2.cid])
  await own.revoke(t1)
  await later(STATUS_TTL_MS+1,async()=>assert.ok(await ag.kv('room1')))
  // A stale replay of the superseded ticket conflicts; naming t2 cannot reinstate a revoked grant.
  await assert.rejects(ag.accept(t1,agent),{code:'conflict'})
  await assert.rejects(ag.accept(t1,agent,t2),{code:'revoked'})
  await later(2*STATUS_TTL_MS+2,async()=>assert.ok(await ag.kv('room1')))
  // Latest only: a strictly newer ticket replaces without naming its predecessor.
  const t3=await later(1000,()=>own.issue('room1',agent,ses.did,undefined,undefined,t2))
  await ag.accept(t3,agent)
  await own.revoke(t2)
  // An in-flight status check of the old grant must not erase the successor swapped in meanwhile.
  await later(3*STATUS_TTL_MS+3,async()=>{
    let release;const gate=new Promise(r=>{release=r})
    fresh.at(-1).getDelegationStatus=async c=>{await gate;return ok({cid:c,...flags('revoked')})}
    const check=ag.kv('room1')
    const t4=await own.issue('room1',agent,ses.did,undefined,undefined,t3)
    await ag.accept(t4,agent,t3)
    release()
    await assert.rejects(check,{code:'revoked'})
    assert.ok(await ag.kv('room1'),'successor survived')
  })
  // Restart: a new agent instance accepts the latest ticket with its predecessor named.
  const ag2=mkAgent();await ag2.accept(t3,agent,t2);assert.ok(await ag2.kv('room1'))
})

test('N2: correct non-default node metadata works owner -> journal -> wire -> agent; a mismatched host is refused at every hop',async()=>{
  const sov='https://sovereign.example'
  const h=hostSim(),agent=keypair().did,ses=keypair(),fresh=[]
  const mk=(at,activate)=>agentAccessWith(activate,restored(h,ses),h.kvApi,account,spaceId,ses.did,agent,at,ses.jwk,async()=>{const n=restored(h,ses);fresh.push(n);return n})
  // Owner on a registry-routed sovereign node; the (normalized) grant names that node.
  const own=ownerAccess(owner(h,{nodeHost:sov}),h.kvApi,account,spaceId,sov+'/')
  let journaled
  const t=await own.issue('room1',agent,ses.did,async r=>{journaled=r})
  assert.equal(journaled.cid,t.cid)
  assert.equal(decodeDelegation(journaled.wire).host,sov)
  assert.equal(decodeDelegation(t.wire).host,sov)
  assert.equal(await own.active(t),true)
  // An agent pointed at another host (here the SDK default) refuses before creating a node or activating.
  await assert.rejects(mk(host,async()=>assert.fail('activated a grant for another host')).accept(t,agent),{code:'forbidden'})
  assert.equal(fresh.length,0)
  // The agent on the sovereign node activates it on a fresh node.
  const ag=mk(sov,sdkActivateAt(sov))
  await ag.accept(t,agent);assert.ok(await ag.kv('room1'))
  assert.deepEqual(fresh[0].installed,[t.cid])
  // A sovereign agent refuses a ticket whose host was rewritten to another node.
  await assert.rejects(mk(sov,sdkActivateAt(sov)).accept(mutate(t,g=>{g.host=host}),agent),{code:'forbidden'})
  await assert.rejects(mk(sov,sdkActivateAt(sov)).accept(mutate(t,g=>{g.host='https://evil.example'}),agent),{code:'forbidden'})
  assert.equal(fresh.length,1)
  // An owner on another host can neither revoke nor replace the sovereign ticket.
  const dflt=ownerAccess(owner(h),h.kvApi,account,spaceId,host)
  await assert.rejects(dflt.revoke(t),{code:'forbidden'})
  await assert.rejects(dflt.issue('room1',agent,ses.did,undefined,undefined,t),{code:'forbidden'})
  assert.equal(h.st.get(t.cid),'active')
  // Un-normalized SDK default metadata, or a rogue host, on the sovereign owner fails closed before journaling.
  const h2=hostSim()
  for(const nodeHost of [host,'https://evil.example',undefined]){
    const bad=ownerAccess(owner(h2,{tamper:d=>({...d,host:nodeHost})}),h2.kvApi,account,spaceId,sov)
    await assert.rejects(bad.issue('room1',agent,ses.did,async()=>assert.fail('journaled a grant for another host')),{code:'forbidden'})
  }
  assert.equal(h2.st.size,0,'nothing was activated')
})

test('N3: removing a journaled grant that never activated (not_found) settles and frees the slot',async()=>{
  const {h,agent,ses,client}=setup()
  const issue=client.delegateTo.bind(client),revoked=[]
  // Crash after the pre-activation journal: the host never sees the grant.
  client.delegateTo=async(did,perms,o)=>{client.delegateTo=issue;return issue(did,perms,{...o,onPrepared:async d=>{await o.onPrepared(d);throw Error('crashed before activation')}})}
  // Real nodes report an unknown cid on revoke as a failed result and on status as not_found.
  client.revokeDelegation=async cid=>{revoked.push(cid);if(!h.st.has(cid))return {ok:false,error:{code:'DELEGATION_NOT_FOUND'}};h.st.set(cid,'revoked');return ok({revoked:true,cid})}
  const own=ownerAccess(client,h.kvApi,account,spaceId,host)
  let receipt
  await assert.rejects(own.issue('team',agent,ses.did,async t=>{receipt=t}),/crashed before activation/)
  assert.ok(receipt);assert.equal(h.st.has(receipt.cid),false)
  // After a restart the removal completes on the journaled ticket (status ok, not_found).
  const restarted=ownerAccess(client,h.kvApi,account,spaceId,host)
  await restarted.revoke(receipt)
  // The failed-result form of not found settles too.
  const status=client.getDelegationStatus
  for (const code of ['NOT_FOUND','DELEGATION_NOT_FOUND']) {
    client.getDelegationStatus=async()=>({ok:false,error:{code}})
    await own.revoke(receipt)
  }
  client.getDelegationStatus=status
  assert.deepEqual(revoked,[receipt.cid,receipt.cid,receipt.cid])
  // Nothing wedges: both instances can issue for the slot afterwards.
  const t=await restarted.issue('team',agent,ses.did,async()=>{})
  assert.equal(h.st.get(t.cid),'active')
  await restarted.revoke(t)
  assert.equal(h.st.get(t.cid),'revoked')
  assert.equal(h.st.get((await own.issue('team',agent,ses.did)).cid),'active')
})

test('unsettled status blocks every owner path and leaves the issued slot intact until recovery',async()=>{
  const {h,agent,ses,client,own}=setup()
  const t=await own.issue('team',agent,ses.did)
  h.st.set(t.cid,'unavailable')
  client.revokeDelegation=async cid=>ok({cid,revoked:true})
  const resume=()=>own.issue('team',agent,ses.did,undefined,t)
  await Promise.all([own.active(t),own.revoke(t),resume()].map(p=>assert.rejects(p,{code:'unavailable'})))
  assert.equal(client.minted,1)
  await assert.rejects(own.issue('team',agent,ses.did),{code:'conflict'})
  h.st.set(t.cid,'active')
  assert.equal((await resume()).cid,t.cid)
})

test('prior-session tickets require scoped revocation and cannot be retired on a private miss',async()=>{
  const {own,agent,ses,h}=setup()
  const t=await own.issue('team',agent,ses.did)
  const next=owner(h);next.sessionDid=keypair().did+'#next'
  const other=ownerAccess(next,h.kvApi,account,spaceId,host)
  let statuses=0
  next.getDelegationStatus=async cid=>{statuses++;return ok({cid,...flags('not_found')})}
  assert.equal(await other.active(t),true)
  assert.equal(await other.active(mutate(t,d=>{d.delegationHeader.Authorization='unknown'})),true)
  const failed=async (status,message,code='REVOCATION_FAILED')=>{
    next.revokeDelegation=async()=>({ok:false,error:{code,message,meta:{status}}})
    await assert.rejects(other.revoke(t),{code:'unavailable'})
  }
  await failed(403,'Unauthorized Revoker')
  await assert.rejects(other.issue('team',agent,ses.did,undefined,t),{code:'unavailable'})
  assert.equal(next.minted,0)
  await failed(500,'Cannot find parent delegation')
  await failed(403,'Cannot find parent delegation','NETWORK_ERROR')
  next.revokeDelegation=async()=>ok({cid:'other',revoked:true})
  await assert.rejects(other.revoke(t),{code:'forbidden'})
  assert.equal(h.st.get(t.cid),'active')
  next.revokeDelegation=async cid=>{h.st.set(cid,'revoked');return ok({cid,revoked:true})}
  await other.revoke(t)
  assert.equal(statuses,0)
  assert.equal(h.st.get(t.cid),'revoked')
})

test('resuming a journal entry handles authorized misses and retires a previous issuer before reissue',async()=>{
  for(const kind of ['NOT_FOUND','DELEGATION_NOT_FOUND','missing-parent','activated','same']){
    const {own,agent,ses,h}=setup(), t=await own.issue('team',agent,ses.did)
    if(kind!=='activated')h.st.delete(t.cid)
    const next=owner(h),calls=[]
    if(kind!=='same')next.sessionDid=keypair().did
    next.getDelegationStatus=async cid=>{
      if(cid!==t.cid)return h.statusOf(cid)
      calls.push('status')
      return {ok:false,error:{code:'NOT_FOUND'}}
    }
    next.revokeDelegation=async cid=>{
      calls.push('revoke')
      if(kind==='activated'){h.st.set(cid,'revoked');return ok({cid,revoked:true})}
      return {ok:false,error:kind==='missing-parent'
        ?{code:'REVOCATION_FAILED',message:'403 - Cannot find parent delegation',meta:{status:403}}
        :{code:kind}}
    }
    const other=ownerAccess(next,h.kvApi,account,spaceId,host)
    const fresh=await other.issue('team',agent,ses.did,async()=>{calls.push('prepare')},t)
    assert.deepEqual(calls,[kind==='same'?'status':'revoke','prepare'])
    assert.notEqual(fresh.cid,t.cid)
    assert.notEqual(h.st.get(t.cid),'active')
    assert.equal(h.st.get(fresh.cid),'active')
  }
})

test('a session change during a status request cannot settle a ticket',async()=>{
  const {client,own,agent,ses}=setup(), t=await own.issue('team',agent,ses.did)
  client.getDelegationStatus=async cid=>{client.sessionDid=keypair().did;return ok({cid,...flags('not_found')})}
  await assert.rejects(own.active(t),{code:'unavailable'})
  assert.equal(await own.active(t),true)
})

test('N3: revocation stays unsettled on active, pending, malformed, or unreachable status (fail closed)',async()=>{
  const {h,agent,ses,client,own}=setup()
  const t=await own.issue('room1',agent,ses.did)
  // A receipt alone is not enough: the host still reports the grant active.
  client.revokeDelegation=async cid=>ok({revoked:true,cid})
  await assert.rejects(own.revoke(t),{code:'unavailable'})
  const malformed=[
    {status:'pending',exists:true,active:false,revoked:false,expired:false},
    {status:'unavailable',exists:true,active:true,revoked:false,expired:false},
    {status:'unavailable',exists:false,active:false,revoked:false,expired:false},
    {status:'unavailable',exists:true,active:false,revoked:false},
    {status:'not_found',exists:true,active:false,revoked:false,expired:false},
    {status:'not_found',exists:false,active:true,revoked:false,expired:false},
    {status:'revoked',exists:true,active:true,revoked:true,expired:false},
    {status:'revoked',exists:true,active:false,revoked:false,expired:false},
    {status:'expired',exists:true,active:false,revoked:false,expired:false},
    {status:'active',exists:true,active:false,revoked:true,expired:true},
  ]
  for(const m of malformed){
    client.getDelegationStatus=async c=>ok({cid:c,...m})
    await assert.rejects(own.revoke(t),{code:'unavailable'},JSON.stringify(m))
  }
  client.getDelegationStatus=async()=>({ok:false,error:{code:'NETWORK'}})
  await assert.rejects(own.revoke(t),{code:'unavailable'})
  client.getDelegationStatus=async()=>null
  await assert.rejects(own.revoke(t),{code:'unavailable'})
  client.getDelegationStatus=async()=>ok(null)
  await assert.rejects(own.revoke(t),{code:'forbidden'})
  client.getDelegationStatus=async()=>ok({cid:'bother',...flags('not_found')})
  await assert.rejects(own.revoke(t),{code:'forbidden'})
  client.getDelegationStatus=h.statusOf
  client.revokeDelegation=async()=>ok({revoked:true,cid:'bother'})
  await assert.rejects(own.revoke(t),{code:'forbidden'})
  // None of these forgot the live grant.
  await assert.rejects(own.issue('room1',agent,ses.did),{code:'conflict'})
  assert.equal(h.st.get(t.cid),'active')
  // A settled revoked verdict (older nodes may also flag expired) completes.
  client.revokeDelegation=async cid=>{h.st.set(cid,'revoked');return ok({revoked:true,cid})}
  client.getDelegationStatus=async c=>ok({cid:c,status:'revoked',exists:true,active:false,revoked:true,expired:true})
  await own.revoke(t)
  client.getDelegationStatus=h.statusOf
  assert.equal(h.st.get((await own.issue('room1',agent,ses.did)).cid),'active')
})

test('N4: EIP-55 checksum and lower-case agents space ids match; another address or a re-cased prefix does not',async()=>{
  const mixed=`tinycloud:pkh:eip155:1:0x${'aB'.repeat(20)}:agents`
  const other=`tinycloud:pkh:eip155:1:0x${'Cd'.repeat(20)}:agents`
  const h=hostSim(),agent=keypair().did,ses=keypair()
  const mk=sp=>agentAccessWith(sdkActivate,restored(h,ses),h.kvApi,account,sp,ses.did,agent,host,ses.jwk,
    async()=>({...restored(h,ses),kvForSpace(s){assert.equal(s,sp);return h.kvApi}}))
  // Owner configured with the checksum space; the SDK stamps the lower-case space on the grant.
  const own=ownerAccess(owner(h),h.kvApi,account,mixed,host)
  const t=await own.issue('room1',agent,ses.did,async()=>{})
  assert.equal(await own.active(t),true)
  const lower=mk(spaceId);await lower.accept(t,agent);assert.ok(await lower.kv('room1'))
  // Lower-case owner, checksum space on the grant envelope, checksum-configured agent.
  const own2=ownerAccess(owner(h,{grantSpace:mixed}),h.kvApi,account,spaceId,host)
  const t2=await own2.issue('room2',agent,ses.did)
  const upper=mk(mixed);await upper.accept(t2,agent);assert.ok(await upper.kv('room2'))
  // Renewal and revocation work across the case difference.
  const t3=await own.issue('room2',agent,ses.did,undefined,undefined,t2)
  await own.revoke(t2);await own.revoke(t)
  assert.equal(h.st.get(t.cid),'revoked');assert.equal(h.st.get(t3.cid),'active')
  // Another address, in any case, and a re-cased prefix stay forbidden.
  await assert.rejects(mk(spaceId).accept(mutate(t3,g=>{g.spaceId=other}),agent),{code:'forbidden'})
  await assert.rejects(mk(spaceId).accept(mutate(t3,g=>{g.spaceId=other.toLowerCase()}),agent),{code:'forbidden'})
  await assert.rejects(mk(spaceId).accept(mutate(t3,g=>{g.resources[0].space=other}),agent),{code:'forbidden'})
  await assert.rejects(mk(spaceId).accept(mutate(t3,g=>{g.spaceId=spaceId.toUpperCase()}),agent),{code:'forbidden'})
  await assert.rejects(own.revoke(mutate(t3,g=>{g.spaceId=other})),{code:'forbidden'})
  assert.throws(()=>ownerAccess(owner(h),h.kvApi,account,other,host),{code:'forbidden'})
  assert.throws(()=>agentAccessWith(sdkActivate,restored(h,ses),h.kvApi,account,other,ses.did,agent,host,ses.jwk,async()=>restored(h,ses)),{code:'forbidden'})
})

test('retiring an already inactive ticket releases only that slot for re-add in the same owner workspace',async()=>{
  for (const reason of ['not_found','expired','revoked']) {
    const {own,h,ses,agent}=setup()
    const first=await own.issue('team',agent,ses.did)
    h.st.set(first.cid,reason)
    // Engine.retire skips the revoke RPC on a confirmed inactive ticket.
    assert.equal(await own.active(first),false)
    const second=await own.issue('team',agent,ses.did)
    assert.equal(await own.active(first),false)
    await assert.rejects(own.issue('team',agent,ses.did),{code:'conflict'})
    assert.equal(await own.active(second),true)
  }
})
