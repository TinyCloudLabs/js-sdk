import test from 'node:test'
import assert from 'node:assert/strict'
import {IDBFactory} from 'fake-indexeddb'
import {browserVault,ownerWorkspace,agentWorkspace,kvTransport} from '../dist/mls/index.js'

import {nodeFixture,memoryVault} from './node-fixture.mjs'
test('real MLS across 3 agents and a browser, private rekey, lost response, offline and browser restart',async t=>{
 const mem=nodeFixture(),kv=mem.kv,db=new IDBFactory(),locks={request:(_,opt,cb)=>cb({})}
 async function browser(){return ownerWorkspace(mem.owner,await browserVault('0x1234',db,locks),{deviceSeed:mem.ownerKey.secret})}
 let user=await browser()
 t.after(()=>user.close())
 await user.createRoom('General')
 const agents=[]
 for(const name of ['Alpha','Bravo','Gamma']){
   const {a:agent}=await mem.agent()
   t.after(()=>agent.close())
   await user.addAgent(name,agent.invitation())
   agents.push(agent)
 }
 async function sync(){await user.refresh();for(const a of agents)await a.refresh()}
 await sync()
 const [a,b,c]=agents
 const general=user.snapshot().rooms.find(ch=>ch.name==='General').id
 const last=x=>x.snapshot().messages.at(-1)
 mem.loseAck=true
 await a.send(general,'ALPHA_QUESTION',[b.id]);mem.loseAck=false
 await sync()
 assert.equal(last(user).sender,a.id)
 assert.equal(last(b).text,'ALPHA_QUESTION')
 assert.equal((await b.takeWakes()).length,1)
 await sync()
 assert.equal((await b.takeWakes()).length,0)
 assert.equal((await c.takeWakes()).length,0)
 await b.send(general,'BETA_ANSWER',[a.id],last(b).id)
 await sync()
 assert.equal(last(user).sender,b.id)
 const me=user.snapshot().me,reply=last(user).id
 await user.send(general,'OWNER_STEER',[b.id],reply)
 await sync()
 for(const x of agents){assert.equal(last(x).sender,me);assert.equal(last(x).replyTo,reply)}
 const title='secret-topic'
 const priv=await user.createRoom('Draft')
 await user.setMembers(priv,[a.id,b.id])
 await user.renameRoom(priv,title)
 await sync()
 await user.send(priv,'PRIVATE_TEST',[a.id])
 await sync()
 assert.equal(last(b).text,'PRIVATE_TEST')
 assert(!JSON.stringify(c.snapshot()).includes(title))
 assert(!JSON.stringify(c.snapshot()).includes('PRIVATE_TEST'))
 await user.setMembers(priv,[a.id])
 await sync()
 await user.send(priv,'ONLY_ALPHA',[])
 await sync()
 assert.equal(last(a).text,'ONLY_ALPHA')
 assert(!JSON.stringify(b.snapshot()).includes('ONLY_ALPHA'))
 user.close()
 await a.send(general,'OFFLINE_PING',[])
 user=await browser()
 await sync();await sync()
 assert.equal(user.snapshot().me,me)
 for(const text of ['ALPHA_QUESTION','BETA_ANSWER','OWNER_STEER','PRIVATE_TEST','ONLY_ALPHA','OFFLINE_PING']){
   assert.equal(user.snapshot().messages.filter(m=>m.text===text).length,1,text)
   assert(!JSON.stringify([...mem.map]).includes(text))
 }
 assert(!JSON.stringify([...mem.map]).includes(title))
})
test('a pending device must match the sender of its signed invitation, and disappears after pairing',async t=>{
 const {pendingInvitations}=await import('../dist/mls/index.js')
 const mem=nodeFixture(),kv=mem.kv
 const vault=()=>({load:async()=>undefined,save:async()=>{},close(){}})
 const {a}=await mem.agent(), {a:b}=await mem.agent()
 const user=await ownerWorkspace(mem.owner,vault(),{deviceSeed:mem.ownerKey.secret})
 t.after(()=>{a.close();b.close();user.close()})
 await user.createRoom('General')
 for(const {id} of [a,b])await kvTransport(kv,id).create('xyz.tinycloud.courier/devices/'+id+'/out/invite',a.invitation())
 assert.deepEqual((await pendingInvitations(kv)).map(x=>x.id),[a.id])
 await user.addAgent('Alpha',a.invitation())
 assert.deepEqual(await pendingInvitations(kv),[])
})
