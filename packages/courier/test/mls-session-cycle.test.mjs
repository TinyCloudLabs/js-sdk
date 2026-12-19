// End-to-end at the SDK boundary: real engine, control signatures, MLS and access
// adapters. Only grant issuance/activation/status and node storage are simulated.
import test from 'node:test'
import assert from 'node:assert/strict'
import {agentWorkspace,ownerWorkspace,kvTransport,delivery,ownerAccess} from '../dist/mls/index.js'
import {agentAccessWith} from '../dist/mls/access.js'
import {newSessionKey} from '../dist/mls/agent-grant.js'
import {nodeFixture,memoryVault} from './node-fixture.mjs'

const DAY=86400000
const host='https://node.example'
const ok=data=>({ok:true,data})

test('SDK parent clamp, signed renewal, closed owner, sign-out and restored grant without repeating enrollment',async t=>{
 const db=nodeFixture(),ov=memoryVault(),av=memoryVault(),key=newSessionKey()
 const address=db.wallet.address,account=db.wallet.account,space=db.wallet.spaceId
 const tickets=new Map(),revoked=new Set(),activations=[],issuers=new Map()
 let issuer=newSessionKey().did
 const real=Date.now
 let now=real(),parentEnd=now+30*DAY
 Date.now=()=>now
 t.after(()=>{Date.now=real})
 const status=async cid=>{
   const d=tickets.get(cid)
   const status=!d?'not_found':revoked.has(cid)?'revoked':d.expiry.getTime()<=now?'expired':'active'
   return ok({cid,status,exists:!!d,active:status==='active',revoked:status==='revoked',expired:status==='expired'})
 }
 const sdk={
   address,get sessionDid(){return issuer+'#signing'},
   async getDelegationStatus(cid){
     if(issuers.get(cid)!==issuer)return {ok:false,error:{code:'NOT_FOUND'}}
     return status(cid)
   },
   async delegateTo(did,permissions,options){
     const cid='grant-'+tickets.size
     const expiry=new Date(Math.min(now+options.expiry,parentEnd))
     const delegation={cid,ownerAddress:address,chainId:1,spaceId:space,delegateDID:did,host,
       expiry,disableSubDelegation:options.disableSubDelegation,resources:permissions,
       delegationHeader:{Authorization:'e30.'+Buffer.from(JSON.stringify({iss:issuer+'#signing'})).toString('base64url')+'.c2ln'}}
     await options.onPrepared(delegation)
     issuers.set(cid,issuer)
     tickets.set(cid,delegation)
     return {delegation,prompted:false}
   },
   async revokeDelegation(cid){revoked.add(cid);return ok({cid,revoked:true})}
 }
 const boot=()=>{
   const access=ownerAccess(sdk,db.kv,account,space,host,undefined,db.ownerProof)
   return ownerWorkspace({...kvTransport(db.kv),access,delivery:delivery(access,'')},ov,{deviceSeed:db.ownerKey.secret})
 }
 const node=()=>({credentialHolderDid:key.did,getDelegationStatus:status,kvForSpace(){
   const cid=this.cid
   return new Proxy(db.kv,{get(target,prop){
     if(typeof target[prop]!=='function')return target[prop]
     return async(...args)=>{
       if(!(await status(cid)).data.active)throw new Error('retired')
       return target[prop](...args)
     }
   }})
 }})
 const activate=async(n,d,o)=>{
   const issued=tickets.get(d.cid)
   assert.deepEqual(d,issued)
   assert(o.authorize(d.resources))
   n.cid=d.cid
   activations.push(d.cid)
   return {cid:d.cid,audience:d.delegateDID,effectivePermissions:d.resources,expiry:d.expiry,host}
 }
 const initial=await agentWorkspace({},av,key.did),id=initial.id
 initial.close()
 const access=agentAccessWith(activate,node(),db.kv,account,space,key.did,id,host,key.jwk,async()=>node())
 const agent=await agentWorkspace({...kvTransport(db.kv,id),access,delivery:delivery(access,id)},av,key.did)
 let owner=await boot()
 t.after(()=>{owner.close();agent.close()})
 await owner.createRoom('General')
 await owner.addAgent('Bravo',agent.invitation())
 const ch=owner.snapshot().rooms[0].id
 await agent.refresh()
 assert.equal(tickets.size,1)
 assert.equal(tickets.get('grant-0').expiry.getTime()-now,7*DAY)
 owner.close()
 now+=6*DAY+3600000
 owner=await boot()
 await agent.refresh()
 assert.equal(tickets.size,2)
 assert(revoked.has('grant-0'))
 assert.equal(tickets.get('grant-1').expiry.getTime()-now,7*DAY)
 await agent.send(ch,'before sign-out',[])
 await owner.refresh()
 assert.equal(owner.snapshot().messages.at(-1)?.text,'before sign-out')
 owner.close()
 // The owner signs out. TC-3443 keeps the already-issued child active.
 now+=3600000
 await agent.send(ch,'during sign-out',[])
 issuer=newSessionKey().did
 assert.equal((await sdk.getDelegationStatus('grant-1')).error.code,'NOT_FOUND')
 assert.equal((await status('grant-1')).data.active,true)
 parentEnd=now+30*DAY
 owner=await boot()
 await owner.refresh()
 assert.equal(owner.snapshot().messages.at(-1)?.text,'during sign-out')
 assert.equal(tickets.size,2)
 assert(!revoked.has('grant-1'))
 now+=6*DAY
 await owner.refresh()
 assert(revoked.has('grant-1'))
 assert.equal(issuers.get('grant-2'),issuer)
 await owner.send(ch,'resume',[id])
 await agent.refresh()
 assert.equal(agent.snapshot().messages.at(-1)?.text,'resume')
 assert.equal(tickets.size,3)
 assert.deepEqual(activations,['grant-0','grant-1','grant-2'])
 await agent.send(ch,'back',[])
 await owner.refresh()
 assert.deepEqual(owner.snapshot().messages.map(m=>m.text),['before sign-out','during sign-out','resume','back'])
 await owner.setMembers(ch,[])
 assert(revoked.has('grant-2'))
})
