// RoomNode over the TinyCloud SDK KV service. The KV client is already bound to its delegated session,
// so the node enforces each write's capability; `auth` names the proof for nodes that take it per call.
import type {CapabilityProof} from './capability.js'
import type {RoomNode} from './room.js'

type Res<T>={ok:true;data:T}|{ok:false;error:{code?:string;message?:string;meta?:{status?:number|string}}}
export interface SdkKv{
  get(key:string,o?:Record<string,unknown>):Promise<Res<{data:unknown}>>
  put(key:string,value:string,o?:Record<string,unknown>):Promise<Res<unknown>>
  delete(key:string,o?:Record<string,unknown>):Promise<Res<unknown>>
  list(o:Record<string,unknown>):Promise<Res<{keys:string[];truncated?:boolean;nextCursor?:string}>>
}
export class NodeError extends Error {constructor(readonly code:string,message:string){super(message);this.name='NodeError'}}
const common={prefix:'',timeout:8000}
// Values are opaque text (ciphertext, signed records): store them as text and read back the exact bytes.
const TEXT='text/plain;charset=UTF-8'
/** Longest stored value a member reads. */
export const MAX_BYTES=1<<20
/** The key is not there. */
export const kvNotFound=(r:Res<unknown>)=>!r.ok&&(r.error.code==='KV_NOT_FOUND'||Number(r.error.meta?.status)===404)
const precondition=(r:Res<unknown>)=>!r.ok&&(r.error.code==='KV_PRECONDITION_FAILED'||Number(r.error.meta?.status)===412)
/** The node does not accept the delegation: missing, ended or revoked. */
export const kvRefused=(r:Res<unknown>)=>!r.ok&&[401,403].includes(Number(r.error.meta?.status))

export function kvRoomNode(kv:SdkKv,opts:{revokeDelegation:(cid:string)=>Promise<unknown>;activate?:(proof:CapabilityProof)=>Promise<void>}):RoomNode{
  async function get(key:string){
    const r=await kv.get(key,{...common,raw:true,maxResponseBytes:MAX_BYTES})
    if(kvNotFound(r))return undefined
    if(!r.ok)throw new NodeError(kvRefused(r)?'refused':'unavailable',kvRefused(r)?'The node refused this read: the delegation is missing or revoked.':'The node is unavailable. Try again in a moment.')
    const v=r.data.data
    return typeof v==='string'?v:JSON.stringify(v)
  }
  return {
    get,
    ...(opts.activate?{activate:opts.activate}:{}),
    async create(key:string,value:string,_auth:CapabilityProof){
      let r:Res<unknown>|undefined
      try{r=await kv.put(key,value,{...common,contentType:TEXT,ifNoneMatch:'*'})}catch{/* a timeout can land after the node committed */}
      if(r?.ok)return 'created'
      if(r&&kvRefused(r))throw new NodeError('refused','The node refused this write: the delegation is missing or revoked.')
      if(r&&!precondition(r))throw new NodeError('unavailable','The node is unavailable. Try again in a moment.')
      // 412, or no answer: read back. Identical bytes mean our earlier write landed.
      const existing=await get(key)
      if(existing===value)return 'created'
      if(existing===undefined)throw new NodeError('unavailable','The node did not confirm the write. Try again in a moment.')
      return 'exists'
    },
    async put(key:string,value:string,_auth:CapabilityProof){
      const r=await kv.put(key,value,{...common,contentType:TEXT})
      if(!r.ok)throw new NodeError(kvRefused(r)?'refused':'unavailable',kvRefused(r)?'The node refused this write: the delegation is missing or revoked.':'The node is unavailable. Try again in a moment.')
    },
    async del(key:string,_auth:CapabilityProof){
      const r=await kv.delete(key,common)
      if(r.ok||kvNotFound(r))return
      throw new NodeError(kvRefused(r)?'refused':'unavailable',kvRefused(r)?'The node refused this delete: the delegation is missing or revoked.':'The node is unavailable. Try again in a moment.')
    },
    async list(prefix:string){
      const keys=new Set<string>(), cursors=new Set<string>()
      let cursor:string|undefined
      for(let page=0;page<100;page++){
        const r=await kv.list({...common,prefix,limit:1000,...(cursor?{cursor}:{})})
        if(!r.ok)throw new NodeError('unavailable','The node listing is unavailable. Try again in a moment.')
        for(const k of r.data.keys)if(k.startsWith(prefix))keys.add(k)
        if(!r.data.truncated)return [...keys].sort()
        cursor=r.data.nextCursor
        if(!cursor||cursors.has(cursor))break
        cursors.add(cursor)
      }
      throw new NodeError('unavailable','The node listing was incomplete. Try again in a moment.')
    },
    async revokeDelegation(cid:string,_auth:CapabilityProof){
      const r=await opts.revokeDelegation(cid)
      // The SDK reports a refusal as a result, not a throw; a revocation the node did not confirm is a failure.
      if(!r||typeof r!=='object'||(r as {ok?:unknown}).ok!==true){
        const e=(r as {error?:{message?:string}}|undefined)?.error
        throw new NodeError('refused',`The node did not confirm the revocation${e?.message?`: ${e.message}`:'.'}`)
      }
    },
  }
}
