// Courier room client: wallet-rooted rooms over a TinyCloud KV node.
//
// Layout under the account's agents space:
//   xyz.tinycloud.courier/rooms/<room>/meta.json            signed creation record (create-once)
//   xyz.tinycloud.courier/rooms/<room>/meta-enc.json        room name and roster under metaKey
//   xyz.tinycloud.courier/streams/<room>/commits/<E>/<0..15> one commit record per epoch, lowest valid slot wins
//   xyz.tinycloud.courier/streams/<room>/msg/<device>/<E>/<seq> application packets of one device in epoch E
//   xyz.tinycloud.courier/invites/<inviteId>/policy.json     v4 invite policy
//   xyz.tinycloud.courier/invites/<inviteId>/bundle.json     what the invite's link opens, sealed for its holder (bundle.ts)
//   xyz.tinycloud.courier/invites/<inviteId>/status       `off` once the invite is turned off
//   xyz.tinycloud.courier/invites/<inviteId>/requests/<did>  online admit requests
//   xyz.tinycloud.courier/revocations/<cid>.json             signed revocation tombstones
import {ed25519} from '@noble/curves/ed25519.js'
import {base64urlnopad} from '@scure/base'
import type {Device} from '../mls.js'
import {hostOf} from '../space.js'
import {bundleOf, buildInviteLink, inviteBundleKey, InviteLinkProblem, sealInviteBundle, stubOf} from './bundle.js'
import {canonicalAccount, CLOCK_SKEW_MS, didKeyOf, ed25519KeyOfDid, lastLink, proofCids, validRoomId, type CapabilityProof} from './capability.js'
import {
  INVITES, invitePolicyKey, inviteIdOfLink, inviteStatusKey, isOffStatus, isOneTime, issueInvite, ticketForGuest, verifyInvitePolicy,
  type InviteFor, type InviteJoin, type InviteLink, type InvitePolicyV4,
} from './invite.js'
import {proofStart, type RecipientProof, type RecipientVerifiers} from './proof.js'
import {InviteFailure} from './recipient.js'
import {commitsPrefix, publish, readWinner, SLOTS, slotKey, type SlotStore} from './log.js'
import {metaEncKeyPath, metaKeyPath, newMetaKey, openDetails, sealDetails, signRoomMeta, verifyRoomMeta, type RoomDetails, type RoomRosterEntry} from './meta.js'
import {REVOCATIONS, revocationKey, revokedSet, signTombstone, verifyTombstone, type Tombstone} from './revocation.js'
import {
  advance, checkFollows, commitMembership, createRoom as mlsCreateRoom, externalJoin, isStale, joinWelcome, keepJoined, keepPublished, me as meOf, open, recordHolds, restoreUnpublished, seal,
  spentInvites, verifyRecord, type CommitRecord, type Room,
} from './room-mls.js'

/** A TinyCloud KV node as the room client uses it. Every write carries the proof that authorizes it. */
export interface RoomNode{
  get(key:string):Promise<string|undefined>
  /** Atomic create-if-absent (`ifNoneMatch: '*'`). 'exists' is HTTP 412. */
  create(key:string,value:string,auth:CapabilityProof):Promise<'created'|'exists'>
  put(key:string,value:string,auth:CapabilityProof):Promise<void>
  /** Delete one key. A key that is not there is done. */
  del(key:string,auth:CapabilityProof):Promise<void>
  list(prefix:string):Promise<string[]>
  /** Revoke a delegation at the node (TinyCloud revokeDelegation). */
  revokeDelegation(cid:string,auth:CapabilityProof):Promise<void>
  /**
   * Make the node know a delegation cut here, so it can be revoked later even if its holder never used it. An invite
   * needs it: its guest names the ticket by id, so the node has to hold the ticket before the link is given out.
   */
  activate?(proof:CapabilityProof):Promise<void>
}

export class RoomClientError extends Error {constructor(message:string){super(message);this.name='RoomClientError'}}
const fail=(message:string):never=>{throw new RoomClientError(message)}

export interface RoomClient{
  account:string
  room:string
  /** Opens the room name and roster. Absent for an owner device until a member shares it in the room. */
  metaKey?:Uint8Array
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
  /** Invite id -> devices that joined with it, as seen in the commit history. */
  invited:Record<string,string[]>
  /** Invite id -> the ticket of its link and when that ends, as the invite's signed policy names them. Every invite someone joined with has one. */
  tickets?:Record<string,{cid:string;expiresAt:number}>
  /** Device -> epoch of its last join through an invite. */
  joined?:Record<string,number>
  /** Devices that joined through an invite since the owner of this state last looked. */
  fresh?:string[]
  /** The room holds a commit by this device that this state never applied: rejoin with resync. */
  behind?:boolean
  /** Messages that were opened by a read that did not finish. They can't be opened again, so the next `sync` returns them. */
  unread?:Message[]
}
export interface Message{key:string;epoch:number;device:string;sender:string;asAccount:boolean;body:string}

/** Everything that changes in a room while it is in use: commits and messages. */
export const streamPrefix=(room:string)=>`xyz.tinycloud.courier/streams/${room}/`
export const messagesPrefix=(room:string)=>`xyz.tinycloud.courier/streams/${room}/msg/`
export const messageKey=(room:string,device:string,epoch:number,seq:number)=>`${messagesPrefix(room)}${device}/${epoch}/${String(seq).padStart(8,'0')}`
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
  trackInvite(c,r)
}
/** Remember who joined through an invite, and the ticket of its link, from a record that verified. */
function trackInvite(c:RoomClient,r:CommitRecord,fresh=true){
  const policy=r.auth.invite?.policy
  if(!policy||!r.auth.proof)return
  const l=(c.invited[policy.inviteId]??=[]);if(!l.includes(r.auth.by))l.push(r.auth.by)
  ;(c.joined??={})[r.auth.by]=Math.max(c.joined[r.auth.by]??0,r.epoch)
  if(fresh&&!c.fresh?.includes(r.auth.by))(c.fresh??=[]).push(r.auth.by)
  ;(c.tickets??={})[policy.inviteId]??={cid:policy.ticketCid,expiresAt:policy.expiresAt}
}

/** Load the verified revocation tombstones written for one room, each stored under its own delegation id. */
export async function loadRevocations(node:RoomNode,account:string,room:string,known?:Map<string,number>):Promise<Map<string,number>>{
  const out:Tombstone[]=[]
  for(const key of await node.list(REVOCATIONS)){
    if(known?.has(key.slice(REVOCATIONS.length).replace(/\.json$/,'')))continue
    const raw=await node.get(key)
    if(!raw)continue
    try{
      const t=await verifyTombstone(JSON.parse(raw),account)
      if(t.room===room&&key===revocationKey(t.cid))out.push(t)
    }catch{/* not a valid tombstone */}
  }
  return new Map([...(known??[]),...revokedSet(out)])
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
  const c:RoomClient={account,room:args.room,metaKey,state:room,proof:args.proof,...(args.postAs?{postAs:args.postAs}:{}),revoked:new Map(),holders:{},seen:{},invited:{}}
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
 * apply to this state is skipped too. A read that fails partway keeps how far it came: the next one goes on from there
 * and returns the messages of both. When the state is not the device's latest one, the commits are still looked at, since one
 * by this device tells it to rejoin; without one the read fails.
 */
export async function sync(node:RoomNode,c:RoomClient,opts:{recipients?:RecipientVerifiers}={}):Promise<Message[]>{
  c.revoked=await loadRevocations(node,c.account,c.room,c.revoked)
  const done=()=>{const got=c.unread??[];delete c.unread;return got}
  for(;;){
    if(c.state.members.length===0)return done()
    const next=c.state.epoch+1
    const first=await node.get(slotKey(c.room,next,0))
    // Read the epoch's messages after looking for the next commit: a message the sender saw land before that
    // commit is then always read before this device moves on.
    const stale=await readMessages(node,c).then(()=>undefined,(e:unknown)=>{if(isStale(e))return e;throw e})
    let applied=false
    for(let slot=0;slot<SLOTS&&!applied;slot++){
      const raw=slot===0?first:await node.get(slotKey(c.room,next,slot))
      if(raw===undefined)break
      let r:CommitRecord
      try{r=JSON.parse(raw) as CommitRecord}catch{continue}
      const verify={revoked:c.revoked,...(opts.recipients?{recipients:opts.recipients}:{})}
      try{c.state=await advance(c.state,r,verify);await track(c,r);delete c.seen[next-1];delete c.behind;applied=true}
      catch(e){
        if((e as {fatal?:unknown})?.fatal===true)throw e
        // Our own valid commit that this state does not hold (a crash after publishing): rejoin, never fork.
        if(r?.auth?.by===meOf(c.state)&&r.epoch===next&&await verifyRecord(r,c.account,c.room,verify).then(()=>true,()=>false)){c.behind=true;return done()}
      }
    }
    if(stale)throw stale
    if(!applied)return done()
  }
}
/** Open the epoch's new messages into `c.unread`. Each one is kept in the same step that moves the state past it. */
async function readMessages(node:RoomNode,c:RoomClient):Promise<void>{
  const epoch=c.state.epoch
  const read=(c.seen[epoch]??=[]), seen=new Set(read)
  for(const key of (await node.list(messagesPrefix(c.room))).filter(k=>k.split('/').at(-2)===String(epoch)).sort()){
    if(seen.has(key))continue
    const raw=await node.get(key)
    if(raw)try{
      const o=await open(c.state,raw,{revoked:c.revoked})
      c.state=o.room
      ;(c.unread??=[]).push({key,epoch,device:o.device,sender:o.sender,asAccount:o.asAccount,body:o.body})
    }catch(e){
      // A state that is not the device's latest opens nothing: the message stays unread for the one that is.
      if(isStale(e))throw e
      /* not decryptable for this member */
    }
    read.push(key);seen.add(key)
  }
}

type HistoryOpts={revoked?:Map<string,number>;recipients?:RecipientVerifiers}
/** Accept a record of the epoch after `prev` when members at `prev` would: it verifies, and it continues from `prev`. */
function nextValidator(account:string,room:string,prev:CommitRecord|undefined,opts:HistoryOpts){
  const verify=recordValidator(account,room,prev?prev.epoch+1:0,opts)
  return async(raw:string)=>{const r=await verify(raw);if(prev)checkFollows(prev,r);return r}
}
/**
 * The winning record of every epoch, from the first one on, up to the first epoch without one (or `until`). Each slot is
 * judged against the winner before it, and a slot that does not continue from it is skipped, just as members skip it.
 */
async function*history(node:RoomNode,account:string,room:string,opts:HistoryOpts={},until=Number.POSITIVE_INFINITY):AsyncGenerator<CommitRecord>{
  let prev:CommitRecord|undefined
  while((prev?prev.epoch+1:0)<=until){
    const w=await readWinner(slotStore(node,{root:''}),room,prev?prev.epoch+1:0,nextValidator(account,room,prev,opts))
    if(!w)return
    yield prev=w.value
  }
}
/**
 * Find the latest epoch with a winning record, for a device that is not a member yet. The record counts only when
 * every epoch before it has a winning record too and each continues from the one before (time, spent and turned off
 * invites), so a record written far ahead of the room's real history is not taken for its end.
 */
export async function latestRecord(node:RoomNode,account:string,room:string,opts:HistoryOpts={}):Promise<CommitRecord>{
  let last:CommitRecord|undefined
  for await(const r of history(node,account,room,opts))last=r
  return last??fail(`Room ${room} was not found on this node.`)
}
/**
 * Whether this device is in the room now: as its state tells it, or as the whole history does when the state is behind.
 * Such a state lacks a commit of this device for the epoch after it, so a history that ends before that commit was not read
 * to its end.
 */
export async function isMember(node:RoomNode,c:RoomClient,opts:{recipients?:RecipientVerifiers}={}):Promise<boolean>{
  const me=meOf(c.state)
  if(!c.behind)return c.state.members.includes(me)
  const last=await latestRecord(node,c.account,c.room,{revoked:c.revoked,...opts})
  if(last.epoch<=c.state.epoch)fail('The history of this room could not be read.')
  return recordHolds(last,me)
}

// ---------- commits with retry ----------
type SyncOpts={
  recipients?:RecipientVerifiers
  /** Gets the messages that were read on the way. */
  received?:(m:Message[])=>void
}
async function catchUp(node:RoomNode,c:RoomClient,opts:SyncOpts){const got=await sync(node,c,opts);if(got.length)opts.received?.(got)}
/** `make` runs on the current state, again for every attempt; when it makes nothing there is nothing left to commit. */
async function commitWithRetry<T extends {room:Room;record:CommitRecord}|undefined>(node:RoomNode,c:RoomClient,make:()=>Promise<T>,opts:SyncOpts={}):Promise<T extends undefined?undefined:CommitRecord>{
  type Out=T extends undefined?undefined:CommitRecord
  for(let attempt=0;attempt<MAX_RETRIES;attempt++){
    await catchUp(node,c,opts)
    if(c.behind)fail('This device has to rejoin the room first.')
    const before=c.state
    const made=await make()
    if(!made)return undefined as Out
    const {room,record}=made
    const raw=JSON.stringify(record)
    let res:Awaited<ReturnType<typeof publish>>
    // A slot counts as won by another writer only when its record applies to the state this commit was made from,
    // the same test every member makes, so a record that merely verifies on its own never takes an epoch.
    const applies=async(other:string)=>{
      const r=JSON.parse(other) as CommitRecord
      if(r?.epoch!==record.epoch)throw new RoomClientError('record is for another epoch')
      restoreUnpublished(before)
      await advance(before,r,{revoked:c.revoked,...(opts.recipients?{recipients:opts.recipients}:{})})
      return r
    }
    try{res=await publish(slotStore(node,c.proof),c.room,record.epoch,raw,applies)}
    catch(e){restoreUnpublished(before);c.state=before;throw e}
    if(res.won){keepPublished(before,room);c.state=room;await track(c,record);return record as Out}
    restoreUnpublished(before)
    c.state=before
  }
  return fail('The room is busy. Try again in a moment.')
}

/** Add devices by key package (room.admit, or agent.add for agents). Returns the record; joiners use its welcome. */
export function admit(node:RoomNode,c:RoomClient,keyPackages:string[],opts:SyncOpts={}){
  return commitWithRetry(node,c,()=>commitMembership(c.state,{add:keyPackages,proof:c.proof}),opts)
}
/** Remove devices (room.remove). */
export function remove(node:RoomNode,c:RoomClient,devices:string[],opts:SyncOpts={}){
  return commitWithRetry(node,c,()=>commitMembership(c.state,{remove:devices,proof:c.proof}),opts)
}

// ---------- device joins ----------
/** An owner device of the same account joins with its own room.admit proof, while nobody else is online. */
export async function joinAsDevice(node:RoomNode,device:Device,args:{account:string;room:string;metaKey?:Uint8Array;proof:CapabilityProof;postAs?:CapabilityProof;recipients?:RecipientVerifiers;resync?:boolean}):Promise<RoomClient>{
  const account=canonicalAccount(args.account)??fail('That account is not a did:pkh:eip155 wallet account.')
  const revoked=await loadRevocations(node,account,args.room)
  return joinExternal(node,device,{account,room:args.room,...(args.metaKey?{metaKey:args.metaKey}:{}),...(args.recipients?{recipients:args.recipients}:{}),proof:args.proof,revoked,...(args.postAs?{postAs:args.postAs}:{}),...(args.resync?{resync:true}:{})})
}
async function joinExternal(node:RoomNode,device:Device,a:{account:string;room:string;metaKey?:Uint8Array;proof:CapabilityProof;auth?:CapabilityProof;postAs?:CapabilityProof;invite?:InviteJoin;/** The join is dated no earlier than this (ms), as far as `CLOCK_SKEW_MS` allows. */from?:number;revoked:Map<string,number>;recipients?:RecipientVerifiers;resync?:boolean}):Promise<RoomClient>{
  const verify={revoked:a.revoked,...(a.recipients?{recipients:a.recipients}:{})}
  for(let attempt=0;attempt<MAX_RETRIES;attempt++){
    const from=await latestRecord(node,a.account,a.room,verify)
    const {room,record}=await externalJoin(device,{account:a.account,room:a.room,from,proof:a.proof,...(a.invite?{invite:a.invite}:{}),...(a.from?{at:Math.max(Date.now(),a.from)}:{}),verify,...(a.resync?{resync:true}:{})})
    const res=await publish(slotStore(node,a.auth??a.proof),a.room,record.epoch,JSON.stringify(record),nextValidator(a.account,a.room,from,verify))
    if(!res.won)continue
    keepJoined(room)
    const c:RoomClient={account:a.account,room:a.room,...(a.metaKey?{metaKey:a.metaKey}:{}),state:room,proof:a.proof,...(a.postAs?{postAs:a.postAs}:{}),revoked:a.revoked,holders:{},seen:{},invited:{}}
    await track(c,record)
    return c
  }
  return fail('The room is busy. Try again in a moment.')
}

// ---------- invites ----------
export interface CreatedInvite{url:string;link:InviteLink;inviteId:string;expiresAt:number}
/**
 * Issue a v4 invite (invite.issue): store its policy, then the sealed invite its link opens, then hand its ticket to the
 * node. The link is returned only when all three are in place; otherwise what was written is taken back.
 */
export async function invite(node:RoomNode,c:RoomClient,device:Device,args:InviteFor&{spaceId:string;host:string;origin?:string;expiresAt?:number;at?:number}):Promise<CreatedInvite>{
  if(!node.activate)return fail("This connection can't create invites.")
  const issued=await issueInvite({seed:deviceSeed(device),proof:c.proof,account:c.account,room:c.room,spaceId:args.spaceId,host:args.host,metaKey:c.metaKey??fail('Open this room on a device that already has its name before inviting people.'),
    ...(args.mode==='for'?{mode:args.mode,recipient:args.recipient}:{mode:args.mode}),...(args.expiresAt?{expiresAt:args.expiresAt}:{}),...(args.at?{at:args.at}:{})})
  const {link,policy}=issued, id=policy.inviteId
  const url=buildInviteLink(link,args.origin), sealed=await sealInviteBundle(stubOf(link),bundleOf(link))
  let taken=false
  try{
    taken=await node.create(invitePolicyKey(id),JSON.stringify(policy),c.proof)==='exists'
    if(taken)fail('Invite id collision. Try again.')
    if(await node.create(inviteBundleKey(id),sealed,c.proof)==='exists')fail('Invite id collision. Try again.')
    await node.activate(issued.ticket)
  }catch(e){
    if(!taken)await abandonInvite(node,c,id)
    throw e
  }
  await sweepInvites(node,c)
  return {url,link,inviteId:id,expiresAt:policy.expiresAt}
}
/** Take back an invite whose link was never given out. Best effort: without its link nobody can use what is left. */
export async function abandonInvite(node:RoomNode,c:RoomClient,inviteId:string){
  await writeOff(node,c,inviteId).catch(()=>{})
  await node.del(inviteBundleKey(inviteId),c.proof).catch(()=>{})
}
const writeOff=(node:RoomNode,c:RoomClient,inviteId:string)=>node.put(inviteStatusKey(inviteId),JSON.stringify({v:1,status:'off',at:Date.now()}),c.proof)
/** Delete the sealed invites of this room that ended or were turned off. Only called after a write; never fails it. */
async function sweepInvites(node:RoomNode,c:RoomClient,now=Date.now()){
  const suffix='/bundle.json'
  const keys=await node.list(INVITES).catch(()=>[] as string[])
  for(const key of keys){
    if(!key.endsWith(suffix))continue
    try{
      const id=key.slice(INVITES.length,-suffix.length)
      const policy=await verifyInvitePolicy(JSON.parse(await node.get(invitePolicyKey(id))??'null'),{account:c.account,room:c.room})
      if(policy.inviteId===id&&(now>policy.expiresAt+CLOCK_SKEW_MS||await inviteIsOff(node,id)))await node.del(key,c.proof)
    }catch{/* another room's invite, or the next write tries again */}
  }
}
/**
 * The policy of the invite a link opened, read from the node and checked: signed by a device that may invite, about this
 * very invite, and still on at `now`. Call it before a proof is asked for or made. An `InviteLinkProblem` says what is wrong.
 */
export async function policyOf(node:RoomNode,link:InviteLink,revoked:Map<string,number>,now=Date.now()):Promise<InvitePolicyV4>{
  const id=inviteIdOfLink(link)
  const raw=await node.get(invitePolicyKey(id))
  if(!raw)throw new InviteLinkProblem('inactive')
  if(await inviteIsOff(node,id))throw new InviteLinkProblem('off')
  let policy:InvitePolicyV4
  try{policy=await verifyInvitePolicy(JSON.parse(raw),{account:link.account,room:link.room,revoked})}
  catch(e){
    if(e instanceof InviteFailure||e instanceof SyntaxError)throw new InviteLinkProblem(e instanceof InviteFailure&&e.code==='newer'?'newer':'damaged')
    throw e
  }
  const ticket=await lastLink(link.inviteTicket).then(l=>l.cid,()=>undefined)
  // The sealed invite and the policy describe one invite: the same space, server, ticket, end and use.
  if(policy.inviteId!==id||policy.spaceId!==link.spaceId||policy.host!==hostOf(link.host)||policy.ticketCid!==ticket||policy.proof.root!==link.inviteTicket.root||policy.expiresAt!==link.expiresAt||isOneTime(policy)!==link.oneTime)throw new InviteLinkProblem('damaged')
  if(now>policy.expiresAt)throw new InviteLinkProblem('expired')
  return policy
}
const inviteIsOff=async(node:RoomNode,inviteId:string)=>isOffStatus(await node.get(inviteStatusKey(inviteId)))
export interface InviteEntry{policy:InvitePolicyV4;off:boolean}
/** Every invite of the room whose policy verifies. */
export async function listInvites(node:RoomNode,c:RoomClient):Promise<InviteEntry[]>{
  const out:InviteEntry[]=[]
  for(const key of await node.list(INVITES)){
    if(!key.endsWith('/policy.json'))continue
    const raw=await node.get(key)
    if(!raw)continue
    try{
      const policy=await verifyInvitePolicy(JSON.parse(raw),{account:c.account,room:c.room,revoked:c.revoked})
      if(key!==invitePolicyKey(policy.inviteId))continue
      out.push({policy,off:await inviteIsOff(node,policy.inviteId)})
    }catch{/* another room's invite, or not a valid policy */}
  }
  return out.sort((a,b)=>a.policy.at-b.policy.at)
}
/**
 * Turn an invite off. Nobody new can join with it: the room records it, its status says so and the sealed invite its
 * link opens is deleted. With the ticket's id the node also stops accepting the ticket, whether or not anyone joined;
 * guests who hold a ticket of their own keep their access. Safe to run again after a failure.
 * With `unused`, an invite that someone used in the meantime is left as it is. Returns whether the invite is off.
 */
export async function inviteOff(node:RoomNode,c:RoomClient,inviteId:string,ticketCid?:string,opts:SyncOpts&{unused?:boolean}={}):Promise<boolean>{
  // First the room's own record: from this epoch on every member refuses a join under this invite, whenever it
  // reads the node. Members who joined earlier stay; they hold their own access.
  const used=()=>!!opts.unused&&spentInvites(c.state).includes(inviteId)
  await catchUp(node,c,opts)
  if(!c.state.off.includes(inviteId))await commitWithRetry(node,c,async()=>used()||c.state.off.includes(inviteId)?undefined:commitMembership(c.state,{off:[inviteId],proof:c.proof}),opts)
  if(used())return false
  await writeOff(node,c,inviteId)
  // A failed delete does not keep the ticket alive; it is reported once the rest is done.
  const failed=await node.del(inviteBundleKey(inviteId),c.proof).then(()=>undefined,(error:unknown)=>({error}))
  if(ticketCid)await revokeTicket(node,c,ticketCid)
  await sweepInvites(node,c)
  if(failed)throw failed.error
  return true
}
/** The invite with this id, when it is one of this room's and verifies. */
export async function invitePolicy(node:RoomNode,c:RoomClient,inviteId:string):Promise<InvitePolicyV4|undefined>{
  const raw=await node.get(invitePolicyKey(inviteId))
  try{
    const policy=await verifyInvitePolicy(JSON.parse(raw??'null'),{account:c.account,room:c.room,revoked:c.revoked})
    return policy.inviteId===inviteId?policy:undefined
  }catch{return undefined}
}
/** Delete the sealed invite a link opens. The invite itself stays as it is, and so does the access of whoever used it. */
export async function closeLink(node:RoomNode,c:RoomClient,inviteId:string){
  await node.del(inviteBundleKey(inviteId),c.proof)
}
/**
 * Look up in the room's history who used the one-time invites `ids`, for a device that did not see those joins. A device
 * that joined more than once counts as one that joined again. Fails when the history cannot be read up to this device's
 * epoch, or does not name every one of them.
 */
export async function learnInvites(node:RoomNode,c:RoomClient,ids:string[],opts:SyncOpts={}){
  const missing=ids.filter(id=>!c.tickets?.[id])
  if(!missing.length)return false
  let last=-1
  const joins:Record<string,number>={}, found:CommitRecord[]=[]
  for await(const r of history(node,c.account,c.room,{revoked:c.revoked,...(opts.recipients?{recipients:opts.recipients}:{})},c.state.epoch)){
    last=r.epoch
    if(!r.auth.invite)continue
    joins[r.auth.by]=(joins[r.auth.by]??0)+1
    if(missing.includes(r.auth.invite.policy.inviteId))found.push(r)
  }
  if(last<c.state.epoch)fail('The history of this room could not be read.')
  const named=new Set(found.map(r=>r.auth.invite!.policy.inviteId))
  if(missing.some(id=>!named.has(id)))fail('The history of this room does not name every invite that was used.')
  // Only a history that was read to its end and names every invite changes anything, so a later try starts afresh.
  for(const r of found){trackInvite(c,r,false);const d=r.auth.by;if(joins[d]!>1&&!c.fresh?.includes(d))(c.fresh??=[]).push(d)}
  return true
}
/** The devices that are in the room at `epoch` and last came in with the account's own approval, without an invite. Fails like `learnInvites`. */
export async function ownDevices(node:RoomNode,c:RoomClient,epoch:number,opts:SyncOpts={}):Promise<Set<string>>{
  const own=new Set<string>()
  let last=-1
  for await(const r of history(node,c.account,c.room,{revoked:c.revoked,...(opts.recipients?{recipients:opts.recipients}:{})},epoch)){
    last=r.epoch
    if(r.kind!=='member'&&!r.auth.invite)own.add(r.auth.by);else if(r.kind==='external')own.delete(r.auth.by)
    for(const d of [...(r.auth.actions.add??[]),...(r.auth.actions.remove??[])])own.delete(d)
  }
  if(last<epoch)fail('The history of this room could not be read.')
  return own
}
/** The policies of unused invites that are for one of `devices` and can still be used, or were not turned off completely. */
export async function invitesFor(node:RoomNode,c:RoomClient,devices:string[],now=Date.now()):Promise<InvitePolicyV4[]>{
  if(!devices.length)return []
  const out:InvitePolicyV4[]=[]
  for(const {policy:p,off} of await listInvites(node,c)){
    if(p.mode!=='for'||p.recipient.kind!=='did'||!devices.includes(p.recipient.value)||spentInvites(c.state).includes(p.inviteId)||p.expiresAt+CLOCK_SKEW_MS<now)continue
    if(off&&c.state.off.includes(p.inviteId)&&await node.get(inviteBundleKey(p.inviteId))===undefined)continue
    out.push(p)
  }
  return out
}
/** The node stops accepting an invite ticket. A refusal from the node is an error, never read as done. */
export async function revokeTicket(node:RoomNode,c:RoomClient,ticketCid:string){
  await node.revokeDelegation(ticketCid,c.proof)
}
/**
 * Join from an invite (`resolveInviteLink`) with an External Commit; nobody else needs to be online.
 * For an invite to a named recipient, pass the proof made for `joinBindingOf(policy, device)`. A device that comes back
 * and holds a ticket of its own by now passes it as `auth`: its writes go under that, since the invite's may have ended.
 */
export async function joinByLink(node:RoomNode,device:Device,link:InviteLink,args:{recipient?:RecipientProof;recipients?:RecipientVerifiers;resync?:boolean;auth?:CapabilityProof}={}):Promise<RoomClient>{
  const revoked=await loadRevocations(node,link.account,link.room)
  const policy=await policyOf(node,link,revoked)
  const ticket=await ticketForGuest(link,device.id)
  const joinInfo:InviteJoin={policy,...(args.recipient?{recipient:args.recipient}:{})}
  return joinExternal(node,device,{account:link.account,room:link.room,metaKey:link.metaKey,proof:ticket,...(args.auth?{auth:args.auth}:{}),invite:joinInfo,from:proofStart(args.recipient),revoked,...(args.recipients?{recipients:args.recipients}:{}),...(args.resync?{resync:true}:{})})
}

// ---------- online admit fallback ----------
export interface AdmitRequest{v:1;inviteId:string;device:string;keyPackage:string;at:number;sig:string}
/** A guest that cannot prove the invite's recipient offline asks to be admitted by a manager who is online. */
export async function requestAdmission(node:RoomNode,device:Device,link:InviteLink):Promise<{inviteId:string}>{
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
  const upgraded=await invite(node,c,device,{spaceId:args.spaceId,host:args.host,mode:'for',recipient:{kind:'did',value:req.device},...(args.origin?{origin:args.origin}:{})})
  return {record,upgradedUrl:upgraded.url}
}
/** The admitted guest joins from the Welcome in the admitting record. */
export async function joinFromWelcome(node:RoomNode,device:Device,link:InviteLink):Promise<RoomClient>{
  const revoked=await loadRevocations(node,link.account,link.room)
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
    return {account:link.account,room:link.room,metaKey:link.metaKey,state,proof:ticket,revoked,holders:{},seen:{},invited:{}}
  }
  return fail('You have not been admitted yet. Ask the person who invited you to admit you.')
}

/** A device added by key package (an agent added with agent.add, or an admitted device) joins from the Welcome. */
export async function joinAdded(node:RoomNode,device:Device,record:CommitRecord,args:{account:string;room:string;metaKey:Uint8Array;proof:CapabilityProof;postAs?:CapabilityProof}):Promise<RoomClient>{
  const account=canonicalAccount(args.account)??fail('That account is not a did:pkh:eip155 wallet account.')
  const revoked=await loadRevocations(node,account,args.room)
  const state=await joinWelcome(device,record,{account,room:args.room,verify:{revoked}})
  return {account,room:args.room,metaKey:args.metaKey,state,proof:args.proof,...(args.postAs?{postAs:args.postAs}:{}),revoked,holders:{},seen:{},invited:{}}
}

// ---------- messages ----------
/**
 * Seal `body` for the current members and publish it. `persist` runs after sealing and before publishing, so a
 * device never reuses a sending key after a restart. When a membership change lands at the same moment, the
 * message is sealed again for the new members; readers drop the copy by the id inside the body.
 */
export async function send(node:RoomNode,c:RoomClient,body:string,opts:SyncOpts&{persist?:()=>Promise<void>}={}):Promise<string>{
  await catchUp(node,c,opts)
  for(let attempt=0;;attempt++){
    if(c.behind)fail('This device has to rejoin the room first.')
    if(c.state.members.length===0)fail('This device is no longer in the room.')
    const epoch=c.state.epoch
    const {room,packet}=await seal(c.state,body,c.postAs?{as:c.postAs}:{})
    c.state=room
    const sent=(c.seen[epoch]??=[])
    const mine=`${messagesPrefix(c.room)}${meOf(c.state)}/${epoch}/`
    let seq=sent.filter(k=>k.startsWith(mine)).length
    await opts.persist?.()
    let key=messageKey(c.room,meOf(c.state),epoch,seq)
    while(await node.create(key,packet,c.proof)==='exists')key=messageKey(c.room,meOf(c.state),epoch,++seq)
    sent.push(key)
    if(attempt>=MAX_RETRIES||await node.get(slotKey(c.room,epoch+1,0))===undefined)return key
    await catchUp(node,c,opts)
    if(c.state.epoch===epoch)return key
  }
}

// ---------- details ----------
export async function details(node:RoomNode,c:{account:string;room:string;metaKey:Uint8Array}):Promise<RoomDetails>{
  const metaRaw=await node.get(metaKeyPath(c.room))
  if(!metaRaw)return fail(`Room ${c.room} was not found on this node.`)
  await verifyRoomMeta(JSON.parse(metaRaw),c.account,c.room)
  const enc=await node.get(metaEncKeyPath(c.room))
  if(!enc)return fail(`Room ${c.room} has no details yet.`)
  return openDetails(c.metaKey,JSON.parse(enc),c.room)
}

/** Replace the encrypted room name and roster (devices with a management grant). */
export async function saveDetails(node:RoomNode,c:RoomClient,d:Pick<RoomDetails,'name'|'roster'>){
  const metaKey=c.metaKey??fail('This device does not have the room name yet.')
  await node.put(metaEncKeyPath(c.room),JSON.stringify(await sealDetails(metaKey,{v:2,room:c.room,name:d.name,roster:d.roster,at:Date.now()})),c.proof)
}

// ---------- revocation ----------
/** Rebuild device -> delegation CIDs from the room's commit history (each device's latest proof). Returns every device that ever used `cid`. */
async function historyHolders(node:RoomNode,c:RoomClient,cid:string):Promise<string[]>{
  const ever=new Set<string>()
  const holders:Record<string,string[]>={}
  const revoked=new Map([...c.revoked].filter(([id])=>id!==cid))
  let prev:CommitRecord|undefined
  for(let e=0;e<=c.state.epoch;e++){
    const read=(validate:(raw:string)=>Promise<CommitRecord>)=>readWinner(slotStore(node,{root:''}),c.room,e,validate).catch(()=>undefined)
    // The winner is the record that continues the room, as members read it. Where that cannot be told, one that verifies on its own counts.
    const w=(e===(prev?prev.epoch+1:0)?await read(nextValidator(c.account,c.room,prev,{revoked})):undefined)??await read(recordValidator(c.account,c.room,e,{}))
    if(!w)continue
    const r=prev=w.value
    if(r.auth.proof)try{holders[r.auth.by]=await proofCids(r.auth.proof,c.account,r.auth.at);if(holders[r.auth.by]!.includes(cid))ever.add(r.auth.by)}catch{/* skip */}
    for(const id of r.auth.actions.remove??[])delete holders[id]
  }
  c.holders={...holders,...c.holders}
  return [...ever]
}

/**
 * Revoke a delegation in two layers: the node stops accepting it at once (revokeDelegation), a signed
 * tombstone lets every member reject it offline, and devices that hold it are removed from the MLS group. Unused
 * invites bound to those devices are turned off too; `open` names the ones that could not be, and running this again
 * tries them again.
 */
export async function revoke(node:RoomNode,c:RoomClient,device:Device,cid:string,opts:{at?:number}={}){
  await sync(node,c)
  await node.revokeDelegation(cid,c.proof)
  const t=signTombstone(deviceSeed(device),{account:c.account,room:c.room,cid,proof:c.proof,...(opts.at?{at:opts.at}:{})})
  await node.create(revocationKey(cid),JSON.stringify(t),c.proof)
  c.revoked.set(cid,t.at)
  const ever=await historyHolders(node,c,cid)
  const affected=Object.entries(c.holders).filter(([id,cids])=>id!==device.id&&cids.includes(cid)).map(([id])=>id).filter(id=>c.state.members.includes(id))
  const record=affected.length?await remove(node,c,affected):undefined
  const ended:string[]=[], open:string[]=[]
  for(const p of await invitesFor(node,c,[...new Set([...ever,...affected])].filter(id=>id!==device.id)))try{if(await inviteOff(node,c,p.inviteId,p.ticketCid,{unused:true}))ended.push(p.inviteId)}catch{open.push(p.inviteId)}
  return {tombstone:t,removed:affected,ended,open,...(record?{record}:{})}
}

export {didKeyOf}
