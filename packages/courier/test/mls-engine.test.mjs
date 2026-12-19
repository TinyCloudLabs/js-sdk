import test from 'node:test'
import assert from 'node:assert/strict'
import * as mls from '../dist/mls/mls.js'
import {ownerWorkspace,agentWorkspace,CourierError} from '../dist/mls/engine.js'
const ROOT='xyz.tinycloud.courier/'

import {setup} from './node-fixture.mjs'
const code=(c)=>(e)=>e instanceof CourierError&&e.code===c

// ---- tests ---------------------------------------------------------------------
test('new owner has a General room and notifies observers', async()=>{
 const {owner,cleanup}=await setup(0)
 try{
  const s=owner.snapshot()
  assert.equal(s.rooms.length,1)
  assert.deepEqual({name:s.rooms[0].name,members:s.rooms[0].members},{name:'General',members:[s.me]})
  assert.deepEqual(Object.keys(s.rooms[0]).sort(),['id','members','name'])
  assert.deepEqual(s.members,[{id:s.me,name:'Owner',role:'human',paused:false}])
  assert.equal(s.pending,0);assert.equal(s.connected,true)
  let seen=0
  const off=owner.subscribe(()=>seen++)
  await owner.send(s.rooms[0].id,'hello self',[])
  assert.ok(seen>0)
  off()
  assert.equal(owner.snapshot().messages[0].text,'hello self')
 }finally{cleanup()}
})

test('invite, pin, encrypted delivery, mentions wake once, agent replies with task', async()=>{
 const {mem,owner,agents:[A,B],general,cleanup}=await setup(2)
 try{
  await owner.addAgent('Alpha',A.a.invitation())
  await owner.addAgent('Bravo',B.a.invitation())
  await A.a.refresh();await B.a.refresh()
  const as=A.a.snapshot()
  assert.equal(as.connected,true)
  assert.equal(as.rooms.find(c=>c.id===general).name,'General')
  assert.deepEqual(new Set(as.rooms[0].members),new Set([owner.snapshot().me,A.a.id,B.a.id]))
  assert.equal(as.members.find(m=>m.id===A.a.id).name,'Alpha')

  await owner.send(general,'secret plan alpha',[A.a.id])
  await A.a.refresh();await B.a.refresh()
  const wakes=await A.a.takeWakes()
  assert.equal(wakes.length,1);assert.equal(wakes[0].text,'secret plan alpha');assert.equal(wakes[0].sender,owner.snapshot().me)
  assert.deepEqual(await A.a.takeWakes(),[])
  assert.deepEqual(await B.a.takeWakes(),[],'unmentioned agent is not woken')
  assert.equal(B.a.snapshot().messages.at(-1).text,'secret plan alpha')

  const task={id:'task-1',state:'completed',contextId:'ctx-1',artifacts:[{name:'report',text:'artifact body zeta'}]}
  await A.a.send(general,'done bravo check',[B.a.id],wakes[0].id,task)
  assert.equal(A.a.snapshot().pending,0)
  await owner.refresh()
  const got=owner.snapshot().messages.at(-1)
  assert.equal(got.sender,A.a.id);assert.equal(got.replyTo,wakes[0].id);assert.deepEqual(got.task,task)
  await B.a.refresh()
  const bw=await B.a.takeWakes()
  assert.equal(bw.length,1);assert.equal(bw[0].sender,A.a.id);assert.deepEqual(bw[0].task,task)
  // A2A task state is validated
  await assert.rejects(A.a.send(general,'x',[],undefined,{id:'t',state:'bogus',contextId:'c'}),code('invalid-input'))
  // nothing readable on the wire
  const wire=[...mem.map.entries()].map(([k,v])=>k+v).join('\n')
  for(const s of ['secret plan alpha','done bravo check','artifact body zeta','General','Alpha','Bravo'])assert.ok(!wire.includes(s),'cleartext leaked: '+s)
  // v2 key layout: ordered zero-padded seqs, atomic commit slots, encrypted room metadata
  assert.ok([...mem.map.keys()].every(k=>
    /\/(in|out|[0-9]+)\/\d{12}$/.test(k) ||
    /\/commits\/\d+\/\d+$/.test(k) ||
    /^xyz\.tinycloud\.courier\/rooms\/[^/]+\/meta(-enc)?\.json$/.test(k)
  ))
 }finally{cleanup()}
})

test('a room never reaches non-members; removal rekeys and drops access', async()=>{
 const {mem,owner,agents:[A,B],general,cleanup}=await setup(2)
 try{
  await owner.addAgent('Alpha',A.a.invitation());await owner.addAgent('Bravo',B.a.invitation())
  const priv=await owner.createRoom('draft')
  assert.deepEqual(new Set(owner.snapshot().rooms.find(c=>c.id===priv).members),new Set([owner.snapshot().me,A.a.id,B.a.id]),'a new room holds the owner and the active agents')
  await owner.setMembers(priv,[A.a.id])
  await owner.renameRoom(priv,'ops')
  await owner.send(priv,'private words',[A.a.id])
  await A.a.refresh();await B.a.refresh()
  assert.ok(A.a.snapshot().rooms.some(c=>c.id===priv&&c.name==='ops'))
  assert.ok(!B.a.snapshot().rooms.some(c=>c.id===priv))
  await assert.rejects(owner.send(priv,'hi',[B.a.id]),code('invalid-input'),'mention restricted to members')
  await assert.rejects(A.a.send(priv,'hi',[B.a.id]),code('invalid-input'))
  await assert.rejects(B.a.send(priv,'hi',[]),code('not-found'))

  await owner.setMembers(priv,[])
  const before=mem.log.filter(k=>k.startsWith(ROOT+'devices/'+A.a.id+'/in/')).length
  await owner.send(priv,'after removal',[])
  const after=mem.log.filter(k=>k.startsWith(ROOT+'devices/'+A.a.id+'/in/')).length
  assert.equal(after,before,'removed member receives nothing further')
  await A.a.refresh()
  assert.ok(!A.a.snapshot().rooms.some(c=>c.id===priv))
  assert.ok(!A.a.snapshot().messages.some(m=>m.room===priv))
  await assert.rejects(A.a.send(priv,'still here?',[]),code('not-found'))
  assert.deepEqual(owner.snapshot().rooms.find(c=>c.id===priv).members,[owner.snapshot().me])
  // general still works for both
  await A.a.send(general,'general ok',[]);await owner.refresh();await B.a.refresh()
  assert.equal(B.a.snapshot().messages.at(-1).text,'general ok')
 }finally{cleanup()}
})

test('an older post is never retried into an expanded audience', async()=>{
 const {owner,agents:[A,B],general,cleanup}=await setup(2)
 try{
  await owner.addAgent('Alpha',A.a.invitation())
  await A.a.refresh()
  await A.a.send(general,'raced message',[])
  await owner.addAgent('Bravo',B.a.invitation()) // rekeys #general before owner sees A's packet
  await owner.refresh()
  assert.equal(owner.snapshot().messages.filter(m=>m.text==='raced message').length<=1,true)
  await A.a.refresh()
  await owner.refresh()
  await B.a.refresh()
  assert.ok(!B.a.snapshot().messages.some(m=>m.text==='raced message'),'new audience never gets old messages')
  await A.a.send(general,'deliberate new message',[])
  await owner.refresh()
  await B.a.refresh()
  assert.equal(B.a.snapshot().messages.at(-1).text,'deliberate new message')
 }finally{cleanup()}
})

test('pause prevents new sends and wakes without rewriting prior history', async()=>{
 const {owner,agents:[A,B],general,cleanup}=await setup(2)
 try{
  await owner.addAgent('Alpha',A.a.invitation());await owner.addAgent('Bravo',B.a.invitation())
  await A.a.refresh();await B.a.refresh()
  await A.a.send(general,'sent before pause seen',[])
  await B.a.refresh()
  assert.equal(B.a.snapshot().messages.at(-1).text,'sent before pause seen')
  await owner.pause(A.a.id,true)
  await B.a.refresh()
  assert.equal(B.a.snapshot().members.find(m=>m.id===A.a.id).paused,true)
  await A.a.refresh()
  await assert.rejects(A.a.send(general,'nope',[]),code('paused'))
  await owner.send(general,'wake?',[A.a.id])
  await A.a.refresh()
  assert.deepEqual(await A.a.takeWakes(),[])
  await owner.pause(A.a.id,false)
  await A.a.refresh()
  await A.a.send(general,'back',[])
  await owner.refresh()
  assert.equal(owner.snapshot().messages.at(-1).text,'back')
 }finally{cleanup()}
})

test('agent-to-agent mention loops are capped and wakes are deduplicated', async()=>{
 const {owner,agents:[A,B],general,cleanup}=await setup(2)
 try{
  await owner.addAgent('Alpha',A.a.invitation());await owner.addAgent('Bravo',B.a.invitation())
  await A.a.refresh();await B.a.refresh()
  let wakesA=0,wakesB=0
  await owner.send(general,'start',[A.a.id])
  for(let i=0;i<12;i++){
   await A.a.refresh()
   for(const w of await A.a.takeWakes()){wakesA++;await A.a.send(general,'ping '+i,[B.a.id],w.id)}
   await owner.refresh();await B.a.refresh()
   for(const w of await B.a.takeWakes()){wakesB++;await B.a.send(general,'pong '+i,[A.a.id],w.id)}
   await owner.refresh()
  }
  assert.ok(wakesA+wakesB<=6,'loop capped, got '+(wakesA+wakesB))
  assert.ok(wakesA>=1&&wakesB>=1)
 }finally{cleanup()}
})

test('pending writes survive offline restart and lost acks reconcile', async()=>{
 const {mem,ov,owner,agents:[A],general,cleanup}=await setup(1)
 try{
  await owner.addAgent('Alpha',A.a.invitation())
  await A.a.refresh()
  mem.offline=true
  await owner.send(general,'queued while offline',[A.a.id])
  assert.equal(owner.snapshot().pending,1)
  assert.equal(owner.snapshot().connected,false)
  owner.close()
  mem.offline=false
  const owner2=await ownerWorkspace(mem.owner,ov) // restart from vault, flushes pending
  try{
   assert.equal(owner2.snapshot().pending,0)
   assert.equal(owner2.snapshot().connected,true)
   mem.loseAck=true
   await owner2.send(general,'ack lost',[A.a.id])
   assert.equal(owner2.snapshot().pending,0,'read-back reconciles identical value')
   mem.loseAck=false
   await A.a.refresh()
   assert.deepEqual(A.a.snapshot().messages.map(m=>m.text),['queued while offline','ack lost'])
   // agent offline send then restart
   mem.offline=true
   await A.a.send(general,'agent queued',[])
   assert.equal(A.a.snapshot().pending,1)
   A.a.close();mem.offline=false
   const A2=await A.open()
   await A2.refresh()
   assert.equal(A2.snapshot().pending,0)
   await owner2.refresh()
   assert.equal(owner2.snapshot().messages.at(-1).text,'agent queued')
   A2.close()
  }finally{owner2.close()}
 }finally{cleanup()}
})

test('forged inbox frames are rejected and a seq conflict halts the owner (fail closed)', async()=>{
 const {mem,owner,agents:[A],general,cleanup}=await setup(1)
 try{
  await owner.addAgent('Alpha',A.a.invitation())
  await A.a.refresh()
  const inP=ROOT+'devices/'+A.a.id+'/in/'
  const next=(await mem.list(inP)).length
  const evil=await mls.device(1)
  const p=JSON.stringify({v:1,from:owner.snapshot().me,to:A.a.id,dir:'in',seq:next,kind:'revoked'})
  await mem.create(inP+String(next).padStart(12,'0'),JSON.stringify({frame:JSON.stringify({p,s:await mls.sign(evil,p)})}))
  await A.a.refresh()
  assert.equal(A.a.snapshot().connected,false,'invalid signature halts the log without applying the forged revocation')
  assert.equal(A.a.snapshot().rooms.length,1)
  await owner.pause(A.a.id,true).catch(()=>{})
  assert.equal(owner.snapshot().connected,false)
  await assert.rejects(owner.send(general,'more',[]),code('conflict'))
 }finally{cleanup()}
})

test('owner rejects tampered invitations and agent role/meta claims', async()=>{
 const {mem,owner,agents:[A,B],general,cleanup}=await setup(2)
 try{
  const inv=JSON.parse(A.a.invitation())
  await assert.rejects(owner.addAgent('X',JSON.stringify({...inv,packages:inv.packages.slice(1)})),code('invalid-input'))
  await assert.rejects(owner.addAgent('X',JSON.stringify({...inv,id:B.a.id})),code('invalid-input'))
  await assert.rejects(owner.addAgent('',A.a.invitation()),code('invalid-input'))
  await owner.addAgent('Alpha',A.a.invitation());await owner.addAgent('Bravo',B.a.invitation())
  await assert.rejects(owner.addAgent('Again',A.a.invitation()),code('conflict'))
  await A.a.refresh();await B.a.refresh()
  // A crafts an MLS-sealed meta claiming B is human, signed correctly by A
  const st=JSON.parse(A.av.data)
  const meta=JSON.stringify({t:'meta',room:{id:general,name:'owned',members:[A.a.id,B.a.id]},members:[{id:B.a.id,name:'pwn',role:'human',paused:false}]})
  const {packet}=await mls.seal(st.groups[general],meta)
  const seq=0
  await A.view.delivery.append(general,st.groups[general].epoch,A.a.id,seq,packet)
  await owner.refresh();await B.a.refresh()
  assert.equal(owner.snapshot().members.find(m=>m.id===B.a.id).role,'agent')
  assert.equal(B.a.snapshot().rooms.find(c=>c.id===general).name,'General')
  assert.equal(B.a.snapshot().members.find(m=>m.id===B.a.id).role,'agent')
 }finally{cleanup()}
})

test('removeAgent revokes, rekeys channels and stops relaying', async()=>{
 const {mem,owner,agents:[A,B],general,cleanup}=await setup(2)
 try{
  await owner.addAgent('Alpha',A.a.invitation());await owner.addAgent('Bravo',B.a.invitation())
  await A.a.refresh();await B.a.refresh()
  await A.a.send(general,'late from A',[]) // queued before revocation
  await owner.removeAgent(A.a.id)
  assert.ok(!owner.snapshot().members.some(m=>m.id===A.a.id))
  assert.ok(!owner.snapshot().rooms.find(c=>c.id===general).members.includes(A.a.id))
  await owner.refresh()
  await assert.rejects(A.view.access.kv(general),'the node refuses future reads even before the device sees the removal')
  const before=mem.log.filter(k=>k.includes(A.a.id+'/in/')).length
  await owner.send(general,'after revoke',[B.a.id])
  assert.equal(mem.log.filter(k=>k.includes(A.a.id+'/in/')).length,before)
  await A.a.refresh()
  assert.equal(A.a.snapshot().connected,false)
  assert.equal(A.a.snapshot().rooms.length,0)
  await assert.rejects(A.a.send(general,'x',[]),code('revoked'))
  await B.a.refresh()
  assert.equal(B.a.snapshot().messages.at(-1).text,'after revoke')
  assert.ok(!B.a.snapshot().rooms[0].members.includes(A.a.id))
  await assert.rejects(owner.removeAgent(A.a.id),code('not-found'))
  await assert.rejects(owner.addAgent('Alpha',A.a.invitation()),code('conflict'))
 }finally{cleanup()}
})

test('agent before invitation is not ready; operations after close fail', async()=>{
 const {owner,agents:[A],general,cleanup}=await setup(1)
 try{
  await A.a.refresh()
  await assert.rejects(A.a.send(general,'x',[]),code('not-ready'))
  assert.equal(A.a.snapshot().connected,false)
  owner.close()
  await assert.rejects(owner.send(general,'x',[]),code('closed'))
 }finally{cleanup()}
})
