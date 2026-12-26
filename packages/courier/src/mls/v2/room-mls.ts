// Courier rooms: RFC 9420 MLS groups rooted in a wallet account (did:pkh) instead of one owner device.
// - Group id: SHA-256(JSON.stringify(["xyz.tinycloud.courier/mls/v2/group", accountDid, roomId])).
// - Every commit is authorized by a capability proof from the account to the committing leaf did:key.
//   sha256(canonicalJson(auth)) is the MLS authenticatedData of the commit and a GroupInfo extension,
//   so the signature over the frame (and the epoch confirmation tag) binds the proof to the change.
// - Proposals map to abilities: Add needs room.admit (or agent.add), Remove needs room.remove,
//   External Commit needs room.admit or a room.join invite ticket under a signed InvitePolicy.
//   ReInit, PSK, GroupContextExtensions and anything else are refused.
// - Each epoch publishes a GroupInfo with external_pub and ratchet_tree, so a device or guest can join
//   with an External Commit while nobody else is online.
// - Application messages may carry a room.post proof: the sender is then shown as the account.
import {ed25519} from '@noble/curves/ed25519.js'
import {sha256} from '@noble/hashes/sha2.js'
import {base64urlnopad} from '@scure/base'
import {
  clientStateDecoder, clientStateEncoder, contentTypes, createApplicationMessage, createCommit,
  createGroup as mlsCreateGroup, createGroupInfoWithExternalPubAndRatchetTree, decode, defaultCredentialTypes,
  defaultExtensionTypes, defaultProposalTypes, encode, generateKeyPackageWithKey, getCiphersuiteImpl, joinGroupExternal,
  joinGroupWithExtensions, makeCustomExtension, makeKeyPackageRef, mlsMessageDecoder, mlsMessageEncoder,
  nodeTypes, privateKeyPackageDecoder, processKeyPackage, processMessage, protocolVersions, wireformats,
  zeroOutUint8Array,
} from 'ts-mls'
import type {
  AuthenticationService, CiphersuiteImpl, ClientState, Credential, GroupInfo, IncomingMessageCallback,
  KeyPackage, MlsContext, MlsMessage, PrivateKeyPackage, RatchetTree,
} from 'ts-mls'
import type {Device} from '../mls.js'
import {
  authDigest, canonicalAccount, CLOCK_SKEW_MS, didKeyOf, ed25519KeyOfDid, validRoomId, verifyCapabilityProof,
  type CapabilityProof, type CourierAbility, type RevokedSet, type VerifiedCapability,
} from './capability.js'
import {ROOM_FORMAT} from './compat.js'
import {isOneTime, verifyInviteJoin, type InviteJoin} from './invite.js'
import type {RecipientVerifiers} from './proof.js'
import {publishedLeaves} from './tree.js'

export const GROUP_LABEL='xyz.tinycloud.courier/mls/v2/group'
const SUITE='MLS_128_DHKEMX25519_AES128GCM_SHA256_Ed25519'
/** GroupInfo extension carrying sha256(canonicalJson(auth)) of the record that produced the epoch. */
export const AUTH_EXT=0xf0d2
export const MAX_ROOM_MEMBERS=64
const MAX_OFF_INVITES=1000
const MAX_SEND_SKIP=150
const WIRE={groupInfo:'cgi2.',commit:'ccm2.',welcome:'cwl2.',packet:'cpk2.'} as const
type WireKind=keyof typeof WIRE
const enc=new TextEncoder()
const dec=new TextDecoder('utf-8',{fatal:true})

export type RecordKind='create'|'member'|'external'
export interface CommitActions{add?:string[];remove?:string[];/** Invites this record turns off (needs invite.issue). */off?:string[]}
export interface CommitAuth{
  v:typeof ROOM_FORMAT
  account:string
  room:string
  /** The epoch this record creates. */
  epoch:number
  kind:RecordKind
  /** did:key of the signing leaf. */
  by:string
  /** Signed time of the change (ms). Never earlier than the previous epoch's. */
  at:number
  /** Absent only for a self-update without membership changes. */
  proof?:CapabilityProof
  actions:CommitActions
  invite?:InviteJoin
  /** One-time invites spent so far in this room, after this record. */
  spent:string[]
  /**
   * Invites turned off so far in this room, after this record. It is room state like `spent`: every member derives
   * it from the records alone, and a join under an invite listed here is refused by every member alike.
   */
  off:string[]
}
export interface CommitRecord{
  v:typeof ROOM_FORMAT
  room:string
  epoch:number
  kind:RecordKind
  commit?:string
  welcome?:string
  groupInfo:string
  auth:CommitAuth
  at:number
}
export interface Room{state:string;room:string;account:string;epoch:number;members:string[];/** Invites the room history has turned off. */off:string[]}
type RoomSecret={v:2;kind:'room';account:string;room:string;me:string;client:string;at:number;spent:string[];used:string[];off?:string[]}

export interface VerifyOptions{
  revoked?:RevokedSet
  recipients?:RecipientVerifiers
}

/** Why an invite no longer lets this device in: it was used by another device, or turned off. */
export type RoomFailureCode='invite-used'|'invite-off'
export class RoomFailure extends Error {constructor(message:string,readonly code?:RoomFailureCode){super(`room: ${message}`);this.name='RoomFailure'}}
const fail=(message:string,code?:RoomFailureCode):never=>{throw new RoomFailure(message,code)}
const STALE='stale room state'
/** The state that was used is not the latest one of this device in this process. */
export const isStale=(e:unknown)=>e instanceof RoomFailure&&e.message.startsWith(`room: ${STALE}`)

// ---------- encoding ----------
const b64=(b:Uint8Array)=>base64urlnopad.encode(b)
const unb64=(s:string)=>{try{return base64urlnopad.decode(s)}catch{return fail('malformed base64')}}
function eq(a:Uint8Array,b:Uint8Array){if(a.length!==b.length)return false;let d=0;for(let i=0;i<a.length;i++)d|=a[i]!^b[i]!;return d===0}
function concat(...parts:Uint8Array[]){const out=new Uint8Array(parts.reduce((n,p)=>n+p.length,0));let o=0;for(const p of parts){out.set(p,o);o+=p.length}return out}
const wire=(kind:WireKind,bytes:Uint8Array)=>WIRE[kind]+b64(bytes)
function unwire(kind:WireKind,s:unknown){
  if(typeof s!=='string'||!s.startsWith(WIRE[kind])||s.length>2_000_000)return fail(`expected ${kind}`)
  return unb64(s.slice(WIRE[kind].length))
}
function decodeMessage(kind:WireKind,s:unknown):MlsMessage{
  const m=decode(mlsMessageDecoder,unwire(kind,s))
  if(!m||m.version!==protocolVersions.mls10)return fail(`malformed ${kind}`)
  return m
}
function mlsVarint(n:number){
  if(n<64)return new Uint8Array([n])
  if(n<16384)return new Uint8Array([0x40|(n>>8),n&0xff])
  return new Uint8Array([0x80|(n>>>24)&0x3f,(n>>>16)&0xff,(n>>>8)&0xff,n&0xff])
}

// ---------- identity ----------
function identityOf(c:Credential):string|undefined{
  if(c.credentialType!==defaultCredentialTypes.basic||!('identity' in c))return undefined
  try{return dec.decode(c.identity)}catch{return undefined}
}
const authService:AuthenticationService={
  batchSize:64,
  async validateCredentialBatch(batches){
    for(const batch of batches)for(const item of batch){
      const id=identityOf(item.credential)
      const pub=id===undefined?undefined:ed25519KeyOfDid(id)
      if(!pub||id!==didKeyOf(pub)||!eq(pub,item.signaturePublicKey))return {kind:'error',error:'credential is not bound to its did:key'}
      if(item.oldCredential&&identityOf(item.oldCredential.credential)!==id)return {kind:'error',error:'identity change'}
    }
    return {kind:'ok'}
  },
}
let suite:Promise<CiphersuiteImpl>|undefined
async function context():Promise<MlsContext>{suite??=getCiphersuiteImpl(SUITE);return {cipherSuite:await suite,authService}}
/** The MLS group id of a room. It travels in cleartext, so it hashes the binding instead of naming it. */
export function groupIdFor(account:string,room:string){
  return sha256(enc.encode(JSON.stringify([GROUP_LABEL,account,room])))
}
function deviceKey(me:Device){
  let s:{v?:number;kind?:string;id?:string;seed?:string;packages?:{ref:string;pub:string;priv:string}[]}
  try{s=JSON.parse(me.secret)}catch{return fail('malformed device')}
  if(s?.v!==1||s.kind!=='device'||typeof s.seed!=='string')return fail('malformed device')
  const seed=unb64(s.seed)
  if(seed.length!==32)fail('malformed device')
  const pub=ed25519.getPublicKey(seed)
  const id=didKeyOf(pub)
  if(id!==s.id||id!==me.id)fail('device id does not match its key')
  return {id,seed,pub,packages:Array.isArray(s.packages)?s.packages:[],secret:s}
}
const credentialFor=(id:string):Credential=>({credentialType:defaultCredentialTypes.basic,identity:enc.encode(id)})
async function freshPackage(id:string,seed:Uint8Array,pub:Uint8Array){
  const ctx=await context()
  return generateKeyPackageWithKey({credential:credentialFor(id),signatureKeyPair:{signKey:seed.slice(),publicKey:pub},cipherSuite:ctx.cipherSuite})
}
function leaves(tree:RatchetTree){
  const out:{index:number;id:string;key:Uint8Array}[]=[]
  for(let n=0;n<tree.length;n+=2){
    const node=tree[n]
    if(!node||node.nodeType!==nodeTypes.leaf)continue
    const id=identityOf(node.leaf.credential)
    const pub=id===undefined?undefined:ed25519KeyOfDid(id)
    if(id===undefined||!pub||!eq(pub,node.leaf.signaturePublicKey))fail('unauthenticated leaf in tree')
    out.push({index:n/2,id:id!,key:node.leaf.signaturePublicKey})
  }
  return out
}
const leafAt=(tree:RatchetTree,index:number)=>leaves(tree).find(l=>l.index===index)
const leafOf=(tree:RatchetTree,id:string)=>leaves(tree).find(l=>l.id===id)
const wipe=(xs:Uint8Array[])=>xs.forEach(zeroOutUint8Array)

// ---------- spent-state tracking (in-process; fail closed on reuse) ----------
const MAX_TRACKED=10000
const spentStates=new Set<string>()
const floors=new Map<string,{epoch:bigint;hash:string}>()
const sendHigh=new Map<string,number>()
const committed=new Set<string>()
function bounded<T>(set:Set<T>|Map<T,unknown>){while(set.size>MAX_TRACKED){const k=set.keys().next().value;if(k===undefined)break;set.delete(k)}}
const epochKey=(w:RoomSecret,state:ClientState)=>`${b64(state.groupContext.groupId)}|${state.groupContext.epoch}|${w.me}`
const floorKey=(w:RoomSecret,state:ClientState)=>`${b64(state.groupContext.groupId)}|${w.me}`
const stateDigest=(w:RoomSecret)=>b64(sha256(enc.encode(JSON.stringify([w.account,w.room,w.me,w.client,w.at,w.spent,w.used,w.off??[]]))))

type Loaded={w:RoomSecret;state:ClientState;hash:string}
function parseSecret(g:Room):RoomSecret{
  if(!g||typeof g.state!=='string')fail('malformed room state')
  let w:RoomSecret
  try{w=JSON.parse(g.state) as RoomSecret}catch{return fail('malformed room state')}
  if(w?.v!==2||w.kind!=='room'||typeof w.client!=='string'||typeof w.me!=='string'||!Array.isArray(w.spent)||!Array.isArray(w.used))fail('malformed room state')
  w.off??=[]
  if(!Array.isArray(w.off))fail('malformed room state')
  if(w.room!==g.room||w.account!==g.account)fail('room binding mismatch')
  return w
}
function load(g:Room):Loaded{
  const w=parseSecret(g)
  const hash=stateDigest(w)
  if(spentStates.has(hash))fail(STALE)
  const state=decode(clientStateDecoder,unb64(w.client))
  if(!state)return fail('malformed room state')
  if(!eq(state.groupContext.groupId,groupIdFor(w.account,w.room)))fail('group binding mismatch')
  const floor=floors.get(floorKey(w,state))
  if(floor&&(state.groupContext.epoch<floor.epoch||hash!==floor.hash))fail(`${STALE}: resync required`)
  return {w,state,hash}
}
function save(w:RoomSecret,state:ClientState,spent?:string):Room{
  const {room,hash}=pack(w,state)
  if(spent){spentStates.add(spent);bounded(spentStates)}
  setFloor(w,state,hash)
  return room
}
function setFloor(w:RoomSecret,state:ClientState,hash:string){
  const key=floorKey(w,state)
  floors.delete(key);floors.set(key,{epoch:state.groupContext.epoch,hash});bounded(floors)
}
function pack(w:RoomSecret,state:ClientState):{room:Room;hash:string}{
  const members=state.groupActiveState.kind==='active'?leaves(state.ratchetTree).map(l=>l.id):[]
  const next:RoomSecret={...w,client:b64(encode(clientStateEncoder,state))}
  return {room:{state:JSON.stringify(next),room:w.room,account:w.account,members,epoch:Number(state.groupContext.epoch),off:next.off??[]},hash:stateDigest(next)}
}
function requireActive(state:ClientState){if(state.groupActiveState.kind!=='active')fail('not an active member of this room')}
function requireUncommitted(w:RoomSecret,state:ClientState){if(committed.has(epochKey(w,state)))fail(`${STALE}: epoch already committed`)}
/** Transaction recovery: restore the last durable state after its commit lost the race for an epoch slot. */
export function restoreUnpublished(g:Room){
  let w:RoomSecret
  try{w=parseSecret(g)}catch{return}
  const hash=stateDigest(w)
  if(!spentStates.delete(hash))return
  const state=decode(clientStateDecoder,unb64(w.client))
  if(!state)return
  committed.delete(epochKey(w,state))
  const key=floorKey(w,state)
  floors.delete(key);floors.set(key,{epoch:state.groupContext.epoch,hash})
}
/** `after`, the state a commit made from `before`, is the durable one after all: its commit won, and trying other records against `before` had restored that. */
export function keepPublished(before:Room,after:Room){
  const w=parseSecret(before),state=decode(clientStateDecoder,unb64(w.client)),next=parseSecret(after)
  if(next.account!==w.account||next.room!==w.room||next.me!==w.me)fail('room state belongs to another room or device')
  if(!state)return
  // The epoch `after` names is the one its own state is in, and it is a later one than `before`.
  const held=next.client?decode(clientStateDecoder,unb64(next.client)):undefined
  if(!held||Number(held.groupContext.epoch)!==after.epoch||after.epoch<=Number(state.groupContext.epoch))fail('room state is not a later one')
  spentStates.add(stateDigest(w));bounded(spentStates)
  committed.add(epochKey(w,state));bounded(committed)
  const key=floorKey(w,state)
  floors.delete(key);floors.set(key,{epoch:BigInt(after.epoch),hash:stateDigest(next)});bounded(floors)
}
/** `g`, the state an external join made, is the device's latest one from now on: its commit won. */
export function keepJoined(g:Room){
  const w=parseSecret(g),state=decode(clientStateDecoder,unb64(w.client))
  if(state)setFloor(w,state,stateDigest(w))
}

// ---------- GroupInfo ----------
// RFC 9420 SignWithLabel(GroupInfoTBS). MLSMessage = version(2)|wireformat(2)|GroupInfo, and
// GroupInfo = TBS || opaque signature<V>; a 64-byte Ed25519 signature has the 2-byte length 0x4040.
function groupInfoSignedBy(bytes:Uint8Array,pub:Uint8Array){
  const n=bytes.length
  if(n<4+66||bytes[n-66]!==0x40||bytes[n-65]!==0x40)return false
  const tbs=bytes.subarray(4,n-66), sig=bytes.subarray(n-64)
  const label=enc.encode('MLS 1.0 GroupInfoTBS')
  try{return ed25519.verify(sig,concat(mlsVarint(label.length),label,mlsVarint(tbs.length),tbs),pub)}catch{return false}
}
function decodeGroupInfo(s:string):{gi:GroupInfo;bytes:Uint8Array}{
  const bytes=unwire('groupInfo',s)
  const m=decode(mlsMessageDecoder,bytes)
  if(!m||m.version!==protocolVersions.mls10||m.wireformat!==wireformats.mls_group_info)return fail('malformed groupInfo')
  if(!eq(encode(mlsMessageEncoder,m),bytes))fail('non-canonical groupInfo')
  return {gi:m.groupInfo,bytes}
}
async function publishGroupInfo(state:ClientState,auth:CommitAuth){
  const ctx=await context()
  const gi=await createGroupInfoWithExternalPubAndRatchetTree(state,[makeCustomExtension({extensionType:AUTH_EXT,extensionData:authDigest(auth)})],ctx.cipherSuite)
  return wire('groupInfo',encode(mlsMessageEncoder,{wireformat:wireformats.mls_group_info,version:protocolVersions.mls10,groupInfo:gi}))
}

// ---------- authorization ----------
const ABILITY_FOR_ADD:CourierAbility[]=['room.admit','agent.add']
function sameList(a:readonly string[]|undefined,b:readonly string[]){const x=[...(a??[])].sort(),y=[...b].sort();return x.length===y.length&&x.every((v,i)=>v===y[i])}
function checkAuthShape(auth:CommitAuth,record:CommitRecord){
  if(!auth||auth.v!==ROOM_FORMAT||auth.room!==record.room||auth.epoch!==record.epoch||auth.kind!==record.kind||auth.at!==record.at)fail('record auth does not match the record')
  if(!canonicalAccount(auth.account)||canonicalAccount(auth.account)!==auth.account)fail('record auth names an invalid account')
  if(!ed25519KeyOfDid(auth.by)||didKeyOf(ed25519KeyOfDid(auth.by)!)!==auth.by)fail('record signer is not a did:key')
  if(!Number.isSafeInteger(auth.at)||auth.at<0)fail('record time is invalid')
  if(!Array.isArray(auth.spent)||auth.spent.some(x=>typeof x!=='string'))fail('record spent list is malformed')
  if(!Array.isArray(auth.off)||auth.off.length>MAX_OFF_INVITES||auth.off.some(x=>typeof x!=='string'))fail('record off list is malformed')
  const a=auth.actions
  if(!a||typeof a!=='object'||(a.add!==undefined&&!Array.isArray(a.add))||(a.remove!==undefined&&!Array.isArray(a.remove))||(a.off!==undefined&&(!Array.isArray(a.off)||a.off.some(x=>typeof x!=='string'))))fail('record actions are malformed')
}
/**
 * The capability a record needs, verified against the record alone (no prior group state):
 * create -> room.create; Add -> room.admit|agent.add; Remove -> room.remove;
 * external -> room.admit (an owner-delegated device) or a room.join invite ticket.
 */
async function authorize(auth:CommitAuth,opts:VerifyOptions):Promise<VerifiedCapability[]>{
  const base={account:auth.account,room:auth.room,holder:auth.by,at:auth.at,revoked:opts.revoked}
  const out:VerifiedCapability[]=[]
  const need=async(ability:CourierAbility|CourierAbility[])=>{
    if(!auth.proof)fail('record has no capability proof')
    out.push(await verifyCapabilityProof(auth.proof!,{...base,ability}))
  }
  if(auth.kind==='create'){
    if(auth.epoch!==0||auth.actions.add?.length||auth.actions.remove?.length||auth.actions.off?.length||auth.off.length||auth.invite)fail('malformed create record')
    await need('room.create')
    return out
  }
  if(auth.kind==='external'){
    if(auth.actions.add?.length||auth.actions.remove?.length||auth.actions.off?.length)fail('an external join cannot change other members')
    if(auth.invite){
      if(!auth.proof)fail('record has no capability proof')
      await verifyInviteJoin(auth.invite,{account:auth.account,room:auth.room,guest:auth.by,at:auth.at,ticket:auth.proof!,revoked:opts.revoked,recipients:opts.recipients})
      out.push(await verifyCapabilityProof(auth.proof!,{...base,ability:'room.join'}))
    }else await need('room.admit')
    return out
  }
  if(auth.invite)fail('only an external join carries an invite')
  if(auth.actions.add?.length)await need(ABILITY_FOR_ADD)
  if(auth.actions.remove?.length)await need('room.remove')
  // Turning an invite off is an invite.issue act: whoever may issue invites may retire them.
  if(auth.actions.off?.length)await need('invite.issue')
  // A member record that changes nothing still needs a proof: it advances the epoch for the whole room.
  if(!auth.actions.add?.length&&!auth.actions.remove?.length&&!auth.actions.off?.length)await need(['room.admit','room.remove','agent.add','room.post','room.join'])
  return out
}

/**
 * Verify a record without group state, as a device that is about to join from its GroupInfo does:
 * the GroupInfo is for this room and epoch, signed by `auth.by`, carries the digest of `auth` and the whole
 * member tree with `auth.by` in it, and `auth.by` holds the capability its declared actions need.
 */
export async function verifyRecord(record:CommitRecord,account:string,room:string,opts:VerifyOptions={}):Promise<{gi:GroupInfo}>{
  if(!record||record.v!==ROOM_FORMAT||record.room!==room||!Number.isSafeInteger(record.epoch)||record.epoch<0)fail('malformed record')
  if(record.kind!=='create'&&record.kind!=='member'&&record.kind!=='external')fail('malformed record')
  checkAuthShape(record.auth,record)
  if(record.auth.account!==account)fail('record is for a different account')
  const {gi,bytes}=decodeGroupInfo(record.groupInfo)
  if(!eq(gi.groupContext.groupId,groupIdFor(account,room)))fail('groupInfo is for a different room')
  if(gi.groupContext.epoch!==BigInt(record.epoch))fail('groupInfo epoch does not match the record')
  const ext=gi.extensions.find(e=>e.extensionType===AUTH_EXT)
  if(!ext||!eq(ext.extensionData as Uint8Array,authDigest(record.auth)))fail('groupInfo does not carry this record auth')
  if(!groupInfoSignedBy(bytes,ed25519KeyOfDid(record.auth.by)!))fail('groupInfo is not signed by the record signer')
  if(!inPublishedRoom(gi,record.auth.by))fail('record signer is not in the published member tree')
  await authorize(record.auth,opts)
  return {gi}
}

// ---------- room history ----------
/** Whether a device is in the room a GroupInfo describes. A GroupInfo without its whole tree names nobody. */
function inPublishedRoom(gi:GroupInfo,device:string){
  const ext=gi.extensions.find(e=>e.extensionType===defaultExtensionTypes.ratchet_tree)
  const tree=ext&&ext.extensionData instanceof Uint8Array?publishedLeaves(ext.extensionData,gi.groupContext.treeHash):undefined
  const key=ed25519KeyOfDid(device)
  return !!key&&!!tree?.some(l=>l.identity===device&&eq(l.key,key))
}
/** Whether a device is in the room after a record that was verified before. */
export function recordHolds(record:CommitRecord,device:string):boolean{return inPublishedRoom(decodeGroupInfo(record.groupInfo).gi,device)}
/**
 * What a record may say after the one before it. Members applying a record and devices reading the room from outside
 * both decide it here. `present` tells whether a device was in the room before the record.
 */
function follow(prev:{at:number;off:readonly string[];spent:readonly string[]},auth:CommitAuth,present:(device:string)=>boolean):{spent:string[];off:string[]}{
  // A join under an invite that the room history has already turned off is refused. The test reads only the room
  // history and this record (never the node's status marker or a clock), so everyone decides it identically:
  // a join recorded before the off record stays, one recorded after it is skipped like any other invalid slot.
  if(auth.invite&&prev.off.includes(auth.invite.policy.inviteId))fail('invite was turned off')
  if(auth.at<prev.at)fail('record time goes backwards')
  const off=[...prev.off,...(auth.actions.off??[]).filter(id=>!prev.off.includes(id))]
  if(!sameList(auth.off,off))fail('record off list does not match room history')
  // A one-time invite works once; the device that used it may come back with it while it still has its place.
  const once=auth.invite&&isOneTime(auth.invite.policy)?auth.invite.policy.inviteId:undefined
  const reused=once!==undefined&&prev.spent.includes(once)
  if(reused&&!present(auth.by))fail('invite already used')
  const spent=once!==undefined&&!reused?[...prev.spent,once]:[...prev.spent]
  if(!sameList(auth.spent,spent))fail('record spent list does not match room history')
  return {spent,off}
}
/** Check that `next` continues the room from `prev`, for a device that holds no room state. Both must verify on their own. */
export function checkFollows(prev:CommitRecord,next:CommitRecord):void{
  if(next.epoch!==prev.epoch+1)fail('record is not for the next epoch')
  follow(prev.auth,next.auth,device=>inPublishedRoom(decodeGroupInfo(prev.groupInfo).gi,device))
}

// ---------- record time ----------
/**
 * The signed time of a record this device creates: its own clock, never earlier than the previous record and never
 * more than the allowed skew ahead of the clock. A caller-chosen time may not be set further behind the clock than
 * the allowed skew either: a writer cannot backdate its own record to a moment when a capability was still valid.
 * Receivers apply no bound against their own clock. A device that syncs old history has to accept records written
 * long ago, and any check against "now" would make a record valid for one member and invalid for another depending
 * on when each read it. The receiver-side rules depend only on the room history: the record time is never earlier
 * than the one before it, and proofs are checked for validity at the record's own time.
 */
function creationTime(requested:number|undefined,previous:number){
  const now=Date.now()
  if(requested!==undefined&&requested<now-CLOCK_SKEW_MS)fail('record time is too far in the past')
  return Math.max(Math.min(requested??now,now+CLOCK_SKEW_MS),previous)
}

// ---------- create ----------
export async function createRoom(me:Device,args:{account:string;room:string;proof:CapabilityProof;at?:number}):Promise<{room:Room;record:CommitRecord}>{
  const account=canonicalAccount(args.account)??fail('invalid account')
  if(!validRoomId(args.room))fail('invalid room id')
  const {id,seed,pub}=deviceKey(me)
  const at=creationTime(args.at,0)
  const auth:CommitAuth={v:ROOM_FORMAT,account,room:args.room,epoch:0,kind:'create',by:id,at,proof:args.proof,actions:{},spent:[],off:[]}
  await authorize(auth,{})
  const ctx=await context()
  const kp=await freshPackage(id,seed,pub)
  const state=await mlsCreateGroup({context:ctx,groupId:groupIdFor(account,args.room),keyPackage:kp.publicPackage,privateKeyPackage:kp.privatePackage})
  const groupInfo=await publishGroupInfo(state,auth)
  const record:CommitRecord={v:ROOM_FORMAT,room:args.room,epoch:0,kind:'create',groupInfo,auth,at}
  return {room:save({v:2,kind:'room',account,room:args.room,me:id,client:'',at,spent:[],used:[],off:[]},state),record}
}

// ---------- membership commits ----------
export async function commitMembership(g:Room,args:{add?:string[];remove?:string[];off?:string[];proof?:CapabilityProof;at?:number}):Promise<{room:Room;record:CommitRecord}>{
  const {w,state,hash}=load(g)
  requireActive(state);requireUncommitted(w,state)
  const at=creationTime(args.at,w.at)
  const turnedOff=[...new Set(args.off??[])].filter(id=>!w.off!.includes(id))
  const off=[...w.off!,...turnedOff]
  if(off.length>MAX_OFF_INVITES)fail('too many invites turned off')
  const ctx=await context()
  const proposals:unknown[]=[]
  const added:string[]=[], removed:string[]=[], refs:string[]=[]
  for(const pkg of args.add??[]){
    const m=decode(mlsMessageDecoder,unb64(pkg.startsWith('ckp1.')?pkg.slice(5):pkg))
    if(!m||m.wireformat!==wireformats.mls_key_package)return fail('expected key package')
    const kp:KeyPackage=m.keyPackage
    const id=identityOf(kp.leafNode.credential)
    if(!id||!ed25519KeyOfDid(id))fail('key package has no did:key identity')
    if(leafOf(state.ratchetTree,id!)||added.includes(id!))fail('already a member')
    const ref=b64(await makeKeyPackageRef(kp,ctx.cipherSuite.hash))
    if(w.used.includes(ref))fail('key package already used')
    proposals.push(await processKeyPackage({context:ctx,state,keyPackage:kp}))
    added.push(id!);refs.push(ref)
  }
  for(const id of args.remove??[]){
    if(id===w.me)fail('a device cannot remove itself here')
    const leaf=leafOf(state.ratchetTree,id)??fail('not a member')
    proposals.push({proposalType:defaultProposalTypes.remove,remove:{removed:leaf.index}})
    removed.push(id)
  }
  if(leaves(state.ratchetTree).length+added.length-removed.length>MAX_ROOM_MEMBERS)fail('room is full')
  const epoch=Number(state.groupContext.epoch)+1
  const auth:CommitAuth={v:ROOM_FORMAT,account:w.account,room:w.room,epoch,kind:'member',by:w.me,at,...(args.proof?{proof:args.proof}:{}),
    actions:{...(added.length?{add:added}:{}),...(removed.length?{remove:removed}:{}),...(turnedOff.length?{off:turnedOff}:{})},spent:w.spent,off}
  await authorize(auth,{})
  const r=await createCommit({context:ctx,state,extraProposals:proposals as never,ratchetTreeExtension:true,authenticatedData:authDigest(auth)})
  if(r.newState.groupContext.epoch!==BigInt(epoch))fail('unexpected epoch')
  wipe(r.consumed)
  committed.add(epochKey(w,state));bounded(committed)
  const groupInfo=await publishGroupInfo(r.newState,auth)
  const record:CommitRecord={v:ROOM_FORMAT,room:w.room,epoch,kind:'member',commit:wire('commit',encode(mlsMessageEncoder,r.commit)),
    ...(r.welcome?{welcome:wire('welcome',encode(mlsMessageEncoder,r.welcome))}:{}),groupInfo,auth,at}
  return {room:save({...w,at,off,used:[...w.used,...refs]},r.newState,hash),record}
}

// ---------- external join ----------
export interface ExternalJoinArgs{
  account:string
  room:string
  /** The latest valid record of the room. */
  from:CommitRecord
  /** room.admit chain (owner-delegated device) or room.join invite ticket, delegated to this device. */
  proof:CapabilityProof
  invite?:InviteJoin
  at?:number
  /** Rejoin replacing this device's own stale leaf. */
  resync?:boolean
  /** Verification options for the record being joined from. */
  verify?:VerifyOptions
}
/** The state it returns counts only once its commit won (`keepJoined`); until then the one this device had stays its latest. */
export async function externalJoin(me:Device,args:ExternalJoinArgs):Promise<{room:Room;record:CommitRecord}>{
  const account=canonicalAccount(args.account)??fail('invalid account')
  if(!validRoomId(args.room))fail('invalid room id')
  const {gi}=await verifyRecord(args.from,account,args.room,args.verify)
  const {id,seed,pub}=deviceKey(me)
  const at=creationTime(args.at,args.from.auth.at)
  // The room's own record says whether this invite is still on; the same rule every member applies in advance().
  if(args.invite&&args.from.auth.off.includes(args.invite.policy.inviteId))fail('this invitation was turned off','invite-off')
  const epoch=args.from.epoch+1
  const once=args.invite&&isOneTime(args.invite.policy)?args.invite.policy.inviteId:undefined
  const used=once!==undefined&&args.from.auth.spent.includes(once)
  // A one-time invite works once; the device that used it may rejoin with it while it is still in the room.
  if(used&&(!args.resync||!inPublishedRoom(gi,id)))fail('this invite was already used','invite-used')
  const spent=once!==undefined&&!used?[...args.from.auth.spent,once]:args.from.auth.spent
  const auth:CommitAuth={v:ROOM_FORMAT,account,room:args.room,epoch,kind:'external',by:id,at,proof:args.proof,actions:{},...(args.invite?{invite:args.invite}:{}),spent,off:args.from.auth.off}
  await authorize(auth,args.verify??{})
  const ctx=await context()
  const kp=await freshPackage(id,seed,pub)
  const {commit,newState}=await joinGroupExternal({context:ctx,groupInfo:gi,keyPackage:kp.publicPackage,privateKeys:kp.privatePackage,resync:!!args.resync,authenticatedData:authDigest(auth)})
  const tree=leaves(newState.ratchetTree)
  if(tree.filter(l=>l.id===id).length!==1)fail('device is not in the joined room')
  if(tree.length>MAX_ROOM_MEMBERS)fail('room is full')
  const groupInfo=await publishGroupInfo(newState,auth)
  const record:CommitRecord={v:ROOM_FORMAT,room:args.room,epoch,kind:'external',
    commit:wire('commit',encode(mlsMessageEncoder,{wireformat:wireformats.mls_public_message,version:protocolVersions.mls10,publicMessage:commit.publicMessage} as never)),
    groupInfo,auth,at}
  return {room:pack({v:2,kind:'room',account,room:args.room,me:id,client:'',at,spent,used:[],off:args.from.auth.off},newState).room,record}
}

// ---------- welcome join (online admit fallback) ----------
export async function joinWelcome(me:Device,record:CommitRecord,args:{account:string;room:string;verify?:VerifyOptions}):Promise<Room>{
  const account=canonicalAccount(args.account)??fail('invalid account')
  await verifyRecord(record,account,args.room,args.verify)
  if(!record.welcome)fail('record has no welcome')
  const {id,secret}=deviceKey(me)
  if(!record.auth.actions.add?.includes(id))fail('record does not add this device')
  const m=decodeMessage('welcome',record.welcome)
  if(m.wireformat!==wireformats.mls_welcome)return fail('expected welcome')
  const ctx=await context()
  const targets=m.welcome.secrets.map(x=>b64(x.newMember))
  const pkg=(secret.packages??[]).find(p=>targets.includes(p.ref))??fail('welcome is not for any key package of this device')
  const pm=decode(mlsMessageDecoder,unb64(pkg.pub.slice(5)))
  if(!pm||pm.wireformat!==wireformats.mls_key_package)return fail('malformed device package')
  const priv:PrivateKeyPackage|undefined=decode(privateKeyPackageDecoder,unb64(pkg.priv))
  if(!priv)return fail('malformed device package')
  const {state}=await joinGroupWithExtensions({context:ctx,welcome:m.welcome,keyPackage:pm.keyPackage,privateKeys:priv})
  if(!eq(state.groupContext.groupId,groupIdFor(account,args.room)))fail('welcome is for a different room')
  if(state.groupContext.epoch!==BigInt(record.epoch))fail('welcome epoch does not match the record')
  if(!leafOf(state.ratchetTree,id))fail('device is not in the welcomed room')
  const rest={...secret,packages:(secret.packages??[]).filter(p=>p.ref!==pkg.ref)}
  me.secret=JSON.stringify(rest)
  me.packages=rest.packages.map(p=>p.pub)
  return save({v:2,kind:'room',account,room:args.room,me:id,client:'',at:record.at,spent:record.auth.spent,used:[],off:record.auth.off},state)
}

// ---------- advance ----------
/**
 * Apply the next epoch's record. Deterministic: depends only on the current state and the record.
 * Throws for an invalid record and leaves `g` usable, so a caller can skip a garbage slot.
 */
export async function advance(g:Room,record:CommitRecord,opts:VerifyOptions={}):Promise<Room>{
  const {w,state,hash}=load(g)
  requireActive(state)
  if(record?.room!==w.room||record.epoch!==Number(state.groupContext.epoch)+1)fail('record is not for the next epoch')
  if(record.kind==='create')fail('create record after epoch 0')
  const {gi}=await verifyRecord(record,w.account,w.room,opts)
  const auth=record.auth
  const {spent,off}=follow({at:w.at,off:w.off!,spent:w.spent},auth,device=>!!leafOf(state.ratchetTree,device))
  const m=decodeMessage('commit',record.commit)
  const external=record.kind==='external'
  if(external){
    if(m.wireformat!==wireformats.mls_public_message)return fail('expected public external commit')
    if(m.publicMessage.content.epoch!==state.groupContext.epoch)fail('commit is not for the current epoch')
  }else{
    if(m.wireformat!==wireformats.mls_private_message)return fail('expected encrypted commit')
    if(m.privateMessage.contentType!==contentTypes.commit||m.privateMessage.epoch!==state.groupContext.epoch)fail('commit is not for the current epoch')
  }
  const oldTree=state.ratchetTree
  let senderIdx:number|undefined
  const adds:string[]=[], removes:string[]=[]
  let shapeOk=true
  const callback:IncomingMessageCallback=incoming=>{
    if(incoming.kind!=='commit')return 'reject'
    senderIdx=incoming.senderLeafIndex
    for(const p of incoming.proposals){
      const t=p.proposal.proposalType
      if(external){
        if(t===defaultProposalTypes.external_init)continue
        if(t===defaultProposalTypes.remove){
          const removed=(p.proposal as {remove:{removed:number}}).remove.removed
          const leaf=leafAt(oldTree,removed)
          if(!leaf||leaf.id!==auth.by){shapeOk=false;return 'reject'}
          continue
        }
        shapeOk=false;return 'reject'
      }
      if(t===defaultProposalTypes.add){
        const id=identityOf((p.proposal as {add:{keyPackage:KeyPackage}}).add.keyPackage.leafNode.credential)
        if(!id){shapeOk=false;return 'reject'}
        adds.push(id);continue
      }
      if(t===defaultProposalTypes.remove){
        const leaf=leafAt(oldTree,(p.proposal as {remove:{removed:number}}).remove.removed)
        if(!leaf){shapeOk=false;return 'reject'}
        removes.push(leaf.id);continue
      }
      if(t===defaultProposalTypes.update&&p.senderLeafIndex===incoming.senderLeafIndex)continue
      shapeOk=false;return 'reject'
    }
    return 'accept'
  }
  const ctx=await context()
  const r=await processMessage({context:ctx,state,message:m as never,callback})
  if(r.kind!=='newState'||r.actionTaken!=='accept'||!shapeOk)return fail('commit has proposals its capability does not cover')
  if(!eq(r.aad,authDigest(auth)))fail('commit is not bound to its record auth')
  if(external){
    if(senderIdx!==undefined)fail('external record carries a member commit')
    const before=new Set(leaves(oldTree).filter(l=>l.id!==auth.by).map(l=>l.id))
    const joined=leaves(r.newState.ratchetTree).filter(l=>!before.has(l.id)).map(l=>l.id)
    if(joined.length!==1||joined[0]!==auth.by)fail('external commit signer does not match its record')
  }else{
    const sender=senderIdx===undefined?undefined:leafAt(oldTree,senderIdx)
    if(!sender||sender.id!==auth.by)fail('commit signer does not match its record')
    if(!sameList(auth.actions.add,adds)||!sameList(auth.actions.remove,removes))fail('commit changes differ from its record')
  }
  wipe(r.consumed)
  const removedSelf=r.newState.groupActiveState.kind!=='active'
  if(!removedSelf){
    if(r.newState.groupContext.epoch!==BigInt(record.epoch))fail('unexpected epoch')
    if(!eq(r.newState.groupContext.confirmedTranscriptHash,gi.groupContext.confirmedTranscriptHash)||!eq(r.newState.groupContext.treeHash,gi.groupContext.treeHash))fail('groupInfo does not match the commit')
    if(leaves(r.newState.ratchetTree).length>MAX_ROOM_MEMBERS)fail('room is full')
  }
  if(w.me===auth.by)committed.add(epochKey(w,state))
  return save({...w,at:auth.at,spent,off},r.newState,hash)
}

// ---------- application messages ----------
export interface Envelope{v:2;b:string;as?:CapabilityProof}
const ownLeaf=(state:ClientState)=>state.privatePath.leafIndex
const sendGeneration=(state:ClientState)=>state.secretTree.leafNodes[ownLeaf(state)*2]?.application.generation??0
const sendKey=(state:ClientState)=>`${b64(state.groupContext.groupId)}|${state.groupContext.epoch}|${ownLeaf(state)}`

/** Encrypt `body`. With `as`, a room.post proof from the account to this device, the account is shown as sender. */
export async function seal(g:Room,body:string,opts:{as?:CapabilityProof}={}):Promise<{room:Room;packet:string}>{
  if(typeof body!=='string')fail('body must be a string')
  const {w,state:loaded,hash}=load(g)
  let state=loaded
  requireActive(state)
  const ctx=await context()
  const key=sendKey(state)
  const high=sendHigh.get(key)
  if(high!==undefined){
    const gap=high-sendGeneration(state)
    if(gap>MAX_SEND_SKIP)fail('restored room state is too far behind; resync')
    for(let i=0;i<gap;i++){const d=await createApplicationMessage({context:ctx,state,message:new Uint8Array(0)});wipe(d.consumed);state=d.newState}
  }
  const envelope:Envelope={v:2,b:body,...(opts.as?{as:opts.as}:{})}
  const r=await createApplicationMessage({context:ctx,state,message:enc.encode(JSON.stringify(envelope))})
  wipe(r.consumed)
  sendHigh.set(key,Math.max(high??0,sendGeneration(r.newState)));bounded(sendHigh)
  return {room:save(w,r.newState,hash),packet:wire('packet',encode(mlsMessageEncoder,r.message))}
}

const postCache=new Map<string,VerifiedCapability>()
export interface Opened{room:Room;device:string;sender:string;asAccount:boolean;body:string}
/** Decrypt a packet. `sender` is the account when the message carries a valid room.post proof for its device. */
export async function open(g:Room,packet:string,opts:{at?:number;revoked?:RevokedSet}={}):Promise<Opened>{
  const {w,state,hash}=load(g)
  requireActive(state)
  const m=decodeMessage('packet',packet)
  if(m.wireformat!==wireformats.mls_private_message)return fail('expected encrypted application packet')
  const pm=m.privateMessage
  if(!eq(pm.groupId,state.groupContext.groupId))fail('packet is for a different room')
  if(pm.contentType!==contentTypes.application)fail('expected application content')
  if(pm.epoch!==state.groupContext.epoch)fail('packet outside current epoch')
  const tree=state.ratchetTree
  const r=await processMessage({context:await context(),state,message:m as never,callback:()=>'reject'})
  if(r.kind!=='applicationMessage')return fail('expected application message')
  wipe(r.consumed)
  const device=leafAt(tree,r.senderLeafIndex)?.id??fail('unknown sender')
  let env:Envelope
  try{env=JSON.parse(dec.decode(r.message)) as Envelope}catch{return fail('malformed message envelope')}
  if(env?.v!==2||typeof env.b!=='string')fail('malformed message envelope')
  let sender=device, asAccount=false
  if(env.as){
    const at=opts.at??Date.now()
    const ck=b64(authDigest([env.as,device,w.account,w.room]))
    let ok=postCache.get(ck)
    if(!ok||at>ok.expiresAt||(opts.revoked&&ok.cids.some(c=>{const t=opts.revoked!.get(c);return t!==undefined&&at>=t}))){
      ok=await verifyCapabilityProof(env.as,{account:w.account,room:w.room,ability:'room.post',holder:device,at,revoked:opts.revoked}).catch(()=>undefined)
      if(ok){postCache.set(ck,ok);bounded(postCache)}
    }
    if(ok){sender=w.account;asAccount=true}
  }
  return {room:save(w,r.newState,hash),device,sender,asAccount,body:env.b}
}

/** Members of a room state: leaf did:keys. */
export function members(g:Room){const {state}=load(g);return state.groupActiveState.kind==='active'?leaves(state.ratchetTree).map(l=>l.id):[]}
/** This device's did:key in a room state. */
export function me(g:Room){return parseSecret(g).me}
/** One-time invites used so far in a room state. */
export function spentInvites(g:Room):readonly string[]{return parseSecret(g).spent}
export {CLOCK_SKEW_MS}
