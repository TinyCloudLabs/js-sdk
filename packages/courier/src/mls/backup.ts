// Members' own encrypted Courier backups. Browser-safe: WebCrypto only, zero Node built-ins.
//
// A backup holds one member's serialized workspace state (MLS group state for their rooms, the device keys they
// need to keep reading, and the message history they can read), sealed with AES-256-GCM (the browser vault's
// AEAD) under a key derived with HKDF-SHA-256 from the member's own key material. The key never leaves the device;
// only ciphertext is written, to a store in the member's own space. The same material always derives the same
// key and the same backup id, so a new device that holds the member's keys finds and opens the backup.
import {ROOT, type Vault} from './contract.js'

export const BACKUP_VERSION=1
const KIND='courier-backup'
const LABEL='xyz.tinycloud.courier/backup/v1'
const PART_CHARS=512*1024
const MAX_PARTS=64
export const BACKUP_DEBOUNCE_MS=2000
export const BACKUP_MAX_WAIT_MS=30_000

export type BackupErrorCode='no-backup'|'wrong-key'|'corrupt-backup'|'unavailable'|'conflict'|'invalid-input'
export class BackupError extends Error{
 constructor(readonly code:BackupErrorCode,message:string){super(message);this.name='BackupError'}
}

/** A member's backup key. `id` names the backup in the member's space; `key` is a non-extractable AES-GCM key. */
export interface BackupKey{readonly id:string;readonly key:CryptoKey}
/** What a backup carries: the serialized workspace vault, plus (CLI profiles) small named profile files. */
export interface BackupContents{vault:string;files?:Record<string,string>}
export interface BackupInfo{at:string;rooms:number;messages:number}
export interface RestoredBackup extends BackupContents,BackupInfo{}
/** Where sealed backups live: plain get/put of string values under fixed keys. */
export interface BackupStore{get(key:string):Promise<string|undefined>;put(key:string,value:string):Promise<void>}
interface Head{v:1;kind:typeof KIND;id:string;at:string;slot:'a'|'b';parts:number;iv:string;z:'gzip'|'none'}

const utf8=new TextEncoder()
const subtle=()=>{
 const s=globalThis.crypto?.subtle
 if(!s)throw new BackupError('unavailable','Courier backups need WebCrypto')
 return s
}
const isObj=(x:unknown):x is Record<string,unknown>=>typeof x==='object'&&x!==null&&!Array.isArray(x)

function b64u(bytes:Uint8Array):string{
 let s=''
 for(let i=0;i<bytes.length;i+=0x8000)s+=String.fromCharCode(...bytes.subarray(i,i+0x8000))
 return btoa(s).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'')
}
function unb64u(text:string):Uint8Array<ArrayBuffer>{
 if(!/^[A-Za-z0-9_-]*$/.test(text))throw new BackupError('corrupt-backup','The backup is damaged')
 const bin=atob(text.replace(/-/g,'+').replace(/_/g,'/')+'='.repeat((4-text.length%4)%4))
 const out=new Uint8Array(bin.length)
 for(let i=0;i<bin.length;i++)out[i]=bin.charCodeAt(i)
 return out
}
const hex=(b:Uint8Array)=>Array.from(b,x=>x.toString(16).padStart(2,'0')).join('')

/** The text a signed-in person's wallet signs once to give the web app stable backup key material for this account. */
export function backupKeyMessage(account:string):string{
 if(typeof account!=='string'||!account.trim())throw new BackupError('invalid-input','account is required')
 return `TinyCloud Courier backup key v1\naccount: ${account.trim().toLowerCase()}\n\nSigning this lets Courier encrypt and restore your rooms on your devices. It does not move funds or grant access.`
}

/** Derive the member's backup key and backup id from their own key material (at least 16 bytes, or a non-empty string). */
export async function deriveBackupKey(material:Uint8Array|string):Promise<BackupKey>{
 const ikm=typeof material==='string'?utf8.encode(material):material
 if(!(ikm instanceof Uint8Array)||ikm.length<16)throw new BackupError('invalid-input','Backup key material must be at least 16 bytes')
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
 return {
  async get(name){
   if(typeof s.get!=='function')throw new BackupError('unavailable','No storage is available for backups')
   let r:KVResult<{data:unknown}>
   try{r=await s.get(prefix+name,{...KV_OPTS,maxResponseBytes:4*PART_CHARS})}catch{throw new BackupError('unavailable','Your space could not be reached')}
   if(!r.ok){
    if(r.error.code==='KV_NOT_FOUND'||Number(r.error.meta?.status)===404)return undefined
    throw new BackupError('unavailable','Your space refused or could not serve the backup')
   }
   const raw=r.data.data
   let v:unknown=raw
   if(typeof raw==='string'){try{v=JSON.parse(raw)}catch{throw new BackupError('corrupt-backup','The backup is damaged')}}
   if(!isObj(v)||typeof v.value!=='string')throw new BackupError('corrupt-backup','The backup is damaged')
   return v.value
  },
  async put(name,value){
   if(typeof s.put!=='function')throw new BackupError('unavailable','No storage is available for backups')
   let r:KVResult<unknown>
   try{r=await s.put(prefix+name,JSON.stringify({value}),{...KV_OPTS,contentType:'application/json'})}catch{throw new BackupError('unavailable','Your space could not be reached')}
   if(!r.ok)throw new BackupError('unavailable','Your space refused the backup')
  },
 }
}

/** In-memory BackupStore (tests, and apps that keep the sealed backup themselves). */
export function memoryBackupStore():BackupStore&{rows:Map<string,string>}{
 const rows=new Map<string,string>()
 return {rows,async get(k){return rows.get(k)},async put(k,v){rows.set(k,v)}}
}

async function pipe(bytes:Uint8Array,stream:TransformStream<Uint8Array,Uint8Array>):Promise<Uint8Array>{
 const out=new Response(new Blob([new Uint8Array(bytes)]).stream().pipeThrough(stream))
 return new Uint8Array(await out.arrayBuffer())
}
const canZip=()=>typeof CompressionStream==='function'&&typeof DecompressionStream==='function'
const aad=(h:Omit<Head,'iv'|'v'|'kind'>)=>utf8.encode(JSON.stringify([LABEL,h.id,h.at,h.slot,h.parts,h.z]))

/** Room and message counts of a serialized workspace vault (0 when it is not one). */
export function vaultSummary(vault:string):{rooms:number;messages:number}{
 try{
  const s=JSON.parse(vault) as unknown
  if(!isObj(s))return {rooms:0,messages:0}
  return {rooms:Array.isArray(s.rooms)?s.rooms.length:0,messages:Array.isArray(s.messages)?s.messages.length:0}
 }catch{return {rooms:0,messages:0}}
}

async function readHead(store:BackupStore,key:BackupKey):Promise<Head|undefined>{
 const raw=await store.get('head')
 if(raw===undefined)return undefined
 let h:unknown
 try{h=JSON.parse(raw)}catch{throw new BackupError('corrupt-backup','The backup is damaged')}
 if(!isObj(h)||h.kind!==KIND)throw new BackupError('corrupt-backup','The backup is damaged')
 if(h.v!==BACKUP_VERSION)throw new BackupError('corrupt-backup','This backup was made by another Courier version and cannot be opened')
 if(h.id!==key.id)throw new BackupError('wrong-key','This backup belongs to other keys and cannot be opened with this member\'s keys')
 if((h.slot!=='a'&&h.slot!=='b')||!Number.isSafeInteger(h.parts)||(h.parts as number)<1||(h.parts as number)>MAX_PARTS||
  typeof h.iv!=='string'||typeof h.at!=='string'||(h.z!=='gzip'&&h.z!=='none'))throw new BackupError('corrupt-backup','The backup is damaged')
 return h as unknown as Head
}

/**
 * Seal and write one backup. Parts go to the slot the current head does not use, then the head is switched to them,
 * so the previous backup stays whole until the new one is complete.
 */
export async function writeBackup(store:BackupStore,key:BackupKey,contents:BackupContents,now:number=Date.now()):Promise<BackupInfo>{
 if(!contents||typeof contents.vault!=='string'||!contents.vault)throw new BackupError('invalid-input','There is no Courier state to back up')
 const files:Record<string,string>={}
 for(const [k,v] of Object.entries(contents.files??{})){
  if(!/^[a-z0-9][a-z0-9._-]{0,63}$/.test(k)||typeof v!=='string')throw new BackupError('invalid-input','invalid backup file '+k)
  files[k]=v
 }
 const summary=vaultSummary(contents.vault)
 const at=new Date(now).toISOString()
 const plain=utf8.encode(JSON.stringify({v:BACKUP_VERSION,at,vault:contents.vault,files,...summary}))
 const z:'gzip'|'none'=canZip()?'gzip':'none'
 const body=z==='gzip'?await pipe(plain,new CompressionStream('gzip')):plain
 let current:Head|undefined
 try{current=await readHead(store,key)}catch(e){if(!(e instanceof BackupError)||e.code==='unavailable')throw e}
 const slot:'a'|'b'=current?.slot==='a'?'b':'a'
 const iv=globalThis.crypto.getRandomValues(new Uint8Array(12))
 // Part count is fixed before sealing: base64url grows 4/3, plus the 16-byte tag.
 const parts=Math.max(1,Math.ceil(Math.ceil((body.length+16)*4/3)/PART_CHARS))
 if(parts>MAX_PARTS)throw new BackupError('invalid-input','This workspace is too large to back up')
 const head:Head={v:BACKUP_VERSION,kind:KIND,id:key.id,at,slot,parts,iv:b64u(iv),z}
 const cipher=new Uint8Array(await subtle().encrypt({name:'AES-GCM',iv,additionalData:aad(head)},key.key,new Uint8Array(body)))
 const text=b64u(cipher)
 for(let i=0;i<parts;i++)await store.put(slot+i,text.slice(i*PART_CHARS,(i+1)*PART_CHARS))
 await store.put('head',JSON.stringify(head))
 return {at,...summary}
}

/** Read and open the member's latest backup; undefined when there is none. A backup sealed for other keys is refused. */
export async function readBackup(store:BackupStore,key:BackupKey):Promise<RestoredBackup|undefined>{
 const head=await readHead(store,key)
 if(!head)return undefined
 let text=''
 for(let i=0;i<head.parts;i++){
  const part=await store.get(head.slot+i)
  if(part===undefined)throw new BackupError('corrupt-backup','The backup is incomplete')
  text+=part
 }
 let plain:Uint8Array
 try{
  const opened=new Uint8Array(await subtle().decrypt({name:'AES-GCM',iv:unb64u(head.iv),additionalData:aad(head)},key.key,unb64u(text)))
  plain=head.z==='gzip'?await pipe(opened,new DecompressionStream('gzip')):opened
 }catch(e){
  if(e instanceof BackupError)throw e
  throw new BackupError('wrong-key','This backup cannot be opened with this member\'s keys')
 }
 let p:unknown
 try{p=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(plain))}catch{throw new BackupError('corrupt-backup','The backup is damaged')}
 if(!isObj(p)||p.v!==BACKUP_VERSION||typeof p.vault!=='string'||p.at!==head.at||!isObj(p.files))throw new BackupError('corrupt-backup','The backup is damaged')
 const files:Record<string,string>={}
 for(const [k,v] of Object.entries(p.files))if(typeof v==='string')files[k]=v
 const summary=vaultSummary(p.vault)
 return {vault:p.vault,files,at:head.at,...summary}
}

export interface BackupSyncOptions{
 /** Where the member's backups live (e.g. `kvBackupStore(kv, backupPrefix(key.id))`). */
 store:BackupStore
 /** The member's backup key (`deriveBackupKey`). */
 key:BackupKey
 /** Quiet time after the last change before a backup is written (default 2s). */
 debounceMs?:number
 /** Longest a change waits while changes keep coming (default 30s). */
 maxWaitMs?:number
 onSynced?(info:BackupInfo):void
 onError?(error:unknown):void
}
export interface SyncedVault extends Vault{
 /** Write any change not yet backed up now. Resolves with the backup written, or undefined when already current. */
 flush():Promise<BackupInfo|undefined>
 /** The last backup written by this vault. */
 lastSynced():BackupInfo|undefined
}

/**
 * Wrap a workspace vault so every saved state is also backed up, debounced: a burst of saves becomes one backup
 * written once changes settle (or after `maxWaitMs`). Closing the vault writes any pending change.
 */
export function syncedVault(inner:Vault,opts:BackupSyncOptions):SyncedVault{
 const debounce=Math.max(0,opts.debounceMs??BACKUP_DEBOUNCE_MS)
 const maxWait=Math.max(debounce,opts.maxWaitMs??BACKUP_MAX_WAIT_MS)
 let latest:string|undefined,written:string|undefined,first=0
 let timer:ReturnType<typeof setTimeout>|undefined
 let running:Promise<BackupInfo|undefined>|undefined
 let last:BackupInfo|undefined
 const run=():Promise<BackupInfo|undefined>=>{
  if(timer){clearTimeout(timer);timer=undefined}
  first=0
  const prior=running??Promise.resolve(undefined)
  const next=prior.catch(()=>undefined).then(async()=>{
   const state=latest
   if(state===undefined||state===written)return undefined
   const info=await writeBackup(opts.store,opts.key,{vault:state})
   written=state;last=info
   try{opts.onSynced?.(info)}catch{/* observer errors are isolated */}
   return info
  })
  running=next
  next.catch(e=>{try{opts.onError?.(e)}catch{/* isolated */}}).finally(()=>{if(running===next)running=undefined})
  return next
 }
 const schedule=()=>{
  const now=Date.now()
  if(!first)first=now
  if(timer)clearTimeout(timer)
  const wait=Math.min(debounce,Math.max(0,first+maxWait-now))
  timer=setTimeout(()=>{void run().catch(()=>undefined)},wait)
  ;(timer as {unref?:()=>void}).unref?.()
 }
 return {
  load:()=>inner.load(),
  async save(serialized){
   await inner.save(serialized)
   latest=serialized
   schedule()
  },
  close(){
   inner.close()
   if(latest!==undefined&&latest!==written)void run().catch(()=>undefined)
  },
  flush:()=>run(),
  lastSynced:()=>last,
 }
}

/** Put the member's backup into an empty vault. Returns what was restored, or undefined when there is no backup. */
export async function restoreVault(vault:Vault,store:BackupStore,key:BackupKey):Promise<RestoredBackup|undefined>{
 if(await vault.load()!==undefined)throw new BackupError('conflict','This device already holds Courier state; restore into an empty device')
 const got=await readBackup(store,key)
 if(!got)return undefined
 await vault.save(got.vault)
 return got
}

/** Back up a workspace's vault now (the vault the workspace was opened with). */
export async function backupWorkspace(opts:{vault:Vault;store:BackupStore;key:BackupKey}):Promise<BackupInfo>{
 const state=await opts.vault.load()
 if(state===undefined)throw new BackupError('invalid-input','There is no Courier state to back up')
 return writeBackup(opts.store,opts.key,{vault:state})
}

/** Restore the member's backup into an empty vault before opening a workspace with it. */
export async function restoreWorkspace(opts:{vault:Vault;store:BackupStore;key:BackupKey}):Promise<BackupInfo|undefined>{
 const got=await restoreVault(opts.vault,opts.store,opts.key)
 return got?{at:got.at,rooms:got.rooms,messages:got.messages}:undefined
}

/** Restore into an empty vault when a backup exists, then keep backing it up. Used by the workspace `backup` option. */
export async function backedUpVault(vault:Vault,opts:BackupSyncOptions):Promise<SyncedVault>{
 if(await vault.load()===undefined)await restoreVault(vault,opts.store,opts.key)
 return syncedVault(vault,opts)
}
