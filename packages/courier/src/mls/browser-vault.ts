import type {Vault} from './contract.js'

// Only the current browser profile holds the non-exportable key. Never serialize
// it into the Space, the page URL, localStorage or the embedding app.
type RecordValue={key:CryptoKey;iv:Uint8Array<ArrayBuffer>;cipher:ArrayBuffer}
const utf8=new TextEncoder()
function database(factory:IDBFactory):Promise<IDBDatabase>{
  return new Promise((resolve,reject)=>{
    const req=factory.open('tinycloud-courier-mls',1)
    req.onupgradeneeded=()=>req.result.createObjectStore('vaults')
    req.onerror=()=>reject(req.error)
    req.onsuccess=()=>resolve(req.result)
  })
}
function access(db:IDBDatabase,id:string,value?:RecordValue):Promise<RecordValue|undefined>{
  return new Promise((resolve,reject)=>{
    const tx=db.transaction('vaults',value?'readwrite':'readonly',{durability:'strict'})
    const store=tx.objectStore('vaults')
    const request=value?store.put(value,id):store.get(id)
    tx.onabort=()=>reject(tx.error??Error('Device transaction aborted'))
    tx.oncomplete=()=>resolve(value??request.result)
  })
}

/** Exclusive for the full lifetime of the MLS device. Two tabs must never
 * advance the same sender ratchet independently, including while offline. */
export async function browserVault(
  account:string,
  factory:IDBFactory|undefined=(globalThis as {indexedDB?:IDBFactory}).indexedDB,
  locks:LockManager|undefined=(globalThis as {navigator?:{locks?:LockManager}}).navigator?.locks,
):Promise<Vault>{
  if(!locks||!factory||!crypto.subtle||!account) throw Error('Secure browser storage required')
  const id='channels-v1/'+account.toLowerCase()
  let release!:()=>void
  const held=new Promise<void>(resolve=>{release=resolve})
  let entered!:()=>void
  const ready=new Promise<void>((resolve,reject)=>{
    entered=resolve
    locks.request(id,{ifAvailable:true},async lock=>{
      if(!lock)throw Error('Courier is already open for this account')
      entered()
      await held
    }).catch(reject)
  })
  await ready
  let db:IDBDatabase|undefined
  let closed=false
  const close=()=>{closed=true;db?.close();release()}
  try {
    db=await database(factory)
    db.onversionchange=close
    const saved=await access(db,id)
    const key=saved?.key??await crypto.subtle.generateKey({name:'AES-GCM',length:256},false,['encrypt','decrypt'])
    const additionalData=utf8.encode(id)
    let current=saved
    return {
      async load(){
        if(closed)throw Error('Device closed')
        if(!current)return undefined
        const bytes=await crypto.subtle.decrypt({name:'AES-GCM',iv:current.iv,additionalData},key,current.cipher)
        if(closed)throw Error('Device closed')
        return new TextDecoder('utf-8',{fatal:true}).decode(bytes)
      },
      async save(plain){
        const iv=crypto.getRandomValues(new Uint8Array(12))
        const cipher=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData},key,utf8.encode(plain))
        if(closed)throw Error('Device closed')
        const next={key,iv,cipher}
        await access(db!,id,next)
        current=next
      },
      close
    }
  } catch(e){close();throw e}
}
