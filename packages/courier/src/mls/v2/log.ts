// Courier v2 commit ordering for many writers.
// Commits for epoch E are written create-once to streams/<room>/commits/<E>/<slot>, slot 0..15.
// The winner of an epoch is the lowest valid slot of the contiguous run of written slots from 0, so a
// garbage record in a slot cannot wedge the room and every reader picks the same winner.
export const SLOTS=16
export const commitsPrefix=(room:string)=>`xyz.tinycloud.courier/streams/${room}/commits/`
export const slotKey=(room:string,epoch:number,slot:number)=>`${commitsPrefix(room)}${epoch}/${slot}`

/** The KV operations commit ordering needs. `create` must be atomic create-if-absent (ifNoneMatch: '*'). */
export interface SlotStore{
  get(key:string):Promise<string|undefined>
  /** 'created' on success, 'exists' when the key is already written (HTTP 412). */
  create(key:string,value:string):Promise<'created'|'exists'>
}
export type Validate<T>=(raw:string,slot:number)=>Promise<T>
/** A validation error that is about this reader, not the record (for example a missing verifier): never skip on it. */
const isFatal=(e:unknown)=>!!e&&typeof e==='object'&&(e as {fatal?:unknown}).fatal===true

/** The winning record of `epoch`, or undefined when no valid record is written yet. */
export async function readWinner<T>(store:SlotStore,room:string,epoch:number,validate:Validate<T>):Promise<{slot:number;raw:string;value:T}|undefined>{
  for(let slot=0;slot<SLOTS;slot++){
    const raw=await store.get(slotKey(room,epoch,slot))
    if(raw===undefined)return undefined
    try{return {slot,raw,value:await validate(raw,slot)}}catch(e){if(isFatal(e))throw e/* else garbage slot: skip */}
  }
  return undefined
}

export type Publish<T>={won:true;slot:number}|{won:false;slot:number;raw:string;value:T}
/**
 * Publish `raw` for `epoch`. Tries slots in order; a slot already holding the same bytes is a lost ack
 * (won), a valid record from another writer means this writer lost the epoch, garbage is skipped.
 */
export async function publish<T>(store:SlotStore,room:string,epoch:number,raw:string,validate:Validate<T>):Promise<Publish<T>>{
  for(let slot=0;slot<SLOTS;slot++){
    const key=slotKey(room,epoch,slot)
    const r=await store.create(key,raw)
    if(r==='created')return {won:true,slot}
    const existing=await store.get(key)
    if(existing===undefined){slot--;continue}
    if(existing===raw)return {won:true,slot}
    try{return {won:false,slot,raw:existing,value:await validate(existing,slot)}}catch(e){if(isFatal(e))throw e/* else garbage: next slot */}
  }
  throw new Error('commit slots are full for this epoch')
}
