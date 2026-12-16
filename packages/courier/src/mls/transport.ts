import {ROOT, type Transport} from './contract.js'

// Narrow structural interface shared by the SDK's space and delegated KV clients.
type Result<T> = {ok:true;data:T}|{ok:false;error:{code?:string;meta?:{status?:number|string}}}
type Options = Record<string,unknown>
interface KV {
  get(key:string,opts:Options): Promise<Result<{data:unknown}>>
  put(key:string,body:string,opts:Options):Promise<Result<unknown>>
  list(opts:Options):Promise<Result<{keys:string[];truncated?:boolean;nextCursor?:string}>>
}
const maxBytes=1024*1024
const device=/^did:key:z6Mk[1-9A-HJ-NP-Za-km-z]{44}$/
const root=ROOT+'devices/'
const common={prefix:'',timeout:8000}
export function kvTransport(service:unknown,agentId?:string):Transport {
  const kv=service as KV
  if(agentId!==undefined && !device.test(agentId)) throw Error('Invalid channel identity')
  function check(key:string,listing=false,write=false) {
    if(!key.startsWith(root)) throw Error('Invalid channel root')
    const parts=key.slice(root.length).split('/')
    const [id,dir,file]=parts
    if(parts.length!==3 || !device.test(id) || (dir!=='in'&&dir!=='out') ||
      (listing ? file!=='' : !/^[a-zA-Z0-9_-]{1,128}(?:\.json)?$/.test(file)) ||
      (agentId!==undefined && id!==agentId) || (write && dir!==(agentId?'out':'in')))
      throw Error('Invalid channel path')
  }
  async function read(key:string):Promise<string|undefined>{
    check(key)
    const r=await kv.get(key,{...common,maxResponseBytes:maxBytes})
    if(!r.ok){
      if(r.error.code==='KV_NOT_FOUND'||Number(r.error.meta?.status)===404) return undefined
      throw Error('Channel read refused or unavailable')
    }
    const raw=r.data.data
    const data=typeof raw==='string'?JSON.parse(raw):raw
    if(!data || typeof data.frame!=='string' || Object.keys(data).length!==1 || data.frame.length>maxBytes)
      throw Error('Invalid delivery record')
    return data.frame
  }
  return {
    read,
    async create(key,frame){
      check(key,false,true)
      const value=JSON.stringify({frame})
      if(new TextEncoder().encode(value).length>maxBytes) throw Error('Channel packet too large')
      try {
        const r=await kv.put(key,value,{...common,contentType:'application/json',ifNoneMatch:'*'})
        if(r.ok) return
      }catch{ /* A transport timeout can occur after the node committed. */ }
      if(await read(key)!==frame) throw Error('Channel write unconfirmed or conflicting')
    },
    async list(prefix){
      check(prefix,true)
      const keys=new Set<string>(), cursors=new Set<string>()
      let cursor:string|undefined
      for(let page=0;page<100;page++){
        const r=await kv.list({...common,prefix,limit:1000,...(cursor?{cursor}:{})})
        if(!r.ok) throw Error('Channel listing unavailable')
        for(const key of r.data.keys){
          if(!key.startsWith(prefix)) throw Error('Invalid channel listing')
          check(key)
          keys.add(key)
        }
        if(!r.data.truncated)return [...keys].sort()
        cursor=r.data.nextCursor
        if(!cursor||cursors.has(cursor))break
        cursors.add(cursor)
      }
      throw Error('Incomplete channel listing')
    }
  }
}
