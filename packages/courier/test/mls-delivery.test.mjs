import assert from 'node:assert/strict'
import test from 'node:test'
const dir=process.env.DELIVERY_BUILD??'../dist/mls'
const {delivery,streamKey,LIMITS}=await import(`${dir}/delivery.js`)
const {STREAM}=await import(`${dir}/ports.js`)

LIMITS.backoff=1
const err=(code)=>({ok:false,error:{code,message:code}})
// Test double with SDK IKVService result semantics (KV_NOT_FOUND, 412 KV_PRECONDITION_FAILED, AUTH_*).
function store(){
  const m=new Map(), s={m,calls:0,failNext:[],lostAck:0,refuse:new Set()}
  const gate=(key)=>{
    s.calls++
    if(s.failNext.length) return err(s.failNext.shift())
    if([...s.refuse].some(p=>key.startsWith(p))) return err('AUTH_UNAUTHORIZED')
  }
  s.kv={
    async get(key){ return gate(key)??(m.has(key)?{ok:true,data:{data:JSON.parse(m.get(key)),headers:{}}}:err('KV_NOT_FOUND')) },
    async put(key,value,o){
      const g=gate(key); if(g) return g
      if(o?.ifNoneMatch==='*'&&m.has(key)) return err('KV_PRECONDITION_FAILED')
      m.set(key,value)
      if(s.lostAck>0){ s.lostAck--; return err('NETWORK_ERROR') }
      return {ok:true,data:{data:undefined,headers:{}}}
    },
    async batchHead(keys){ s.calls++; return {ok:true,data:{results:keys.map(key=>({key,result:m.has(key)?{ok:true}:err('KV_NOT_FOUND')}))}} },
  }
  return s
}
const access=(s)=>({account:'did:pkh:eip155:1:0xabc',kv:async()=>s.kv})
const collect=()=>{const out=[];return {out,visit:async(i)=>{out.push(`${i.sender}:${i.seq}:${i.value}`);return true}}}

test('key layout is exact and has no owner segment',()=>{
  assert.equal(streamKey('ch1','did:key:z6Mk',3,7),STREAM+'ch1/msg/did:key:z6Mk/3/000000000007')
  assert.throws(()=>streamKey('a/b','s',0,0))
  assert.throws(()=>streamKey('c','s',-1,0))
})

test('multiple senders drain in sender sequence with persisted cursors',async()=>{
  const s=store()
  const a=delivery(access(s),'agentA'),b=delivery(access(s),'agentB'),o=delivery(access(s),'')
  await a.append('c',0,'agentA',0,'a0');await a.append('c',0,'agentA',1,'a1')
  await b.append('c',0,'agentB',0,'b0')
  await o.append('c',0,'did:pkh:owner',0,'o0')
  await assert.rejects(a.append('c',0,'agentB',1,'x'),/cross-sender/)
  const cur={seen:{}},{out,visit}=collect()
  await o.drain('c',0,['agentB','agentA','did:pkh:owner','agentA'],cur,visit)
  assert.deepEqual(out,['agentA:0:a0','agentA:1:a1','agentB:0:b0','did:pkh:owner:0:o0'])
  const saved=JSON.parse(JSON.stringify(cur))
  await a.append('c',0,'agentA',2,'a2')
  const r=collect(); await delivery(access(s),'agentB').drain('c',0,['agentA','agentB'],saved,r.visit)
  assert.deepEqual(r.out,['agentA:2:a2'])
})

test('lost put ack reconciles; conflicting reuse is rejected; duplicates are idempotent',async()=>{
  const s=store(),a=delivery(access(s),'A')
  s.lostAck=1
  await a.append('c',1,'A',0,'f0')        // stored, ack lost, retry sees 412, reads back identical
  await a.append('c',1,'A',0,'f0')        // duplicate send is a no-op
  await assert.rejects(a.append('c',1,'A',0,'other'),/different frame/)
  assert.equal(s.m.size,1)
})

test('interrupted visit does not advance cursor; recovery resumes without loss',async()=>{
  const s=store(),a=delivery(access(s),'A')
  for(let i=0;i<3;i++) await a.append('c',0,'A',i,'v'+i)
  const cur={seen:{}},out=[]
  await assert.rejects(a.drain('c',0,['A'],cur,async(i)=>{ if(i.seq===1) throw new Error('crash'); out.push(i.seq); return true }),/crash/)
  assert.equal(cur.seen.A,1)
  s.failNext.push('NETWORK_ERROR','TIMEOUT')   // transient errors are retried
  await a.drain('c',0,['A'],cur,async(i)=>{out.push(i.seq);return true})
  assert.deepEqual(out,[0,1,2]); assert.equal(cur.seen.A,3)
})

test('refused reads are errors, never treated as missing',async()=>{
  const s=store(),a=delivery(access(s),'A')
  await a.append('c',0,'A',0,'v')
  s.refuse.add(STREAM+'c/msg/A/')
  const cur={seen:{}}
  await assert.rejects(a.drain('c',0,['A'],cur,async()=>true),e=>e.code==='AUTH_UNAUTHORIZED')
  assert.deepEqual(cur.seen,{})
})

test('kv() throwing is retried with a fresh service object',async()=>{
  const s=store();let n=0
  const d=delivery({kv:async()=>{ if(n++<2) throw new Error('boot'); return {...s.kv} }},'A')
  await d.append('c',0,'A',0,'x'); assert.equal(s.m.size,1)
})

test('corrupt records and visit=false are skipped exactly once',async()=>{
  const s=store(),a=delivery(access(s),'A')
  await a.append('c',0,'A',0,'ok0')
  s.m.set(streamKey('c','A',0,1),JSON.stringify({nope:1}))
  s.m.set(streamKey('c','A',0,2),'"not-an-object"')
  await a.append('c',0,'A',3,'bad-mls')
  await a.append('c',0,'A',4,'ok4')
  const cur={seen:{}},seen=[]
  await a.drain('c',0,['A'],cur,async(i)=>{seen.push(i.seq);return i.value!=='bad-mls'})
  assert.deepEqual(seen,[0,3,4]); assert.equal(cur.seen.A,5)
})

test('gap lookahead respects the per-drain read budget even with outstanding holes',async()=>{
  const s=store(),a=delivery(access(s),'A')
  const senders=Array.from({length:LIMITS.senders},(_,i)=>'s'+i)
  const cur={seen:{},holes:{}}
  for(const id of senders){
    cur.seen[id]=LIMITS.holes
    cur.holes[id]=Array.from({length:LIMITS.holes},(_,i)=>i)
  }
  await a.drain('c',0,senders,cur,collect().visit)
  assert.equal(cur.more,true)
  assert(s.calls>0&&s.calls<=LIMITS.reads)
})

test('a room with more senders than one page is read page by page',async()=>{
  const s=store(),a=delivery(access(s),'A')
  const senders=Array.from({length:LIMITS.senders+6},(_,i)=>'s'+String(i).padStart(3,'0'))
  const last=senders.at(-1)
  await delivery(access(s),last).append('c',0,last,0,'late page')
  const cur={seen:{}},{out,visit}=collect()
  for(let i=0;i<4&&!out.length;i++)await a.drain('c',0,senders,cur,visit)
  assert.deepEqual(out,[`${last}:0:late page`])
})

test('gap probes need only network get, even when metadata methods exist',async()=>{
  const s=store(),a=delivery(access(s),'A'),cur={seen:{}},{out,visit}=collect()
  await a.append('c',0,'A',1,'after')
  let metadata=0
  s.kv.head=s.kv.batchHead=async()=>{metadata++;return err('AUTH_FORBIDDEN')}
  const get=s.kv.get,reads=[]
  s.kv.get=async(k,options)=>{reads.push([k,options]);return get(k)}
  for(let i=0;i<LIMITS.patience;i++)await a.drain('c',0,['A'],cur,visit)
  assert.equal(metadata,0)
  assert.deepEqual(out,['A:1:after'])
  assert(reads.some(([k])=>k===streamKey('c','A',0,2)))
  for(const [,o] of reads)assert.deepEqual(o,{source:'network',prefix:'',timeout:8000,maxResponseBytes:2*LIMITS.frame})
})

test('gap waits for a late writer, then skips, then repairs late',async()=>{
  const s=store(),a=delivery(access(s),'A')
  await a.append('c',0,'A',0,'v0'); await a.append('c',0,'A',2,'v2')
  const cur={seen:{}},{out,visit}=collect()
  for(let i=0;i<LIMITS.patience-1;i++) await a.drain('c',0,['A'],cur,visit)
  assert.deepEqual(out,['A:0:v0']); assert.equal(cur.seen.A,1)
  await a.drain('c',0,['A'],cur,visit)
  assert.deepEqual(out,['A:0:v0','A:2:v2']); assert.deepEqual(cur.holes.A,[1])
  await a.append('c',0,'A',1,'v1')
  await a.drain('c',0,['A'],cur,visit)
  assert.deepEqual(out,['A:0:v0','A:2:v2','A:1:v1']); assert.equal(cur.holes.A,undefined)
})

test('drain is bounded per call and epochs are isolated',async()=>{
  const s=store(),a=delivery(access(s),'A')
  const total=LIMITS.items+10
  for(let i=0;i<total;i++) await a.append('c',0,'A',i,'v')
  const cur={seen:{}};let n=0
  s.calls=0
  await a.drain('c',0,['A'],cur,async()=>{n++;return true})
  assert.equal(n,LIMITS.items); assert.ok(s.calls<=LIMITS.reads+5)
  await a.drain('c',0,['A'],cur,async()=>{n++;return true})
  assert.equal(n,total)
  await a.append('c',1,'A',0,'e1')
  const r=collect(); await a.drain('c',1,['A'],cur,r.visit)
  assert.deepEqual(r.out,['A:0:e1'])
  await assert.rejects(a.drain('c',0,['A'],cur,r.visit),/epoch regressed/)
  await assert.rejects(a.drain('c',1,Array.from({length:LIMITS.maxSenders+1},(_,i)=>'s'+i),cur,r.visit),/too many/)
  await assert.rejects(a.append('c',0,'A',total,'x'.repeat(LIMITS.frame+1)),/invalid frame/)
})

test('SDK sync cursor survives restart, retries interrupted visit and resets without duplicates',async()=>{
 const s=store(),a=delivery(access(s),'A'),seen=[],calls=[]
 const cur={seen:{}}
 await a.append('c',1,'A',0,'data')
 const changes=async({prefix,cursor})=>{
   calls.push(cursor)
   if(cursor==='invalid')return err('KV_SYNC_RESET_REQUIRED')
   return {ok:true,data:{changes:cursor?[]:[{key:streamKey('c','A',1,0)}],cursor:'t',more:false}}
 }
 s.kv.changes=changes
 await assert.rejects(a.drain('c',1,['A'],cur,async()=>{throw Error('interrupt')}))
 assert.equal(cur.token,'t')
 const resumed=structuredClone(cur)
 const b=delivery(access(s),'B')
 const visit=async item=>{seen.push(item.value);return true}
 await b.drain('c',1,['A'],resumed,visit)
 resumed.token='invalid'
 await b.drain('c',1,['A'],resumed,visit)
 assert.deepEqual(seen,['data'])
 assert.deepEqual(calls,[undefined,'t','invalid',undefined])
})

test('epoch handoff carries the prefix cursor and replays a mixed page for a newly admitted sender',async()=>{
 const s=store(),reader=delivery(access(s),''),pages=[],calls=[]
 const cur={seen:{}},{out,visit}=collect()
 s.kv.changes=async({cursor})=>{
   calls.push(cursor)
   const start=Number(cursor??0),end=pages.length
   return {ok:true,data:{changes:pages.slice(start).map(key=>({key})),cursor:String(end),more:false}}
 }
 async function write(sender,epoch,seq,text){
   await reader.append('c',epoch,sender,seq,text)
   pages.push(streamKey('c',sender,epoch,seq))
 }
 await write('A',1,0,'before')
 await reader.drain('c',1,['A'],cur,visit)
 await write('A',2,0,'after')
 await reader.drain('c',2,['A'],cur,visit)
 assert.deepEqual(calls,[undefined,'1'])
 await write('B',3,0,'early')
 await write('A',2,1,'last')
 await reader.drain('c',2,['A'],cur,visit)
 await reader.drain('c',2,['A'],cur,visit)
 const restart=JSON.parse(JSON.stringify(cur))
 await reader.drain('c',3,['A','B'],restart,visit)
 await reader.drain('c',3,['A','B'],restart,visit)
 assert.deepEqual(calls,[undefined,'1','2','4','2','4'])
 assert.deepEqual(out,['A:0:before','A:0:after','A:1:last','B:0:early'])
})
