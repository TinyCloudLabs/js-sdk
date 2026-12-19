// Courier v2 room client: wallet-rooted rooms over a TinyCloud KV node.
//
// Layout under the account's agents space:
//   xyz.tinycloud.courier/rooms/<room>/meta.json            signed creation record (create-once)
//   xyz.tinycloud.courier/rooms/<room>/meta-enc.json        room name and roster under metaKey
//   xyz.tinycloud.courier/streams/<room>/commits/<E>/<0..15> one commit record per epoch, lowest valid slot wins
//   xyz.tinycloud.courier/streams/<room>/messages/<E>/<id>   application packets of epoch E
//   xyz.tinycloud.courier/invites/<inviteId>/policy.json     v3 invite policy
//   xyz.tinycloud.courier/invites/<inviteId>/requests/<did>  online admit requests
//   xyz.tinycloud.courier/revocations/<cid>.json             signed revocation tombstones
import {ed25519} from '@noble/curves/ed25519.js'
import {base64urlnopad} from '@scure/base'
import type {Device} from '../mls.js'
import {canonicalAccount, didKeyOf, proofCids, validRoomId, type CapabilityProof} from './capability.js'
import {
  invitePolicyKey, inviteIdOfLink, issueInvite, parseInviteLink, ticketForGuest, verifyInvitePolicy,
  type InviteJoin, type InviteLink, type InviteMode, type Recipient, type RecipientProof, type RecipientVerifiers,
} from './invite.js'
import {commitsPrefix, publish, readWinner, SLOTS, slotKey, type SlotStore} from './log.js'
import {metaEncKeyPath, metaKeyPath, newMetaKey, openDetails, sealDetails, signRoomMeta, verifyRoomMeta, type RoomDetails, type RoomRosterEntry} from './meta.js'
import {REVOCATIONS, revocationKey, revokedSet, signTombstone, verifyTombstone, type Tombstone} from './revocation.js'
import {
  advance, commitMembership, createRoom as mlsCreateRoom, externalJoin, joinWelcome, open, restoreUnpublished, seal,
  verifyRecord, type CommitRecord, type Room,
} from './room-mls.js'

/** A TinyCloud KV node as the room client uses it. Every write carries the proof that authorizes it. */
export interface RoomNode{
  get(key:string):Promise<string|undefined>
  /** Atomic create-if-absent (`ifNoneMatch: '*'`). 'exists' is HTTP 412. */
  create(key:string,value:string,auth:CapabilityProof):Promise<'created'|'exists'>
  put(key:string,value:string,auth:CapabilityProof):Promise<void>
  list(prefix:string):Promise<string[]>
  /** Revoke a delegation at the node (TinyCloud revokeDelegation). */
  revokeDelegation(cid:string,auth:CapabilityProof):Promise<void>
}

export class RoomClientError extends Error {constructor(message:string){super(message);this.name='RoomClientError'}}
const fail=(message:string):never=>{throw new RoomClientError(message)}

export interface RoomClient{
  account:string
  room:string
  metaKey:Uint8Array
  state:Room
  /** Proof this device writes with and commits under. */
  proof:CapabilityProof
  /** Optional room.post proof: messages then show the account as sender. */
  postAs?:CapabilityProof
  revoked:Map<string,number>
  /** Device did:key -> delegation CIDs of the proof it joined or committed with. */
  holders:Record<string,string[]>
  /** Message keys already read or sent, per epoch. */
  seen:Record<string,string[]>
}
export interface Message{key:string;epoch:number;device:string;sender:string;asAccount:boolean;body:string}

const messagesPrefix=(room:string,epoch?:number)=>`xyz.tinycloud.courier/streams/${room}/messages/${epoch===undefined?'':`${epoch}/`}`
const requestPrefix=(inviteId:string)=>`xyz.tinycloud.courier/invites/${inviteId}/requests/`
const MAX_RETRIES=8

function slotStore(node:RoomNode,auth:CapabilityProof):SlotStore{
  return {get:k=>node.get(k),create:(k,v)=>node.create(k,v,auth)}
}
function recordValidator(account:string,room:string,epoch:number,opts:{revoked?:Map<string,number>;recipients?:RecipientVerifiers}){
  return async(raw:string)=>{
    const r=JSON.parse(raw) as CommitRecord
    if(r?.epoch!==epoch)throw new RoomClientError('record is for another epoch')
    await verifyRecord(r,account,room,opts)
    return r
  }
}
async function track(c:RoomClient,r:CommitRecord){
  if(!r.auth.proof)return
  try{c.holders[r.auth.by]=await proofCids(r.auth.proof,c.account,r.auth.at)}catch{/* verified already */}
  for(const id of r.auth.actions.remove??[])delete c.holders[id]
}

/** Load every verified revocation tombstone of the account. */
export async function loadRevocations(node:RoomNode,account:string):Promise<Map<string,number>>{
  const out:Tombstone[]=[]
  for(const key of await node.list(REVOCATIONS)){
    const raw=await node.get(key)
    if(!raw)continue
    try{out.push(await verifyTombstone(JSON.parse(raw),account))}catch{/* not a valid tombstone */}
  }
  return revokedSet(out)
}

// ---------- create ----------
export async function createRoom(node:RoomNode,device:Device,args:{account:string;room:string;name:string;proof:CapabilityProof;postAs?:CapabilityProof;metaKey?:Uint8Array;roster?:RoomRosterEntry[];at?:number}):Promise<RoomClient>{
  const account=canonicalAccount(args.account)??fail('That account is not a did:pkh:eip155 wallet account.')
  if(!validRoomId(args.room))fail('Room ids use letters, digits, - and _ (up to 128).')
  const seed=deviceSeed(device)
  const at=args.at??Date.now()
  const meta=signRoomMeta(seed,{account,room:args.room,proof:args.proof,at})
  if(await node.create(metaKeyPath(args.room),JSON.stringify(meta),args.proof)==='exists')fail(`Room ${args.room} already exists.`)
  const metaKey=args.metaKey??newMetaKey()
  const details:RoomDetails={v:2,room:args.room,name:args.name,roster:args.roster??[],at}
  await node.put(metaEncKeyPath(args.room),JSON.stringify(await sealDetails(metaKey,details)),args.proof)
  const {room,record}=await mlsCreateRoom(device,{account,room:args.room,proof:args.proof,at})
  const raw=JSON.stringify(record)
  const res=await publish(slotStore(node,args.proof),args.room,0,raw,recordValidator(account,args.room,0,{}))
  if(!res.won)fail(`Room ${args.room} already exists.`)
  const c:RoomClient={account,room:args.room,metaKey,state:room,proof:args.proof,...(args.postAs?{postAs:args.postAs}:{}),revoked:new Map(),holders:{},seen:{}}
  await track(c,record)
  return c
}
function deviceSeed(device:Device){
  const s=JSON.parse(device.secret) as {seed:string}
  return base64urlnopad.decode(s.seed)
}

// ---------- sync ----------
/**
 * Read new messages of the current epoch, then apply the next epoch's winning record, until the room
 * is current. Garbage and invalid slots are skipped; a record that verifies standalone but does not
 * apply to this state is skipped too.
 */
export async function sync(node:RoomNode,c:RoomClient,opts:{recipients?:RecipientVerifiers}={}):Promise<Message[]>{
  c.revoked=await loadRevocations(node,c.account)
  const out:Message[]=[]
  for(;;){
    if(c.state.members.length===0)return out
    out.push(...await readMessages(node,c))
    const next=c.state.epoch+1
    let applied=false
    for(let slot=0;slot<SLOTS&&!applied;slot++){
      const raw=await node.get(slotKey(c.room,next,slot))
      if(raw===undefined)break
      let r:CommitRecord
      try{r=JSON.parse(raw) as CommitRecord}catch{continue}
      try{c.state=await advance(c.state,r,{revoked:c.revoked,...(opts.recipients?{recipients:opts.recipients}:{})});await track(c,r);applied=true}
      catch(e){if((e as {fatal?:unknown})?.fatal===true)throw e/* else invalid for this state: next slot */}
    }
    if(!applied)return out
  }
}
async function readMessages(node:RoomNode,c:RoomClient):Promise<Message[]>{
  const epoch=c.state.epoch
  const seen=new Set(c.seen[epoch]??[])
  const out:Message[]=[]
  for(const key of (await node.list(messagesPrefix(c.room,epoch))).sort()){
    if(seen.has(key))continue
    seen.add(key)
    const raw=await node.get(key)
    if(!raw)continue
    try{
      const o=await open(c.state,raw,{revoked:c.revoked})
      c.state=o.room
      out.push({key,epoch,device:o.device,sender:o.sender,asAccount:o.asAccount,body:o.body})
    }catch{/* not decryptable for this member */}
  }
  c.seen[epoch]=[...seen]
  return out
}

/** Find the latest epoch with a winning record that verifies standalone (for a device that is not a member yet). */
export async function latestRecord(node:RoomNode,account:string,room:string,opts:{revoked?:Map<string,number>;recipients?:RecipientVerifiers}={}):Promise<CommitRecord>{
  const epochs=new Set<number>()
  for(const key of await node.list(commitsPrefix(room))){
    const e=Number(key.slice(commitsPrefix(room).length).split('/',1)[0])
    if(Number.isSafeInteger(e)&&e>=0)epochs.add(e)
  }
  for(const e of [...epochs].sort((a,b)=>b-a)){
    const w=await readWinner(slotStore(node,{root:''}),room,e,recordValidator(account,room,e,opts))
    if(w)return w.value
  }
  return fail(`Room ${room} was not found on this node.`)
}

// ---------- commits with retry ----------
async function commitWithRetry(node:RoomNode,c:RoomClient,make:()=>Promise<{room:Room;record:CommitRecord}>){
  for(let attempt=0;attempt<MAX_RETRIES;attempt++){
    await sync(node,c)
    const before=c.state
    const {room,record}=await make()
    const raw=JSON.stringify(record)
    let res:Awaited<ReturnType<typeof publish>>
    try{res=await publish(slotStore(node,c.proof),c.room,record.epoch,raw,recordValidator(c.account,c.room,record.epoch,{revoked:c.revoked}))}
    catch(e){restoreUnpublished(before);c.state=before;throw e}
    if(res.won){c.state=room;await track(c,record);return record}
    restoreUnpublished(before)
    c.state=before
  }
  return fail('The room is busy. Try again in a moment.')
}

/** Add devices by key package (room.admit, or agent.add for agents). Returns the record; joiners use its welcome. */
export function admit(node:RoomNode,c:RoomClient,keyPackages:string[]){
  return commitWithRetry(node,c,()=>commitMembership(c.state,{add:keyPackages,proof:c.proof}))
}
/** Remove devices (room.remove). */
export function remove(node:RoomNode,c:RoomClient,devices:string[]){
  return commitWithRetry(node,c,()=>commitMembership(c.state,{remove:devices,proof:c.proof}))
}

// ---------- device joins ----------
/** An owner device of the same account joins with its own room.admit proof, while nobody else is online. */
export async function joinAsDevice(node:RoomNode,device:Device,args:{account:string;room:string;metaKey:Uint8Array;proof:CapabilityProof;postAs?:CapabilityProof;resync?:boolean}):Promise<RoomClient>{
  const account=canonicalAccount(args.account)??fail('That account is not a did:pkh:eip155 wallet account.')
  const revoked=await loadRevocations(node,account)
  return joinExternal(node,device,{account,room:args.room,metaKey:args.metaKey,proof:args.proof,revoked,...(args.postAs?{postAs:args.postAs}:{}),...(args.resync?{resync:true}:{})})
}
async function joinExternal(node:RoomNode,device:Device,a:{account:string;room:string;metaKey:Uint8Array;proof:CapabilityProof;postAs?:CapabilityProof;invite?:InviteJoin;revoked:Map<string,number>;recipients?:RecipientVerifiers;resync?:boolean}):Promise<RoomClient>{
  const verify={revoked:a.revoked,...(a.recipients?{recipients:a.recipients}:{})}
  for(let attempt=0;attempt<MAX_RETRIES;attempt++){
    const from=await latestRecord(node,a.account,a.room,verify)
    const {room,record}=await externalJoin(device,{account:a.account,room:a.room,from,proof:a.proof,...(a.invite?{invite:a.invite}:{}),verify,...(a.resync?{resync:true}:{})})
    const res=await publish(slotStore(node,a.proof),a.room,record.epoch,JSON.stringify(record),recordValidator(a.account,a.room,record.epoch,verify))
    if(!res.won)continue
    const c:RoomClient={account:a.account,room:a.room,metaKey:a.metaKey,state:room,proof:a.proof,...(a.postAs?{postAs:a.postAs}:{}),revoked:a.revoked,holders:{},seen:{}}
    await track(c,record)
    return c
  }
  return fail('The room is busy. Try again in a moment.')
}

// ---------- invites ----------
export interface CreatedInvite{url:string;link:InviteLink;inviteId:string}
/** Issue a v3 invite (invite.issue) and store its policy. */
export async function invite(node:RoomNode,c:RoomClient,device:Device,args:{spaceId:string;host:string;mode:InviteMode;recipient?:Recipient;role?:'human'|'agent';origin?:string;expiresAt?:number;at?:number}):Promise<CreatedInvite>{
  const issued=await issueInvite({seed:deviceSeed(device),proof:c.proof,account:c.account,room:c.room,spaceId:args.spaceId,host:args.host,metaKey:c.metaKey,
    mode:args.mode,...(args.recipient?{recipient:args.recipient}:{}),...(args.role?{role:args.role}:{}),...(args.expiresAt?{expiresAt:args.expiresAt}:{}),...(args.at?{at:args.at}:{})})
  if(await node.create(invitePolicyKey(issued.policy.inviteId),JSON.stringify(issued.policy),c.proof)==='exists')fail('Invite id collision. Try again.')
  const {buildInviteLink}=await import('./invite.js')
  return {url:buildInviteLink(issued.link,args.origin),link:issued.link,inviteId:issued.policy.inviteId}
}
async function policyOf(node:RoomNode,link:InviteLink,revoked:Map<string,number>){
  const raw=await node.get(invitePolicyKey(inviteIdOfLink(link)))
  if(!raw)return fail('This invitation is no longer available. Ask the person who invited you for a new link.')
  return verifyInvitePolicy(JSON.parse(raw),{account:link.account,room:link.room,revoked})
}
/**
 * Join from a v3 invite link with an External Commit; nobody else needs to be online.
 * For a person invite, pass the recipient proof (stored email credential or wallet signature).
 */
export async function joinByLink(node:RoomNode,device:Device,url:string,args:{recipient?:RecipientProof;recipients?:RecipientVerifiers;resync?:boolean}={}):Promise<RoomClient>{
  const link=parseInviteLink(url)
  const revoked=await loadRevocations(node,link.account)
  const policy=await policyOf(node,link,revoked)
  const ticket=await ticketForGuest(link,device.id)
  const joinInfo:InviteJoin={policy,...(args.recipient?{recipient:args.recipient}:{})}
  return joinExternal(node,device,{account:link.account,room:link.room,metaKey:link.metaKey,proof:ticket,invite:joinInfo,revoked,...(args.recipients?{recipients:args.recipients}:{}),...(args.resync?{resync:true}:{})})
}

// ---------- online admit fallback ----------
export interface AdmitRequest{v:1;inviteId:string;device:string;keyPackage:string;at:number;sig:string}
/** A guest that cannot prove the invite's recipient offline asks to be admitted by a manager who is online. */
export async function requestAdmission(node:RoomNode,device:Device,url:string):Promise<{inviteId:string}>{
  const link=parseInviteLink(url)
  const inviteId=inviteIdOfLink(link)
  const keyPackage=device.packages[0]??fail('This device has no key packages left.')
  const body={v:1 as const,inviteId,device:device.id,keyPackage,at:Date.now()}
  const sig=base64urlnopad.encode(ed25519.sign(new TextEncoder().encode(JSON.stringify(body)),deviceSeed(device)))
  const ticket=await ticketForGuest(link,device.id)
  await node.put(`${requestPrefix(inviteId)}${device.id}`,JSON.stringify({...body,sig}),ticket)
  return {inviteId}
}
export async function pendingAdmissions(node:RoomNode,inviteId:string):Promise<AdmitRequest[]>{
  const out:AdmitRequest[]=[]
  for(const key of await node.list(requestPrefix(inviteId))){
    const raw=await node.get(key)
    if(!raw)continue
    try{
      const r=JSON.parse(raw) as AdmitRequest
      const {sig,...body}=r
      const {ed25519KeyOfDid}=await import('./capability.js')
      const pub=ed25519KeyOfDid(r.device)
      if(r.v===1&&r.inviteId===inviteId&&pub&&ed25519.verify(base64urlnopad.decode(sig),new TextEncoder().encode(JSON.stringify(body)),pub))out.push(r)
    }catch{/* malformed request */}
  }
  return out
}
/**
 * Admit a pending request with room.admit and upgrade the guest's ticket: the guest receives a
 * did-bound invite so its next device resync can use an External Commit without a manager online.
 */
export async function admitRequest(node:RoomNode,c:RoomClient,device:Device,req:AdmitRequest,args:{spaceId:string;host:string;origin?:string}){
  const record=await admit(node,c,[req.keyPackage])
  const upgraded=await invite(node,c,device,{spaceId:args.spaceId,host:args.host,mode:'person',recipient:{kind:'did',value:req.device},...(args.origin?{origin:args.origin}:{})})
  return {record,upgradedUrl:upgraded.url}
}
/** The admitted guest joins from the Welcome in the admitting record. */
export async function joinFromWelcome(node:RoomNode,device:Device,url:string):Promise<RoomClient>{
  const link=parseInviteLink(url)
  const revoked=await loadRevocations(node,link.account)
  for(const key of (await node.list(commitsPrefix(link.room))).sort((a,b)=>b.localeCompare(a,undefined,{numeric:true}))){
    const raw=await node.get(key)
    if(!raw)continue
    let r:CommitRecord
    try{r=JSON.parse(raw) as CommitRecord}catch{continue}
    if(!r.welcome||!r.auth?.actions?.add?.includes(device.id))continue
    const winner=await readWinner(slotStore(node,{root:''}),link.room,r.epoch,recordValidator(link.account,link.room,r.epoch,{revoked}))
    if(!winner||winner.raw!==raw)continue
    const state=await joinWelcome(device,r,{account:link.account,room:link.room,verify:{revoked}})
    const ticket=await ticketForGuest(link,device.id)
    return {account:link.account,room:link.room,metaKey:link.metaKey,state,proof:ticket,revoked,holders:{},seen:{}}
  }
  return fail('You have not been admitted yet. Ask the person who invited you to admit you.')
}

/** A device added by key package (an agent added with agent.add, or an admitted device) joins from the Welcome. */
export async function joinAdded(node:RoomNode,device:Device,record:CommitRecord,args:{account:string;room:string;metaKey:Uint8Array;proof:CapabilityProof;postAs?:CapabilityProof}):Promise<RoomClient>{
  const account=canonicalAccount(args.account)??fail('That account is not a did:pkh:eip155 wallet account.')
  const revoked=await loadRevocations(node,account)
  const state=await joinWelcome(device,record,{account,room:args.room,verify:{revoked}})
  return {account,room:args.room,metaKey:args.metaKey,state,proof:args.proof,...(args.postAs?{postAs:args.postAs}:{}),revoked,holders:{},seen:{}}
}

// ---------- messages ----------
let counter=0
export async function send(node:RoomNode,c:RoomClient,body:string):Promise<string>{
  await sync(node,c)
  const {room,packet}=await seal(c.state,body,c.postAs?{as:c.postAs}:{})
  c.state=room
  const id=`${Date.now().toString(36).padStart(10,'0')}-${(counter++).toString(36)}-${base64urlnopad.encode(crypto.getRandomValues(new Uint8Array(6)))}`
  const key=`${messagesPrefix(c.room,c.state.epoch)}${id}`
  await node.put(key,packet,c.proof)
  ;(c.seen[c.state.epoch]??=[]).push(key)
  return key
}

// ---------- details ----------
export async function details(node:RoomNode,c:Pick<RoomClient,'account'|'room'|'metaKey'>):Promise<RoomDetails>{
  const metaRaw=await node.get(metaKeyPath(c.room))
  if(!metaRaw)return fail(`Room ${c.room} was not found on this node.`)
  await verifyRoomMeta(JSON.parse(metaRaw),c.account,c.room)
  const enc=await node.get(metaEncKeyPath(c.room))
  if(!enc)return fail(`Room ${c.room} has no details yet.`)
  return openDetails(c.metaKey,JSON.parse(enc),c.room)
}

// ---------- revocation ----------
/** Rebuild device -> delegation CIDs from the room's commit history (each device's latest proof). */
async function historyHolders(node:RoomNode,c:RoomClient){
  const holders:Record<string,string[]>={}
  for(let e=0;e<=c.state.epoch;e++){
    const w=await readWinner(slotStore(node,{root:''}),c.room,e,recordValidator(c.account,c.room,e,{})).catch(()=>undefined)
    if(!w)continue
    const r=w.value
    if(r.auth.proof)try{holders[r.auth.by]=await proofCids(r.auth.proof,c.account,r.auth.at)}catch{/* skip */}
    for(const id of r.auth.actions.remove??[])delete holders[id]
  }
  c.holders={...holders,...c.holders}
}

/**
 * Revoke a delegation in two layers: the node stops accepting it at once (revokeDelegation), a signed
 * tombstone lets every member reject it offline, and devices that hold it are removed from the MLS group.
 */
export async function revoke(node:RoomNode,c:RoomClient,device:Device,cid:string,opts:{at?:number}={}){
  await sync(node,c)
  await node.revokeDelegation(cid,c.proof)
  const t=signTombstone(deviceSeed(device),{account:c.account,room:c.room,cid,proof:c.proof,...(opts.at?{at:opts.at}:{})})
  await node.create(revocationKey(cid),JSON.stringify(t),c.proof)
  c.revoked.set(cid,t.at)
  await historyHolders(node,c)
  const affected=Object.entries(c.holders).filter(([id,cids])=>id!==device.id&&cids.includes(cid)).map(([id])=>id).filter(id=>c.state.members.includes(id))
  const record=affected.length?await remove(node,c,affected):undefined
  return {tombstone:t,removed:affected,...(record?{record}:{})}
}

export {didKeyOf}
