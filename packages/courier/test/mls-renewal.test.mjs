// M2 channel ticket renewal: owner-driven replacement over the ordered control log.
// Self-contained disposable node fixture with the replacement Access surface:
//   owner: issue(channel,agent,session,prepared?,resume?,replace?), active(ticket), revoke(ticket)
//   agent: accept(ticket,agent,replace?) refusing a second grant for a channel unless it replaces the held one.
import test from 'node:test'
import assert from 'node:assert/strict'
import {kvTransport,delivery,agentWorkspace,ownerWorkspace,STREAM,ROOMS,REVOCATIONS} from '../dist/mls/index.js'
import {ownerAccess} from '../dist/mls/access.js'
import {device} from '../dist/mls/mls.js'
import {MANAGER_ABILITIES} from '../dist/mls/capabilities.js'
import {makeWallet,makeEd25519Key,makeRootProof,cleanProof} from './support/capabilities.mjs'

const HOUR=3600_000,DAY=24*HOUR,TTL=7*DAY
const wallet=makeWallet(1)
const account=wallet.account
const err=(code,status)=>({ok:false,error:{code,meta:{status}}})
const coded=(code,m)=>Object.assign(new Error(m),{code})
function memoryVault(){return {data:undefined,async load(){return this.data},async save(x){this.data=x},close(){}}}

function renewalNode(){
 const ownerKey=makeEd25519Key()
 const ownerProof=cleanProof(makeRootProof(wallet,ownerKey.did,[{path:'rooms/',abilities:MANAGER_ABILITIES}]))
 const map=new Map(),log=[],grants=new Map()
 const calls={issue:[],active:0,revoke:[],accept:[]},scans={owner:0,agent:0}
 let authority,serial=0
 const node={map,log,grants,calls,scans,ownerKey,ownerProof,ttl:TTL,offline:false,interruptIssue:0,strictRevoke:false,
  async read(k){if(node.offline)throw Error('offline');return map.get(k)},
  async create(k,v){
   if(node.offline)throw Error('offline')
   if(map.has(k)&&map.get(k)!==v)throw Error('conflict')
   if(!map.has(k)){map.set(k,v);log.push(k)}
  },
  async list(p){if(node.offline)throw Error('offline');return [...map.keys()].filter(k=>k.startsWith(p))},
  live(cid){const g=grants.get(cid);return !!g&&g.active&&g.expires>Date.now()},
  /** Explicit administrative revocation of all children, independent of sign-out. */
  revokeAll(){for(const g of grants.values())g.active=false},
  of(agent,channel){return [...grants.entries()].filter(([,g])=>g.agent===agent&&(!channel||g.channel===channel)).map(([cid,g])=>({cid,...g}))},
 }
 function store(allowed,role){
  return {
   async get(k){
    if(!allowed(k,false))return err('FORBIDDEN',403)
    const v=await node.read(k)
    if(v===undefined)return err('KV_NOT_FOUND',404)
    return {ok:true,data:{data:JSON.parse(v)}}
   },
   async put(k,v,o){
    if(!allowed(k,true))return err('FORBIDDEN',403)
    const mutable=k.endsWith('/meta-enc.json')
    if(!mutable&&o?.ifNoneMatch!=='*')throw Error('conditional create required')
    if(o?.ifNoneMatch==='*'&&map.has(k))return err('KV_PRECONDITION_FAILED',412)
    await node.create(k,typeof v==='string'?v:JSON.stringify(v))
    return {ok:true,data:{}}
   },
   async list({prefix,limit=1000,cursor='0'}){
    if(!allowed(prefix,false))return err('FORBIDDEN',403)
    const all=(await node.list(prefix)).sort(),end=Number(cursor)+limit
    return {ok:true,data:{keys:all.slice(Number(cursor),end),truncated:end<all.length,nextCursor:String(end)}}
   },
   async changes({prefix,cursor,limit=1000}){
    if(!allowed(prefix,false))return err('FORBIDDEN',403)
    if(node.offline)throw Error('offline')
    // A drain (limit 256) reading the feed from the very beginning of the log. Change hints from
    // delivery.listen (limit 100) are timer driven and not counted.
    if(cursor===undefined&&limit===256)scans[role]++
    const start=Number(cursor??'0'),end=Math.min(start+limit,log.length)
    return {ok:true,data:{changes:log.slice(start,end).filter(k=>k.startsWith(prefix)).map(key=>({key,deleted:false})),cursor:String(end),more:end<log.length}}
   }
  }
 }
 const kv=store(()=>true,'owner')
 const access={account,spaceId:wallet.spaceId,capabilityProof:()=>ownerProof,
  async bind(id){if(authority&&authority!==id)throw coded('conflict','bound to another owner');authority=id},
  async authority(){return authority},
  async revokeDelegation(){},
  async issue(channel,agent,session,prepared,resume,replace){
   calls.issue.push({channel,agent,resume:resume?.cid,replace:replace?.cid})
   if(node.offline)throw Error('offline')
   if(resume&&node.live(resume.cid))return resume
   if(replace){const g=grants.get(replace.cid);if(!g||g.agent!==agent||g.channel!==channel)throw coded('forbidden','replace names another grant')}
   const cid='grant-'+(++serial),expires=Date.now()+node.ttl
   const t={cid,channel,subject:agent,wire:cid,expires}
   grants.set(cid,{agent,session,channel,active:true,expires})
   if(prepared)await prepared(t)
   if(node.interruptIssue>0){node.interruptIssue--;throw Error('response lost')}
   return t
  },
  async active(t){calls.active++;if(node.offline)throw Error('host unavailable');return node.live(t.cid)},
  async revoke(t){
   calls.revoke.push(t.cid)
   if(node.offline)throw Error('offline')
   // strictRevoke mirrors the real host: revoking a never-activated (not_found) or already
   // inactive grant is never confirmed and fails as retryable.
   if(node.strictRevoke&&!node.live(t.cid))throw coded('unavailable','revocation confirmation pending')
   const g=grants.get(t.cid);if(g)g.active=false
  },
  async accept(){throw coded('forbidden','owners do not accept grants')},
  async kv(){return kv}
 }
 const owner=Object.assign(kvTransport(kv),{access,delivery:delivery(access,'')})
 async function agent(vault=memoryVault()){
  const session=(await device(0)).id
  const enrolled=await agentWorkspace({},vault,session)
  const id=enrolled.id
  enrolled.close()
  const accepted=new Map()
  const agentAccess={account,session,authority:access.authority,
   issue:async()=>{throw coded('forbidden','agents cannot issue')},revoke:async()=>{throw coded('forbidden','agents cannot revoke')},
   bind:async()=>{throw coded('forbidden','agents cannot bind')},
   forget(channel){accepted.delete(channel)},
   async accept(t,actor,replace){
    calls.accept.push({agent:id,cid:t?.cid,replace:replace?.cid})
    if(node.offline)throw Error('offline')
    const g=grants.get(t?.cid)
    if(actor!==id||!g||g.agent!==id||g.session!==session||g.channel!==t.channel||t.subject!==id)throw coded('forbidden','ticket is for another agent or channel')
    if(!node.live(t.cid))throw coded('revoked','grant is not active on the host')
    const cur=accepted.get(t.channel)
    if(cur===t.cid)return
    if(cur!==undefined&&replace?.cid!==cur)throw coded('conflict','channel already has an accepted grant')
    accepted.set(t.channel,t.cid)
   },
   async kv(channel){
    const cid=accepted.get(channel),p=STREAM+channel+'/'
    if(cid===undefined)throw coded('forbidden','no accepted grant for this channel')
    if(!node.live(cid)){accepted.delete(channel);throw coded('revoked','channel grant is no longer active')}
    return store((k,w)=>node.live(cid)&&((!w&&(k.startsWith(REVOCATIONS)||k.startsWith(ROOMS+channel+'/')))||k.startsWith(p+(w?'msg/'+id+'/':''))),'agent')
   }
  }
  const view=Object.assign(kvTransport(kv,id),{access:agentAccess,delivery:delivery(agentAccess,id)})
  const open=()=>{accepted.clear();return agentWorkspace(view,vault,session)}
  const a=await open()
  return {a,id,view,vault,open,accepted}
 }
 return Object.assign(node,{kv,access,owner,agent})
}

/** Moves the wall clock forward for engine, fixture and MLS alike. */
function clock(t){
 const real=Date.now
 let off=0
 Date.now=()=>real()+off
 t.after(()=>{Date.now=real})
 return ms=>{off+=ms}
}
async function paired(t,n=1){
 const node=renewalNode(),ov=memoryVault()
 const opened=[]
 const reopen=async()=>{const o=await ownerWorkspace(node.owner,ov,{deviceSeed:node.ownerKey.secret});opened.push(o);return o}
 const owner=await reopen()
 await owner.createRoom('General')
 const agents=[]
 for(let i=0;i<n;i++)agents.push(await node.agent())
 t.after(()=>{for(const o of opened)o.close();for(const x of agents)x.a.close()})
 for(const [i,x] of agents.entries())await owner.addAgent('Agent'+i,x.a.invitation())
 for(const x of agents)await x.a.refresh()
 const general=owner.snapshot().rooms[0].id
 return {node,ov,owner,agents,general,reopen}
}
const texts=ws=>ws.snapshot().messages.map(m=>m.text)
const inboxFrames=(node,id)=>node.log.filter(k=>k.includes('/devices/'+id+'/in/')).length

test('an expiring ticket is replaced with a full-lifetime grant and the old grant is retired only after delivery',async t=>{
 const {node,owner,agents:[x],general}=await paired(t)
 const advance=clock(t)
 const [first]=node.of(x.id,general)
 assert(first.expires-Date.now()>TTL-HOUR,'initial grant carries the full 7-day lifetime')
 await x.a.send(general,'before',[])
 await owner.refresh()
 assert.deepEqual(texts(owner),['before'])

 advance(6*DAY+12*HOUR) // 12h left: inside the renewal window
 const frames=inboxFrames(node,x.id)
 await owner.refresh()
 const issued=node.calls.issue.at(-1)
 assert.equal(issued.replace,first.cid,'replacement names the superseded grant')
 const fresh=node.of(x.id,general).find(g=>g.cid!==first.cid)
 assert(fresh&&fresh.active)
 assert(fresh.expires-Date.now()>TTL-HOUR,'renewed grant carries the full 7-day lifetime')
 assert.equal(inboxFrames(node,x.id),frames+1,'exactly one signed ticket frame delivered')
 assert(!node.grants.get(first.cid).active,'old grant retired after the replacement was delivered')

 await x.a.refresh()
 assert(node.calls.accept.some(c=>c.cid===fresh.cid&&c.replace===first.cid),'agent replaced its held grant atomically')
 await x.a.send(general,'after',[])
 await owner.refresh()
 assert.deepEqual(texts(owner),['before','after'])
 await owner.send(general,'owner reply',[])
 await x.a.refresh()
 assert.deepEqual(texts(x.a),['before','after','owner reply'])

 const n=node.calls.issue.length
 await owner.refresh();await owner.refresh()
 assert.equal(node.calls.issue.length,n,'a fresh ticket is not renewed again')
})

test('host status is force-checked on boot, not every refresh; explicitly revoked tickets are replaced and the agent resumes',async t=>{
 const {node,owner,agents:[x],general,reopen}=await paired(t)
 const [first]=node.of(x.id,general)
 owner.close()
 const before=node.calls.active
 let o=await reopen()
 assert.equal(node.calls.active,before+1,'boot checks every held ticket once')
 for(let i=0;i<4;i++)await o.refresh()
 assert.equal(node.calls.active,before+1,'no per-refresh host polling')

 // Revoke the children explicitly.
 node.revokeAll();o.close()
 await x.a.send(general,'queued while paused',[])
 assert.equal(x.a.snapshot().pending,1,'post is kept, not lost, while the grant is revoked')

 // Re-sign-in: boot detects the revoked ticket and replaces it without remove/re-add.
 o=await reopen()
 const fresh=node.of(x.id,general).find(g=>g.cid!==first.cid)
 assert(fresh&&fresh.active,'replacement issued on boot')
 assert.equal(node.calls.issue.at(-1).replace,first.cid)
 assert(!node.calls.revoke.includes(first.cid),'an already revoked grant is not revoked again')
 await x.a.refresh()
 assert.equal(x.a.snapshot().pending,0,'queued post published with the replacement grant')
 await o.refresh()
 assert.deepEqual(texts(o),['queued while paused'])
 assert.deepEqual(o.snapshot().rooms[0].members.length,2,'agent was never removed and re-added')
})

test('an agent offline across several renewals and an epoch change catches up from the ordered log without loss',async t=>{
 const {node,owner,agents:[x,y],general,reopen}=await paired(t,2)
 const [old]=node.of(x.id,general)
 await y.a.send(general,'old epoch post',[])
 // x is offline from here on. The owner revokes all grants while still holding the tab...
 node.revokeAll()
 const z=await node.agent()
 t.after(()=>z.a.close())
 await owner.addAgent('Late',z.a.invitation()) // ...and an epoch change is queued for x before any replacement
 owner.close()
 let o=await reopen() // renewal 1
 const r1=node.of(x.id,general).filter(g=>g.cid!==old.cid)
 assert.equal(r1.length,1)
 node.revokeAll();o.close()
 o=await reopen() // renewal 2
 const r2=node.of(x.id,general).filter(g=>g.cid!==old.cid&&g.cid!==r1[0].cid)
 assert.equal(r2.length,1)
 assert(node.live(r2[0].cid)&&!node.live(r1[0].cid))

 await x.a.refresh()
 const snap=x.a.snapshot()
 assert(snap.connected,'control log not halted')
 assert(texts(x.a).includes('old epoch post'),'previous epoch drained with the replacement grant')
 assert(!node.calls.accept.some(c=>c.agent===x.id&&c.cid===r1[0].cid),'stale intermediate ticket never activated')
 assert(node.calls.accept.some(c=>c.agent===x.id&&c.cid===r2[0].cid))
 assert.equal(snap.rooms[0].members.length,4)
 await x.a.send(general,'back online',[])
 await o.refresh();await z.a.refresh();await y.a.refresh()
 assert(texts(o).includes('back online'))
 assert(texts(z.a).includes('back online'))
})

test('an interrupted renewal resumes from its pre-activation journal without issuing twice',async t=>{
 const {node,owner,agents:[x],general,reopen}=await paired(t)
 const advance=clock(t)
 const [first]=node.of(x.id,general)
 advance(6*DAY+12*HOUR)
 node.interruptIssue=1
 await owner.refresh() // grant activated and journaled, response lost
 assert.equal(node.grants.size,2)
 const journaled=node.of(x.id,general).find(g=>g.cid!==first.cid)
 assert(node.grants.get(first.cid).active,'old grant kept until the replacement is delivered')
 owner.close()
 const o=await reopen()
 assert.equal(node.grants.size,2,'resumed from the journal, not reissued')
 assert.equal(node.calls.issue.at(-1).resume,journaled.cid)
 assert(!node.grants.get(first.cid).active)
 await x.a.refresh()
 await x.a.send(general,'after resume',[])
 await o.refresh()
 assert.deepEqual(texts(o),['after resume'])
})

test('transient host failures are retried and the old grant stays usable meanwhile',async t=>{
 const {node,owner,agents:[x],general,reopen}=await paired(t)
 const advance=clock(t)
 const [first]=node.of(x.id,general)
 advance(6*DAY+12*HOUR)
 const issue=node.access.issue
 node.access.issue=async()=>{throw Error('host unavailable')}
 await owner.refresh()
 node.access.issue=issue
 assert.equal(node.grants.size,1)
 await x.a.send(general,'still flowing',[])
 await owner.refresh()
 assert.deepEqual(texts(owner),['still flowing'])
 owner.close()
 const o=await reopen()
 assert.equal(node.grants.size,2)
 assert(!node.grants.get(first.cid).active)
 await x.a.refresh()
 await x.a.send(general,'renewed',[])
 await o.refresh()
 assert.deepEqual(texts(o),['still flowing','renewed'])
})

test('removing a member mid-renewal revokes every grant minted for it and never resurrects the channel',async t=>{
 const {node,owner,agents:[x],general,reopen}=await paired(t)
 const p=await owner.createRoom('side')
 await x.a.refresh()
 assert(x.a.snapshot().rooms.some(c=>c.id===p))
 const advance=clock(t)
 advance(6*DAY+12*HOUR)
 node.interruptIssue=2 // both channel renewals are journaled and interrupted
 await owner.refresh()
 assert.equal(node.of(x.id,p).length,2)
 await owner.setMembers(p,[])
 assert(node.of(x.id,p).every(g=>!g.active),'old and journaled grants for the channel revoked')
 owner.close()
 const o=await reopen()
 assert.equal(node.of(x.id,p).length,2,'no grant issued for the removed member')
 assert(node.of(x.id,p).every(g=>!g.active))
 assert(node.of(x.id,general).some(g=>g.active&&g.expires-Date.now()>TTL-HOUR),'the other channel still renewed')
 await x.a.refresh()
 assert.deepEqual(x.a.snapshot().rooms.map(c=>c.id),[general])
 assert(x.a.snapshot().connected)
 await o.refresh();await x.a.refresh()
 assert.deepEqual(x.a.snapshot().rooms.map(c=>c.id),[general],'channel never resurrected')
 await x.a.send(general,'general works',[])
 await o.refresh()
 assert(texts(o).includes('general works'))
})

test('ticket frames already revoked by a later removal are skipped by an offline agent',async t=>{
 const {node,owner,agents:[x],general}=await paired(t)
 const p=await owner.createRoom('side')
 await x.a.refresh()
 const advance=clock(t)
 advance(6*DAY+12*HOUR)
 await owner.refresh() // replacement frames for general and p delivered, old grants retired
 await owner.setMembers(p,[]) // p's replacement revoked again, then 'removed'
 const pc=node.of(x.id,p).map(g=>g.cid)
 assert(node.of(x.id,p).every(g=>!g.active))
 x.a.close()
 const back=await x.open() // cold restart of the offline agent
 t.after(()=>back.close())
 await back.refresh()
 assert(back.snapshot().connected,'control log not halted by stale frames')
 assert.deepEqual(back.snapshot().rooms.map(c=>c.id),[general])
 assert(!node.calls.accept.some(c=>c.agent===x.id&&pc.includes(c.cid)&&c.cid!==pc[0]),'revoked replacement never accepted')
 await back.send(general,'only general',[])
 await owner.refresh()
 assert(texts(owner).includes('only general'))
})

test('S1: the owner keeps its change-feed token across membership epochs',async t=>{
 const {node,owner,general}=await paired(t)
 await owner.refresh()
 const scans=node.scans.owner
 const y=await node.agent()
 t.after(()=>y.a.close())
 await owner.addAgent('Second',y.a.invitation()) // epoch change on general
 await y.a.refresh()
 await owner.refresh()
 await y.a.send(general,'new epoch',[])
 await owner.refresh()
 assert(texts(owner).includes('new epoch'))
 assert.equal(node.scans.owner,scans,'no re-scan of the stream from the start after an epoch change')
})

test('cold agent drains old and new posts when its ticket replacement follows a membership commit',async t=>{
 const {node,owner,agents:[x,y],general,reopen}=await paired(t,2)
 await y.a.send(general,'before change',[])
 x.a.close()
 node.revokeAll()
 const z=await node.agent()
 t.after(()=>z.a.close())
 await owner.addAgent('Late',z.a.invitation())
 owner.close()
 const back=await x.open()
 t.after(()=>back.close())
 await back.refresh() // successor pending
 const o=await reopen()
 await o.send(general,'after change',[])
 await back.refresh()
 await back.refresh()
 assert.deepEqual(texts(back),['before change','after change'])
 await back.send(general,'resumed',[])
 await o.refresh()
 assert.equal(texts(o).at(-1),'resumed')
})

test('an offline agent retains its cursor and replays a mixed epoch page without scanning from zero',async t=>{
 const {node,owner,agents:[x],general}=await paired(t)
 await owner.send(general,'earlier',[])
 await x.a.refresh()
 const y=await node.agent()
 t.after(()=>y.a.close())
 await owner.send(general,'old',[])
 await owner.addAgent('Second',y.a.invitation())
 await owner.send(general,'new',[])
 const scans=node.scans.agent
 await x.a.refresh()
 assert.deepEqual(texts(x.a),['earlier','old','new'])
 assert.equal(node.scans.agent,scans)
})

test('a live ticket with under five minutes remaining is also retired after renewal',async t=>{
 const {node,owner,agents:[x],general}=await paired(t)
 const [first]=node.of(x.id,general)
 clock(t)(TTL-120000)
 await owner.refresh()
 assert(node.calls.revoke.includes(first.cid))
 await x.a.refresh()
 await x.a.send(general,'renewed',[])
 await owner.refresh()
 assert.equal(texts(owner).at(-1),'renewed')
})

test('failed activation keeps the confirmed grant and retries the signed candidate after restart',async t=>{
 const {node,owner,agents:[x],general}=await paired(t)
 const [old]=node.of(x.id,general)
 clock(t)(TTL-3600000)
 await owner.refresh()
 const next=node.of(x.id,general).find(g=>g.cid!==old.cid)
 const accept=x.view.access.accept
 x.view.access.accept=async()=>{throw coded('unavailable','try later')}
 await x.a.refresh()
 const saved=JSON.parse(x.vault.data)
 assert.equal(saved.tickets[general].cid,old.cid)
 assert.equal(saved.replacements[general].cid,next.cid)
 x.a.close()
 x.view.access.accept=accept
 const back=await x.open()
 t.after(()=>back.close())
 await back.refresh()
 await back.send(general,'delivered',[])
 await owner.refresh()
 assert.equal(texts(owner).at(-1),'delivered')
 assert.equal(JSON.parse(x.vault.data).tickets[general].cid,next.cid)
})

// ---- N3: removals must not wedge on dead tickets, and must still fail closed --------------
const saved=ov=>JSON.parse(ov.data)
const epochOf=(ov,c)=>saved(ov).groups[c].epoch
const membersOf=(ws,c)=>ws.snapshot().rooms.find(x=>x.id===c)?.members??[]

test('N3: removing an agent whose addition was journaled but never activated (not_found) completes and unblocks later work',async t=>{
 const {node,ov,owner,agents:[x],general}=await paired(t)
 node.strictRevoke=true
 const [g]=node.of(x.id,general)
 const issue=node.access.issue,calls=[]
 // Crash after onPrepared: the grant is journaled but never activated on the host.
 node.access.issue=async(channel,agent,session,prepared)=>{
  calls.push(channel)
  const p={cid:'prepared-never-active',channel,subject:agent,wire:'prepared-never-active',expires:Date.now()+TTL}
  if(prepared)await prepared(p)
  throw Error('crashed after onPrepared')
 }
 await assert.rejects(owner.createRoom('side'),{code:'not-ready'})
 node.access.issue=issue
 assert.equal(calls.length,1)
 const side=owner.snapshot().rooms.find(c=>c.name==='side').id
 assert.equal(saved(ov).additions[0].prepared.cid,'prepared-never-active','addition journaled as prepared only')
 assert(!node.grants.has('prepared-never-active'),'host has no such grant (not_found)')
 const e0=epochOf(ov,general)

 await owner.removeAgent(x.id)
 const s=saved(ov)
 assert.equal(s.removals.length,0,'removal queue drained, not wedged')
 assert.equal((s.additions??[]).length,0)
 assert(!node.calls.revoke.includes('prepared-never-active'),'a never-activated grant is not revoked')
 assert(node.calls.revoke.includes(g.cid),'the live general grant is revoked')
 assert(!node.live(g.cid))
 assert(!membersOf(owner,general).includes(x.id))
 assert(!membersOf(owner,side).includes(x.id))
 assert(epochOf(ov,general)>e0,'MLS commit advanced')

 // Later additions and removals proceed.
 const y=await node.agent()
 t.after(()=>y.a.close())
 await owner.addAgent('Next',y.a.invitation())
 await y.a.refresh()
 await owner.setMembers(side,[y.id])
 await y.a.refresh()
 await owner.send(side,'side works',[])
 await y.a.refresh()
 assert(texts(y.a).includes('side works'))
 await owner.setMembers(side,[])
 assert.equal(saved(ov).removals.length,0)
 assert(!membersOf(owner,side).includes(y.id))
})

test('removal after explicit revocation completes before renewal and allows subsequent changes',async t=>{
 const {node,ov,owner,agents:[x,y],general,reopen}=await paired(t,2)
 node.strictRevoke=true
 const advance=clock(t)
 const [first]=node.of(x.id,general)
 const e0=epochOf(ov,general)
 // An administrator revokes the existing grants.
 node.revokeAll();owner.close()
 const issue=node.access.issue
 node.access.issue=async()=>{throw Error('host unavailable')} // renewal on boot cannot run yet
 const o=await reopen()
 node.access.issue=issue
 assert.equal(node.grants.size,2,'no replacement issued yet')
 assert(saved(ov).tickets[general][x.id].cid===first.cid&&!node.live(first.cid))

 await o.removeAgent(x.id)
 assert.equal(saved(ov).removals.length,0,'removal completed, not wedged on the dead ticket')
 assert(!node.calls.revoke.includes(first.cid),'an inactive grant is not revoked again')
 assert(!membersOf(o,general).includes(x.id))
 assert(epochOf(ov,general)>e0,'MLS commit advanced')

 // The remaining member's renewal and later additions still proceed.
 advance(2*60_000)
 await o.refresh()
 const fresh=node.of(y.id,general).find(g=>node.live(g.cid))
 assert(fresh,'remaining member renewed after backoff')
 await y.a.refresh()
 await y.a.send(general,'still here',[])
 await o.refresh()
 assert.equal(texts(o).at(-1),'still here')
 const z=await node.agent()
 t.after(()=>z.a.close())
 await o.addAgent('Later',z.a.invitation())
 await z.a.refresh()
 assert(membersOf(o,general).includes(z.id))
 await o.send(general,'welcome',[])
 await z.a.refresh()
 assert(texts(z.a).includes('welcome'))
})

test('N3: removal still fails closed on a transient status failure and on an unconfirmed revoke of an active grant',async t=>{
 const {node,ov,owner,agents:[x],general}=await paired(t)
 node.strictRevoke=true
 const [g]=node.of(x.id,general)
 const e0=epochOf(ov,general)
 const active=node.access.active,revoke=node.access.revoke

 // Transient host failure on the status check: nothing is committed, the intent stays queued.
 node.access.active=async()=>{throw Error('host unavailable')}
 await assert.rejects(owner.removeAgent(x.id),{code:'not-ready'})
 assert(node.live(g.cid),'grant untouched')
 assert(!node.calls.revoke.includes(g.cid))
 assert.equal(saved(ov).removals.length,1,'removal intent kept')
 assert(membersOf(owner,general).includes(x.id),'no commit before revocation is confirmed')
 assert.equal(epochOf(ov,general),e0)
 node.access.active=active

 // Active grant whose revocation is not confirmed: still fails closed.
 node.access.revoke=async t2=>{node.calls.revoke.push(t2.cid);throw coded('unavailable','revocation confirmation pending')}
 await owner.refresh()
 assert(node.calls.revoke.includes(g.cid))
 assert(node.live(g.cid))
 assert.equal(saved(ov).removals.length,1)
 assert(membersOf(owner,general).includes(x.id))
 assert.equal(epochOf(ov,general),e0)
 node.access.revoke=revoke

 // Host recovers: the queued removal completes.
 await owner.refresh()
 assert(!node.live(g.cid))
 assert.equal(saved(ov).removals.length,0)
 assert(!membersOf(owner,general).includes(x.id))
 assert(epochOf(ov,general)>e0)
})

// Use the actual owner adapter and engine together. The node only exposes
// proofless status to the issuing key, but scoped revocation survives rotation.
async function scopedNode(t){
 const node=renewalNode(), vault=memoryVault(), address=account.split(':').at(-1)
 const spaceId='tinycloud:'+account.slice(4)+':agents', host='https://owner.example'
 let seq=0
 const client={
  address,sessionDid:(await device(0)).id,deny:false,uncertain:false,interrupt:false,
  hidden:0,attempts:[],beforeRevoke:()=>{},
  async delegateTo(session,permissions,options){
   const cid='child'+(++seq)
   const channel=permissions[0].path.slice(STREAM.length,-1)
   const agent=permissions[1].path.slice(permissions[0].path.length,-1).replace(/^msg\//,'')
   const expires=Date.now()+options.expiry
   const payload=Buffer.from(JSON.stringify({iss:this.sessionDid+'#ed',aud:session})).toString('base64url')
   const d={cid,spaceId,host,chainId:1,ownerAddress:address,delegateDID:session,expiry:new Date(expires),
    resources:permissions,delegationHeader:{Authorization:'h.'+payload+'.s'},disableSubDelegation:true}
   await options.onPrepared?.(d)
   if(this.interrupt)throw Error('interrupted before activation')
   node.grants.set(cid,{agent,session,channel,active:true,expires,issuer:this.sessionDid})
   return {delegation:d}
  },
  async getDelegationStatus(cid){
   const g=node.grants.get(cid)
   if(g&&g.issuer!==this.sessionDid)this.hidden++
   const exists=!!g&&g.issuer===this.sessionDid
   const status=!exists?'not_found':this.uncertain?'unavailable':g.active?'active':'revoked'
   return {ok:true,data:{cid,status,exists,active:status==='active',revoked:status==='revoked',expired:false}}
  },
  async revokeDelegation(cid){
   this.attempts.push(cid)
   this.beforeRevoke(cid)
   if(this.deny)return {ok:false,error:{code:'REVOCATION_FAILED',message:'Unauthorized Revoker',meta:{status:403}}}
   const g=node.grants.get(cid)
   if(!g)return {ok:false,error:{code:'REVOCATION_FAILED',message:'Cannot find parent delegation',meta:{status:403}}}
   if(!this.uncertain)g.active=false
   return {ok:true,data:{cid,revoked:true}}
  }
 }
 const install=()=>{
  const {issue,revoke,active}=ownerAccess(client,node.kv,account,spaceId,host,undefined,node.ownerProof)
  Object.assign(node.access,{issue,revoke,active,capabilityProof:()=>node.ownerProof})
 }
 install()
 const open=async()=>{const ws=await ownerWorkspace(node.owner,vault,{deviceSeed:node.ownerKey.secret});t.after(()=>ws.close());return ws}
 const owner=await open(),x=await node.agent()
 t.after(()=>x.a.close())
 await owner.createRoom('General')
 await owner.addAgent('First',x.a.invitation())
 await x.a.refresh()
 const general=owner.snapshot().rooms[0].id
 const rotate=async()=>{client.sessionDid=(await device(0)).id;install()}
 const ticket=saved(vault).tickets[general][x.id]
 return {owner,open,node,client,rotate,vault,x,general,ticket}
}

test('rotated owner must revoke the still-live child before MLS removal, including after a denial',async t=>{
 const {owner,open,node,client,rotate,vault,x,general,ticket}=await scopedNode(t)
 const before=epochOf(vault,general)
 owner.close()
 await rotate()
 await x.a.send(general,'between sessions',[])
 assert.equal((await client.getDelegationStatus(ticket.cid)).data.status,'not_found')
 const second=await open()
 assert(node.live(ticket.cid))
 assert.equal(node.grants.size,1)
 assert.equal(await node.access.active(ticket),true)
 assert(texts(second).includes('between sessions'))
 const epochs=[]
 client.beforeRevoke=()=>epochs.push(epochOf(vault,general))
 client.deny=true
 await assert.rejects(second.removeAgent(x.id),{code:'not-ready'})
 assert(node.live(ticket.cid))
 assert.equal(epochOf(vault,general),before)
 assert.equal(saved(vault).removals.length,1)
 client.deny=false
 await second.refresh()
 assert(epochs.length>=2&&epochs.every(e=>e===before))
 assert.equal(client.hidden,1)
 assert(!node.live(ticket.cid))
 assert(epochOf(vault,general)>before)
 assert.equal(saved(vault).removals.length,0)
})

test('prior-session preparation without activation is settled via scoped revoke on removal',async t=>{
 const {owner,node,client,rotate,vault,x,ticket}=await scopedNode(t)
 client.interrupt=true
 await assert.rejects(owner.createRoom('side'),{code:'not-ready'})
 const pending=saved(vault).additions[0].prepared
 assert(!node.grants.has(pending.cid))
 await rotate()
 client.interrupt=false
 await owner.removeAgent(x.id)
 assert(client.attempts.includes(pending.cid))
 assert(!node.live(ticket.cid))
 assert.equal(saved(vault).removals.length,0)
 assert.equal(saved(vault).additions.length,0)
})

test('unavailable status preserves the ticket and removal journal until a definitive result',async t=>{
 const {owner,client,node,vault,x,general,ticket}=await scopedNode(t)
 client.uncertain=true
 const a=node.access,session=node.grants.get(ticket.cid).session
 await Promise.all([a.active(ticket),a.revoke(ticket),a.issue(general,x.id,session,undefined,ticket)]
  .map(p=>assert.rejects(p,{code:'unavailable'})))
 const epoch=epochOf(vault,general)
 await assert.rejects(owner.removeAgent(x.id),{code:'not-ready'})
 assert(node.live(ticket.cid))
 assert.equal(epochOf(vault,general),epoch)
 assert.equal(saved(vault).removals.length,1)
 client.uncertain=false
 await owner.refresh()
 assert.equal(saved(vault).removals.length,0)
 assert(!node.live(ticket.cid))
})
