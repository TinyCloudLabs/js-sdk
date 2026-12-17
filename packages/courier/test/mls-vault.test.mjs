import test from 'node:test'
import assert from 'node:assert/strict'
import {IDBFactory} from 'fake-indexeddb'
import {browserVault} from '../dist/mls/browser-vault.js'
test('one writer, never clear history on reload, isolate accounts, close prevents reuse', async()=>{
 const db=new IDBFactory(), active=new Set()
 const locks={async request(id,_,cb){if(active.has(id))return cb(null);active.add(id);try{await cb({})}finally{active.delete(id)}}}
 const open=id=>browserVault(id,db,locks)
 const a=await open('Alice')
 await assert.rejects(open('alice'),/already open/)
 await a.save('user history')
 a.close()
 await assert.rejects(a.save('rewrite'))
 const b=await open('bob')
 assert.equal(await b.load(),undefined)
 b.close()
 const again=await open('ALICE')
 assert.equal(await again.load(),'user history')
 again.close()
 const stored=await new Promise(resolve=>{
   const req=db.open('tinycloud-courier-mls')
   req.onsuccess=()=>{const r=req.result.transaction('vaults').objectStore('vaults').getAll();r.onsuccess=()=>resolve(r.result[0])}
 })
 assert.equal(stored.key.extractable,false)
 assert.equal(new TextDecoder().decode(stored.cipher).includes('user history'),false)
})
