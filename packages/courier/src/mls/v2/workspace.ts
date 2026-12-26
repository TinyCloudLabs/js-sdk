// The rooms of one Courier profile or browser: what an app or the CLI works with. It keeps the MLS state, names,
// messages and wakes in one vault, and talks to each room's node through `connect`. Browser-safe.
import {ed25519} from '@noble/curves/ed25519.js'
import {base64urlnopad} from '@scure/base'
import {sameTinyCloudNode} from '@tinycloud/sdk-core'
import {CourierError} from '../../errors.js'
import {EXT} from '../../keys.js'
import type {CreatedInvite, InviteInfo, InviteState, Member, Post, Snapshot, Vault} from '../contract.js'
import {device as newDevice, type Device} from '../mls.js'
import type {HooksLike} from '../ports.js'
import {hostOf} from '../space.js'
import {canonicalAccount, courierSpace, delegate, didKeyOf, lastLink, verifyCapabilityProof, type CapabilityProof} from './capability.js'
import {ROOM_FORMAT} from './compat.js'
import {legacyVaultMessage, loadInvite, olderRoomsNotice, saveInvite, VAULT_FORMAT, type HeldTicket, type SavedInvite} from './cutover.js'
import {InviteLinkProblem, type InviteStub} from './bundle.js'
import {inviteAccess, inviteIdOfLink, isOneTime, ticketForGuest, type InviteFor, type InviteLink, type InvitePolicyV4} from './invite.js'
import {metaKeyPath, openDetails, roomPrefix, type RoomRosterEntry} from './meta.js'
import {NodeError} from './node.js'
import {proofExpiry, type RecipientProof, type RecipientVerifiers} from './proof.js'
import {describeRecipient, InviteFailure, recipientOf, type Recipient} from './recipient.js'
import {revocationKey,signTombstone} from './revocation.js'
import * as client from './room.js'
import {RoomFailure, spentInvites} from './room-mls.js'
import type {Message, RoomClient, RoomNode} from './room.js'

/** What an account approved for this device: room abilities and the storage the rooms live in. */
export interface AccountSession{
  /** The wallet account as the node names it (did:pkh, any address case). */
  account:string
  spaceId:string
  host:string
  proof:CapabilityProof
  /** room.post proof: messages then show the account as the sender. */
  postAs?:CapabilityProof
}
export interface RoomScope{account:string;spaceId:string;host:string;proof:CapabilityProof;via:'account'|'invite'}
export interface RoomConnection{node:RoomNode;hooks?:HooksLike}
export interface SseTarget{hooks:HooksLike;spaceId:string;pathPrefix:string}
export interface RoomsOptions{
  vault:Vault
  /** Shown to the other members. */
  name:string
  role:'human'|'agent'
  /** Ed25519 seed of the device key the proofs are delegated to. A new vault without one gets its own key. */
  seed?:Uint8Array
  session?:AccountSession
  connect(scope:RoomScope):Promise<RoomConnection>
  recipients?:RecipientVerifiers
  /** Join every room of the account, not only those this device created or was invited to (the web app). */
  allRooms?:boolean
  now?:()=>number
}
/**
 * Whom an invite is for. A `for` invite takes the recipient that `resolveRecipient` returned; `label` is what this device
 * then calls it in `invites()`.
 */
export type NewInvite={baseUrl?:string}&({mode:'anyone'|'once'}|{mode:'for';recipient:Recipient;label?:string})
export interface Rooms{
  /** did:key of this device. */
  readonly device:string
  snapshot():Snapshot
  subscribe(listener:(s:Snapshot)=>void):()=>void
  /** Read every room. A room that cannot be read does not stop the others; see `problems`. */
  refresh():Promise<void>
  createRoom(name:string):Promise<string>
  /**
   * Join from the invite a link opens (`resolveInviteLink`). Nobody else needs to be online. Returns the room id. A device
   * that lost its place in the room takes it again this way, with the invite it joined by and a proof that is still valid.
   * One that was removed joins again with a new invite, and one that is in the room does not use up another invite.
   */
  join(invite:InviteLink,opts?:{recipient?:RecipientProof}):Promise<{room:string;name:string;already:boolean}>
  /**
   * Read the invite a link opens and check all of it, before a proof is asked for or made. The proof is made for
   * `joinBindingOf(policy, device)`. Throws an `InviteLinkProblem` when it can't be used, and forgets one that is over.
   */
  checkInvite(invite:InviteLink):Promise<InvitePolicyV4>
  invite(room:string,opts:NewInvite):Promise<CreatedInvite>
  invites(room?:string):Promise<InviteInfo[]>
  inviteOff(inviteId:string):Promise<void>
  removeMember(room:string,member:string):Promise<void>
  send(room:string,text:string,mentions?:string[],replyTo?:string,task?:Post['task'],a2a?:unknown):Promise<Post>
  /**
   * What is saved of the invite a link names (`parseInviteStub`), when this device joined with it or started to. Look here
   * before opening the link: the link of a one-time invite closes once it was used.
   */
  savedInvite?(invite:InviteStub):Promise<KnownInvite|undefined>
  /** Messages that ask for this agent's attention since the last call. */
  takeWakes():Promise<Post[]>
  /** Lines to show the person about invites that needed attention, since the last call. */
  takeNotices():Promise<string[]>
  /** Where to listen for changes. */
  listen():Promise<SseTarget[]>
  /** Room id -> why it could not be read last time. */
  problems():Record<string,string>
  close():Promise<void>
}

interface StoredClient extends Omit<RoomClient,'metaKey'|'revoked'>{metaKey?:string;revoked:[string,number][]}
/** A proof as it is kept: without its evidence once that ended. */
type SavedProof=Omit<RecipientProof,'evidence'>&Partial<Pick<RecipientProof,'evidence'>>
interface StoredRoom{
  account:string;spaceId:string;host:string;via:'account'|'invite'
  name:string
  roster:RoomRosterEntry[]
  client:StoredClient
  /** The invite this device joined with, to join again after losing its place. */
  invite?:SavedInvite
  /** The proof this device joined with, while it can be used again. Of one that ended only whom it was for stays. */
  recipient?:SavedProof
  /** This guest holds a ticket of its own and has not said so in the room yet. */
  confirm?:true
  /** Root of the approval the guests' tickets were cut from. */
  ticketRoot?:string
  /** Guest devices that confirmed they hold a ticket of their own, cut from the approval and not from an invite. */
  upgraded?:string[]
  /** The own ticket given to each guest device, to end it when that device is removed. */
  issued?:Record<string,string>
  /** Own tickets given to a guest device before the last one, from the same approval. */
  earlier?:Record<string,string[]>
  /** Used one-time invites: `link` once their link is closed, `done` once their ticket ended too. */
  finished?:Record<string,'link'|'done'>
  /** Unused one-time invites to turn off. */
  unused?:string[]
  /** Invites turned off whose ticket the node still accepts: the guests who joined before, until each holds its own. */
  holding?:Record<string,HeldTicket>
  removed?:true
}
interface State{
  v:typeof VAULT_FORMAT;device:Device;rooms:Record<string,StoredRoom>
  /** Invite id -> what this device calls the recipient. Only here: never in the room, never at the node. */
  inviteLabels?:Record<string,string>
  /** Invites this device is joining with, until the room is saved. Each belongs to its account, space and server too (`joinKey`). */
  joining?:Record<string,Pick<StoredRoom,'recipient'>&{invite:SavedInvite}>
  messages:Post[];wakes:Post[];woken:string[]
  notices?:string[]
}
interface Entry extends Omit<StoredRoom,'client'>{client:RoomClient;dirty?:boolean}

/** What members send each other inside a room. Every body names its sender. */
type Body=
  |{t:'post';from:From;post:Omit<Post,'room'|'sender'>}
  /** `invite`: the one-time invite an own device of the account opened, but did not use up. */
  |{t:'hello';from:From;needKey?:true;invite?:string}
  |{t:'key';from:From;metaKey:string}
  |{t:'tickets';from:From;tickets:Record<string,CapabilityProof>;own?:true}
  |{t:'ticket-ok';from:From}
interface From{name:string;role:'human'|'agent'}

export const TASK_STATES=['submitted','working','input-required','completed','canceled','failed','rejected','auth-required','unknown'] as const
const MAX_TEXT=16_000, MAX_MENTIONS=32, MAX_MESSAGES=5000, MAX_WAKES=1000, MAX_WOKEN=4000, LOOP_CAP=5

/** The A2A form of a post, attached when the sender gives none: a Message, or a Task status for a task update. */
function defaultA2A(owner:string,sender:string,role:'human'|'agent',room:string,id:string,at:number,text:string,replyTo?:string,task?:Post['task']):Record<string,unknown>{
  const r=role==='human'?'ROLE_USER':'ROLE_AGENT'
  if(task){
    const norm=task.state.trim().toUpperCase().replace(/-/g,'_')
    const state=norm.startsWith('TASK_STATE_')?norm:`TASK_STATE_${norm}`
    const contextId=task.contextId||room
    return {
      id:task.id,contextId,
      status:{state,timestamp:new Date(at).toISOString(),message:{messageId:id,contextId,taskId:task.id,role:r,parts:[{text:text||state,mediaType:'text/plain'}]}},
      ...(task.artifacts?.length?{artifacts:task.artifacts.map((a,i)=>({artifactId:`${task.id}-art-${i}`,name:a.name,parts:[{text:a.text,mediaType:'text/markdown'}]}))}:{}),
      metadata:{[EXT]:{}},
    }
  }
  return {messageId:id,contextId:room,role:r,parts:[{text,mediaType:'text/plain'}],referenceTaskIds:[],metadata:{[EXT]:{from:{owner,agent:sender},intent:replyTo?'answer':'inform',inReplyTo:replyTo??null}}}
}
const ID=/^[A-Za-z0-9_-]{8,64}$/
const TASK_ID=/^[A-Za-z0-9_.:-]{1,128}$/
const NAMELESS='Room'

const isObj=(x:unknown):x is Record<string,unknown>=>typeof x==='object'&&x!==null&&!Array.isArray(x)
const b64=(b:Uint8Array)=>base64urlnopad.encode(b)
function rid(prefix:string){return prefix+Array.from(crypto.getRandomValues(new Uint8Array(12)),x=>x.toString(16).padStart(2,'0')).join('')}
const bad=(message:string):never=>{throw new CourierError('invalid-input',message)}
function label(x:unknown,what:string):string{
  const v=typeof x==='string'?x.trim():''
  if(!v||v.length>80||/[\u0000-\u001f\u007f]/.test(v))return bad(`${what} must be 1-80 printable characters.`)
  return v
}
const cleanFrom=(x:unknown):From|undefined=>{
  if(!isObj(x)||(x.role!=='human'&&x.role!=='agent'))return undefined
  try{return {name:label(x.name,'name'),role:x.role}}catch{return undefined}
}
function cleanTask(x:unknown):Post['task']{
  if(x===undefined)return undefined
  if(!isObj(x)||typeof x.id!=='string'||!TASK_ID.test(x.id)||typeof x.contextId!=='string'||!TASK_ID.test(x.contextId)||!(TASK_STATES as readonly unknown[]).includes(x.state))return bad('That task is malformed.')
  if(x.artifacts!==undefined&&(!Array.isArray(x.artifacts)||x.artifacts.length>32||x.artifacts.some(a=>!isObj(a)||typeof a.name!=='string'||typeof a.text!=='string')))return bad('Those task artifacts are malformed.')
  return x as unknown as Post['task']
}
function cleanPost(x:unknown,room:string,sender:string):Post|undefined{
  if(!isObj(x)||typeof x.id!=='string'||!ID.test(x.id)||typeof x.text!=='string'||x.text.length>MAX_TEXT||!Number.isSafeInteger(x.at))return undefined
  if(!Array.isArray(x.mentions)||x.mentions.length>MAX_MENTIONS||x.mentions.some(m=>typeof m!=='string'))return undefined
  if(x.replyTo!==undefined&&typeof x.replyTo!=='string')return undefined
  try{
    const task=cleanTask(x.task)
    return {id:x.id,room,sender,text:x.text,at:x.at as number,mentions:x.mentions as string[],...(x.replyTo!==undefined?{replyTo:x.replyTo as string}:{}),...(task?{task}:{}),...(x.a2a!==undefined?{a2a:x.a2a}:{})}
  }catch{return undefined}
}
const shortId=(id:string)=>id.startsWith('did:key:')?`${id.slice(8,14)}…${id.slice(-4)}`:`${id.slice(id.lastIndexOf(':')+1).slice(0,6)}…${id.slice(-4)}`

/** The device manages the rooms of this link's account: it joins with its own approval, and nobody is asked for a proof. */
export const joinsAsOwner=(account:string|undefined,link:Pick<InviteLink,'account'>)=>!!account&&canonicalAccount(account)===link.account
/** What a device keeps of an invite it joined with or started to join with. */
export interface KnownInvite{
  invite:InviteLink
  /** `joining`: the join was not finished. `behind`: the device lost its place and has to join again. */
  state:'joining'|'joined'|'behind'
  /** Whose proof the invite needs; `ready` while the saved one can still be used. */
  recipient?:{kind:RecipientProof['kind'];identifier:string;ready:boolean}
  /** What the device reaches the room with, once it joined. */
  proof?:CapabilityProof
}
const proofReady=(p:SavedProof,now:number):p is RecipientProof=>!!p.evidence&&proofExpiry(p as RecipientProof)>now
interface Place{account:string;spaceId:string;host:string}
/** The account, space and server of a room, written in one way. */
const placeOf=(p:Place)=>[p.account,p.spaceId.toLowerCase(),hostOf(p.host)??p.host].join(' ')
/** Whether two rooms are at one place. A server can have two names; what is saved, signed and connected to keeps the one it has. */
const samePlace=(a:Place,b:Place)=>placeOf({...a,host:''})===placeOf({...b,host:''})&&sameTinyCloudNode(hostOf(a.host)??a.host,hostOf(b.host)??b.host)
/** An invite as one link names it. The same invite id at another place is another key. */
const joinKey=(link:InviteLink)=>`${inviteIdOfLink(link)} ${placeOf(link)}`
/** Find a link's invite in the saved rooms of a device (the vault's content). Only what was saved for the link's own account and server counts. */
export function findInvite(saved:unknown,stub:InviteStub,now=Date.now()):KnownInvite|undefined{
  if(!isObj(saved))return undefined
  const s=saved as Partial<State>
  const place=placeOf({...stub,spaceId:courierSpace(stub.account)})
  const known=(e:{invite?:SavedInvite;recipient?:SavedProof}|undefined,state:KnownInvite['state'],proof?:CapabilityProof):KnownInvite|undefined=>{
    try{
      const invite=loadInvite(e!.invite!),r=e!.recipient
      if(inviteIdOfLink(invite)!==stub.inviteId||placeOf(invite)!==place)return undefined
      return {invite,state,...(r?{recipient:{kind:r.kind,identifier:r.identifier,ready:proofReady(r,now)}}:{}),...(proof?{proof}:{})}
    }catch{return undefined}
  }
  for(const r of Object.values(s.rooms??{})){
    const k=r.removed?undefined:known(r,r.client?.behind?'behind':'joined',r.client?.proof)
    if(k)return k
  }
  for(const j of Object.values(s.joining??{})){
    const k=known(j,'joining')
    if(k)return k
  }
  return undefined
}

const freeze=({metaKey,revoked,...c}:RoomClient):StoredClient=>({...c,...(metaKey?{metaKey:b64(metaKey)}:{}),revoked:[...revoked]})
const thaw=({metaKey,revoked,...c}:StoredClient):RoomClient=>({...c,...(metaKey?{metaKey:base64urlnopad.decode(metaKey)}:{}),revoked:new Map(revoked)})

async function loadState(vault:Vault,seed:Uint8Array|undefined):Promise<State>{
  let raw:string|undefined
  try{raw=await vault.load()}
  catch(e){
    if(typeof (e as {code?:unknown})?.code==='string'&&['AgentError','CourierError'].includes((e as Error).name))throw e
    throw new CourierError('vault-unavailable',"Couldn't open the saved rooms. Try again in a moment.",{cause:e})
  }
  const empty=(device:Device):State=>({v:VAULT_FORMAT,device,rooms:{},messages:[],wakes:[],woken:[]})
  if(raw===undefined)return empty(await newDevice(0,seed))
  let s:State
  try{s=JSON.parse(raw) as State}catch{throw new CourierError('vault-unreadable','The saved rooms could not be read.')}
  const old=legacyVaultMessage(s)
  if(old)throw new CourierError('old-vault',old)
  const older=[5,6].includes((s as {v?:number}|null)?.v as number)
  if((s?.v!==VAULT_FORMAT&&!older)||!isObj(s.device)||!isObj(s.rooms))throw new CourierError('vault-unreadable','The saved rooms could not be read.')
  if(seed){
    const mine=await newDevice(0,seed)
    if(mine.id!==s.device.id)throw new CourierError('wrong-key','The saved rooms belong to a different key.')
  }
  if(!older)return s
  // The saved text is only replaced when this device next saves something.
  const notice=olderRoomsNotice(s as unknown as Record<string,unknown>)
  return {...empty(s.device),...(notice?{notices:[...(s.notices??[]),notice]}:{})}
}

export async function openRooms(o:RoomsOptions):Promise<Rooms>{
  const now=o.now??Date.now
  const from:From={name:label(o.name,'The name'),role:o.role}
  const s=await loadState(o.vault,o.seed)
  const me=s.device.id
  const seed=base64urlnopad.decode((JSON.parse(s.device.secret) as {seed:string}).seed)
  const rooms=new Map<string,Entry>(Object.entries(s.rooms).map(([id,r])=>[id,{...r,client:thaw(r.client)}]))
  const problems:Record<string,string>={}
  const listeners=new Set<(s:Snapshot)=>void>()
  const connections=new Map<string,Promise<RoomConnection>>()
  const asked=new Map<string,Set<string>>()
  /** Rooms whose history did not name the tickets of their used invites; not read again until this is opened again. */
  const unnamed=new Set<string>()
  const recipients=o.recipients?{recipients:o.recipients}:{}
  const session=o.session
  const account=session?canonicalAccount(session.account)??bad('That account is not a wallet account.'):undefined
  const self=session?.postAs?account!:me
  const root=session?(await lastLink({root:session.proof.root})).cid:undefined
  let connected=true, closed=false, queue:Promise<unknown>=Promise.resolve()

  // A renewed approval replaces the one saved with each room of the account.
  for(const r of rooms.values())if(r.via==='account'&&session&&r.account===account){
    r.client.proof=session.proof;r.host=session.host;r.spaceId=session.spaceId
    if(session.postAs)r.client.postAs=session.postAs;else delete r.client.postAs
  }

  const run=<T>(fn:()=>Promise<T>):Promise<T>=>{
    if(closed)return Promise.reject(new CourierError('closed','Courier is closed.'))
    const p=queue.then(fn,fn).catch(async e=>{await keepUp();throw e})
    queue=p.catch(()=>{});return p
  }
  /** What the vault keeps. A room whose state no longer has this device in it is one it was removed from. */
  const text=()=>{
    for(const r of rooms.values())if(!r.client.state.members.includes(me))r.removed=true
    s.rooms=Object.fromEntries([...rooms].map(([id,{dirty:_,client:c,...r}])=>[id,{...r,client:freeze(c)}]))
    return JSON.stringify(s)
  }
  /** What was last saved, what could not be saved since, and whether the listeners were told since. */
  let stored=text(),unsaved:string|undefined,shown=true
  async function put(){
    const current=text()
    try{await o.vault.save(current);stored=current}catch(e){unsaved=current;throw e}
  }
  async function save(){shown=false;await put()}
  const emit=()=>{shown=true;const snap=snapshot();for(const l of listeners)try{l(snap)}catch{/* a listener's own problem */}}
  /**
   * After a call that failed, wherever it stopped: what is not saved yet is saved, and what the listeners were not told
   * they are told. Messages that were read can't be opened again from an older state. What can't be saved now is saved by
   * the next call that saves, by the next refresh or when this is closed; the listeners know of it already.
   */
  async function keepUp(){
    const current=text()
    if(current!==stored){if(current!==unsaved)shown=false;await put().catch(()=>{})}
    if(!shown)emit()
  }
  const entry=(room:string):Entry=>{
    const r=rooms.get(room)
    if(!r||r.removed)throw new CourierError('no-room','You are not in that room.')
    return r
  }
  function connection(r:{account:string;spaceId:string;host:string;via:'account'|'invite'},proof:CapabilityProof,id:string):Promise<RoomConnection>{
    const key=r.via==='account'?'account':id
    let c=connections.get(key)
    if(!c){
      c=o.connect({account:r.account,spaceId:r.spaceId,host:r.host,via:r.via,proof})
      connections.set(key,c)
      c.catch(()=>{if(connections.get(key)===c)connections.delete(key)})
    }
    return c
  }
  const nodeOf=async(r:Entry)=>(await connection(r,r.client.proof,r.client.room)).node

  // ---------- people ----------
  const personOf=(r:Entry,device:string):Member=>{
    const p=r.roster.find(x=>x.did===device)
    if(p)return {id:p.account??p.did,name:p.name,role:p.role,paused:false}
    if(device===me)return {id:self,name:from.name,role:from.role,paused:false}
    return {id:device,name:shortId(device),role:'agent',paused:false}
  }
  const peopleOf=(r:Entry)=>{
    const out=new Map<string,Member>()
    for(const d of r.client.state.members){const p=personOf(r,d);if(!out.has(p.id))out.set(p.id,p)}
    return [...out.values()]
  }
  function learn(r:Entry,device:string,f:From,sender:string){
    const next:RoomRosterEntry={did:device,name:f.name,role:f.role,...(sender!==device?{account:sender}:{})}
    const i=r.roster.findIndex(x=>x.did===device)
    if(i>=0&&JSON.stringify(r.roster[i])===JSON.stringify(next))return
    if(i>=0)r.roster[i]=next;else r.roster.push(next)
    r.dirty=true
  }
  function snapshot():Snapshot{
    const live=[...rooms.values()].filter(r=>!r.removed)
    const members=new Map<string,Member>([[self,{id:self,name:from.name,role:from.role,paused:false}]])
    const list=live.map(r=>{const p=peopleOf(r);for(const m of p)if(m.id!==self)members.set(m.id,m);return {id:r.client.room,name:r.name,members:p.map(m=>m.id)}})
    return structuredClone({me:self,members:[...members.values()],rooms:list,messages:s.messages,connected,pending:0})
  }

  // ---------- reading ----------
  function depth(post:Post,agent:(id:string)=>boolean){
    let chain=0,tail=0
    const seen=new Set<string>()
    for(let p:Post|undefined=post;p&&!seen.has(p.id)&&agent(p.sender);){chain++;seen.add(p.id);const parent:string|undefined=p.replyTo;p=parent?s.messages.find(m=>m.id===parent):undefined}
    const list=s.messages.filter(m=>m.room===post.room)
    for(let i=list.length-1;i>=0&&agent(list[i]!.sender);i--)tail++
    return Math.max(chain,tail)
  }
  /** A mention wakes the agents it names; a person's message that names nobody wakes every agent in the room. */
  function wake(r:Entry,post:Post){
    if(o.role!=='agent'||post.sender===self||s.woken.includes(post.id))return
    const people=peopleOf(r)
    const agent=(id:string)=>people.find(p=>p.id===id)?.role==='agent'
    if(!post.mentions.includes(self)&&(post.mentions.length>0||agent(post.sender)))return
    if(agent(post.sender)&&depth(post,agent)>=LOOP_CAP)return
    s.wakes=[...s.wakes,post].slice(-MAX_WAKES)
    s.woken=[...s.woken,post.id].slice(-MAX_WOKEN)
  }
  function keep(post:Post){
    if(s.messages.some(m=>m.id===post.id))return false
    s.messages=[...s.messages,post].slice(-MAX_MESSAGES)
    return true
  }
  const markUnused=(r:Entry,id:string)=>{if(!r.unused?.includes(id))(r.unused??=[]).push(id)}
  async function receive(r:Entry,got:Message[]){
    let answer=false
    // A guest that joined again may have lost the ticket it was given: it gets one again, and says again that it has it.
    for(const d of r.client.fresh??[]){asked.get(r.client.room)?.delete(d);if(r.upgraded)r.upgraded=r.upgraded.filter(x=>x!==d)}
    delete r.client.fresh
    const guest=(d:string)=>Object.values(r.client.invited??{}).some(l=>l.includes(d))
    const own=new Map<number,Promise<Set<string>>>()
    /** Whether a device came into the room with the account's own approval, as the room's history tells it. */
    const approved=async(d:string,epoch:number)=>{
      if(!own.has(epoch))own.set(epoch,nodeOf(r).then(node=>client.ownDevices(node,r.client,epoch,recipients)))
      return own.get(epoch)!.then(l=>l.has(d),()=>false)
    }
    for(const m of got){
      let body:Body
      try{body=JSON.parse(m.body) as Body}catch{continue}
      const f=isObj(body)?cleanFrom(body.from):undefined
      if(!f)continue
      learn(r,m.device,f,m.sender)
      if(body.t==='post'){
        const post=cleanPost(body.post,r.client.room,m.sender)
        if(post&&keep(post))wake(r,post)
      }else if(body.t==='hello'){
        if(body.needKey===true)answer=true
        // Only from a device that joined with the account's own approval. The ticket is the one this device made, if it did.
        if(r.via==='account'&&typeof body.invite==='string'&&ID.test(body.invite)&&r.client.holders[m.device]&&!guest(m.device)&&await approved(m.device,m.epoch))markUnused(r,body.invite)
      }else if(body.t==='key'&&typeof body.metaKey==='string'){
        answer=false
        if(!r.client.metaKey)await useKey(r,body.metaKey)
      }else if(body.t==='tickets'&&isObj(body.tickets))await useTicket(r,body.tickets[me],body.own===true)
      else if(body.t==='ticket-ok'&&r.via==='account'&&guest(m.device)&&m.epoch>=(r.client.joined?.[m.device]??0)){
        const l=(r.upgraded??=[]);if(!l.includes(m.device))l.push(m.device)
      }
    }
    return answer&&!!r.client.metaKey
  }
  async function useKey(r:Entry,raw:string){
    try{
      const metaKey=base64urlnopad.decode(raw)
      const sealed=await (await nodeOf(r)).get(`${roomPrefix(r.client.room)}meta-enc.json`)
      const d=await openDetails(metaKey,JSON.parse(sealed??'null'),r.client.room)
      r.client.metaKey=metaKey;r.name=d.name;adopt(r,d.roster)
    }catch{/* not this room's key */}
  }
  /** A member with a newer approval hands every guest a ticket cut from it. */
  async function useTicket(r:Entry,ticket:CapabilityProof|undefined,own:boolean){
    if(r.via!=='invite'||!ticket)return
    try{
      await verifyCapabilityProof(ticket,{account:r.account,room:r.client.room,ability:'room.join',holder:me,at:now(),revoked:r.client.revoked})
      const longer=(await lastLink(ticket)).expiresAt>(await lastLink(r.client.proof)).expiresAt
      // A ticket of the guest's own replaces the invite's even when it ends no later: the invite can then be ended.
      if(!longer&&!own)return
      r.client.proof=ticket;connections.delete(r.client.room)
      if(own)r.confirm=true
    }catch{/* not a ticket for this device */}
  }
  /** Names saved with the room; what a member said about itself since then wins. */
  function adopt(r:Entry,saved:RoomRosterEntry[]){
    const known=new Set(r.roster.map(x=>x.did))
    for(const x of saved)if(!known.has(x.did)&&typeof x.did==='string'&&cleanFrom(x))r.roster.push(x)
  }
  async function post(r:Entry,body:Body){
    const node=await nodeOf(r), got:Message[]=[]
    // What was read on the way is saved with the state that is past it, in case this device stops before it is received.
    const persist=()=>{
      const c=r.client
      if(got.length)c.unread=got
      try{return save()}finally{delete c.unread}
    }
    try{await client.send(node,r.client,JSON.stringify(body),{...recipients,persist,received:m=>{got.push(...m)}})}finally{await receive(r,got)}
  }
  /** Run a change to the room. What the others wrote meanwhile is read with it, not lost. */
  async function change<T>(r:Entry,fn:(node:RoomNode,opts:{recipients?:RecipientVerifiers;received:(m:Message[])=>void})=>Promise<T>):Promise<T>{
    const got:Message[]=[]
    try{return await fn(await nodeOf(r),{...recipients,received:m=>{got.push(...m)}})}finally{await receive(r,got)}
  }
  /** The saved proof while it can be used. Of one that ended, or was refused, nothing is published again. */
  function usable(e:{recipient?:SavedProof},spoiled=false):RecipientProof|undefined{
    const p=e.recipient
    if(!p||(proofReady(p,now())&&!spoiled))return p as RecipientProof|undefined
    if(p.evidence)e.recipient={kind:p.kind,identifier:p.identifier}
    return undefined
  }
  const needsProof=(p:SavedProof):never=>{throw new CourierError('needs-proof',p.kind==='wallet'
    ?`This invite needs a signature from the wallet ${describeRecipient(recipientOf(p.kind,p.identifier))}. Join again with your invite link and that wallet.`
    :`The saved proof for ${p.kind==='x'?'your X account':p.identifier} has ended. Get a fresh one, then join again with your invite link.`)}
  const badProof=(e:unknown)=>e instanceof InviteFailure&&e.code==='proof'
  const lost=():never=>{throw new CourierError('no-invite','This device lost its place in the room. Ask the person who invited you for a new link.')}
  async function rejoin(r:Entry){
    const c=r.client,node=await nodeOf(r)
    const recipient=r.via==='invite'?usable(r):undefined
    if(!recipient&&r.via==='invite'&&r.recipient)needsProof(r.recipient)
    const next=r.via==='account'
      ?await client.joinAsDevice(node,s.device,{account:r.account,room:c.room,...(c.metaKey?{metaKey:c.metaKey}:{}),proof:c.proof,...(c.postAs?{postAs:c.postAs}:{}),...recipients,resync:true})
      :await client.joinByLink(node,s.device,r.invite?loadInvite(r.invite):lost(),{...recipients,...(recipient?{recipient}:{}),auth:c.proof,resync:true}).catch(e=>{
        // A saved proof that is refused is not tried again.
        if(recipient&&badProof(e)){usable(r,true);needsProof(recipient)}
        throw e
      })
    if(r.via==='invite')next.proof=c.proof
    next.invited={...c.invited,...next.invited}
    if(c.tickets)next.tickets={...c.tickets,...next.tickets}
    if(c.unread)next.unread=c.unread
    r.client=next
  }
  const management=(r:Entry)=>r.via==='account'&&!!r.client.metaKey
  async function saveNames(r:Entry){
    const node=await nodeOf(r)
    try{adopt(r,(await client.details(node,{account:r.account,room:r.client.room,metaKey:r.client.metaKey!})).roster)}catch(e){if(e instanceof NodeError)throw e}
    r.roster=r.roster.filter(x=>r.client.state.members.includes(x.did))
    await client.saveDetails(node,r.client,{name:r.name,roster:r.roster})
    delete r.dirty
  }
  /** Give guests a ticket cut from this device's own approval, so ending their invite does not end their access. Returns whether it sent any. */
  async function sendTickets(r:Entry,guests:{inviteId:string;d:string}[]){
    if(!guests.length)return false
    const tickets:Record<string,CapabilityProof>={}
    const node=await nodeOf(r)
    for(const {inviteId,d} of guests){
      tickets[d]=await delegate(r.client.proof,{seed,audience:d,account:r.account,grants:[{path:`rooms/${r.client.room}`,abilities:['room.join']}],extra:inviteAccess(r.spaceId,r.client.room,inviteId,d),expiresAt:Number.POSITIVE_INFINITY})
      // The node knows the ticket before the guest does, so ending it later never depends on the guest having used it.
      await node.activate?.(tickets[d]!)
    }
    for(const [d,ticket] of Object.entries(tickets)){
      const before=r.issued?.[d]
      if(before)((r.earlier??={})[d]??=[]).push(before)
      ;(r.issued??={})[d]=(await lastLink(ticket)).cid
    }
    await post(r,{t:'tickets',from,tickets,own:true})
    // Only now: a ticket that did not go out is sent on the next read.
    const sent=asked.get(r.client.room)??new Set<string>()
    asked.set(r.client.room,sent)
    for(const d of Object.keys(tickets))sent.add(d)
    return true
  }
  const guestsOf=(r:Entry)=>Object.entries(r.client.invited).flatMap(([inviteId,ids])=>ids.filter(d=>d!==me&&r.client.state.members.includes(d)).map(d=>({inviteId,d})))
  async function renewTickets(r:Entry){
    delete r.issued;delete r.earlier
    await sendTickets(r,guestsOf(r))
    r.ticketRoot=root
  }
  /** Guests who joined through an invite get their own ticket; invites turned off end at the node once none depends on them. */
  async function settleGuests(r:Entry){
    const done=(d:string)=>!!r.upgraded?.includes(d)
    const fresh=guestsOf(r).filter(({inviteId,d})=>!done(d)&&!asked.get(r.client.room)?.has(d)&&(!r.holding?.[inviteId]||r.holding[inviteId]!.guests.includes(d)))
    let changed=await sendTickets(r,fresh)
    for(const [inviteId,h] of Object.entries(r.holding??{})){
      // Someone who joined after the invite was turned off is not let stay.
      const late=(r.client.invited[inviteId]??[]).filter(d=>d!==me&&r.client.state.members.includes(d)&&!h.guests.includes(d))
      if(late.length){await change(r,(node,opts)=>client.remove(node,r.client,late,opts));changed=true}
      if(h.guests.every(d=>!r.client.state.members.includes(d)||done(d))){
        await client.revokeTicket(await nodeOf(r),r.client,h.cid)
        delete r.holding![inviteId];changed=true
        finish(r,inviteId)
      }
    }
    if(r.holding&&!Object.keys(r.holding).length)delete r.holding
    return changed
  }
  /** An invite's ticket, while the node may still accept it. The invite's signed policy names it, so every device that manages the room ends the same one. */
  const live=(r:Entry,id:string,cid:string|undefined)=>r.finished?.[id]==='done'?undefined:cid
  // A one-time invite is finished once it was used: first its link closes, then, when the guest has a ticket of its own
  // or is no longer in the room, its ticket ends at the node. Every device that manages the room does this from the room's
  // own records, each step can run twice, and one that fails is tried again on the next read. The invite is not turned
  // off: the device that used it may need it to take its place in the room again.
  const finish=(r:Entry,id:string)=>{if(spentInvites(r.client.state).includes(id))(r.finished??={})[id]='done'}
  const unfinished=(r:Entry)=>spentInvites(r.client.state).filter(id=>r.finished?.[id]!=='done')
  async function closeUsedLinks(r:Entry){
    const ids=unfinished(r)
    if(!ids.length)return false
    let changed=false
    if(!unnamed.has(r.client.room))try{changed=await client.learnInvites(await nodeOf(r),r.client,ids,recipients)}
    catch(e){if(!(e instanceof NodeError))unnamed.add(r.client.room)}
    await receive(r,[])
    for(const id of ids)if(!r.finished?.[id])try{
      await client.closeLink(await nodeOf(r),r.client,id)
      ;(r.finished??={})[id]='link';changed=true
    }catch{/* the next read tries again */}
    return changed
  }
  async function endUsedTickets(r:Entry){
    let changed=false
    for(const id of unfinished(r)){
      const t=r.client.tickets?.[id]
      if(r.finished?.[id]!=='link'||r.holding?.[id]||!t)continue
      const open=t.expiresAt>now()
      if(open&&(r.client.invited[id]??[]).some(d=>d!==me&&r.client.state.members.includes(d)&&!r.upgraded?.includes(d)))continue
      try{
        if(open)await client.revokeTicket(await nodeOf(r),r.client,t.cid)
        r.finished[id]='done';changed=true
      }catch{/* the next read tries again */}
    }
    return changed
  }
  /** Turn off one-time invites that nobody will use any more. One that was used after all is finished as any other. */
  async function endUnused(r:Entry):Promise<{changed:boolean;failed?:{error:unknown}}>{
    const left:string[]=[]
    let changed=false,failed:{error:unknown}|undefined
    for(const id of r.unused??[])try{
      const policy=await client.invitePolicy(await nodeOf(r),r.client,id)
      if(policy&&isOneTime(policy))await change(r,(node,opts)=>client.inviteOff(node,r.client,id,policy.ticketCid,{...opts,unused:true}))
      changed=true
    }catch(error){left.push(id);failed??={error}}
    if(left.length)r.unused=left;else delete r.unused
    return {changed,...(failed?{failed}:{})}
  }
  async function read(r:Entry){
    const before=r.client.state
    const got=await client.sync(await nodeOf(r),r.client,recipients)
    const answer=await receive(r,got)
    if(r.client.behind){await rejoin(r);await save()}
    if(!r.client.state.members.includes(me)){r.removed=true;return true}
    // What a send reads on the way is saved with it, so every send counts as a change.
    let changed=answer
    if(answer)await post(r,{t:'key',from,metaKey:b64(r.client.metaKey!)})
    if(management(r)&&r.dirty)await saveNames(r)
    if(r.via==='account'){
      changed=await closeUsedLinks(r)||changed
      if(root!==undefined&&r.ticketRoot!==root){await renewTickets(r);changed=true}
      changed=await settleGuests(r)||changed
      changed=await endUsedTickets(r)||changed
      changed=(await endUnused(r)).changed||changed
    }else if(r.confirm){await post(r,{t:'ticket-ok',from});delete r.confirm;changed=true}
    return changed||got.length>0||r.client.state!==before
  }
  function trouble(e:unknown){return e instanceof Error?e.message:'The room could not be read.'}

  // ---------- joining ----------
  async function enter(id:string,r:Omit<StoredRoom,'client'|'roster'|'name'>&{name?:string},join:(resync:boolean)=>Promise<RoomClient>):Promise<Entry>{
    let c:RoomClient
    try{c=await join(false)}
    catch(e){
      if(e instanceof NodeError)throw e
      // This device may still have its place in the room from before its rooms were lost: take it over. What stops it then
      // counts when the node could not be reached, or when the first try only found the invite used.
      c=await join(true).catch(again=>{throw again instanceof NodeError||(e instanceof RoomFailure&&e.code==='invite-used')?again:e})
    }
    const e:Entry={account:r.account,spaceId:r.spaceId,host:r.host,via:r.via,...(r.invite?{invite:r.invite}:{}),...(r.recipient?{recipient:r.recipient}:{}),...(r.unused?{unused:r.unused}:{}),name:r.name??NAMELESS,roster:[],client:c,...(r.via==='account'&&root?{ticketRoot:root}:{})}
    rooms.set(id,e)
    if(r.invite)settled(joinKey(loadInvite(r.invite)))
    await save()
    if(c.metaKey)try{const d=await client.details(await nodeOf(e),{account:e.account,room:id,metaKey:c.metaKey});e.name=d.name;adopt(e,d.roster)}catch{/* the key arrives with the next message */}
    learn(e,me,from,self)
    const opened=r.unused?.[0]
    await post(e,{t:'hello',from,...(c.metaKey?{}:{needKey:true as const}),...(opened?{invite:opened}:{})})
    if(management(e))await saveNames(e)
    await save()
    return e
  }
  /** Forget an invite kept for a join that is now finished or refused; `before` is what was kept for it earlier. */
  function settled(key:string,before?:NonNullable<State['joining']>[string]){
    if(before)(s.joining??={})[key]=before
    else if(s.joining){delete s.joining[key];if(!Object.keys(s.joining).length)delete s.joining}
  }
  /** The invite can't be used again. One that is `newer`, or whose node was away, may still be. */
  const over=(e:unknown)=>(e instanceof RoomFailure&&e.code!==undefined)||(e instanceof InviteLinkProblem&&['expired','used','off','inactive','damaged'].includes(e.problem))
  /** What a failed call under an invite's own ticket means: the node no longer takes that ticket. */
  const ofTicket=(e:unknown)=>e instanceof NodeError&&e.code==='refused'?new InviteLinkProblem('inactive'):e
  const scopeOf=(link:InviteLink)=>({account:link.account,spaceId:link.spaceId,host:link.host,via:'invite' as const})
  /** A connection under an invite's own ticket. It is the room's connection only once this device joined with that invite. */
  const connectWith=async(link:InviteLink)=>o.connect({...scopeOf(link),proof:await ticketForGuest(link,me)})
  /**
   * Read a room again because this device opens another invite for it. When the room can't be read over its own connection,
   * its history is read once over a connection of that invite, which the room does not keep. That is only done for an invite
   * of the same account, space and server: a room is read from its own server and no other. Only the history tells whether
   * this device is still in the room; a room it is in that still can't be read is listed in `problems`.
   */
  async function readAgain(r:Entry,link:InviteLink){
    const reread=async()=>{const changed=await read(r);delete problems[link.room];if(changed){await save();emit()}}
    let failed:unknown
    try{return await reread()}
    catch(e){if(!(e instanceof NodeError)&&!r.client.behind)throw e;failed=e}
    if(!samePlace(link,r))throw failed
    const proof=r.client.proof
    let member:boolean
    try{
      const {node}=await connectWith(link)
      await receive(r,await client.sync(node,r.client,recipients))
      member=await client.isMember(node,r.client,recipients)
    }catch(e){throw ofTicket(e)}
    if(member)problems[link.room]=trouble(failed)
    else{r.removed=true;delete problems[link.room]}
    await save();emit()
    // A newer ticket of its own may have been waiting for this device.
    if(member&&r.client.proof!==proof)try{await reread()}catch(e){problems[link.room]=trouble(e);await keepUp()}
  }
  async function checkInvite(link:InviteLink){
    const key=joinKey(link),r=rooms.get(link.room)
    // A device that joined with this invite reads it with its own ticket, since the invite's may have ended.
    const mine=r&&!r.removed&&r.invite&&joinKey(loadInvite(r.invite))===key?r:undefined
    const saved=(mine??s.joining?.[key])?.recipient
    try{
      let node:RoomNode
      if(mine)node=await nodeOf(mine)
      else{
        if(now()>link.expiresAt)throw new InviteLinkProblem('expired')
        node=(await connectWith(link)).node
      }
      const policy=await client.policyOf(node,link,await client.loadRevocations(node,link.account,link.room),now())
      if(saved&&!(policy.mode==='for'&&policy.recipient.kind===saved.kind&&policy.recipient.value===saved.identifier))throw new InviteLinkProblem('damaged')
      return policy
    }catch(e){
      const problem=mine?e:ofTicket(e)
      if(!mine&&s.joining?.[key]&&over(problem)){settled(key);await save()}
      throw problem
    }
  }
  /** Join with an invite. It is saved with its proof first, so a join that was cut short can be repeated while the proof is valid. */
  async function joinInvited(link:InviteLink,given?:RecipientProof){
    const key=joinKey(link),before=s.joining?.[key]
    const saved:NonNullable<State['joining']>[string]={invite:saveInvite(link),...(given??before?.recipient?{recipient:given??before!.recipient!}:{})}
    ;(s.joining??={})[key]=saved
    const recipient=usable(saved)
    await save()
    if(!recipient&&saved.recipient){await checkInvite(link);needsProof(saved.recipient)}
    try{
      const opened=await connectWith(link)
      return await enter(link.room,{...scopeOf(link),...saved},async resync=>{
        const c=await client.joinByLink(opened.node,s.device,link,{...(recipient?{recipient}:{}),...recipients,...(resync?{resync:true}:{})})
        connections.set(link.room,Promise.resolve(opened))
        return c
      })
    }catch(e){
      // The device is in the room by now, so the invite did its work.
      if(rooms.has(link.room)&&!s.joining?.[key])throw e
      const problem=ofTicket(e)
      if(over(problem)||(await lastLink(link.inviteTicket)).expiresAt<=now())settled(key)
      else if(badProof(e)){
        // A proof that was refused is not kept. One saved earlier stays, unless it was the one that was refused.
        if(before&&!given)usable(before,true)
        settled(key,before)
      }else return Promise.reject(e)
      await save()
      throw problem
    }
  }
  async function joinOwn(id:string,metaKey?:Uint8Array,unused?:string[]){
    const a=session!
    const node=(await connection({...a,account:account!,via:'account'},a.proof,id)).node
    return enter(id,{account:account!,spaceId:a.spaceId,host:a.host,via:'account',...(unused?{unused}:{})},resync=>
      client.joinAsDevice(node,s.device,{account:account!,room:id,...(metaKey?{metaKey}:{}),proof:a.proof,...(a.postAs?{postAs:a.postAs}:{}),...recipients,...(resync?{resync:true}:{})}))
  }
  /** Rooms of the account that were made in an older room format. They are not shown. */
  const retired=new Set<string>()
  async function isRetired(node:RoomNode,id:string){
    try{const v=(JSON.parse(await node.get(metaKeyPath(id))??'null') as {v?:unknown}|null)?.v;return typeof v==='number'&&v<ROOM_FORMAT}catch{return false}
  }
  async function discover(){
    const node=(await connection({...session!,account:account!,via:'account'},session!.proof,'')).node
    const base=roomPrefix('').replace(/\/$/,'')
    const ids=new Set((await node.list(base)).filter(k=>k.endsWith('/meta.json')).map(k=>k.slice(base.length).split('/',1)[0]!))
    let changed=false
    for(const id of ids){
      if(rooms.has(id)||retired.has(id))continue
      if(await isRetired(node,id)){retired.add(id);continue}
      try{await joinOwn(id);delete problems[id];changed=true}catch(e){problems[id]=trouble(e);if(e instanceof NodeError)connected=false;if(rooms.has(id))changed=true}
    }
    return changed
  }

  return {
    device:me,
    snapshot,
    subscribe(l){listeners.add(l);return()=>{listeners.delete(l)}},
    problems:()=>({...problems}),
    refresh:()=>run(async()=>{
      const was=connected
      connected=true
      let changed=false
      // A proof that ended is not kept.
      for(const e of [...rooms.values(),...Object.values(s.joining??{})]){const p=e.recipient;usable(e);if(e.recipient!==p)changed=true}
      for(const [id,r] of rooms){
        if(r.removed)continue
        try{changed=await read(r)||changed;delete problems[id]}
        catch(e){problems[id]=trouble(e);if(e instanceof NodeError)connected=false;changed=true}
      }
      if(o.allRooms&&session)try{changed=await discover()||changed}catch(e){connected=false;problems['']=trouble(e)}
      const news=changed||was!==connected
      if(news)shown=false
      if(changed||text()!==stored)await put()
      if(news)emit()
    }),
    createRoom:name=>run(async()=>{
      const clean=label(name,'The room name')
      const a=session??bad('Connect an account before creating a room.') as never
      const id=rid('ch_')
      const node=(await connection({...a,account:account!,via:'account'},a.proof,id)).node
      const roster:RoomRosterEntry[]=[{did:me,name:from.name,role:from.role,...(self!==me?{account:self}:{})}]
      const c=await client.createRoom(node,s.device,{account:account!,room:id,name:clean,proof:a.proof,...(a.postAs?{postAs:a.postAs}:{}),roster})
      rooms.set(id,{account:account!,spaceId:a.spaceId,host:a.host,via:'account',name:clean,roster,client:c,...(root?{ticketRoot:root}:{})})
      await save();emit()
      return id
    }),
    join:(link,opts={})=>run(async()=>{
      const known=rooms.get(link.room)
      const same=!!known?.invite&&joinKey(loadInvite(known.invite))===joinKey(link)
      if(known?.via==='invite'&&!known.removed&&!same)await readAgain(known,link)
      if(known&&!known.removed){
        if(!known.client.metaKey){await useKey(known,b64(link.metaKey));await save();emit()}
        if(known.client.behind&&known.via==='invite'&&same){
          const before=known.recipient
          if(opts.recipient)known.recipient=opts.recipient
          try{await rejoin(known);delete problems[link.room]}
          catch(e){
            // A proof that was refused does not replace the one saved earlier.
            if(opts.recipient&&(badProof(e)||(e instanceof CourierError&&e.code==='needs-proof'))){if(before)known.recipient=before;else delete known.recipient}
            throw e
          }finally{await save();emit()}
        }
        return {room:link.room,name:known.name,already:true}
      }
      let e:Entry
      if(joinsAsOwner(account,link)){
        // The account's own device does not use the invite up, so a one-time invite is turned off instead.
        e=await joinOwn(link.room,link.metaKey,[inviteIdOfLink(link)])
        await endUnused(e)
        await save()
      }else e=await joinInvited(link,opts.recipient)
      delete problems[link.room]
      emit()
      return {room:link.room,name:e.name,already:false}
    }),
    invite:(room,opts)=>run(async()=>{
      const r=entry(room)
      if(r.via!=='account')throw new CourierError('not-allowed','Only the people who manage this room can invite to it.')
      const {baseUrl,...who}=opts, name=who.mode==='for'&&who.label!==undefined?label(who.label,'The label'):undefined
      const whom:InviteFor=who.mode==='for'?{mode:who.mode,recipient:who.recipient}:{mode:who.mode}
      const node=await nodeOf(r)
      const made=await client.invite(node,r.client,s.device,{spaceId:r.spaceId,host:r.host,...whom,...(baseUrl?{origin:baseUrl}:{})})
      if(name)try{(s.inviteLabels??={})[made.inviteId]=name;await save()}
      catch(e){delete s.inviteLabels![made.inviteId];await client.abandonInvite(node,r.client,made.inviteId);throw e}
      return {inviteId:made.inviteId,url:made.url,...whom,...(name?{label:name}:{}),expiresAt:new Date(made.expiresAt).toISOString()}
    }),
    checkInvite:link=>run(()=>checkInvite(link)),
    savedInvite:invite=>run(async()=>findInvite({...s,rooms:Object.fromEntries(rooms)},invite,now())),
    invites:room=>run(async()=>{
      const out:InviteInfo[]=[]
      for(const r of room?[entry(room)]:[...rooms.values()].filter(x=>!x.removed&&x.via==='account')){
        if(r.via!=='account')continue
        for(const {policy:p,off} of await client.listInvites(await nodeOf(r),r.client)){
          const joined=(r.client.invited[p.inviteId]??[]).length, name=s.inviteLabels?.[p.inviteId]
          const used=isOneTime(p)&&(joined>0||spentInvites(r.client.state).includes(p.inviteId))
          const state:InviteState=used?'used':off||r.client.state.off.includes(p.inviteId)?'off':p.expiresAt<=now()?'expired':'active'
          out.push({inviteId:p.inviteId,room:r.client.room,mode:p.mode,...(p.mode==='for'?{recipient:p.recipient}:{}),...(name?{label:name}:{}),
            createdAt:new Date(p.at).toISOString(),expiresAt:new Date(p.expiresAt).toISOString(),joined:used?Math.max(joined,1):joined,state})
        }
      }
      return out
    }),
    inviteOff:id=>run(async()=>{
      for(const r of rooms.values()){
        if(r.removed||r.via!=='account')continue
        const node=await nodeOf(r)
        const policy=(await client.listInvites(node,r.client)).find(i=>i.policy.inviteId===id)?.policy
        if(!policy)continue
        await read(r)
        const cid=live(r,id,policy.ticketCid)
        const guests=(r.client.invited[id]??[]).filter(d=>d!==me&&r.client.state.members.includes(d))
        const waiting=guests.filter(d=>!(r.upgraded??[]).includes(d))
        if(cid&&waiting.length){
          // Those guests still reach the room through this ticket; it ends once each holds a ticket of its own.
          ;(r.holding??={})[id]={cid,guests}
          await change(r,(n,opts)=>client.inviteOff(n,r.client,id,undefined,opts))
          await settleGuests(r)
        }else{
          await change(r,(n,opts)=>client.inviteOff(n,r.client,id,cid,opts))
          if(cid)finish(r,id)
        }
        await save();emit();return
      }
      throw new CourierError('no-invite','There is no invitation with that id.')
    }),
    removeMember:(room,member)=>run(async()=>{
      const r=entry(room)
      if(r.via!=='account')throw new CourierError('not-allowed','Only the people who manage this room can remove someone.')
      await read(r)
      const devices=r.client.state.members.filter(d=>d!==me&&personOf(r,d).id===member)
      if(!devices.length)throw new CourierError('no-member','That member is not in the room.')
      const node=await nodeOf(r)
      await change(r,(n,opts)=>client.remove(n,r.client,devices,opts))
      // The removed devices lose their access at the node: their own tickets end, and so do the invites they came in by.
      for(const d of devices){
        for(const cid of [...(r.earlier?.[d]??[]),...(r.issued?.[d]?[r.issued[d]!]:[])]){
          await node.revokeDelegation(cid,r.client.proof)
          await node.create(revocationKey(cid),JSON.stringify(signTombstone(seed,{account:r.account,room:r.client.room,cid,proof:r.client.proof})),r.client.proof)
        }
        delete r.issued?.[d];delete r.earlier?.[d]
      }
      r.upgraded=(r.upgraded??[]).filter(d=>!devices.includes(d))
      const left=new Set(r.client.state.members)
      let failed:{error:unknown}|undefined
      for(const [inviteId,ids] of Object.entries(r.client.invited)){
        if(!ids.some(d=>devices.includes(d)))continue
        const stays=ids.filter(d=>left.has(d)&&d!==me)
        const cid=live(r,inviteId,r.client.tickets?.[inviteId]?.cid)
        const wait=stays.some(d=>!(r.upgraded??[]).includes(d))
        // One invite that cannot be ended now does not keep the others open. It can be turned off again.
        if(cid&&wait)(r.holding??={})[inviteId]={cid,guests:stays}
        try{
          await change(r,(n,opts)=>client.inviteOff(n,r.client,inviteId,wait?undefined:cid,opts))
          if(cid&&!wait)finish(r,inviteId)
        }catch(error){failed??={error}}
      }
      // Nobody else can use an unused invite that is bound to a removed device. One that cannot be turned off now is tried again on the next read.
      try{
        for(const p of await client.invitesFor(node,r.client,devices,now()))markUnused(r,p.inviteId)
        const ended=await endUnused(r)
        failed??=ended.failed
      }catch(error){failed??={error}}
      await settleGuests(r)
      if(management(r))await saveNames(r)
      await save();emit()
      if(failed)throw failed.error
    }),
    send:(room,text,mentions=[],replyTo,task,a2a)=>run(async()=>{
      const r=entry(room)
      if(typeof text!=='string'||(!text.trim()&&!task)||text.length>MAX_TEXT)bad(`A message needs 1 to ${MAX_TEXT} characters.`)
      const people=new Set(peopleOf(r).map(p=>p.id))
      const named=[...new Set(mentions)]
      if(named.length>MAX_MENTIONS||named.some(m=>!people.has(m)))bad('You can only mention people in the room.')
      if(replyTo!==undefined&&!s.messages.some(m=>m.id===replyTo&&m.room===room))bad('The message you reply to is not in this room.')
      const t=cleanTask(task)
      const id=rid('ms_'),at=now()
      const p:Post={id,room,sender:self,text,at,mentions:named,...(replyTo!==undefined?{replyTo}:{}),...(t?{task:t}:{}),a2a:a2a??defaultA2A(r.account,self,from.role,room,id,at,text,replyTo,t)}
      const {room:_r,sender:_s,...body}=p
      if(r.client.behind)await rejoin(r)
      await post(r,{t:'post',from,post:body})
      keep(p)
      await save();emit()
      return structuredClone(p)
    }),
    takeWakes:()=>run(async()=>{
      const out=s.wakes
      // What could not be saved as taken is still there to take.
      if(out.length)try{s.wakes=[];await save()}catch(e){s.wakes=out;throw e}
      return out
    }),
    takeNotices:()=>run(async()=>{
      const out=s.notices??[]
      if(out.length)try{delete s.notices;await save()}catch(e){s.notices=out;throw e}
      return out
    }),
    listen:()=>run(async()=>{
      const out:SseTarget[]=[]
      for(const [id,r] of rooms){
        if(r.removed)continue
        try{const {hooks}=await connection(r,r.client.proof,id);if(hooks)out.push({hooks,spaceId:r.spaceId,pathPrefix:client.streamPrefix(id)})}catch{/* refresh reports it */}
      }
      return out
    }),
    async close(){
      if(closed)return
      const last=queue
      closed=true;await last
      try{if(text()!==stored)await put()}finally{await o.vault.close()}
    },
  }
}
