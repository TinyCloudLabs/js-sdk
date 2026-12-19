// Direct node-backed durable sender streams over the TinyCloud SDK KV service.
// Layout: STREAM + channel + '/' + sender + '/' + epoch + '/' + seq.padStart(12,'0') -> {"frame":string}
// Records are immutable (conditional create). Each sender owns its own stream; readers keep
// per-sender cursors in the caller-supplied Cursor which is only advanced after visit succeeds.
import {STREAM} from './ports.js'
import type {Access,Cursor,Delivery,LogItem} from './ports.js'

// Narrow structural view of the SDK IKVService methods actually used (sdk-services/src/kv/IKVService.ts).
interface Err {code:string;message:string}
type Res<T>={ok:true;data:T}|{ok:false;error:Err}
interface KvResp<T>{data:T;headers?:{etag?:string}}
interface Kv {
  get(key:string,o?:{source?:'network';prefix?:string;timeout?:number;maxResponseBytes?:number}):Promise<Res<KvResp<unknown>>>
  put(key:string,value:unknown,o?:{ifNoneMatch?:'*';contentType?:string;prefix?:string;timeout?:number}):Promise<Res<KvResp<void>>>
  changes?(o:{prefix:string;cursor?:string;limit?:number;timeout?:number}):Promise<Res<{changes:unknown[];more:boolean;cursor:string}>>
}

export const LIMITS={
  senders:64,        // senders per page; a drain visits every page within the item and read budgets
  maxSenders:4096,   // max distinct senders per drain
  items:256,         // max records visited per drain (all senders)
  reads:1024,        // max KV reads per drain
  holes:32,          // max remembered gaps per sender
  lookahead:8,       // probe window past a missing record
  patience:3,        // drains to wait on a gap before skipping it (late repair still applies)
  frame:1<<20,       // max frame chars
  retries:4,
  backoff:50,
  poll:2000,
  fallbackPoll:15000,
}
const RETRY=new Set(['NETWORK_ERROR','TIMEOUT','REQUEST_TIMEOUT','NODE_BUSY','SERVICE_UNAVAILABLE','KV_SYNC_FAILED'])
const NOT_FOUND='KV_NOT_FOUND'
const PRECONDITION='KV_PRECONDITION_FAILED'
const SEG=/^[A-Za-z0-9:_-]{1,128}$/

export class DeliveryError extends Error {
  constructor(readonly code:string,message:string){super(message);this.name='DeliveryError'}
}

const sleep=(ms:number)=>new Promise(r=>setTimeout(r,ms))
function seg(name:string,v:string){
  if(typeof v!=='string'||!SEG.test(v)||Object.hasOwn(Object.prototype,v)) throw new DeliveryError('INVALID',`invalid ${name}`)
  return v
}
function int(name:string,v:number){
  if(!Number.isSafeInteger(v)||v<0||v>999_999_999_999) throw new DeliveryError('INVALID',`invalid ${name}`)
  return v
}
export function streamKey(channel:string,sender:string,epoch:number,seq:number){
  return STREAM+seg('channel',channel)+'/msg/'+seg('sender',sender)+'/'+int('epoch',epoch)+'/'+String(int('seq',seq)).padStart(12,'0')
}
export function commitKey(channel:string,epoch:number){
  return STREAM+seg('channel',channel)+'/commits/'+int('epoch',epoch)
}
export function commitSlotKey(channel:string,epoch:number,slot:number){
  if(!Number.isSafeInteger(slot)||slot<0||slot>=16) throw new DeliveryError('INVALID','invalid commit slot')
  return commitKey(channel,epoch)+'/'+slot
}
function asKv(x:unknown):Kv{
  const k=x as Kv|null
  if(!k||typeof k.get!=='function'||typeof k.put!=='function') throw new DeliveryError('KV_UNAVAILABLE','kv service unavailable')
  return k
}
function fail(op:string,e:Err):never{throw new DeliveryError(e.code||'KV_ERROR',`${op} failed: ${e.code}`)}

// Decode a stored record. undefined => corrupt (immutable, so permanently skippable).
function decode(data:unknown):string|undefined{
  let v=data
  if(typeof v==='string'){ if(v.length>LIMITS.frame+64) return; try{v=JSON.parse(v)}catch{return} }
  if(!v||typeof v!=='object'||Array.isArray(v)) return
  const f=(v as {frame?:unknown}).frame
  return typeof f==='string'&&f.length<=LIMITS.frame?f:undefined
}

type Read={kind:'found';value:string}|{kind:'corrupt'}|{kind:'missing'}

export function delivery(access:Access,actor:string):Delivery{
  const channels=new Set<string>()
  const wakeSync=new Set<()=>void>()
  const remember=(ch:string)=>{
    const added=!channels.has(ch)
    if(!channels.has(ch)&&channels.size>=LIMITS.senders) channels.delete(channels.values().next().value!)
    channels.add(ch)
    if(added)for(const fn of wakeSync)fn()
  }
  // Retry transient failures; re-acquire the service each attempt (it may be fresh or throw).
  async function op<T>(channel:string,fn:(kv:Kv)=>Promise<Res<T>>,okCodes:string[]=[]):Promise<Res<T>>{
    let last:Err={code:'KV_ERROR',message:''}
    for(let i=0;i<=LIMITS.retries;i++){
      if(i) await sleep(LIMITS.backoff*2**(i-1))
      let r:Res<T>
      try{ r=await fn(asKv(await access.kv(channel))) }
      catch(e){
        if(e instanceof DeliveryError) throw e
        last={code:'NETWORK_ERROR',message:String((e as Error)?.message??e)}; continue
      }
      if(r.ok||okCodes.includes(r.error.code)) return r
      if(!RETRY.has(r.error.code)) return r
      last=r.error
    }
    return {ok:false,error:last}
  }
  async function read(channel:string,key:string):Promise<Read>{
    const r=await op(channel,kv=>kv.get(key,{source:'network',prefix:'',timeout:8000,maxResponseBytes:2*LIMITS.frame}),[NOT_FOUND])
    if(r.ok){ const v=decode(r.data.data); return v===undefined?{kind:'corrupt'}:{kind:'found',value:v} }
    if(r.error.code===NOT_FOUND) return {kind:'missing'}
    fail('get',r.error) // refused/auth/other: never treated as missing
  }
  // Look ahead with the same bounded network reads as the stream itself.
  async function anyExists(channel:string,keys:string[]):Promise<boolean>{
    const r=await op(channel,async kv=>{
      for(const k of keys){
        const h=await kv.get(k,{source:'network',prefix:'',timeout:8000,maxResponseBytes:2*LIMITS.frame})
        if(h.ok) return {ok:true as const,data:true}
        if(h.error.code!==NOT_FOUND) return h
      }
      return {ok:true as const,data:false}
    })
    if(!r.ok) fail('probe',r.error)
    return r.data
  }
  const mayWrite=(sender:string)=>actor===''||sender===actor

  return {
    async fence(channel,epoch,owner){
      if(actor!=='')throw new DeliveryError('FORBIDDEN','only the owner can close an epoch')
      const key=streamKey(channel,owner,epoch,0).slice(0,-12)+'closed'
      const r=await op(channel,kv=>kv.put(key,JSON.stringify({frame:'closed'}),{prefix:'',ifNoneMatch:'*',contentType:'application/json',timeout:8000}),[PRECONDITION])
      if(r.ok)return
      const cur=await read(channel,key)
      if(cur.kind!=='found'||cur.value!=='closed')throw new DeliveryError('CONFLICT','epoch marker unavailable')
    },
    async closed(channel,epoch,owner){
      const key=streamKey(channel,owner,epoch,0).slice(0,-12)+'closed'
      return (await read(channel,key)).kind!=='missing'
    },
    async append(channel,epoch,sender,seq,value){
      const key=streamKey(channel,sender,epoch,seq)
      if(!mayWrite(sender)) throw new DeliveryError('FORBIDDEN','cross-sender write refused')
      if(typeof value!=='string'||value.length>LIMITS.frame) throw new DeliveryError('INVALID','invalid frame')
      remember(channel)
      const body=JSON.stringify({frame:value})
      const r=await op(channel,kv=>kv.put(key,body,{ifNoneMatch:'*',contentType:'application/json',prefix:'',timeout:8000}),[PRECONDITION])
      if(r.ok) return
      if(r.error.code!==PRECONDITION&&!RETRY.has(r.error.code)) fail('put',r.error)
      // Key exists: either our earlier attempt landed (lost ack) or a conflicting record.
      const cur=await read(channel,key)
      if(cur.kind==='found'&&cur.value===value) return
      if(cur.kind==='missing') throw new DeliveryError('KV_ERROR','precondition failed on missing key')
      throw new DeliveryError('CONFLICT','sequence already used by a different frame')
    },

    async drain(channel,epoch,senders,cursor,visit){
      seg('channel',channel);int('epoch',epoch)
      remember(channel)
      const list=[...new Set(senders)].sort()
      if(list.length>LIMITS.maxSenders) throw new DeliveryError('LIMIT','too many senders')
      list.forEach(s=>seg('sender',s))
      if(!cursor.seen||typeof cursor.seen!=='object') cursor.seen={}
      const prev=typeof cursor.epoch==='number'?cursor.epoch:undefined
      if(prev!==undefined&&epoch<prev) throw new DeliveryError('STALE_EPOCH','epoch regressed')
      if(prev!==undefined&&epoch>prev){ cursor.seen={};cursor.holes={};cursor.stall={};delete cursor.scan;delete cursor.high }
      cursor.epoch=epoch
      const holes=(cursor.holes??={}) as Record<string,number[]>
      const stall=((cursor.stall as Record<string,number>|undefined)??(cursor.stall={})) as Record<string,number>
      // The SDK feed is discovery only. Store the opaque token AND each sender's
      // high-water mark with the ratchet. The next drain retries anything not
      // acknowledged by visit, even after a crash or a feed reset.
      const prefix=STREAM+channel+'/'
      const high=(cursor.high??={}) as Record<string,number>
      const service=asKv(await access.kv(channel))
      let feed=false
      cursor.more=false
      if(typeof service.changes==='function'){
        for(let page=0;page<4;page++){
          // The feed spans *all* epochs. An offline reader can see a later epoch
          // while finishing this one. Pin the durable handoff immediately before
          // that page, continuing this epoch with a separate bounded scan token.
          const pageToken=typeof cursor.scan==='string'?cursor.scan:cursor.token
          const r=await service.changes({prefix,cursor:pageToken,limit:256,timeout:8000})
          if(!r.ok){
            if(r.error.code==='KV_SYNC_RESET_REQUIRED'){delete cursor.token;delete cursor.scan;continue}
            if(r.error.code==='UNSUPPORTED_FEATURE'||r.error.code==='NOT_IMPLEMENTED')break
            fail('sync',r.error)
          }
          if(!Array.isArray(r.data.changes)||r.data.changes.length>256||typeof r.data.cursor!=='string'||r.data.cursor.length>8192)throw new DeliveryError('INVALID','invalid change page')
          for(const row of r.data.changes){
            const key=(row as {key?:unknown}|null)?.key
            if(typeof key!=='string'||!key.startsWith(prefix))continue
            const parts=key.slice(prefix.length).split('/')
            if(parts.length!==4||parts[0]!=='msg'||!/^\d{12}$/.test(parts[3]))continue
            if(/^\d{1,12}$/.test(parts[2])&&Number(parts[2])>epoch)cursor.scan=r.data.cursor
            if(!list.includes(parts[1])||parts[2]!==String(epoch))continue
            high[parts[1]]=Math.max(high[parts[1]]??-1,Number(parts[3]))
          }
          if(cursor.scan!==undefined)cursor.scan=r.data.cursor
          else cursor.token=r.data.cursor
          feed=true;cursor.more=r.data.more
          if(!r.data.more)break
        }
      }
      // Start one page further along each drain, so every sender is reached even when the budget runs out.
      const step=list.length>LIMITS.senders?LIMITS.senders:1
      const offset=Number(cursor.turn??0)%Math.max(1,list.length)
      list.push(...list.splice(0,offset))
      cursor.turn=(offset+step)%Math.max(1,list.length)
      let items=0,reads=0
      const budget=()=>items<LIMITS.items&&reads<LIMITS.reads
      const deliver=async(sender:string,seq:number,key:string,r:Read)=>{
        if(r.kind==='found'){ items++; await visit({key,sender,epoch,seq,value:r.value} satisfies LogItem) }
      }
      for(const sender of list){
        // Late gap repair: previously skipped seqs that may have landed since.
        const hs=holes[sender]??[]
        for(const seq of [...hs]){
          if(!budget()){cursor.more=true;return}
          const key=streamKey(channel,sender,epoch,seq)
          reads++
          const r=await read(channel,key)
          if(r.kind==='missing') continue
          await deliver(sender,seq,key,r)
          holes[sender]=(holes[sender]??[]).filter(x=>x!==seq)
          if(!holes[sender].length) delete holes[sender]
        }
        let next=cursor.seen[sender]??0
        if(!Number.isSafeInteger(next)||next<0) throw new DeliveryError('INVALID','corrupt cursor')
        while(budget()&&(!feed||next<=(high[sender]??-1))){
          const key=streamKey(channel,sender,epoch,next)
          reads++
          const r=await read(channel,key)
          if(r.kind!=='missing'){
            await deliver(sender,next,key,r)
            cursor.seen[sender]=++next
            delete stall[sender]
            continue
          }
          const ahead=Array.from({length:LIMITS.lookahead},(_,i)=>streamKey(channel,sender,epoch,next+1+i))
          // Reserve the entire probe window. A partial lookahead cannot establish the end.
          if(!feed){
            if(reads+ahead.length>LIMITS.reads){cursor.more=true;return}
            reads+=ahead.length
          }
          if(feed?next>=(high[sender]??-1):!(await anyExists(channel,ahead))){ delete stall[sender]; break } // end of stream
          const n=(stall[sender]??0)+1
          if(n<LIMITS.patience){ stall[sender]=n; cursor.more=true; break } // give a late writer time
          const h=[...(holes[sender]??[]),next]
          holes[sender]=h.slice(-LIMITS.holes)
          delete stall[sender]
          cursor.seen[sender]=++next
        }
        if(!budget())cursor.more=true
      }
    },

    listen(hint,getChannels){
      const tokens=new Map<string,string|undefined>()
      const sseSubs=new Map<string,{ac:AbortController;live:boolean}>()
      let busy=false,stopped=false,nextPollAt=0
      const wantedChannels=()=>uniqueOrdered([...(getChannels?getChannels():channels),...channels]).slice(0,LIMITS.senders)
      const openSse=async(channel:string)=>{
        if(stopped||sseSubs.has(channel)||typeof access.hooks!=='function'||!access.spaceId)return
        const ac=new AbortController()
        const entry={ac,live:false}
        sseSubs.set(channel,entry)
        try{
          const h=await access.hooks(channel)
          if(!h||stopped||ac.signal.aborted){sseSubs.delete(channel);return}
          entry.live=true
          // No trailing slash on pathPrefix: server scope_extends matches exact path or prefix+'/'.
          const stream=h.subscribe(
            [{space:access.spaceId,service:'kv',pathPrefix:`${STREAM}${channel}`}],
            {signal:ac.signal,onReady:()=>{if(!stopped)hint()}},
          )
          for await (const _ev of stream){
            if(stopped||ac.signal.aborted)break
            hint()
          }
        }catch{
          // Transport/stream dropped; safety-net tick will re-subscribe and drain cursor.
        }finally{
          if(sseSubs.get(channel)===entry)sseSubs.delete(channel)
        }
      }
      const syncSse=()=>{
        if(stopped||typeof access.hooks!=='function'||!access.spaceId)return
        const active=new Set(wantedChannels())
        for(const [ch,sub] of sseSubs){
          if(!active.has(ch)){sub.ac.abort();sseSubs.delete(ch)}
        }
        for(const ch of active){
          if(!sseSubs.has(ch))void openSse(ch)
        }
      }
      const tick=async(forcePoll=false)=>{
        if(busy||stopped) return
        busy=true
        try{
          syncSse()
          const tracked=wantedChannels()
          const allSseLive=tracked.length>0&&tracked.every(ch=>sseSubs.get(ch)?.live===true)
          const now=Date.now()
          if(!forcePoll&&allSseLive&&now<nextPollAt)return
          nextPollAt=now+(allSseLive?LIMITS.fallbackPoll:LIMITS.poll)
          let changed=false
          for(const ch of tokens.keys())if(!tracked.includes(ch))tokens.delete(ch)
          for(const channel of tracked){
            try{
              const kv=asKv(await access.kv(channel))
              if(typeof kv.changes!=='function'){ changed=true; continue }
              const prefix=STREAM+channel+'/'
              const had=tokens.has(channel)
              const r=await kv.changes({prefix,cursor:tokens.get(channel),limit:100,timeout:8000})
              if(!r.ok){ if(r.error.code==='KV_SYNC_RESET_REQUIRED') tokens.delete(channel); changed=true; continue }
              tokens.set(channel,r.data.cursor)
              if(!had||r.data.changes.length||r.data.more) changed=true
            }catch{ changed=true }
          }
          if(changed&&!stopped) hint()
        }finally{busy=false}
      }
      const triggerSync=()=>syncSse()
      wakeSync.add(triggerSync)
      syncSse()
      const interval=typeof access.hooks==='function'&&access.spaceId?Math.min(LIMITS.poll,1000):LIMITS.poll
      const t=setInterval(()=>{void tick()},interval)
      ;(t as {unref?:()=>void}).unref?.()
      return ()=>{
        stopped=true
        wakeSync.delete(triggerSync)
        clearInterval(t)
        for(const sub of sseSubs.values())sub.ac.abort()
        sseSubs.clear()
      }
    },
  }
}
function uniqueOrdered(xs:string[]){return [...new Set(xs)]}
