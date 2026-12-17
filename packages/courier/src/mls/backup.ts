// Members' own encrypted Courier backups. Browser-safe: WebCrypto only, zero Node built-ins.
//
// A backup holds one member's serialized workspace state (MLS group state for their rooms, the device keys they
// need to keep reading, and the message history they can read), sealed with AES-256-GCM (the browser vault's
// AEAD) under a key derived with HKDF-SHA-256 from the member's own key material. The key never leaves the device;
// only ciphertext is written, to a store in the member's own space. The same material always derives the same
// key and the same backup id, so a new device that holds the member's keys finds and opens the backup.
//
// One copy of a workspace is active at a time. Each device that opens the workspace with backups claims the next
// copy number (`copies/<n>`, written create-only), and each copy writes only its own backup area (`<n>/`). A copy
// writes its backup and confirms it is still the newest copy before anything it sends reaches the network, so a
// device that restores always starts from everything the previous copy sent, and the previous copy stops sending.
import {ROOT, type Vault} from './contract.js'

export const BACKUP_VERSION=1
const KIND='courier-backup'
const COPY_KIND='courier-backup-copy'
const LABEL='xyz.tinycloud.courier/backup/v1'
const PART_CHARS=512*1024
const MAX_PARTS=64
const MARK='{"courierBackupCopy":'
export const BACKUP_DEBOUNCE_MS=2000
export const BACKUP_MAX_WAIT_MS=30_000
/** The site whose backup key message the wallet signs, unless an app passes its own origin. */
export const COURIER_BACKUP_ORIGIN='https://courier.tinycloud.xyz'
/** Shown when another device has taken over this workspace. */
export const SUPERSEDED_MESSAGE='This workspace is open on another device. Restore here to continue.'

export type BackupErrorCode='no-backup'|'wrong-key'|'corrupt-backup'|'unavailable'|'conflict'|'invalid-input'|'superseded'|'older-backup'
export class BackupError extends Error{
 constructor(readonly code:BackupErrorCode,message:string){super(message);this.name='BackupError'}
}

/** A member's backup key. `id` names the backup in the member's space; `key` is a non-extractable AES-GCM key. */
export interface BackupKey{readonly id:string;readonly key:CryptoKey}
/** What a backup carries: the serialized workspace vault, plus (CLI profiles) small named profile files. */
export interface BackupContents{vault:string;files?:Record<string,string>}
/** One written backup. `copy` is the device copy that wrote it; `seq` counts that copy's backups from 1. */
export interface BackupInfo{at:string;rooms:number;messages:number;copy:number;seq:number}
export interface RestoredBackup extends BackupContents,BackupInfo{}
/** Where sealed backups live: string values under fixed keys. `create` writes only when the key is absent. */
export interface BackupStore{
 get(key:string):Promise<string|undefined>
 put(key:string,value:string):Promise<void>
 /** Create-only write. Resolves true when this call created the key, false when it already held another value. */
 create(key:string,value:string):Promise<boolean>
}
interface Head{v:1;kind:typeof KIND;id:string;copy:number;seq:number;at:string;slot:'a'|'b';parts:number;iv:string;z:'gzip'|'none'}

const utf8=new TextEncoder()
const subtle=()=>{
 const s=globalThis.crypto?.subtle
 if(!s)throw new BackupError('unavailable','Courier backups need WebCrypto')
 return s
}
const isObj=(x:unknown):x is Record<string,unknown>=>typeof x==='object'&&x!==null&&!Array.isArray(x)
const isCopy=(n:unknown):n is number=>Number.isSafeInteger(n)&&(n as number)>0
const damaged=(what='The backup is damaged')=>new BackupError('corrupt-backup',what)
const superseded=()=>new BackupError('superseded',SUPERSEDED_MESSAGE)

function b64u(bytes:Uint8Array):string{
 let s=''
 for(let i=0;i<bytes.length;i+=0x8000)s+=String.fromCharCode(...bytes.subarray(i,i+0x8000))
 return btoa(s).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'')
}
function unb64u(text:string):Uint8Array<ArrayBuffer>{
 if(!/^[A-Za-z0-9_-]*$/.test(text))throw damaged()
 const bin=atob(text.replace(/-/g,'+').replace(/_/g,'/')+'='.repeat((4-text.length%4)%4))
 const out=new Uint8Array(bin.length)
 for(let i=0;i<bin.length;i++)out[i]=bin.charCodeAt(i)
 return out
}
const hex=(b:Uint8Array)=>Array.from(b,x=>x.toString(16).padStart(2,'0')).join('')

function siteOf(origin:string):string{
 let u:URL
 try{u=new URL(origin.includes('://')?origin:`https://${origin}`)}catch{throw new BackupError('invalid-input','The site for the backup key must be an https origin')}
 const local=u.hostname==='localhost'||u.hostname==='127.0.0.1'
 if((u.protocol!=='https:'&&!(local&&u.protocol==='http:'))||u.username||u.password||u.pathname!=='/'||u.search||u.hash){
  throw new BackupError('invalid-input','The site for the backup key must be an https origin')
 }
 return u.host.toLowerCase()
}

/**
 * The text a signed-in person's wallet signs once to give the web app stable backup key material for this account.
 * It names the Courier site (`courier.tinycloud.xyz` unless `origin` is given), so the key belongs to that site.
 */
export function backupKeyMessage(account:string,origin:string=COURIER_BACKUP_ORIGIN):string{
 if(typeof account!=='string'||!account.trim())throw new BackupError('invalid-input','account is required')
 if(typeof origin!=='string'||!origin.trim())throw new BackupError('invalid-input','The site for the backup key must be an https origin')
 const site=siteOf(origin.trim())
 return `TinyCloud Courier backup key v1\nsite: ${site}\naccount: ${account.trim().toLowerCase()}\n\nSigning this lets Courier at ${site} encrypt and restore your rooms on your devices. It does not move funds or grant access.`
}

const SIGNATURE=/^0x(?:[0-9a-fA-F]{2}){65,2048}$/
/**
 * Derive the member's backup key and backup id from their own key material: a wallet signature of
 * `backupKeyMessage` (`0x` and at least 130 hex characters), or at least 32 bytes of secret key material.
 */
export async function deriveBackupKey(material:Uint8Array|string):Promise<BackupKey>{
 let ikm:Uint8Array
 if(typeof material==='string'){
  const sig=material.trim()
  if(!SIGNATURE.test(sig))throw new BackupError('invalid-input','Backup key material must be a wallet signature: 0x followed by at least 130 hex characters')
  ikm=new Uint8Array(sig.length/2-1)
  for(let i=0;i<ikm.length;i++)ikm[i]=parseInt(sig.slice(2+2*i,4+2*i),16)
 }else if(material instanceof Uint8Array&&material.length>=32&&material.length<=4096){
  ikm=material
 }else{
  throw new BackupError('invalid-input','Backup key material must be at least 32 bytes')
 }
 const base=await subtle().importKey('raw',new Uint8Array(ikm),'HKDF',false,['deriveKey','deriveBits'])
 const params=(info:string)=>({name:'HKDF',hash:'SHA-256',salt:utf8.encode(LABEL),info:utf8.encode(info)})
 const idBits=new Uint8Array(await subtle().deriveBits(params('id'),base,128))
 const key=await subtle().deriveKey(params('aes-256-gcm'),base,{name:'AES-GCM',length:256},false,['encrypt','decrypt'])
 return {id:hex(idBits),key}
}

/** The prefix of a member's backup inside their own space, named by the backup id. */
export function backupPrefix(id:string):string{
 if(!/^[0-9a-f]{32}$/.test(id))throw new BackupError('invalid-input','invalid backup id')
 return `${ROOT}backups/${id}/`
}

type KVResult<T>={ok:true;data:T}|{ok:false;error:{code?:string;meta?:{status?:number|string}}}
interface KVLike{
 get(key:string,opts:Record<string,unknown>):Promise<KVResult<{data:unknown}>>
 put(key:string,body:string,opts:Record<string,unknown>):Promise<KVResult<unknown>>
}
const KV_OPTS={prefix:'',timeout:15_000}

/** A BackupStore over a TinyCloud KV service (the SDK's space KV, or a delegated KV) rooted at `prefix`. */
export function kvBackupStore(kv:unknown,prefix:string):BackupStore{
 const s=kv as KVLike
 if(!s||typeof s!=='object')throw new BackupError('unavailable','No storage is available for backups')
 if(!prefix.startsWith(ROOT)||!prefix.endsWith('/'))throw new BackupError('invalid-input','invalid backup location')
 const get=async(name:string):Promise<string|undefined>=>{
  if(typeof s.get!=='function')throw new BackupError('unavailable','No storage is available for backups')
  let r:KVResult<{data:unknown}>
  try{r=await s.get(prefix+name,{...KV_OPTS,maxResponseBytes:4*PART_CHARS})}catch{throw new BackupError('unavailable','Your space could not be reached')}
  if(!r.ok){
   if(r.error.code==='KV_NOT_FOUND'||Number(r.error.meta?.status)===404)return undefined
   throw new BackupError('unavailable','Your space refused or could not serve the backup')
  }
  const raw=r.data.data
  let v:unknown=raw
  if(typeof raw==='string'){try{v=JSON.parse(raw)}catch{throw damaged()}}
  if(!isObj(v)||typeof v.value!=='string')throw damaged()
  return v.value
 }
 const write=async(name:string,value:string,extra:Record<string,unknown>)=>{
  if(typeof s.put!=='function')throw new BackupError('unavailable','No storage is available for backups')
  return s.put(prefix+name,JSON.stringify({value}),{...KV_OPTS,contentType:'application/json',...extra})
 }
 return {
  get,
  async put(name,value){
   let r:KVResult<unknown>
   try{r=await write(name,value,{})}catch(e){if(e instanceof BackupError)throw e;throw new BackupError('unavailable','Your space could not be reached')}
   if(!r.ok)throw new BackupError('unavailable','Your space refused the backup')
  },
  async create(name,value){
   try{
    const r=await write(name,value,{ifNoneMatch:'*'})
    if(r.ok)return true
   }catch(e){if(e instanceof BackupError)throw e/* a timeout can come after the write was stored */}
   const current=await get(name)
   if(current===undefined)throw new BackupError('unavailable','Your space refused the backup')
   return current===value
  },
 }
}

/** In-memory BackupStore (tests, and apps that keep the sealed backup themselves). */
export function memoryBackupStore():BackupStore&{rows:Map<string,string>}{
 const rows=new Map<string,string>()
 return {
  rows,
  async get(k){return rows.get(k)},
  async put(k,v){rows.set(k,v)},
  async create(k,v){if(rows.has(k))return rows.get(k)===v;rows.set(k,v);return true},
 }
}

// ---- copies --------------------------------------------------------------------------------------------------

const copyKey=(n:number)=>`copies/${n}`
// Copy 0 is the single backup area that Courier 0.13.0 wrote before copies; it is read, never written.
const area=(copy:number,name:string)=>copy===0?name:`${copy}/${name}`
const hasCopy=async(store:BackupStore,n:number)=>(await store.get(copyKey(n)))!==undefined

/** The newest copy claimed for this backup, or 0 when none has been. `from` is a copy already known to exist. */
export async function latestCopy(store:BackupStore,from=0):Promise<number>{
 let lo=isCopy(from)?from:0,step=1,hi=lo+1
 while(await hasCopy(store,hi)){lo=hi;step*=2;hi=lo+step}
 while(hi-lo>1){
  const mid=lo+Math.floor((hi-lo)/2)
  if(await hasCopy(store,mid))lo=mid;else hi=mid
 }
 return lo
}

/** Claim the next copy number for this device. Every later device that claims one makes this copy stop sending. */
export async function claimCopy(store:BackupStore,from=0):Promise<number>{
 const nonce=hex(globalThis.crypto.getRandomValues(new Uint8Array(16)))
 // Copies are numbered without gaps: `from` is a starting point only when this space holds it.
 let known=isCopy(from)&&await hasCopy(store,from)?from:0
 for(let i=0;i<32;i++){
  const n=await latestCopy(store,known)+1
  if(await store.create(copyKey(n),JSON.stringify({v:1,kind:COPY_KIND,copy:n,nonce,at:new Date().toISOString()})))return n
  known=n
 }
 throw new BackupError('unavailable','Your space is busy; try again')
}

/** Resolves when `copy` is still the newest copy; throws BackupError('superseded') once another device has taken over. */
export async function checkCopy(store:BackupStore,copy:number):Promise<void>{
 if(!isCopy(copy))throw new BackupError('invalid-input','invalid backup copy')
 if(await hasCopy(store,copy+1))throw superseded()
}

/** The copy number recorded in a vault opened with backups, or undefined. */
export function vaultCopy(serialized:string|undefined):number|undefined{
 if(serialized===undefined||!serialized.startsWith(MARK))return undefined
 const m=/^\{"courierBackupCopy":(\d{1,15})[,}]/.exec(serialized)
 const n=m?Number(m[1]):NaN
 return isCopy(n)?n:undefined
}
function unmark(serialized:string):string{
 const m=/^\{"courierBackupCopy":\d{1,15}(,?)/.exec(serialized)
 if(!m)return serialized
 return '{'+serialized.slice(m[0].length)
}
function mark(serialized:string,copy:number):string{
 const s=unmark(serialized)
 if(!s.startsWith('{'))return s
 return s==='{}'?`${MARK}${copy}}`:`${MARK}${copy},${s.slice(1)}`
}

// ---- sealing ------------------------------------------------------------------------------------------------

async function pipe(bytes:Uint8Array,stream:TransformStream<Uint8Array,Uint8Array>):Promise<Uint8Array>{
 const out=new Response(new Blob([new Uint8Array(bytes)]).stream().pipeThrough(stream))
 return new Uint8Array(await out.arrayBuffer())
}
const canZip=()=>typeof CompressionStream==='function'&&typeof DecompressionStream==='function'
const aad=(h:Omit<Head,'iv'|'v'|'kind'>)=>utf8.encode(JSON.stringify(h.copy===0?[LABEL,h.id,h.at,h.slot,h.parts,h.z]:[LABEL,h.id,h.copy,h.seq,h.at,h.slot,h.parts,h.z]))

/** Room and message counts of a serialized workspace vault (0 when it is not one). */
export function vaultSummary(vault:string):{rooms:number;messages:number}{
 try{
  const s=JSON.parse(vault) as unknown
  if(!isObj(s))return {rooms:0,messages:0}
  return {rooms:Array.isArray(s.rooms)?s.rooms.length:0,messages:Array.isArray(s.messages)?s.messages.length:0}
 }catch{return {rooms:0,messages:0}}
}

async function readHead(store:BackupStore,key:BackupKey,copy:number):Promise<Head|undefined>{
 const raw=await store.get(area(copy,'head'))
 if(raw===undefined)return undefined
 let h:unknown
 try{h=JSON.parse(raw)}catch{throw damaged()}
 if(!isObj(h)||h.kind!==KIND)throw damaged()
 if(h.v!==BACKUP_VERSION)throw damaged('This backup was made by another Courier version and cannot be opened')
 if(h.id!==key.id)throw new BackupError('wrong-key','This backup belongs to other keys and cannot be opened with this member\'s keys')
 if(copy===0){
  if(h.copy!==undefined||h.seq!==undefined)throw damaged()
  h={...h,copy:0,seq:0}
 }
 const head=h as Record<string,unknown>
 if(head.copy!==copy||(copy!==0&&!isCopy(head.seq))||(head.slot!=='a'&&head.slot!=='b')||!Number.isSafeInteger(head.parts)||(head.parts as number)<1||(head.parts as number)>MAX_PARTS||
  typeof head.iv!=='string'||typeof head.at!=='string'||(head.z!=='gzip'&&head.z!=='none'))throw damaged()
 return head as unknown as Head
}

export interface WriteBackupOptions{
 /** The copy writing (default: the newest copy, claiming the first one when there is none). */
 copy?:number
 now?:number
}

/**
 * Seal and write one backup into the copy's own area. Parts go to the slot the current head does not use, then the
 * head is switched to them, so the previous backup stays whole until the new one is complete.
 */
export async function writeBackup(store:BackupStore,key:BackupKey,contents:BackupContents,options?:number|WriteBackupOptions):Promise<BackupInfo>{
 const opts:WriteBackupOptions=typeof options==='number'?{now:options}:options??{}
 if(!contents||typeof contents.vault!=='string'||!contents.vault)throw new BackupError('invalid-input','There is no Courier state to back up')
 const files:Record<string,string>={}
 for(const [k,v] of Object.entries(contents.files??{})){
  if(!/^[a-z0-9][a-z0-9._-]{0,63}$/.test(k)||typeof v!=='string')throw new BackupError('invalid-input','invalid backup file '+k)
  files[k]=v
 }
 let copy=opts.copy
 if(copy===undefined){copy=await latestCopy(store);if(!copy)copy=await claimCopy(store)}
 if(!isCopy(copy))throw new BackupError('invalid-input','invalid backup copy')
 const vault=unmark(contents.vault)
 const summary=vaultSummary(vault)
 const at=new Date(opts.now??Date.now()).toISOString()
 const plain=utf8.encode(JSON.stringify({v:BACKUP_VERSION,at,vault,files,...summary}))
 const z:'gzip'|'none'=canZip()?'gzip':'none'
 const body=z==='gzip'?await pipe(plain,new CompressionStream('gzip')):plain
 let current:Head|undefined
 try{current=await readHead(store,key,copy)}catch(e){if(!(e instanceof BackupError)||e.code==='unavailable')throw e}
 const slot:'a'|'b'=current?.slot==='a'?'b':'a'
 const seq=(current?.seq??0)+1
 const iv=globalThis.crypto.getRandomValues(new Uint8Array(12))
 // Part count is fixed before sealing: base64url grows 4/3, plus the 16-byte tag.
 const parts=Math.max(1,Math.ceil(Math.ceil((body.length+16)*4/3)/PART_CHARS))
 if(parts>MAX_PARTS)throw new BackupError('invalid-input','This workspace is too large to back up')
 const head:Head={v:BACKUP_VERSION,kind:KIND,id:key.id,copy,seq,at,slot,parts,iv:b64u(iv),z}
 const cipher=new Uint8Array(await subtle().encrypt({name:'AES-GCM',iv,additionalData:aad(head)},key.key,new Uint8Array(body)))
 const text=b64u(cipher)
 for(let i=0;i<parts;i++)await store.put(area(copy,slot+i),text.slice(i*PART_CHARS,(i+1)*PART_CHARS))
 await store.put(area(copy,'head'),JSON.stringify(head))
 return {at,...summary,copy,seq}
}

async function openHead(store:BackupStore,key:BackupKey,head:Head):Promise<RestoredBackup>{
 let text=''
 for(let i=0;i<head.parts;i++){
  const part=await store.get(area(head.copy,head.slot+i))
  if(part===undefined)throw damaged('The backup is incomplete')
  text+=part
 }
 // The head names these keys (checked above), so a part that fails to open is damage, not other keys.
 let opened:Uint8Array
 try{
  opened=new Uint8Array(await subtle().decrypt({name:'AES-GCM',iv:unb64u(head.iv),additionalData:aad(head)},key.key,unb64u(text)))
 }catch(e){
  if(e instanceof BackupError)throw e
  throw damaged()
 }
 let p:unknown
 try{
  const plain=head.z==='gzip'?await pipe(opened,new DecompressionStream('gzip')):opened
  p=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(plain))
 }catch{throw damaged()}
 if(!isObj(p)||p.v!==BACKUP_VERSION||typeof p.vault!=='string'||p.at!==head.at||!isObj(p.files))throw damaged()
 const files:Record<string,string>={}
 for(const [k,v] of Object.entries(p.files))if(typeof v==='string')files[k]=v
 const summary=vaultSummary(p.vault)
 return {vault:p.vault,files,at:head.at,...summary,copy:head.copy,seq:head.seq}
}

export interface ReadBackupOptions{
 /** Read only copies older than this one (a device that just claimed it reads what came before). */
 below?:number
 /**
  * The newest backup this device has already written or restored. An older one is refused with `older-backup`.
  * A space with no backup is refused only when `seq` is known (1 or more).
  */
 atLeast?:{copy:number;seq?:number}
}

const OLDER='The backup in your space is older than the one this device already has, so it was not restored'

/** The newest backup head, below copy `below` when given (copy 0: a backup from before copies). */
async function newestHead(store:BackupStore,key:BackupKey,below?:number):Promise<Head|undefined>{
 // Every copy below a claimed one exists, so a device that just claimed one starts right below it.
 let copy=below!==undefined?Math.max(0,Math.floor(below)-1):await latestCopy(store)
 // A copy that was claimed but never wrote a backup leaves the previous copy's backup as the latest.
 for(;copy>0;copy--){
  const head=await readHead(store,key,copy)
  if(head)return head
 }
 return readHead(store,key,0)
}
function notOlder(head:Head|undefined,seen:ReadBackupOptions['atLeast']):void{
 if(!seen||!isCopy(seen.copy))return
 // A sequence of 1 or more means a backup was written or restored at that copy.
 const seq=typeof seen.seq==='number'&&Number.isSafeInteger(seen.seq)&&seen.seq>=1?seen.seq:undefined
 if(!head){if(seq!==undefined)throw new BackupError('older-backup',OLDER);return}
 if(head.copy<seen.copy||(head.copy===seen.copy&&seq!==undefined&&head.seq<seq))throw new BackupError('older-backup',OLDER)
}

/** Read and open the member's latest backup; undefined when there is none. A backup sealed for other keys is refused. */
export async function readBackup(store:BackupStore,key:BackupKey,opts:ReadBackupOptions={}):Promise<RestoredBackup|undefined>{
 const head=await newestHead(store,key,opts.below)
 notOlder(head,opts.atLeast)
 return head?openHead(store,key,head):undefined
}

// ---- workspace vaults ---------------------------------------------------------------------------------------

export interface BackupSyncOptions{
 /** Where the member's backups live (e.g. `kvBackupStore(kv, backupPrefix(key.id))`). */
 store:BackupStore
 /** The member's backup key (`deriveBackupKey`). */
 key:BackupKey
 /** Quiet time after the last change before a backup is written (default 2s). */
 debounceMs?:number
 /** Longest a change waits while changes keep coming (default 30s). */
 maxWaitMs?:number
 /**
  * Replace this device's state with the latest backup and make this device the active copy. Use it when the
  * workspace reported `superseded` and the person chose to continue here.
  */
 restoreHere?:boolean
 onSynced?(info:BackupInfo):void
 onError?(error:unknown):void
 /** Called once when another device has taken over this workspace. */
 onSuperseded?():void
}
export interface SyncedVault extends Vault{
 /** Back up any pending change now. Resolves with the backup written, or undefined when already current. */
 flush():Promise<BackupInfo|undefined>
 /** The last backup written by this vault. */
 lastSynced():BackupInfo|undefined
 /** Writes any pending change, then closes the vault it wraps. */
 close():Promise<void>
 /**
  * Backs up the current state (or `state`, the state about to be sent from) and confirms this is still the active
  * copy. Throws BackupError('superseded') when another device has taken over.
  */
 beforePublish(state?:string):Promise<void>
 /** True once another device has taken over this workspace. */
 superseded():boolean
 /** This device's copy number, once known. */
 copy():number|undefined
}

interface SyncStart{copy?:number;written?:string}

function makeSynced(inner:Vault,opts:BackupSyncOptions,start:SyncStart):SyncedVault{
 const debounce=Math.max(0,opts.debounceMs??BACKUP_DEBOUNCE_MS)
 const maxWait=Math.max(debounce,opts.maxWaitMs??BACKUP_MAX_WAIT_MS)
 let copy=start.copy
 let latest:string|undefined,written:string|undefined=start.written,first=0,dirty=false,fenced=false,closing:Promise<void>|undefined
 let timer:ReturnType<typeof setTimeout>|undefined
 let running:Promise<BackupInfo|undefined>|undefined
 let claiming:Promise<number>|undefined
 let last:BackupInfo|undefined
 let saves:Promise<unknown>=Promise.resolve()
 const serial=<T>(fn:()=>Promise<T>):Promise<T>=>{const r=saves.then(fn,fn);saves=r.catch(()=>undefined);return r}
 const stop=()=>{if(timer){clearTimeout(timer);timer=undefined}}
 const supersede=():never=>{
  stop()
  if(!fenced){fenced=true;try{opts.onSuperseded?.()}catch{/* observer errors are isolated */}}
  throw superseded()
 }
 const fence=async(c:number)=>{
  try{await checkCopy(opts.store,c)}catch(e){if(e instanceof BackupError&&e.code==='superseded')supersede();throw e}
 }
 // A vault opened without a copy number (backups just turned on, or a fresh device that was offline when it opened)
 // claims one the first time it backs up.
 const ensureCopy=async():Promise<number>=>{
  if(copy!==undefined)return copy
  claiming??=(async()=>{
   const raw=await inner.load()
   const known=vaultCopy(raw)
   if(known!==undefined){copy=known;return known}
   if(raw!==undefined&&await latestCopy(opts.store)>0)supersede()
   const n=await claimCopy(opts.store)
   copy=n
   await serial(async()=>{const cur=await inner.load();if(cur!==undefined)await inner.save(mark(cur,n))})
   return n
  })().finally(()=>{claiming=undefined})
  return claiming
 }
 // `pending` backs up a state the workspace is about to send from, before it is saved here.
 const run=(pending?:string):Promise<BackupInfo|undefined>=>{
  if(pending===undefined){stop();first=0}
  const prior=running??Promise.resolve(undefined)
  const next=prior.catch(()=>undefined).then(async()=>{
   if(fenced)supersede()
   const state=pending??latest
   if(state===undefined||state===written)return undefined
   const c=await ensureCopy()
   await fence(c)
   const info=await writeBackup(opts.store,opts.key,{vault:state},{copy:c})
   written=state;last=info
   dirty=latest!==state
   try{opts.onSynced?.(info)}catch{/* observer errors are isolated */}
   return info
  })
  running=next
  next.catch(e=>{try{opts.onError?.(e)}catch{/* isolated */}}).finally(()=>{if(running===next)running=undefined})
  return next
 }
 const schedule=()=>{
  if(fenced)return
  const now=Date.now()
  if(!first)first=now
  if(timer)clearTimeout(timer)
  const wait=Math.min(debounce,Math.max(0,first+maxWait-now))
  timer=setTimeout(()=>{void run().catch(()=>undefined)},wait)
  ;(timer as {unref?:()=>void}).unref?.()
 }
 return {
  async load(){
   const raw=await inner.load()
   if(raw===undefined)return undefined
   const known=vaultCopy(raw)
   if(known!==undefined&&copy===undefined)copy=known
   const state=unmark(raw)
   latest??=state
   return state
  },
  save(serialized){
   return serial(async()=>{
    await inner.save(copy!==undefined?mark(serialized,copy):serialized)
    latest=serialized;dirty=true
    schedule()
   })
  },
  close(){
   closing??=(async()=>{
    stop()
    await saves
    if(dirty&&!fenced&&latest!==written)await run().catch(()=>undefined)
    await inner.close()
   })()
   return closing
  },
  flush:()=>run(),
  lastSynced:()=>last,
  async beforePublish(state){
   if(fenced)supersede()
   await run(state)
   await fence(await ensureCopy())
  },
  superseded:()=>fenced,
  copy:()=>copy,
 }
}

/**
 * Wrap a workspace vault so every saved state is also backed up, debounced: a burst of saves becomes one backup
 * written once changes settle (or after `maxWaitMs`). Closing the vault writes any pending change. Prefer
 * `backedUpVault`, which also restores an empty vault and confirms this device is the active copy when it opens.
 */
export function syncedVault(inner:Vault,opts:BackupSyncOptions):SyncedVault{
 return makeSynced(inner,opts,{})
}

/** Start backups for a new, empty workspace (a new device identity): it becomes the active copy without restoring. */
export async function freshBackedUpVault(vault:Vault,opts:BackupSyncOptions):Promise<SyncedVault>{
 if(await vault.load()!==undefined)throw new BackupError('conflict','This device already holds Courier state')
 return makeSynced(vault,opts,{copy:await claimCopy(opts.store)})
}

export interface ClaimLatestOptions{
 /** Claim a copy when the space holds no backup yet (default true). False: return undefined and claim nothing. */
 claimWhenEmpty?:boolean
}

/**
 * Make this device the active copy: open the latest backup, claim the next copy, and return the backup the copies
 * before it left (undefined when there is none). The latest backup is opened before claiming, so a backup that
 * cannot be used, or one older than `seen` (the newest this device wrote or restored), leaves the active copy as it
 * is. With `claimWhenEmpty: false`, a space with no backup returns undefined and nothing is claimed.
 */
export async function claimLatest(store:BackupStore,key:BackupKey,seen?:{copy:number;seq?:number},opts?:{claimWhenEmpty?:true}):Promise<{copy:number;got?:RestoredBackup}>
export async function claimLatest(store:BackupStore,key:BackupKey,seen:{copy:number;seq?:number}|undefined,opts:ClaimLatestOptions):Promise<{copy:number;got?:RestoredBackup}|undefined>
export async function claimLatest(store:BackupStore,key:BackupKey,seen?:{copy:number;seq?:number},opts:ClaimLatestOptions={}):Promise<{copy:number;got?:RestoredBackup}|undefined>{
 const atLeast=seen&&isCopy(seen.copy)?seen:undefined
 const firstHead=await newestHead(store,key)
 notOlder(firstHead,atLeast)
 if(!firstHead&&opts.claimWhenEmpty===false)return undefined
 const first=firstHead?await openHead(store,key,firstHead):undefined
 const copy=await claimCopy(store,atLeast?.copy??0)
 // Another device may have written in between: take what the copies right before this one left.
 const head=await newestHead(store,key,copy)
 notOlder(head,atLeast)
 const got=head&&first&&head.copy===first.copy&&head.seq===first.seq?first:head?await openHead(store,key,head):undefined
 return got?{copy,got}:{copy}
}

/**
 * Claim the next copy, read the backup the copies before it left, and put it into `vault`. With no backup to take,
 * the state already here continues as the new copy and is backed up straight away.
 */
async function takeOver(vault:Vault,store:BackupStore,key:BackupKey,local:string|undefined):Promise<{copy:number;got?:RestoredBackup;written?:string}>{
 // The copy this vault holds is the floor: a backup from an earlier copy is not restored over it.
 const seen=vaultCopy(local)
 const {copy,got}=await claimLatest(store,key,seen!==undefined?{copy:seen}:undefined)
 if(!got){
  if(local===undefined)return {copy}
  const state=unmark(local)
  await vault.save(mark(state,copy))
  try{await writeBackup(store,key,{vault:state},{copy});return {copy,written:state}}
  catch{return {copy}}
 }
 await vault.save(mark(got.vault,copy))
 // This copy's own backup is written straight away, so the next device restores from here.
 try{await writeBackup(store,key,{vault:got.vault,files:got.files},{copy});return {copy,got,written:got.vault}}
 catch{return {copy,got}}
}

/**
 * Put the member's backup into an empty vault and make this device the active copy. Undefined when there is no
 * backup: then nothing is claimed and the vault stays empty.
 */
export async function restoreVault(vault:Vault,store:BackupStore,key:BackupKey):Promise<RestoredBackup|undefined>{
 if(await vault.load()!==undefined)throw new BackupError('conflict','This device already holds Courier state; restore into an empty device')
 const r=await claimLatest(store,key,undefined,{claimWhenEmpty:false})
 if(!r?.got)return undefined
 const {copy,got}=r
 await vault.save(mark(got.vault,copy))
 // This copy's own backup is written straight away, so the next device restores from here.
 try{await writeBackup(store,key,{vault:got.vault,files:got.files},{copy})}catch{/* the backup it came from stays the latest */}
 return got
}

/** Back up a workspace's vault now (the vault the workspace was opened with). */
export async function backupWorkspace(opts:{vault:Vault;store:BackupStore;key:BackupKey}):Promise<BackupInfo>{
 const state=await opts.vault.load()
 if(state===undefined)throw new BackupError('invalid-input','There is no Courier state to back up')
 const copy=vaultCopy(state)
 if(copy!==undefined)await checkCopy(opts.store,copy)
 else if(await latestCopy(opts.store)>0)throw superseded()
 const info=await writeBackup(opts.store,opts.key,{vault:state},copy!==undefined?{copy}:{})
 // The first backup claims this vault's copy; the vault records it so later backups continue as the same copy.
 if(copy===undefined)await opts.vault.save(mark(state,info.copy))
 return info
}

/** Restore the member's backup into an empty vault before opening a workspace with it. */
export async function restoreWorkspace(opts:{vault:Vault;store:BackupStore;key:BackupKey}):Promise<BackupInfo|undefined>{
 const got=await restoreVault(opts.vault,opts.store,opts.key)
 return got?{at:got.at,rooms:got.rooms,messages:got.messages,copy:got.copy,seq:got.seq}:undefined
}

/**
 * Open a vault with backups (the workspace `backup` option). An empty vault is restored from the latest backup and
 * becomes the active copy. A vault that holds state continues only while it is the active copy: once another device
 * has taken over it throws BackupError('superseded'), and opening again with `restoreHere` continues on this device.
 */
export async function backedUpVault(vault:Vault,opts:BackupSyncOptions):Promise<SyncedVault>{
 const raw=await vault.load()
 if(raw===undefined||opts.restoreHere){
  const r=await takeOver(vault,opts.store,opts.key,raw)
  return makeSynced(vault,opts,{copy:r.copy,...(r.written!==undefined?{written:r.written}:{})})
 }
 const copy=vaultCopy(raw)
 try{
  if(copy!==undefined)await checkCopy(opts.store,copy)
  else if(await latestCopy(opts.store)>0)throw superseded()
 }catch(e){
  // Offline: the copy is confirmed again before anything is sent.
  if(!(e instanceof BackupError)||e.code!=='unavailable')throw e
 }
 return makeSynced(vault,opts,copy!==undefined?{copy}:{})
}
