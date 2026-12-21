// Courier room client: wallet-rooted rooms over a TinyCloud KV node.
//
// Layout under the account's agents space:
//   xyz.tinycloud.courier/rooms/<room>/meta.json            signed creation record (create-once)
//   xyz.tinycloud.courier/rooms/<room>/meta-enc.json        room name and roster under metaKey
//   xyz.tinycloud.courier/streams/<room>/commits/<E>/<0..15> one commit record per epoch, lowest valid slot wins
//   xyz.tinycloud.courier/streams/<room>/msg/<device>/<E>/<seq> application packets of one device in epoch E
//   xyz.tinycloud.courier/invites/<inviteId>/policy.json     v3 invite policy
//   xyz.tinycloud.courier/invites/<inviteId>/bundle.json     what the invite's link opens, sealed for its holder (bundle.ts)
//   xyz.tinycloud.courier/invites/<inviteId>/status       `off` once the invite is turned off
//   xyz.tinycloud.courier/invites/<inviteId>/requests/<did>  online admit requests
//   xyz.tinycloud.courier/revocations/<cid>.json             signed revocation tombstones
import {ed25519} from '@noble/curves/ed25519.js'
import {base64urlnopad} from '@scure/base'
import type {Device} from '../mls.js'
import {bundleOf, buildInviteLink, inviteBundleKey, InviteLinkProblem, INVITE_OFF_MESSAGE, sealInviteBundle, stubOf} from './bundle.js'
import {canonicalAccount, CLOCK_SKEW_MS, didKeyOf, ed25519KeyOfDid, proofCids, validRoomId, type CapabilityProof} from './capability.js'
import {
  INVITES, invitePolicyKey, inviteIdOfLink, inviteStatusKey, isOffStatus, issueInvite, ticketForGuest, verifyInvitePolicy,
  type InviteJoin, type InviteLink, type InviteMode, type InvitePolicyV3, type Recipient, type RecipientProof, type RecipientVerifiers,
} from './invite.js'
import {commitsPrefix, publish, readWinner, SLOTS, slotKey, type SlotStore} from './log.js'
import {metaEncKeyPath, metaKeyPath, newMetaKey, openDetails, sealDetails, signRoomMeta, verifyRoomMeta, type RoomDetails, type RoomRosterEntry} from './meta.js'
import {REVOCATIONS, revocationKey, revokedSet, signTombstone, verifyTombstone, type Tombstone} from './revocation.js'
import {
  advance, commitMembership, createRoom as mlsCreateRoom, externalJoin, joinWelcome, me as meOf, open, restoreUnpublished, seal,
  verifyRecord, type CommitRecord, type Room,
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
  /** The room holds a commit by this device that this state never applied: rejoin with resync. */
  behind?:boolean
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
  if(r.auth.invite){const l=(c.invited[r.auth.invite.policy.inviteId]??=[]);if(!l.includes(r.auth.by))l.push(r.auth.by)}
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
 * apply to this state is skipped too.
 */
export async function sync(node:RoomNode,c:RoomClient,opts:{recipients?:RecipientVerifiers}={}):Promise<Message[]>{
  c.revoked=await loadRevocations(node,c.account,c.room,c.revoked)
  const out:Message[]=[]
  for(;;){
    if(c.state.members.length===0)return out
    const next=c.state.epoch+1
    const first=await node.get(slotKey(c.room,next,0))
    // Read the epoch's messages after looking for the next commit: a message the sender saw land before that
    // commit is then always read before this device moves on.
    out.push(...await readMessages(node,c))
    let applied=false
    for(let slot=0;slot<SLOTS&&!applied;slot++){
      const raw=slot===0?first:await node.get(slotKey(c.room,next,slot))
      if(raw===undefined)break
      let r:CommitRecord
      try{r=JSON.parse(raw) as CommitRecord}catch{continue}
      const verify={revoked:c.revoked,...(opts.recipients?{recipients:opts.recipients}:{})}
      try{c.state=await advance(c.state,r,verify);await track(c,r);delete c.seen[next-1];applied=true}
      catch(e){
        if((e as {fatal?:unknown})?.fatal===true)throw e
        // Our own valid commit that this state does not hold (a crash after publishing): rejoin, never fork.
        if(r?.auth?.by===meOf(c.state)&&r.epoch===next&&await verifyRecord(r,c.account,c.room,verify).then(()=>true,()=>false)){c.behind=true;return out}
      }
    }
    if(!applied)return out
  }
}
async function readMessages(node:RoomNode,c:RoomClient):Promise<Message[]>{
  const epoch=c.state.epoch
  const seen=new Set(c.seen[epoch]??[])
  const out:Message[]=[]
  for(const key of (await node.list(messagesPrefix(c.room))).filter(k=>k.split('/').at(-2)===String(epoch)).sort()){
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

/**
 * Find the latest epoch with a winning record, for a device that is not a member yet. The record counts only when
 * every epoch before it has a winning record too and each continues from the one before (time, spent invites),
 * so a record written far ahead of the room's real history is not taken for its end.
 */
export async function latestRecord(node:RoomNode,account:string,room:string,opts:{revoked?:Map<string,number>;recipients?:RecipientVerifiers}={}):Promise<CommitRecord>{
  const epochs=new Set<number>()
  for(const key of await node.list(commitsPrefix(room))){
    const e=Number(key.slice(commitsPrefix(room).length).split('/',1)[0])
    if(Number.isSafeInteger(e)&&e>=0)epochs.add(e)
  }
  const winners=new Map<number,CommitRecord>()
  const winner=async(e:number)=>{
    if(!winners.has(e)){
      const w=await readWinner(slotStore(node,{root:''}),room,e,recordValidator(account,room,e,opts))
      if(w)winners.set(e,w.value)
    }
    return winners.get(e)
  }
  const continues=(prev:CommitRecord,next:CommitRecord)=>{
    if(next.auth.at<prev.auth.at)return false
    const used=next.auth.invite?.policy.mode==='person'?next.auth.invite.policy.inviteId:undefined
    const expect=used!==undefined&&!prev.auth.spent.includes(used)?[...prev.auth.spent,used]:prev.auth.spent
    const off=new Set([...prev.auth.off,...(next.auth.actions.off??[])])
    if(JSON.stringify([...next.auth.off].sort())!==JSON.stringify([...off].sort()))return false
    if(next.auth.invite&&prev.auth.off.includes(next.auth.invite.policy.inviteId))return false
    return JSON.stringify([...next.auth.spent].sort())===JSON.stringify([...expect].sort())||(used!==undefined&&prev.auth.spent.includes(used)&&JSON.stringify([...next.auth.spent].sort())===JSON.stringify([...prev.auth.spent].sort()))
  }
  for(const e of [...epochs].sort((a,b)=>b-a)){
    const top=await winner(e)
    if(!top)continue
    let ok=true
    for(let i=e;i>0&&ok;i--){
      const here=await winner(i),before=await winner(i-1)
      ok=!!here&&!!before&&continues(before,here)
    }
    if(ok)return top
  }
  return fail(`Room ${room} was not found on this node.`)
}

// ---------- commits with retry ----------
type SyncOpts={recipients?:RecipientVerifiers}
async function commitWithRetry(node:RoomNode,c:RoomClient,make:()=>Promise<{room:Room;record:CommitRecord}>,opts:SyncOpts={}){
  for(let attempt=0;attempt<MAX_RETRIES;attempt++){
    await sync(node,c,opts)
    if(c.behind)fail('This device has to rejoin the room first.')
    const before=c.state
    const {room,record}=await make()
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
    if(res.won){c.state=room;await track(c,record);return record}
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
async function joinExternal(node:RoomNode,device:Device,a:{account:string;room:string;metaKey?:Uint8Array;proof:CapabilityProof;postAs?:CapabilityProof;invite?:InviteJoin;revoked:Map<string,number>;recipients?:RecipientVerifiers;resync?:boolean}):Promise<RoomClient>{
  const verify={revoked:a.revoked,...(a.recipients?{recipients:a.recipients}:{})}
  for(let attempt=0;attempt<MAX_RETRIES;attempt++){
    const from=await latestRecord(node,a.account,a.room,verify)
    const {room,record}=await externalJoin(device,{account:a.account,room:a.room,from,proof:a.proof,...(a.invite?{invite:a.invite}:{}),verify,...(a.resync?{resync:true}:{})})
    const res=await publish(slotStore(node,a.proof),a.room,record.epoch,JSON.stringify(record),recordValidator(a.account,a.room,record.epoch,verify))
    if(!res.won)continue
    const c:RoomClient={account:a.account,room:a.room,...(a.metaKey?{metaKey:a.metaKey}:{}),state:room,proof:a.proof,...(a.postAs?{postAs:a.postAs}:{}),revoked:a.revoked,holders:{},seen:{},invited:{}}
    await track(c,record)
    return c
  }
  return fail('The room is busy. Try again in a moment.')
}

// ---------- invites ----------
export interface CreatedInvite{url:string;link:InviteLink;inviteId:string;expiresAt:number}
/**
 * Issue a v3 invite (invite.issue): store its policy, then the sealed invite its link opens, then hand its ticket to the
 * node. The link is returned only when all three are in place; otherwise what was written is taken back.
 */
export async function invite(node:RoomNode,c:RoomClient,device:Device,args:{spaceId:string;host:string;mode:InviteMode;recipient?:Recipient;role?:'human'|'agent';origin?:string;expiresAt?:number;at?:number}):Promise<CreatedInvite>{
  if(!node.activate)return fail("This connection can't create invites.")
  const issued=await issueInvite({seed:deviceSeed(device),proof:c.proof,account:c.account,room:c.room,spaceId:args.spaceId,host:args.host,metaKey:c.metaKey??fail('Open this room on a device that already has its name before inviting people.'),
    mode:args.mode,...(args.recipient?{recipient:args.recipient}:{}),...(args.role?{role:args.role}:{}),...(args.expiresAt?{expiresAt:args.expiresAt}:{}),...(args.at?{at:args.at}:{})})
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
async function policyOf(node:RoomNode,link:InviteLink,revoked:Map<string,number>){
  const id=inviteIdOfLink(link)
  const raw=await node.get(invitePolicyKey(id))
  if(!raw)throw new InviteLinkProblem('inactive')
  if(await inviteIsOff(node,id))throw new InviteLinkProblem('inactive',INVITE_OFF_MESSAGE)
  let policy:InvitePolicyV3|undefined
  try{policy=JSON.parse(raw) as InvitePolicyV3}catch{/* not a policy */}
  // The sealed invite and the policy describe one invite: same room, same space, same approval behind both.
  if(policy?.room!==link.room||policy.spaceId!==link.spaceId||policy.proof?.root!==link.inviteTicket.root)throw new InviteLinkProblem('damaged')
  return verifyInvitePolicy(policy,{account:link.account,room:link.room,revoked})
}
const inviteIsOff=async(node:RoomNode,inviteId:string)=>isOffStatus(await node.get(inviteStatusKey(inviteId)))
export interface InviteEntry{policy:InvitePolicyV3;off:boolean}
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
 */
export async function inviteOff(node:RoomNode,c:RoomClient,inviteId:string,ticketCid?:string,opts:SyncOpts={}){
  // First the room's own record: from this epoch on every member refuses a join under this invite, whenever it
  // reads the node. Members who joined earlier stay; they hold their own access.
  await sync(node,c,opts)
  if(!c.state.off.includes(inviteId))await commitWithRetry(node,c,()=>commitMembership(c.state,{off:[inviteId],proof:c.proof}),opts)
  await writeOff(node,c,inviteId)
  // A failed delete does not keep the ticket alive; it is reported once the rest is done.
  const failed=await node.del(inviteBundleKey(inviteId),c.proof).then(()=>undefined,(error:unknown)=>({error}))
  if(ticketCid)await revokeTicket(node,c,ticketCid)
  await sweepInvites(node,c)
  if(failed)throw failed.error
}
/** The node stops accepting an invite ticket. A refusal from the node is an error, never read as done. */
export async function revokeTicket(node:RoomNode,c:RoomClient,ticketCid:string){
  await node.revokeDelegation(ticketCid,c.proof)
}
/**
 * Join from an invite (`resolveInviteLink`) with an External Commit; nobody else needs to be online.
 * For a person invite, pass the recipient proof (stored email credential or wallet signature).
 */
export async function joinByLink(node:RoomNode,device:Device,link:InviteLink,args:{recipient?:RecipientProof;recipients?:RecipientVerifiers;resync?:boolean}={}):Promise<RoomClient>{
  const revoked=await loadRevocations(node,link.account,link.room)
  const policy=await policyOf(node,link,revoked)
  const ticket=await ticketForGuest(link,device.id)
  const joinInfo:InviteJoin={policy,...(args.recipient?{recipient:args.recipient}:{})}
  return joinExternal(node,device,{account:link.account,room:link.room,metaKey:link.metaKey,proof:ticket,invite:joinInfo,revoked,...(args.recipients?{recipients:args.recipients}:{}),...(args.resync?{resync:true}:{})})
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
  const upgraded=await invite(node,c,device,{spaceId:args.spaceId,host:args.host,mode:'person',recipient:{kind:'did',value:req.device},...(args.origin?{origin:args.origin}:{})})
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
export async function send(node:RoomNode,c:RoomClient,body:string,opts:{persist?:()=>Promise<void>;recipients?:RecipientVerifiers;received?:(m:Message[])=>void}={}):Promise<string>{
  const catchUp=async()=>{const got=await sync(node,c,opts);if(got.length)opts.received?.(got)}
  await catchUp()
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
    await catchUp()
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
