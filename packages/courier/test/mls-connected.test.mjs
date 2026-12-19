import test from 'node:test'
import assert from 'node:assert/strict'
import {ownerWorkspace,STREAM} from '../dist/mls/index.js'
import {memoryVault,setup} from './node-fixture.mjs'
const last=x=>x.snapshot().messages.at(-1)
async function paired(t,n=2){
 const ctx=await setup(n)
 t.after(ctx.cleanup)
 for(const [i,x] of ctx.agents.entries())await ctx.owner.addAgent('Device'+i,x.a.invitation())
 for(const {a} of ctx.agents)await a.refresh()
 return ctx
}
test('owner closed: two peers, a lost write response, cold restarts, one wake and one durable record per turn',async t=>{
 const {owner,ov,mem,agents:[a,b],general}=await paired(t)
 owner.close()
 const at=mem.log.length
 mem.loseAck=true
 await a.a.send(general,'Ask Bravo',[b.a.id])
 mem.loseAck=false
 b.a.close()
 const bravo=await b.open()
 t.after(()=>bravo.close())
 await bravo.refresh()
 assert.equal(last(bravo)?.text,'Ask Bravo')
 assert.equal((await bravo.takeWakes()).length,1)
 await bravo.send(general,'Done',[a.a.id],last(bravo).id,{id:'job',contextId:'work',state:'completed'})
 await a.a.refresh()
 assert.equal(last(a.a)?.task?.state,'completed')
 assert.equal((await a.a.takeWakes()).length,1)
 const writes=mem.log.slice(at)
 assert.equal(writes.length,2)
 assert(writes.every(k=>k.startsWith(STREAM+general+'/')))
 const resumed=await ownerWorkspace(mem.owner,ov,{deviceSeed:mem.ownerKey.secret})
 t.after(()=>resumed.close())
 await resumed.refresh()
 assert.equal(resumed.snapshot().messages.length,2)
 assert.deepEqual(new Set(resumed.snapshot().messages.map(m=>m.text)),new Set(['Ask Bravo','Done']))
 assert(mem.feedCalls>0)
 bravo.close()
 const again=await b.open()
 t.after(()=>again.close())
 await again.refresh()
 assert.equal((await again.takeWakes()).length,0)
 assert.equal(again.snapshot().messages.length,2)
 await resumed.send(general,'Human reply',[again.id],last(again).id)
 await again.refresh()
 assert.equal(last(again).sender,resumed.snapshot().me)
})
test('room rosters are independent, revocation invalidates existing handles after interrupted removal',async t=>{
 const {mem,owner,ov,agents:[{a,view},{a:b}],general}=await paired(t)
 const r=await owner.createRoom('lab'),topic=await owner.createRoom('design'),p=await owner.createRoom('internal')
 await owner.setMembers(r,[a.id]);await owner.setMembers(topic,[]);await owner.setMembers(p,[a.id])
 await assert.rejects(owner.setMembers(p,[a.id,'did:key:zUnknown']),{code:'not-found'})
 await a.refresh();await b.refresh()
 assert.deepEqual(b.snapshot().rooms.map(c=>c.id),[general])
 const cached=await view.access.kv(p)
 assert((await cached.list({prefix:STREAM+p+'/'})).ok)
 assert(!(await cached.list({prefix:STREAM+r+'/'})).ok)
 mem.failRevoke=1
 await assert.rejects(owner.setMembers(r,[]))
 owner.close()
 const restored=await ownerWorkspace(mem.owner,ov,{deviceSeed:mem.ownerKey.secret})
 t.after(()=>restored.close())
 await restored.refresh()
 await restored.setMembers(p,[])
 for(const c of [r,topic,p]){
  assert(!restored.snapshot().rooms.find(x=>x.id===c).members.includes(a.id))
  await assert.rejects(view.access.kv(c))
 }
 assert(!(await cached.list({prefix:STREAM+p+'/'})).ok)
 assert(!(await cached.put(STREAM+p+'/'+a.id+'/1/000000000000','{}',{ifNoneMatch:'*'})).ok)
 await restored.send(p,'Owner only',[])
 await a.refresh()
 assert.deepEqual(a.snapshot().rooms.map(c=>c.id),[general])
 await restored.setMembers(r,[b.id]);await restored.setMembers(topic,[b.id])
 await b.refresh()
 assert.deepEqual(new Set(b.snapshot().rooms.map(c=>c.id)),new Set([general,r,topic]))
 assert(!JSON.stringify(b.snapshot()).includes('Owner only'))
})
test('control path delivery survives interrupted write, missing sequence and repaired record',async t=>{
 const {owner,ov,mem,agents:[{a}]}=await paired(t,1)
 mem.block=k=>k.includes('/in/')
 const p=await owner.createRoom('private-work')
 await a.refresh()
 assert(!a.snapshot().rooms.some(c=>c.id===p))
 owner.close()
 const start=mem.log.length
 mem.block=undefined
 const resumed=await ownerWorkspace(mem.owner,ov,{deviceSeed:mem.ownerKey.secret})
 t.after(()=>resumed.close())
 await resumed.refresh()
 const first=mem.log.slice(start).find(k=>k.includes('/in/'))
 assert(first)
 const good=mem.map.get(first)
 mem.map.delete(first)
 await a.refresh()
 assert(!a.snapshot().rooms.some(c=>c.id===p))
 mem.map.set(first,JSON.stringify({frame:'damaged'}))
 await a.refresh()
 assert(!a.snapshot().rooms.some(c=>c.id===p))
 mem.map.set(first,good)
 await a.refresh()
 assert(a.snapshot().rooms.some(c=>c.id===p))
})
test('competing owner device is refused and package replenishment allows more than 12 joins',async t=>{
 const {owner,mem,agents:[{a}]}=await paired(t,1)
 // v2 multi-device: an unauthorized device without a valid wallet capability proof is refused on createRoom.
 const badOwner=await ownerWorkspace({...mem.owner,access:{...mem.access,capabilityProof:()=>undefined}},memoryVault())
 t.after(()=>badOwner.close())
 await assert.rejects(badOwner.createRoom('unauthorized'),{code:'forbidden'})
 for(let i=0;i<13;i++){
  await owner.createRoom('work'+i)
  await a.refresh();await owner.refresh()
 }
 assert.equal(a.snapshot().rooms.length,14)
 assert(mem.log.some(k=>k.includes('/out/')))
})
test('device transfer hook is explicit, bounded and room specific, with no live state or implicit archive',async t=>{
 const {owner,mem,general}=await paired(t,0)
 const {device}=await import('../dist/mls/mls.js')
 const {transferHistory}=await import('../dist/mls/history.js')
 const pages=[]
 const dest={kind:'device-transfer',recipient:(await device(0)).id,account:mem.access.account,sendEncrypted:async p=>pages.push(p)}
 const other=await owner.createRoom('other')
 await owner.send(general,'selected',[])
 const m=last(owner)
 await owner.send(other,'unselected',[])
 await assert.rejects(transferHistory(owner,mem.access,general,[last(owner).id],dest))
 await assert.rejects(transferHistory(owner,mem.access,general,[m.id],{...dest,account:'other'}))
 assert.equal(pages.length,0)
 await transferHistory(owner,mem.access,general,[m.id],dest)
 assert.deepEqual(pages,[{room:general,posts:[m]}])
})
test('queued offline reply cannot jump across a new audience',async t=>{
 const {owner,mem,general,agents:[{a}]}=await paired(t,1)
 mem.offline=true
 await a.send(general,'audience before join',[])
 assert.equal(a.snapshot().pending,1)
 mem.offline=false
 const {a:b}=await mem.agent()
 t.after(()=>b.close())
 await owner.addAgent('Late joiner',b.invitation())
 await a.refresh();await b.refresh()
 assert.equal(a.snapshot().pending,0)
 assert.equal(b.snapshot().messages.length,0)
 assert.equal(mem.log.filter(k=>k.startsWith(STREAM+general+'/'+a.id+'/')).length,0)
 await a.send(general,'new audience',[])
 await b.refresh()
 assert.equal(last(b).text,'new audience')
})
test('failed local save cannot publish a post or wedge the next send',async t=>{
 const {owner,ov,general,agents:[{a}]}=await paired(t,1)
 const save=ov.save
 ov.save=async()=>{throw Error('interrupted')}
 await assert.rejects(owner.send(general,'not saved',[]))
 ov.save=save
 await owner.send(general,'recovered',[])
 await a.refresh()
 assert.deepEqual(a.snapshot().messages.map(m=>m.text),['recovered'])
})
test('an interrupted room addition completes from the durable intent on restart',async t=>{
 const {owner,ov,mem,agents:[{a}]}=await paired(t,1)
 let calls=0
 const issue=mem.access.issue
 mem.access.issue=async(...args)=>{if(++calls===1)throw Error('interrupted');return issue(...args)}
 await assert.rejects(owner.createRoom('notes'))
 const notes=owner.snapshot().rooms.find(c=>c.name==='notes')
 assert(notes&&!notes.members.includes(a.id))
 owner.close()
 const resumed=await ownerWorkspace(mem.owner,ov,{deviceSeed:mem.ownerKey.secret})
 t.after(()=>resumed.close())
 await resumed.refresh();await a.refresh()
 assert(resumed.snapshot().rooms.find(c=>c.id===notes.id).members.includes(a.id))
 assert(a.snapshot().rooms.some(c=>c.id===notes.id))
 assert.equal(mem.grants.size,2)
})
test('a failed first owner save never binds a key that has been lost',async t=>{
 const {nodeFixture}=await import('./node-fixture.mjs')
 const mem=nodeFixture(),vault=memoryVault()
 vault.save=async()=>{throw Error('interrupted')}
 await assert.rejects(ownerWorkspace(mem.owner,vault,{deviceSeed:mem.ownerKey.secret}))
 const ok=await ownerWorkspace(mem.owner,memoryVault(),{deviceSeed:mem.ownerKey.secret})
 t.after(()=>ok.close())
 assert.equal(ok.snapshot().me,mem.ownerKey.did)
})
