import test from 'node:test'
import assert from 'node:assert/strict'
import {kvTransport} from '../dist/mls/transport.js'
const id='did:key:z6Mk'+'a'.repeat(44)
const prefix='xyz.tinycloud.courier/devices/'+id+'/'
const path=prefix+'out/001'
test('lost response reconciles only the exact packet, wrong agent and directory fail before I/O', async()=>{
 let stored,calls=0
 const kv={
   async get(){calls++;return {ok:true,data:{data:stored}}},
   async put(k,v,o){calls++;assert.equal(o.ifNoneMatch,'*');stored??=v;throw Error('offline')}
 }
 const agent=kvTransport(kv,id)
 await agent.create(path,'abc')
 await assert.rejects(agent.create(path,'xyz'))
 assert.equal(calls,4)
 for(const bad of [path.replace(id,id.slice(0,-1)+'b'),prefix+'out/..',path+'%2f',path+'/x',path.replace('out/','in/')])
    await assert.rejects(agent.create(bad,'abc'))
 await assert.rejects(kvTransport(kv).create(path,'abc'))
 assert.equal(calls,4)
})
test('missing is distinct from denied, cursor loops fail closed',async()=>{
 const kv={get:async()=>({ok:false,error:{meta:{status:403}}}),list:async()=>({ok:true,data:{keys:[path],truncated:true,nextCursor:'same'}})}
 const a=kvTransport(kv,id)
 await assert.rejects(a.read(path))
 kv.get=async()=>({ok:false,error:{code:'KV_NOT_FOUND'}})
 assert.equal(await a.read(path),undefined)
 await assert.rejects(a.list(prefix+'out/'))
})
