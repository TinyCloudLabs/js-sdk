// Courier engine (milestone 1, vault v3). Every member, including the owner, seals MLS
// application posts and appends them directly to the channel's Delivery log, keyed by
// (channel, epoch, sender, per-sender seq from 0). Every member drains the log directly; the
// owner is never a relay. The owner remains the only MLS committer: commits, welcomes (with the
// per-channel access ticket), metadata and revocation travel on an ordered, signed, per-device
// control log in the agent's inbox. Agents publish signed key package batches in their outbox.
// Access tickets are renewed by the owner (near expiry, or found inactive on the host at boot /
// periodic sweep) via a durable intent: issue with `replace`, deliver a signed 'ticket' frame, then
// retire the superseded grant once that frame is confirmed by the node.
// No network access happens before the transport is Connected (has access + delivery).
import * as mls from './mls.js'
import type {DelegatedAdmitAuth, InvitePolicy} from './mls.js'
import {ROOT, type CreatedInvite, type InviteInfo, type InviteMode} from './contract.js'
import type {Transport,Vault,Workspace,Snapshot,Post,Member,Room} from './contract.js'
import {AUTH, INVITES, STREAM, type AdmitterHandle, type Connected, type Ticket, type Cursor, type LogItem, type HooksLike} from './ports.js'
import {EXT} from '../keys.js'
import {commitKey} from './delivery.js'
import {importHistoryArchive} from './history.js'
import {backedUpVault, freshBackedUpVault, SUPERSEDED_MESSAGE, type BackupSyncOptions} from './backup.js'
import {
  buildInviteUrl, claimGuests, createInviteJson, INVITE_LIFETIME_MS,
  inviteAdmittedKey, inviteClaimKey, inviteClaimsPrefix, invitePolicyKey, inviteStatusKey, inviteWelcomeKey, listInviteKeys, newClaimKeyPair,
  guestName, guestRole, parseVerifiedRecipient, readInviteJson, signInviteAdmitted, signInviteStatus, signInviteWelcome,
  verifyInviteAdmitted, verifyInviteStatus, verifyJoinClaim, verifyRecipientBinding,
  type ClaimInviteResult, type DelegatedCommitRecord, type EmailProofVerifier,
  type InviteAdmittedRecord, type InviteWelcomeRecord,
} from './invites.js'

type Device=Awaited<ReturnType<typeof mls.device>>
type Group=Awaited<ReturnType<typeof mls.createGroup>>
type Write={key:string;value:string}
type Task=NonNullable<Post['task']>
export type ErrorCode='invalid-input'|'not-found'|'forbidden'|'exhausted'|'revoked'|'paused'|'closed'|'not-ready'|'conflict'|'corrupt-vault'|'superseded'
export class CourierError extends Error{
 constructor(readonly code:ErrorCode,message:string){super(message);this.name='CourierError'}
}
/** Network failure: retried later, never treated as corrupt data. */
class Retry extends Error{}
async function net<T>(fn:()=>Promise<T>):Promise<T>{
 try{return await fn()}catch(e){if(e instanceof Retry)throw e;throw new Retry('network unavailable')}
}

export interface SseTarget{hooks:HooksLike;spaceId:string;pathPrefix:string}
export interface Agent{
 id:string;
 invitation():string;
 snapshot():Snapshot;
 subscribe(listener:(s:Snapshot)=>void):()=>void;
 refresh():Promise<void>;
 send(channel:string,text:string,mentions:string[],replyTo?:string,task?:Post['task'],a2a?:unknown):Promise<void>;
 takeWakes():Promise<Post[]>;
 listen?(hint:()=>void):()=>void;
 tickets?():Record<string,Ticket>;
 sseTargets?():Promise<SseTarget[]>;
 /** Stops the agent. Resolves once its vault is closed (and, with backups, the last change is backed up). */
 close():Promise<void>;
}
export interface OwnerWorkspace extends Workspace{
 renameRoom(room:string,name:string):Promise<void>;
 createInvite(room:string,opts?:{mode?:InviteMode;recipient?:string;baseUrl?:string;role?:'human'|'agent'}):Promise<CreatedInvite>;
 setAgents(room:string,agents:string[]):Promise<void>;
 listInvites(room?:string):InviteInfo[];
 revokeInvite(inviteId:string):Promise<void>;
 importHistory(archive:{rooms:Room[];messages:Post[]}):Promise<void>;
 takeWakes():Promise<Post[]>;
}

// ---- limits and validation -------------------------------------------------
const V=4
const AGENT_PACKAGES=12
const LOW_PACKAGES=6
const MAX_HELD_PACKAGES=64
const BASE_MS=2000
const MAX_BACKOFF_MS=30000
const MAX_TEXT=16000
const MAX_MENTIONS=32
const MAX_MESSAGES=5000
const MAX_WOKEN=4000
const MAX_WAKES=1000
const MAX_PENDING=256
const MAX_CTL=4096
const LOOP_CAP=5
const RENEW_BEFORE_MS=24*3600_000 // renew a channel ticket once less than this remains
const RENEW_GAP_MS=3600_000       // never renew the same (channel, agent) for expiry more often than this
const EXPIRED_MS=5*60_000         // a ticket this close to expiry is treated as already lapsed
const CHECK_MS=15*60_000          // host status sweep of held tickets (forced on boot)
const CHECK_RETRY_MS=60_000       // after a transient failure
const OWNER_ADMIT_GRACE_MS=5*60_000   // the owner admits a claim itself once a live admitter agent has left it this long
const ADMIT_CLOCK_MS=5*60_000         // clock difference allowed between an admitter and the link's start and end
const MAX_ROOM_MEMBERS=64          // members per room, the owner included; joins wait while a room is full
const LOOKAHEAD=64                // control frames scanned for a replacement ticket
export const TASK_STATES=['submitted','working','input-required','completed','canceled','failed','rejected','auth-required','unknown'] as const
const DID=/^did:key:z[1-9A-HJ-NP-Za-km-z]{16,128}$/
const SESSION=/^did:[a-z0-9]{1,16}:[A-Za-z0-9._:%-]{1,256}$/
const ID=/^[A-Za-z0-9_-]{8,64}$/
const TASK_ID=/^[A-Za-z0-9_.:-]{1,128}$/
const INVITE_KIND='courier-agent-invitation'

const isStr=(x:unknown):x is string=>typeof x==='string'
const isObj=(x:unknown):x is Record<string,unknown>=>typeof x==='object'&&x!==null&&!Array.isArray(x)
const clone=<T>(x:T):T=>structuredClone(x)
const unique=(xs:string[])=>[...new Set(xs)]
const sameSet=(a:string[],b:string[])=>a.length===b.length&&a.every(x=>b.includes(x))
function rid(prefix:string){
 const b=new Uint8Array(12);globalThis.crypto.getRandomValues(b)
 return prefix+Array.from(b,x=>x.toString(16).padStart(2,'0')).join('')
}
function cleanLabel(x:unknown,what:string):string{
 if(!isStr(x))throw new CourierError('invalid-input',what+' must be a string')
 const v=x.trim()
 if(!v||v.length>80||/[\u0000-\u001f\u007f]/.test(v))throw new CourierError('invalid-input',what+' must be 1-80 printable characters')
 return v
}
function parseJson(s:string):unknown{try{return JSON.parse(s)}catch{return undefined}}
/**
 * The time an admitter recorded for an admission, checked against the link's lifetime (`createdAt` when known, and
 * `expiresAt`), with ADMIT_CLOCK_MS either side. `missing`: none recorded; `outside`: a time the link did not cover.
 */
function admissionTime(raw:unknown,expiresAt:unknown,createdAt?:number):number|'missing'|'outside'{
 if(raw===undefined)return 'missing'
 if(!Number.isSafeInteger(raw)||(raw as number)<=0)return 'outside'
 const at=raw as number
 const end=isStr(expiresAt)?Date.parse(expiresAt):NaN
 if(!Number.isFinite(end)||at>end+ADMIT_CLOCK_MS)return 'outside'
 if(createdAt!==undefined&&Number.isFinite(createdAt)&&at<createdAt-ADMIT_CLOCK_MS)return 'outside'
 return at
}
function connectedOf(t:Transport):Connected|undefined{
 const c=t as Partial<Connected>
 return isObj(c.access)&&isObj(c.delivery)?t as Connected:undefined
}

// ---- control log layout ------------------------------------------------------
const inbox=(id:string)=>ROOT+'devices/'+id+'/in/'
const outbox=(id:string)=>ROOT+'devices/'+id+'/out/'
const seqKey=(n:number)=>String(n).padStart(12,'0')
function seqSet(prefix:string,keys:string[]):Set<number>{
 const out=new Set<number>()
 for(const k of keys){
  if(!k.startsWith(prefix))continue
  const rest=k.slice(prefix.length)
  if(/^\d{12}$/.test(rest))out.add(Number(rest))
 }
 return out
}

// ---- signed control frames ---------------------------------------------------
type OwnerBody=
 |{kind:'welcome';channel:string;welcome:string;ticket:Ticket}
 |{kind:'ticket';channel:string;ticket:Ticket}  // replacement access ticket for a channel already joined
 |{kind:'commit';channel:string;epoch:number;commit:string}
 |{kind:'meta';channel:string;epoch:number;packet:string}
 |{kind:'invite-auth';inviteId:string;channel:string;policy:InvitePolicy;admitterTicket:Ticket}
 |{kind:'invite-off';inviteId:string}
 |{kind:'removed';channel:string}
 |{kind:'revoked'}
type AgentBody={kind:'packages';packages:string[]}
type Head={from:string;to:string;dir:'in'|'out';seq:number}

const channelTicketKey=(channel:string,guest:string,seq:number)=>`${STREAM}${channel}/tickets/${guest}/${String(seq).padStart(12,'0')}`
const channelTicketAckKey=(channel:string,guest:string,cid:string)=>`${STREAM}${channel}/${guest}/ticket-ack/${cid}`
const ticketAckCanon=(channel:string,guest:string,cid:string)=>JSON.stringify(['xyz.tinycloud.courier/mls/v1/ticket-ack',channel,guest,cid])
interface OwnerChannelCommitRecord{v:1;kind:'owner-commit';channel:string;epoch:number;from:string;commit:string;metaEpoch?:number;metaPacket?:string;sig:string}
const ownerCommitCanon=(r:Omit<OwnerChannelCommitRecord,'sig'>)=>JSON.stringify(['xyz.tinycloud.courier/mls/v1/owner-commit',r.channel,r.epoch,r.from,r.commit,r.metaEpoch??null,r.metaPacket??null])
async function signOwnerCommitRecord(me:Device,fields:Omit<OwnerChannelCommitRecord,'v'|'kind'|'from'|'sig'>):Promise<OwnerChannelCommitRecord>{
 const body:Omit<OwnerChannelCommitRecord,'sig'>={v:1,kind:'owner-commit',from:me.id,...fields}
 return {...body,sig:await mls.sign(me,ownerCommitCanon(body))}
}
async function verifyOwnerCommitRecord(raw:unknown,owner:string,channel:string):Promise<OwnerChannelCommitRecord|undefined>{
 if(!isObj(raw)||raw.v!==1||raw.kind!=='owner-commit'||raw.channel!==channel||raw.from!==owner||!Number.isSafeInteger(raw.epoch)||!isStr(raw.commit)||!isStr(raw.sig))return undefined
 const metaEpoch=raw.metaEpoch===undefined?undefined:Number.isSafeInteger(raw.metaEpoch)?raw.metaEpoch as number:null
 const metaPacket=raw.metaPacket===undefined?undefined:isStr(raw.metaPacket)?raw.metaPacket:null
 if(metaEpoch===null||metaPacket===null)return undefined
 const body:Omit<OwnerChannelCommitRecord,'sig'>={v:1,kind:'owner-commit',channel,epoch:raw.epoch as number,from:owner,commit:raw.commit,...(metaEpoch!==undefined?{metaEpoch}:{}),...(metaPacket!==undefined?{metaPacket}:{})}
 if(!(await mls.verify(owner,ownerCommitCanon(body),raw.sig)))return undefined
 return {...body,sig:raw.sig}
}
const MAX_A2A_BYTES=128*1024

async function encodeFrame(me:Device,head:Head,body:OwnerBody|AgentBody):Promise<string>{
 const p=JSON.stringify({v:V,...head,body})
 return JSON.stringify({p,s:await mls.sign(me,p)})
}
/** Verifies signer, recipient, direction and sequence. There is no trust-on-first-use. */
async function decodeFrame(value:string,head:Head):Promise<Record<string,unknown>|undefined>{
 const outer=parseJson(value)
 if(!isObj(outer)||!isStr(outer.p)||!isStr(outer.s))return undefined
 const f=parseJson(outer.p)
 if(!isObj(f)||f.v!==V||f.from!==head.from||f.to!==head.to||f.dir!==head.dir||f.seq!==head.seq||!isObj(f.body))return undefined
 if(!(await mls.verify(head.from,outer.p,outer.s)))return undefined
 return f.body
}
function parseTicket(x:unknown,channel:string):Ticket|undefined{
 if(!isObj(x))return undefined
 const {cid,subject,expires,wire}=x
 if(!isStr(cid)||!isStr(subject)||!isStr(wire)||x.channel!==channel||!Number.isSafeInteger(expires))return undefined
 if(cid.length>512||subject.length>512||wire.length>65536)return undefined
 return {cid,channel,subject,expires:expires as number,wire}
}
function checkOwnerBody(b:Record<string,unknown>):OwnerBody|undefined{
 const ch=b.channel
 switch(b.kind){
  case 'revoked':return {kind:'revoked'}
  case 'invite-off':return isStr(b.inviteId)?{kind:'invite-off',inviteId:b.inviteId}:undefined
  case 'removed':return isStr(ch)?{kind:'removed',channel:ch}:undefined
  case 'commit':return isStr(ch)&&isStr(b.commit)&&Number.isSafeInteger(b.epoch)?{kind:'commit',channel:ch,epoch:b.epoch as number,commit:b.commit}:undefined
  case 'welcome':{
   if(!isStr(ch)||!isStr(b.welcome))return undefined
   const ticket=parseTicket(b.ticket,ch)
   return ticket&&{kind:'welcome',channel:ch,welcome:b.welcome,ticket}
  }
  case 'ticket':{
   if(!isStr(ch))return undefined
   const ticket=parseTicket(b.ticket,ch)
   return ticket&&{kind:'ticket',channel:ch,ticket}
  }
  case 'meta':return isStr(ch)&&isStr(b.packet)&&b.packet.length<1<<20&&Number.isSafeInteger(b.epoch)?{kind:'meta',channel:ch,epoch:b.epoch as number,packet:b.packet}:undefined
  case 'invite-auth':{
   if(!isStr(ch)||!isStr(b.inviteId)||!isObj(b.policy))return undefined
   const ticket=parseTicket(b.admitterTicket,ch)
   return ticket&&{kind:'invite-auth',inviteId:b.inviteId,channel:ch,policy:b.policy as unknown as InvitePolicy,admitterTicket:ticket}
  }
  default:return undefined
 }
}

// ---- post validation (shared, applied by every receiver) -------------------
function parseTask(x:unknown):Task|undefined|false{
 if(x===undefined)return undefined
 if(!isObj(x)||!isStr(x.id)||!TASK_ID.test(x.id)||!isStr(x.contextId)||!TASK_ID.test(x.contextId))return false
 if(!(TASK_STATES as readonly unknown[]).includes(x.state))return false
 const task:Task={id:x.id,state:x.state as string,contextId:x.contextId}
 if(x.artifacts!==undefined){
  if(!Array.isArray(x.artifacts)||x.artifacts.length>16)return false
  const arts:{name:string;text:string}[]=[]
  for(const a of x.artifacts){
   if(!isObj(a)||!isStr(a.name)||a.name.length>200||!isStr(a.text)||a.text.length>64000)return false
   arts.push({name:a.name,text:a.text})
  }
  task.artifacts=arts
 }
 return task
}
function defaultA2AForPost(
 owner:string,
 sender:string,
 role:'ROLE_USER'|'ROLE_AGENT',
 channel:string,
 postId:string,
 at:number,
 text:string,
 replyTo?:string,
 task?:Post['task'],
):Record<string,unknown>{
 if(task){
  const norm=task.state.trim().toUpperCase().replace(/-/g,'_')
  const state=norm.startsWith('TASK_STATE_')?norm:`TASK_STATE_${norm}`
  return {
   id:task.id,
   contextId:task.contextId||channel,
   status:{
    state,
    timestamp:new Date(at).toISOString(),
    message:{
     messageId:postId,
     contextId:task.contextId||channel,
     taskId:task.id,
     role,
     parts:[{text:text||state,mediaType:'text/plain'}],
    },
   },
   ...(task.artifacts?.length?{
    artifacts:task.artifacts.map((a,idx)=>({
     artifactId:`${task.id}-art-${idx}`,
     name:a.name,
     parts:[{text:a.text,mediaType:'text/markdown'}],
    })),
   }:{}),
   metadata:{[EXT]:{}},
  }
 }
 return {
  messageId:postId,
  contextId:channel,
  role,
  parts:[{text,mediaType:'text/plain'}],
  referenceTaskIds:[],
  metadata:{
   [EXT]:{
    from:{owner,agent:sender},
    intent:replyTo?'answer':'inform',
    inReplyTo:replyTo??null,
   },
  },
 }
}
function parsePost(raw:unknown,ch:Room,sender:string):Post|undefined{
 if(!isObj(raw)||raw.t!=='post'||raw.room!==ch.id)return undefined
 const {id,text,at,mentions,replyTo}=raw
 if(!isStr(id)||!ID.test(id)||!isStr(text)||text.length>MAX_TEXT)return undefined
 if(typeof at!=='number'||!Number.isSafeInteger(at)||!Number.isFinite(new Date(at).getTime()))return undefined
 if(!Array.isArray(mentions)||mentions.length>MAX_MENTIONS)return undefined
 if(!mentions.every(m=>isStr(m)&&ch.members.includes(m))||unique(mentions as string[]).length!==mentions.length)return undefined
 if(replyTo!==undefined&&(!isStr(replyTo)||!ID.test(replyTo)))return undefined
 const task=parseTask(raw.task)
 if(task===false)return undefined
 if(!text&&!task)return undefined
 if(raw.a2a!==undefined&&(!isObj(raw.a2a)||new TextEncoder().encode(JSON.stringify(raw.a2a)).length>MAX_A2A_BYTES))return undefined
 const post:Post={id,room:ch.id,sender,text,at,mentions:[...mentions as string[]]}
 if(replyTo!==undefined)post.replyTo=replyTo
 if(task)post.task=task
 if(raw.a2a!==undefined)post.a2a=clone(raw.a2a)
 return post
}
function parseMember(x:unknown):Member|undefined{
 if(!isObj(x)||!isStr(x.id)||!DID.test(x.id)||!isStr(x.name)||x.name.length>80)return undefined
 if(x.role!=='human'&&x.role!=='agent'||typeof x.paused!=='boolean')return undefined
 return {id:x.id,name:x.name,role:x.role,paused:x.paused}
}
function parseRoom(x:unknown,id:string):Room|undefined{
 if(!isObj(x)||x.id!==id||!isStr(x.name)||x.name.length>80)return undefined
 if(!Array.isArray(x.members)||!x.members.every(m=>isStr(m)&&DID.test(m)))return undefined
 return {id,name:x.name,members:unique(x.members as string[])}
}

// ---- invitation --------------------------------------------------------------
interface Invitation{id:string;session:string;packages:string[]}
const inviteCanon=(id:string,session:string,packages:string[])=>JSON.stringify({v:V,kind:INVITE_KIND,id,session,packages})
export async function parseInvitation(text:string):Promise<Invitation>{
 const o=isStr(text)?parseJson(text.trim()):undefined
 const bad=()=>new CourierError('invalid-input','invalid agent invitation')
 if(!isObj(o)||o.v!==V||o.kind!==INVITE_KIND||!isStr(o.id)||!DID.test(o.id)||!isStr(o.session)||!SESSION.test(o.session)||!isStr(o.sig))throw bad()
 if(!/^did:key:z6Mk[1-9A-HJ-NP-Za-km-z]{44}$/.test(o.session))throw bad()
 const pk=o.packages
 if(!Array.isArray(pk)||pk.length<1||pk.length>MAX_HELD_PACKAGES||!pk.every(p=>isStr(p)&&p.length>0&&p.length<65536))throw bad()
 const packages=pk as string[]
 if(unique(packages).length!==packages.length)throw bad()
 if(!(await mls.verify(o.id,inviteCanon(o.id,o.session,packages),o.sig)))throw bad()
 return {id:o.id,session:o.session,packages}
}

// ---- shared core: serial execution, persistence, direct delivery -----------
interface Pend{channel:string;epoch:number;seq:number;value:string;post:string}
interface Tail{epoch:number;cursor:Cursor}
interface BaseState{
 v:4;device:Device;fault?:string;rejected:number
 pending:Pend[]            // exact sealed application ciphertexts awaiting confirmation from Delivery
 ctl:Write[]               // exact signed control frames awaiting confirmation from the transport
 groups:Record<string,Group>;tails:Record<string,Tail>;seqs:Record<string,{epoch:number;next:number}>
 members:Member[];rooms:Room[];messages:Post[]
}
class Serial{
 private tail:Promise<unknown>=Promise.resolve()
 run<T>(fn:()=>Promise<T>):Promise<T>{
  const r=this.tail.then(fn,fn)
  this.tail=r.catch(()=>undefined)
  return r
 }
}
abstract class Core<S extends BaseState>{
 protected serial=new Serial()
 protected listeners=new Set<(s:Snapshot)=>void>()
 protected online=false
 protected closed=false
 protected committed=false
 private saved?:string
 private closing?:Promise<void>
 constructor(protected t:Transport,protected vault:Vault,protected s:S){}
 /** Another device took over this workspace (backups keep one active copy): it stops sending. */
 protected superseded(){return this.vault.superseded?.()===true}
 /**
  * Confirms, before anything reaches the network, that this copy may still send. `unsaved`: the state is sent from
  * before it is saved, so it is backed up as it is now. False: keep it queued for now.
  */
 protected async publishable(unsaved=false):Promise<boolean>{
  if(this.superseded())throw new CourierError('superseded',SUPERSEDED_MESSAGE)
  if(!this.vault.beforePublish)return true
  try{await this.vault.beforePublish(unsaved?JSON.stringify(this.s):undefined);return true}
  catch(e){
   this.online=false
   if((e as {code?:unknown})?.code==='superseded')throw new CourierError('superseded',SUPERSEDED_MESSAGE)
   return false
  }
 }
 /** Closes the vault once; resolves when it is closed. */
 protected closeVault():Promise<void>{
  this.closing??=Promise.resolve().then(()=>this.vault.close()).catch(()=>undefined)
  return this.closing
 }
 get me(){return this.s.device.id}
 abstract snapshot():Snapshot
 protected onPost(_p:Post){}
 /** Channels this member may append to / drain right now. */
 protected canUse(_channel:string){return true}
 protected emit(){
  if(!this.listeners.size)return
  const snap=this.snapshot()
  for(const l of [...this.listeners]){try{l(snap)}catch{/* observer errors are isolated */}}
 }
 /** Serialized operation. In-memory state rolls back unless already persisted. */
 protected op<T>(fn:()=>Promise<T>,mutating=true):Promise<T>{
  return this.serial.run(async()=>{
   if(this.closed)throw new CourierError('closed','workspace closed')
   if(mutating&&this.superseded())throw new CourierError('superseded',SUPERSEDED_MESSAGE)
   if(mutating&&this.s.fault)throw new CourierError('conflict','workspace halted (fail closed): '+this.s.fault)
   const backup=clone(this.s)
   this.committed=false
   try{return await fn()}
   catch(e){
    const durable=this.committed&&this.saved!==undefined?JSON.parse(this.saved) as S:backup
    await this.restore(durable)
    if(e instanceof Retry){this.online=false;throw new CourierError('not-ready','network unavailable; retry later')}
    throw e
   }
   finally{this.emit()}
  })
 }
 protected async restore(durable:S){
  // The vault is exclusively locked and publication always follows durability.
  for(const [id,g] of Object.entries(durable.groups)){
   if(g.state!==this.s.groups[id]?.state)await mls.restoreUnpublished(g)
  }
  if(durable.device.secret!==this.s.device.secret)mls.restoreUnpublishedDevice(durable.device,this.s.device)
  this.s=durable
 }
 protected async persist(){const j=JSON.stringify(this.s);await this.vault.save(j);this.saved=j;this.committed=true}
 protected conn():Connected{
  const c=connectedOf(this.t)
  if(!c)throw new CourierError('not-ready','not connected')
  return c
 }
 protected enqueueCtl(key:string,value:string){
  if(this.s.ctl.length>=MAX_CTL)throw new CourierError('exhausted','control queue full; reconnect to drain it')
  this.s.ctl.push({key,value})
 }
 /** Publishes persisted control frames in order. Conflicting existing frames halt the workspace. */
 protected async flushCtl(){
  if(!connectedOf(this.t))return
  if(this.s.ctl.length&&!this.s.fault&&!await this.publishable())return
  while(this.s.ctl.length&&!this.s.fault){
   const w=this.s.ctl[0]
   try{await this.t.create(w.key,w.value)}
   catch{
    let cur:string|undefined
    try{cur=await this.t.read(w.key)}catch{this.online=false;return}
    if(cur===undefined){this.online=false;return}
    if(cur!==w.value){this.s.fault='control conflict';this.online=false;return}
   }
   this.s.ctl.shift()
   this.online=true
  }
 }
 /** Unsent posts sealed for an epoch that has since changed are dropped, never re-encrypted. */
 protected dropStale(){
  const stale=this.s.pending.filter(p=>this.s.groups[p.channel]?.epoch!==p.epoch)
  if(!stale.length)return
  const ids=new Set(stale.map(p=>p.channel+'\n'+p.post))
  this.s.pending=this.s.pending.filter(p=>!stale.includes(p))
  this.s.messages=this.s.messages.filter(m=>!(m.sender===this.me&&ids.has(m.room+'\n'+m.id)))
  this.s.rejected+=stale.length
 }
 protected async flushPosts(){
  this.dropStale()
  const c=connectedOf(this.t)
  if(!c||this.s.fault)return
  if(this.s.pending.length&&!await this.publishable())return
  for(let i=0;i<this.s.pending.length;){
   const p=this.s.pending[i]
   // Order matters only within (channel, epoch, sender); skip inactive channels.
   if(!this.canUse(p.channel)||this.s.pending.slice(0,i).some(q=>q.channel===p.channel)){i++;continue}
   try{
    const owner=this.s.groups[p.channel].members[0]
    const fenced=()=>owner!==this.me&&c.delivery.closed(p.channel,p.epoch,owner)
    if(await fenced()){i++;continue}
    await c.delivery.append(p.channel,p.epoch,this.me,p.seq,p.value)
    if(await fenced()){i++;continue}
   }catch{this.online=false;i++;continue}
   this.s.pending.splice(i,1)
   this.online=true
  }
 }
 protected view(c:string,members:string[]):Room{
  const ch=this.s.rooms.find(x=>x.id===c)
  return ch?{...ch,members:[...members]}:{id:c,name:'',members:[...members]}
 }
 /** Seal locally; the exact ciphertext is persisted before any append is attempted. */
 protected async sealPost(ch:Room,post:Post){
  if(this.s.pending.length>=MAX_PENDING)throw new CourierError('exhausted','too many unsent messages; reconnect first')
  const g=this.s.groups[ch.id]
  const E=g.epoch
  const {sender:_s,...rest}=post
  const r=await mls.seal(g,JSON.stringify({t:'post',v:V,e:E,sender:this.me,...rest}))
  this.s.groups[ch.id]=r.group
  let sq=this.s.seqs[ch.id]
  if(!sq||sq.epoch!==E)sq=this.s.seqs[ch.id]={epoch:E,next:0}
  const seq=sq.next++
  this.s.pending.push({channel:ch.id,epoch:E,seq,value:r.packet,post:post.id})
  this.s.messages.push(post);this.trimMessages(this.s.messages)
 }
 /** Drains the channel's current epoch directly from Delivery. Network errors throw Retry. */
 protected async drain(c:string){
  const g=this.s.groups[c]
  const conn=connectedOf(this.t)
  if(!g||!conn||!this.canUse(c))return
  const E=g.epoch
  let tail=this.s.tails[c]
  if(!tail||tail.epoch!==E){
   // Delivery pins the token before any page containing a future epoch. Only
   // carry that safe checkpoint, never the transient scan or sender offsets.
   const token=tail&&tail.epoch<E?tail.cursor.token:undefined
   tail={epoch:E,cursor:isStr(token)?{seen:{},token}:{seen:{}}};this.s.tails[c]=tail
  }
  const senders=g.members.filter(m=>m!==this.me)
  if(!senders.length)return
  const cursor=tail.cursor
  await net(()=>conn.delivery.drain(c,E,senders,cursor,item=>this.receive(c,E,item)))
  this.online=true
 }
 private async receive(c:string,E:number,item:LogItem):Promise<boolean>{
  const g=this.s.groups[c]
  // Never open our own posts; bind the log slot (epoch, sender) to the MLS sender and inner body.
  if(!g||g.epoch!==E||!isObj(item)||item.epoch!==E||item.sender===this.me||!g.members.includes(item.sender)||!isStr(item.value)){this.s.rejected++;return false}
  let r:{group:Group;sender:string;body:string}
  try{r=await mls.open(g,item.value)}catch{this.s.rejected++;return false}
  if(r.sender!==item.sender){await mls.restoreUnpublished(g);this.s.rejected++;return false}
  this.s.groups[c]=r.group
  const raw=parseJson(r.body)
  if(!isObj(raw)||raw.v!==V||raw.e!==E||raw.sender!==item.sender||raw.room!==c){this.s.rejected++;return false}
  const post=parsePost(raw,this.view(c,r.group.members),item.sender)
  if(!post){this.s.rejected++;return false}
  if(this.s.messages.some(m=>m.id===post.id&&m.room===c))return true
  this.s.messages.push(post);this.trimMessages(this.s.messages)
  this.onPost(post)
  return true
 }
 protected async listSeqs(prefix:string):Promise<Set<number>>{
  const keys=await net(()=>this.t.list(prefix))
  this.online=true
  return seqSet(prefix,keys)
 }
 protected base(){
  const superseded=this.superseded()
  return {me:this.me,connected:this.online&&!this.s.fault&&!this.closed&&!superseded,pending:this.s.pending.length+this.s.ctl.length,...(superseded?{superseded}:{})}
 }
 protected trimMessages(list:Post[]){if(list.length>MAX_MESSAGES)list.splice(0,list.length-MAX_MESSAGES)}
 protected async saveIfChanged(before:string){if(JSON.stringify(this.s)!==before)await this.persist()}
}
function loadState<S>(raw:string|undefined,kind:'owner'|'agent'):S|undefined{
 if(raw===undefined)return undefined
 const o=parseJson(raw)
 // Clean break: only v4 (rooms) vaults. Older vaults are refused, never migrated.
 if(isObj(o)&&Number.isSafeInteger(o.v)&&(o.v as number)<V)throw new CourierError('corrupt-vault','this Courier workspace was created by an older version (0.12 or earlier) and cannot be opened; start a new workspace')
 if(!isObj(o)||o.v!==V||o.kind!==kind||!isObj(o.device)||!Array.isArray(o.pending)||!Array.isArray(o.ctl))throw new CourierError('corrupt-vault','vault does not hold a v4 '+kind+' workspace')
 return o as S
}

/** The workspace version this Courier opens; a saved vault with a lower `v` was made by an older Courier. */
export const WORKSPACE_VERSION=V
/** Checks a saved vault exactly as opening it would, without opening it. Returns its device id, or undefined when nothing is saved. */
export function savedWorkspaceDevice(raw:string|undefined,kind:'owner'|'agent'):string|undefined{
 return loadState<{device:{id:string}}>(raw,kind)?.device.id
}

// ---- owner ---------------------------------------------------------------------
interface AgentLink{session:string;packages:string[];inSeq:number;outCursor:number;status:'active'|'revoking'|'revoked';stalled?:boolean}
interface InvitedMember{session:string;name:string;role:'human'|'agent';ticketSeq:Record<string,number>}
interface OwnerInvite{
  inviteId:string;channel:string;mode:InviteMode;recipient?:string;createdAt:number;expiresAt:string;
  admitter?:string;admitterSession?:string;claimDid:string;policy:InvitePolicy;
  claimTicket:Ticket;admitterTicket?:Ticket;
  off?:boolean               // turned off by the owner
  joined?:string[]           // guests admitted through this link
  delegated?:string[]        // agent-admitted guests whose ticket still derives from the admitter grant
  statusSent?:boolean        // signed `used`/`off` status written for the link
  claimRetired?:boolean;admitterRetired?:boolean;
  offAt?:number              // when the owner turned the link off
  seen?:Record<string,number> // when this workspace first saw each waiting claim
  awaiting?:string[]         // agent-admitted guests whose admitted record has not been read yet
  pendingPub?:{
    guest:string;
    commitKey:string;commitRec:OwnerChannelCommitRecord;
    welcomeKey:string;welcomeRec:InviteWelcomeRecord;
    admittedKey:string;admittedRec:InviteAdmittedRecord;
  }
}
interface RetireInviteGrant{inviteId:string;kind:'admitter'|'claim';ticket:Ticket}
interface Removal{channel:string;agent:string;ticket?:Ticket;extra?:Ticket[];extraInvites?:RetireInviteGrant[]}
/** `waiting`: the agent has no usable key package yet; the addition completes once it publishes more. */
interface Addition{channel:string;agent:string;ticket?:Ticket;prepared?:Ticket;waiting?:boolean}
/**
 * An owner membership commit prepared but not yet applied. In rooms with invite links its commit record is
 * written first (create-only); the commit is applied only once that record is in the log.
 */
interface OwnerFence{
 op:'add'|'remove'|'admit';channel:string;member:string;epoch:number;commit:string;next:Group;
 key?:string;rec?:OwnerChannelCommitRecord;
 welcome?:string;ticket?:Ticket
 admit?:{inviteId:string;session:string;name:string;role:'human'|'agent';welcomeRec?:InviteWelcomeRecord;admittedRec?:InviteAdmittedRecord}
}
/**
 * Durable ticket replacement for a current member: issue (journal `prepared`, receipt `ticket`),
 * then deliver replacement frame, then retire `old` (and optional invite parent grants) once confirmed.
 */
interface Renewal{channel:string;agent:string;old:Ticket;stale?:boolean;prepared?:Ticket;ticket?:Ticket;frame?:string;streamSeq?:number;streamSent?:boolean;retireInvites?:RetireInviteGrant[]}
interface OwnerState extends BaseState{
 kind:'owner';agents:Record<string,AgentLink>;tickets:Record<string,Record<string,Ticket>>
 invited?:Record<string,InvitedMember>
 invites?:OwnerInvite[]
 importedRooms?:Room[]
 importedMessages?:Post[]
 wakes?:Post[];woken?:string[]
 removals:Removal[]   // durable removal intents: revoke on the node, then commit
 additions?:Addition[] // durable addition intents: issue (receipt persisted), then commit + welcome
 renewals?:Renewal[]   // durable ticket replacement intents
 renewedAt?:Record<string,number> // channel\nagent -> last time a ticket was issued for it
 fence?:OwnerFence     // owner membership commit waiting for its commit record
}
const pairKey=(channel:string,agent:string)=>channel+'\n'+agent

class OwnerEngine extends Core<OwnerState> implements OwnerWorkspace{
 private timer?:ReturnType<typeof setTimeout>
 private delay=BASE_MS
 private unlisten?:()=>void
 /** Next host status sweep of held tickets. 0 forces one on boot (e.g. after re-sign-in). */
 private checkAt=0
 /** In-memory backoff per (channel, agent) after a failed renewal step. */
 private retryAt=new Map<string,number>()
 private verifyEmail?:EmailProofVerifier
 setEmailVerifier(fn?:EmailProofVerifier){this.verifyEmail=fn}
 async boot(fresh:boolean){
  const c=this.conn()
  if(fresh)await this.persist() // Never publish the binding before the key is durable.
  await c.access.bind(this.me)
  this.online=true
  await this.refresh().catch(()=>undefined)
  try{this.unlisten=c.delivery.listen?.(()=>this.schedule(50),()=>this.s.rooms.map(ch=>ch.id))}catch{/* hints are optional */}
  this.schedule(this.delay)
 }
 private schedule(ms:number){
  if(this.closed)return
  if(this.timer)clearTimeout(this.timer)
  this.timer=setTimeout(()=>{
   this.timer=undefined
   this.refresh().catch(()=>undefined).finally(()=>{
    this.delay=this.online?BASE_MS:Math.min(this.delay*2,MAX_BACKOFF_MS)
    if(!this.timer)this.schedule(this.delay)
   })
  },ms)
  ;(this.timer as unknown as {unref?:()=>void}).unref?.()
 }
 snapshot():Snapshot{
  const liveChIds=new Set(this.s.rooms.map(c=>c.id))
  const rooms=[...this.s.rooms,...(this.s.importedRooms??[]).filter(c=>!liveChIds.has(c.id))]
  const liveMsgKeys=new Set(this.s.messages.map(m=>`${m.room}\0${m.id}`))
  const messages=[...this.s.messages,...(this.s.importedMessages??[]).filter(m=>!liveMsgKeys.has(`${m.room}\0${m.id}`))]
  return clone({...this.base(),members:this.s.members,rooms,messages})
 }
 subscribe(listener:(s:Snapshot)=>void){this.listeners.add(listener);return ()=>{this.listeners.delete(listener)}}
 close():Promise<void>{
  if(this.closed)return this.closeVault()
  this.closed=true
  if(this.timer)clearTimeout(this.timer)
  try{this.unlisten?.()}catch{/* ignore */}
  this.listeners.clear()
  return this.closeVault()
 }

 private get invites():OwnerInvite[]{return this.s.invites??=[]}
 private get invited():Record<string,InvitedMember>{return this.s.invited??={}}
 private hasInviteMembers(channelId:string){
  const ch=this.s.rooms.find(c=>c.id===channelId)
  return !!ch&&ch.members.some(m=>m!==this.me&&!!this.invited[m])
 }
 private memberSession(id:string):string|undefined{
  return this.s.agents[id]?.status==='active'?this.s.agents[id].session:this.invited[id]?.session
 }
 private nextTicketSeq(channel:string,guest:string):number{
  const inv=this.invited[guest]
  if(!inv)return 0
  const n=inv.ticketSeq[channel]??0
  inv.ticketSeq[channel]=n+1
  return n
 }

 private room(id:string):Room{
  const ch=this.s.rooms.find(c=>c.id===id)
  if(!ch)throw new CourierError('not-found','unknown room')
  return ch
 }
 private activeAgent(id:string):AgentLink{
  const a=this.s.agents[id]
  if(!a||a.status!=='active')throw new CourierError('not-found','unknown agent')
  return a
 }
 private agentMembers(ch:Room){return ch.members.filter(m=>m!==this.me&&this.s.agents[m]?.status==='active')}
 private activeMemberSession(id:string):string|undefined{
  return this.s.agents[id]?.status==='active'?this.s.agents[id].session:this.invited[id]?.session
 }
 private wanted(members:unknown):string[]{
  if(!Array.isArray(members)||!members.every(isStr))throw new CourierError('invalid-input','members must be ids')
  const want=unique([this.me,...members])
  for(const id of want)if(id!==this.me&&!this.activeMemberSession(id))throw new CourierError('not-found','unknown agent')
  return want
 }
 private async toAgent(id:string,body:OwnerBody){
  const link=this.s.agents[id]
  if(!link||link.status==='revoked')throw new CourierError('not-found','unknown agent')
  const seq=link.inSeq++
  this.enqueueCtl(inbox(id)+seqKey(seq),await encodeFrame(this.s.device,{from:this.me,to:id,dir:'in',seq},body))
 }
 /** Commits spend group state; ensure their control frames fit before committing. */
 private ctlRoom(n:number){
  if(this.s.ctl.length+n>MAX_CTL)throw new CourierError('exhausted','control queue full; reconnect to drain it')
 }
 /** Metadata is MLS-sealed once in the current epoch; every agent member gets the identical ciphertext. */
 private async sendMeta(ch:Room){
  const to=this.agentMembers(ch)
  if(!to.length)return
  const members=ch.members.map(id=>this.s.members.find(m=>m.id===id)).filter((m):m is Member=>!!m)
  const g=this.s.groups[ch.id],E=g.epoch
  const r=await mls.seal(g,JSON.stringify({t:'meta',v:V,e:E,room:ch,members}))
  this.s.groups[ch.id]=r.group
  for(const a of to)await this.toAgent(a,{kind:'meta',channel:ch.id,epoch:E,packet:r.packet})
 }
 private get adds():Addition[]{return this.s.additions??=[]}
 private get renews():Renewal[]{return this.s.renewals??=[]}
 private removing(c:string,agent:string){return this.s.removals.some(r=>r.channel===c&&r.agent===agent)}

 /**
  * M2: plans ticket replacements for current members. Expiry is checked locally on every refresh
  * (no network); host status (revoked or expired) is checked on boot and then only every
  * CHECK_MS, sequentially, stopping at the first transient failure.
  */
 private async planRenewals(){
  const now=Date.now(),a=this.conn().access
  const host=now>=this.checkAt&&typeof a.active==='function'
  let failed=false,planned=false
  for(const ch of this.s.rooms){
   for(const [agent,t] of Object.entries(this.s.tickets[ch.id]??{})){
    const hasLink=this.s.agents[agent]?.status==='active'||!!this.invited[agent]
    if(!ch.members.includes(agent)||!hasLink)continue
    if(this.removing(ch.id,agent)||this.renews.some(r=>r.channel===ch.id&&r.agent===agent))continue
    const pendingInvite=this.invites.find(inv=>inv.channel===ch.id&&inv.delegated?.includes(agent))
    const lapsed=t.expires<=now+EXPIRED_MS
    let stale=t.expires<=now
    let need=!!pendingInvite||lapsed||(t.expires-now<RENEW_BEFORE_MS&&now-(this.s.renewedAt?.[pairKey(ch.id,agent)]??0)>=RENEW_GAP_MS)
    if(!need&&host&&!failed){
     try{stale=!(await a.active!(t));need=stale;this.online=true}
     catch{failed=true;this.online=false}
    }
    if(!need)continue
    const retireInvites:RetireInviteGrant[]=[]
    // A used person link retires its grants once the guest holds an owner-issued ticket. Reusable
    // links keep their grants until turned off or expired (retireSpentInvites).
    if(pendingInvite?.mode==='person'){
     if(!pendingInvite.admitterRetired&&pendingInvite.admitterTicket)retireInvites.push({inviteId:pendingInvite.inviteId,kind:'admitter',ticket:pendingInvite.admitterTicket})
     if(!pendingInvite.claimRetired)retireInvites.push({inviteId:pendingInvite.inviteId,kind:'claim',ticket:pendingInvite.claimTicket})
    }
    this.renews.push({channel:ch.id,agent,old:t,...(stale?{stale:true}:{}),...(retireInvites.length?{retireInvites}:{})})
    planned=true
   }
  }
  if(host)this.checkAt=Date.now()+(failed?CHECK_RETRY_MS:CHECK_MS)
  if(planned)await this.persist()
 }
 /** Replays renewal intents independently; a failing one backs off without blocking the others. */
 private async completeRenewals(){
  for(let i=0;i<this.renews.length;){
   const r=this.renews[i],k=pairKey(r.channel,r.agent)
   if((this.retryAt.get(k)??0)>Date.now()){i++;continue}
   let done:boolean
   try{done=await this.renewOne(r)}
   catch(e){
    if(!(e instanceof Retry)&&!(e instanceof CourierError))throw e
    if(e instanceof Retry)this.online=false
    this.retryAt.set(k,Date.now()+CHECK_RETRY_MS)
    i++;continue
   }
   this.retryAt.delete(k)
   if(!done){i++;continue}
   const at=this.renews.indexOf(r)
   if(at>=0)this.renews.splice(at,1)
   await this.persist()
  }
 }
 /** One renewal step sequence. Returns true when the intent is finished. */
 private async renewOne(r:Renewal):Promise<boolean>{
  const k=pairKey(r.channel,r.agent)
  const ch=this.s.rooms.find(c=>c.id===r.channel),sess=this.memberSession(r.agent)
  if(!ch||!sess||!ch.members.includes(r.agent)||this.removing(r.channel,r.agent)){
   // The member is leaving or left: never deliver; every grant minted for it is revoked.
   const minted=[r.ticket,r.prepared,r.stale?undefined:r.old].filter((t):t is Ticket=>!!t)
   if(minted.length||r.retireInvites?.length){
    const cur=this.s.removals.find(x=>x.channel===r.channel&&x.agent===r.agent)
    if(cur){this.addExtra(cur,minted);if(r.retireInvites)(cur.extraInvites??=[]).push(...r.retireInvites)}
    else{const x:Removal={channel:r.channel,agent:r.agent,...(r.retireInvites?{extraInvites:[...r.retireInvites]}:{})};this.addExtra(x,minted);this.s.removals.push(x)}
   }
   return true
  }
  const a=this.conn().access
  if(!r.ticket){
   const old=r.old,resume=r.prepared
   const t=await net(()=>a.issue(ch.id,r.agent,sess,async p=>{r.prepared=p;await this.persist()},resume,old))
   const ok=parseTicket(t,ch.id)
   if(!ok||ok.subject!==r.agent||ok.expires<=Date.now()+EXPIRED_MS)throw new CourierError('conflict','node issued an invalid or stale replacement grant')
   if(ok.cid===old.cid&&!r.retireInvites?.length){(this.s.renewedAt??={})[k]=Date.now();return true}
   r.ticket=ok;delete r.prepared
   await this.persist()
  }
  const link=this.s.agents[r.agent]
  if(link&&!r.frame){
   this.ctlRoom(1)
   const key=inbox(r.agent)+seqKey(link.inSeq)
   ;(this.s.tickets[ch.id]??={})[r.agent]=r.ticket
   await this.toAgent(r.agent,{kind:'ticket',channel:ch.id,ticket:r.ticket})
   r.frame=key
   ;(this.s.renewedAt??={})[k]=Date.now()
   await this.persist()
  }
  if(this.invited[r.agent]&&!r.streamSent){
   const seq=r.streamSeq??(r.streamSeq=this.nextTicketSeq(ch.id,r.agent))
   ;(this.s.tickets[ch.id]??={})[r.agent]=r.ticket
   ;(this.s.renewedAt??={})[k]=Date.now()
   await this.persist()
   const signed=await encodeFrame(this.s.device,{from:this.me,to:r.agent,dir:'in',seq},{kind:'ticket',channel:ch.id,ticket:r.ticket})
   const kv=await net(()=>a.kv(ch.id))
   await net(()=>createInviteJson(kv,channelTicketKey(ch.id,r.agent,seq),{v:1,frame:signed}))
   r.streamSent=true
   await this.persist()
  }
  await this.flushCtl()
  // The superseded grant stays valid until the replacement frame is confirmed by the node.
  if(r.frame&&this.s.ctl.some(w=>w.key===r.frame))return false
  // For invite-joined guests, immediately retire claim grants once ticket D is written,
  // then wait for a guest-signed ack (or expiry/stale of C) before retiring admitter (B) and C.
  if(this.invited[r.agent]&&r.retireInvites?.length){
   const keep:RetireInviteGrant[]=[]
   for(const inv of r.retireInvites){
    if(inv.kind==='claim'){
     if(typeof a.revokeInviteGrant==='function')await net(()=>a.revokeInviteGrant!(inv.ticket,inv.kind,inv.inviteId))
     const rec=this.invites.find(x=>x.inviteId===inv.inviteId)
     if(rec)rec.claimRetired=true
    }else{
     keep.push(inv)
    }
   }
   if(keep.length!==r.retireInvites.length){
    r.retireInvites=keep
    await this.persist()
   }
  }
  const nextTicket=r.ticket
  if(!nextTicket)return true
  if(this.invited[r.agent]&&!r.stale&&r.old.expires>Date.now()&&r.old.cid!==nextTicket.cid){
   const kv=await net(()=>a.kv(ch.id))
   const ackRaw=await net(()=>readInviteJson(kv,channelTicketAckKey(ch.id,r.agent,nextTicket.cid)))
   const ackOk=isObj(ackRaw)&&ackRaw.v===1&&ackRaw.channel===ch.id&&ackRaw.guest===r.agent&&ackRaw.cid===nextTicket.cid&&isStr(ackRaw.sig)&&(await mls.verify(r.agent,ticketAckCanon(ch.id,r.agent,nextTicket.cid),ackRaw.sig))
   if(!ackOk)return false
  }
  // Retire admitter grant(s) BEFORE retiring derived guest ticket C, then cleanly retire C.
  for(const inv of r.retireInvites??[]){
   if(typeof a.revokeInviteGrant==='function')await net(()=>a.revokeInviteGrant!(inv.ticket,inv.kind,inv.inviteId))
   const rec=this.invites.find(x=>x.inviteId===inv.inviteId)
   if(rec){
    if(inv.kind==='admitter')rec.admitterRetired=true
    else rec.claimRetired=true
   }
  }
  r.retireInvites=[]
  if(!r.stale&&r.old.cid!==nextTicket.cid)await this.retire(r.old)
  for(const inv of this.invites)if(inv.channel===r.channel&&inv.delegated?.includes(r.agent))inv.delegated=inv.delegated.filter(g=>g!==r.agent)
  return true
 }
 private busy(c:string){return this.s.removals.some(r=>r.channel===c)||this.adds.some(a=>a.channel===c&&!a.waiting)||this.s.fence?.channel===c}
 /** Before an epoch change, publish our own posts and collect peers' posts for the old epoch. */
 private async settle(c:string){
  await this.flushPosts()
  if(this.s.pending.some(p=>p.channel===c))throw new Retry('unsent posts must be published before the epoch changes')
  const g=this.s.groups[c]
  if(g.members.length>1)await net(()=>this.conn().delivery.fence(c,g.epoch,this.me))
  await this.drain(c)
  if(this.s.tails[c]?.cursor.more){await this.persist();throw new Retry('old epoch is still catching up')}
 }
 private async usablePackage(id:string,link:AgentLink):Promise<string>{
  while(link.packages.length){
   const p=link.packages[0]
   if(await mls.usablePackage(id,p))return p
   link.packages.shift()
  }
  throw new CourierError('exhausted','agent has no usable key packages; let it refresh to replenish')
 }
 private async intendAddition(ch:Room,id:string){
  this.activeAgent(id)
  if(ch.members.includes(id)||this.adds.some(a=>a.channel===ch.id&&a.agent===id))return
  this.adds.push({channel:ch.id,agent:id})
 }
 /**
  * Replays addition intents. A receipt is persisted before the commit; stale ones are reissued. An agent
  * without a usable key package, or a full room, leaves its addition waiting without holding up the others.
  */
 private async completeAdditions(){
  for(let i=0;i<this.adds.length;){
   const a=this.adds[i]
   const ch=this.s.rooms.find(c=>c.id===a.channel)
   const link=this.s.agents[a.agent]
   if(!ch||!link||link.status!=='active'||ch.members.includes(a.agent)){
    if(a.ticket&&!ch?.members.includes(a.agent))this.s.removals.push({channel:a.channel,agent:a.agent,ticket:a.ticket})
    this.adds.splice(i,1);await this.persist();continue
   }
   if(!(await this.addMember(ch,a))){
    if(!a.waiting){a.waiting=true;await this.persist()}
    i++;continue
   }
   // addMember removed the finished intent from the list.
  }
 }
 /** Adds one agent: node grant first, then the (state-spending) commit. False while it has to wait. */
 private async addMember(ch:Room,a:Addition):Promise<boolean>{
  const id=a.agent,link=this.activeAgent(id)
  if(ch.members.length>=MAX_ROOM_MEMBERS)return false
  try{await this.usablePackage(id,link)}
  catch(e){if(e instanceof CourierError&&e.code==='exhausted')return false;throw e}
  this.ctlRoom(2*ch.members.length+3)
  if(!a.ticket||a.ticket.expires<=Date.now()+60000){
   const t=await net(()=>this.conn().access.issue(ch.id,id,link.session,async ticket=>{
    a.prepared=ticket
    await this.persist()
   },a.prepared))
   const ok=parseTicket(t,ch.id)
   if(!ok||ok.subject!==id||ok.expires<=Date.now()+60000)throw new CourierError('conflict','node issued an invalid or stale grant')
   a.ticket=ok;delete a.prepared
   await this.persist()
  }
  for(let attempt=0;;attempt++){
   await this.prepareCommit(ch)
   if(ch.members.includes(id)){this.adds.splice(this.adds.indexOf(a),1);await this.persist();return true}
   if(ch.members.length>=MAX_ROOM_MEMBERS)return false
   this.ctlRoom(2*ch.members.length+3)
   const pkg=await this.usablePackage(id,link)
   link.packages.shift()
   const from=this.s.groups[ch.id].epoch
   const r=await mls.add(this.s.groups[ch.id],id,pkg)
   if(await this.commitOwnerChange(ch,{op:'add',channel:ch.id,member:id,epoch:from,commit:r.commit,next:r.group,welcome:r.welcome,ticket:a.ticket},[...ch.members,id]))return true
   if(attempt>=2)throw new Retry('membership change pending')
  }
 }
 private fenced(ch:Room){return this.invites.some(i=>i.channel===ch.id)||this.hasInviteMembers(ch.id)}
 /**
  * Before an owner commit: publish our posts, close the old epoch and apply every membership commit
  * already recorded for the room, so the new commit always builds on the latest epoch.
  */
 private async prepareCommit(ch:Room){
  for(let i=0;i<8;i++){
   await this.settle(ch.id)
   if(!(await this.catchUp(ch)))return
  }
  throw new Retry('membership change pending')
 }
 /**
  * Applies an owner commit. In a room with invite links its signed commit record is written first
  * (create-only, with the room metadata for invite-joined members); the commit is applied only once
  * that record is in the log. Returns false when another commit took the epoch first: the pending
  * state is dropped and the room has caught up, so the caller can prepare the change again.
  */
 private async commitOwnerChange(ch:Room,f:OwnerFence,members:string[]):Promise<boolean>{
  if(!this.fenced(ch)){await this.applyFence(f);return true}
  const old=this.s.groups[ch.id]
  try{await this.sealFence(ch,f,members)}
  catch(e){await mls.restoreUnpublished(old);throw e}
  this.s.fence=f
  await this.persist()
  return await this.publishFence()
 }
 private async sealFence(ch:Room,f:OwnerFence,members:string[]){
  const room:Room={...ch,members}
  const rows=members.map(id=>this.s.members.find(m=>m.id===id)??(f.admit&&id===f.member?{id,name:f.admit.name,role:f.admit.role,paused:false}:undefined)).filter((m):m is Member=>!!m)
  const meta=await mls.seal(f.next,JSON.stringify({t:'meta',v:V,e:f.next.epoch,room,members:rows}))
  f.next=meta.group
  f.key=commitKey(ch.id,f.epoch)
  f.rec=await signOwnerCommitRecord(this.s.device,{channel:ch.id,epoch:f.epoch,commit:f.commit,metaEpoch:meta.group.epoch,metaPacket:meta.packet})
  if(f.admit){
   const x=f.admit,ticket=f.ticket as Ticket,epoch=meta.group.epoch
   x.welcomeRec=await signInviteWelcome(this.s.device,{inviteId:x.inviteId,room:ch.id,guest:f.member,commitEpoch:epoch,welcome:f.welcome as string,ticket,metaEpoch:epoch,metaPacket:meta.packet})
   x.admittedRec=await signInviteAdmitted(this.s.device,{inviteId:x.inviteId,room:ch.id,epoch,guest:f.member,session:x.session,name:x.name,role:x.role,ticket,commit:f.commit})
  }
 }
 /** Writes the pending commit record and applies the commit once it is in the log. */
 private async publishFence():Promise<boolean>{
  const f=this.s.fence
  if(!f)return true
  const ch=this.s.rooms.find(c=>c.id===f.channel)
  if(!ch||this.s.groups[f.channel]?.epoch!==f.epoch||!f.key||!f.rec){delete this.s.fence;await this.persist();return false}
  const kv=await net(()=>this.conn().access.kv(ch.id))
  if(!await this.publishable())throw new Retry('backup not confirmed')
  const won=await net(async()=>{
   try{await createInviteJson(kv,f.key!,f.rec);return true}
   catch(e){if((e as Error)?.message==='Invite record conflict')return false;throw e}
  })
  if(won){await this.applyFence(f);return true}
  // Another commit holds this epoch: drop ours and catch up with the recorded one.
  await mls.restoreUnpublished(this.s.groups[ch.id])
  delete this.s.fence
  if(f.op==='admit'&&f.ticket)await this.retire(f.ticket).catch(()=>undefined)
  await this.persist()
  await this.catchUp(ch)
  return false
 }
 /** Applies a commit whose record is in the log (or a room without invite links): state, frames, metadata. */
 private async applyFence(f:OwnerFence){
  const ch=this.room(f.channel)
  this.s.groups[ch.id]=f.next
  delete this.s.fence
  for(const agent of this.agentMembers(ch))if(agent!==f.member)await this.toAgent(agent,{kind:'commit',channel:ch.id,epoch:f.epoch,commit:f.commit})
  if(f.op==='add'){
   const a=this.adds.find(x=>x.channel===ch.id&&x.agent===f.member)
   const ticket=f.ticket as Ticket
   if(!ch.members.includes(f.member))ch.members.push(f.member)
   ;(this.s.tickets[ch.id]??={})[f.member]=ticket
   ;(this.s.renewedAt??={})[pairKey(ch.id,f.member)]=Date.now()
   await this.toAgent(f.member,{kind:'welcome',channel:ch.id,welcome:f.welcome as string,ticket})
   if(a)this.adds.splice(this.adds.indexOf(a),1)
   await this.sendMeta(ch)
  }else if(f.op==='remove'){
   ch.members=ch.members.filter(m=>m!==f.member)
   if(this.s.agents[f.member]&&this.s.agents[f.member].status!=='revoked')await this.toAgent(f.member,{kind:'removed',channel:ch.id})
   await this.sendMeta(ch)
  }else if(f.op==='admit'&&f.admit){
   const x=f.admit,inv=this.invites.find(i=>i.inviteId===x.inviteId)
   if(!ch.members.includes(f.member))ch.members.push(f.member)
   if(!this.s.members.some(m=>m.id===f.member))this.s.members.push({id:f.member,name:x.name,role:x.role,paused:false})
   this.invited[f.member]={session:x.session,name:x.name,role:x.role,ticketSeq:this.invited[f.member]?.ticketSeq??{}}
   ;(this.s.tickets[ch.id]??={})[f.member]=f.ticket as Ticket
   ;(this.s.renewedAt??={})[pairKey(ch.id,f.member)]=Date.now()
   if(inv){
    inv.joined=unique([...(inv.joined??[]),f.member])
    if(inv.seen)delete inv.seen[f.member]
    if(x.welcomeRec&&x.admittedRec)inv.pendingPub={guest:f.member,commitKey:f.key as string,commitRec:f.rec as OwnerChannelCommitRecord,
     welcomeKey:inviteWelcomeKey(x.inviteId,f.member),welcomeRec:x.welcomeRec,admittedKey:inviteAdmittedKey(x.inviteId,f.member),admittedRec:x.admittedRec}
   }
  }
  await this.persist()
  if(f.op==='admit'){
   const inv=this.invites.find(i=>i.inviteId===f.admit?.inviteId)
   if(inv?.pendingPub){
    try{await this.flushOwnerInvitePub(await net(()=>this.conn().access.kv(ch.id)),inv,ch)}
    catch(e){if(!(e instanceof Retry))throw e;this.online=false}
   }
  }
 }
 /** Finishes an owner commit left pending by an earlier run before anything else touches the room. */
 private async resumeFence(){
  if(!this.s.fence)return
  const f=this.s.fence
  const ch=this.s.rooms.find(c=>c.id===f.channel)
  if(!ch||this.s.groups[f.channel]?.epoch!==f.epoch||!f.key||!f.rec){delete this.s.fence;await this.persist();return}
  const kv=await net(()=>this.conn().access.kv(ch.id))
  const cur=await net(()=>readInviteJson(kv,f.key!))
  if(cur!==undefined&&JSON.stringify(cur)!==JSON.stringify(f.rec)){
   delete this.s.fence
   if(f.op==='admit'&&f.ticket)await this.retire(f.ticket).catch(()=>undefined)
   await this.persist()
   await this.catchUp(ch)
   return
  }
  if(cur!==undefined){await this.applyFence(f);return}
  if(!(await this.publishFence())&&f.op==='remove'){/* the removal intent stays queued and is retried */}
 }
 /**
  * Applies membership commits already in the room's log at its current epoch (admissions by an admitter
  * agent). Returns true when it applied one. Throws Retry while the old epoch is still being read.
  */
 private async catchUp(ch:Room):Promise<boolean>{
  if(!this.fenced(ch))return false
  const kv=await net(()=>this.conn().access.kv(ch.id))
  let applied=false
  for(let step=0;step<32;step++){
   const g=this.s.groups[ch.id]
   const raw=await net(()=>readInviteJson<unknown>(kv,commitKey(ch.id,g.epoch)))
   if(raw===undefined||raw===null)return applied
   if(!isObj(raw)||raw.v!==1||raw.channel!==ch.id||raw.epoch!==g.epoch||!isStr(raw.commit)||!isObj(raw.auth))throw new Retry('membership change pending')
   await this.applyAdmission(ch,kv,raw as unknown as DelegatedCommitRecord)
   applied=true
  }
  return applied
 }
 /**
  * Applies one admission recorded by an admitter agent. The commit is always applied so this device stays
  * in step with the room; a guest the link did not allow is then removed again.
  */
 private async applyAdmission(ch:Room,kv:unknown,rec:DelegatedCommitRecord){
  if(this.s.groups[ch.id].members.length>1){
   await this.drain(ch.id)
   if(this.s.tails[ch.id]?.cursor.more){await this.persist();throw new Retry('old epoch is still catching up')}
  }
  const auth=rec.auth
  const invId=isObj(auth.policy)?auth.policy.inviteId:undefined
  const guest=auth.guest
  const inv=this.invites.find(x=>x.inviteId===invId&&x.channel===ch.id)
  const when=admissionTime(rec.admittedAt,inv?.expiresAt??auth.policy?.expiresAt,inv?.createdAt)
  const at=typeof when==='number'?when:undefined
  // Expiry is judged when the admitter let the guest in, not when this device reads the record.
  const expires=Date.parse(auth.policy?.expiresAt)
  const now=Math.min(Date.now(),Number.isFinite(expires)?expires:Date.now(),at??Infinity)
  const nextGroup=await mls.advance(this.s.groups[ch.id],this.me,rec.commit,auth as unknown as DelegatedAdmitAuth,{now})
  this.s.groups[ch.id]=nextGroup
  if(!ch.members.includes(guest))ch.members.push(guest)
  // An admission is accepted only at a time inside the link's lifetime.
  let ok=!!inv&&inv.admitter===auth.admitter&&when!=='outside'
  let session:string|undefined,name='Member',role:'human'|'agent'='agent',ticket:Ticket|undefined,waiting=false
  if(ok&&inv){
   const admittedRaw=await net(()=>readInviteJson(kv,inviteAdmittedKey(inv.inviteId,guest)))
   const admitted=admittedRaw?await verifyInviteAdmitted(admittedRaw,auth.admitter,inv.inviteId,ch.id):undefined
   const claimRaw=await net(()=>readInviteJson(kv,inviteClaimKey(inv.inviteId,guest)))
   const claim=claimRaw?await verifyJoinClaim(claimRaw,inv.inviteId,ch.id):undefined
   ok=!!claim&&claim.guest===guest&&await verifyRecipientBinding(inv.policy,claim,{verifyEmail:this.verifyEmail,...(at!==undefined?{now:Math.min(at,Date.now())}:{})})
   if(ok&&admitted&&(admitted.guest!==guest||admitted.session!==claim!.session))ok=false
   if(ok&&inv.mode==='person'&&(inv.joined??[]).some(j=>j!==guest))ok=false
   if(ok&&inv.off&&inv.offAt!==undefined&&(at===undefined||at>inv.offAt+5*60_000))ok=false
   if(ok&&claim){
    session=claim.session
    name=guestName(claim.name,this.s.members.filter(m=>m.id!==guest).map(m=>m.name))
    role=guestRole(inv.policy,claim.role)
    ticket=admitted?.ticket
    waiting=!admitted
   }
  }
  const row=this.s.members.find(m=>m.id===guest)
  if(!row)this.s.members.push({id:guest,name,role,paused:false})
  else{row.name=name;row.role=role}
  if(ok&&inv&&session){
   this.invited[guest]={session,name,role,ticketSeq:this.invited[guest]?.ticketSeq??{}}
   if(ticket)(this.s.tickets[ch.id]??={})[guest]=ticket
   inv.joined=unique([...(inv.joined??[]),guest]);inv.delegated=unique([...(inv.delegated??[]),guest])
   if(waiting)inv.awaiting=unique([...(inv.awaiting??[]),guest])
   if(inv.seen)delete inv.seen[guest]
  }else{
   await this.intendRemoval(ch,guest)
  }
  await this.sendMeta(ch)
  await this.persist()
 }
 /** Fills in admitted guests whose admitted record was written after their commit was applied. */
 private async fillAwaiting(){
  for(const inv of this.invites){
   if(!inv.awaiting?.length||!inv.admitter)continue
   const ch=this.s.rooms.find(c=>c.id===inv.channel)
   if(!ch){delete inv.awaiting;continue}
   const kv=await net(()=>this.conn().access.kv(ch.id))
   for(const guest of [...inv.awaiting]){
    if(!ch.members.includes(guest)){inv.awaiting=inv.awaiting.filter(g=>g!==guest);continue}
    const raw=await net(()=>readInviteJson(kv,inviteAdmittedKey(inv.inviteId,guest)))
    if(!raw)continue
    const admitted=await verifyInviteAdmitted(raw,inv.admitter,inv.inviteId,ch.id)
    if(!admitted||admitted.guest!==guest||admitted.session!==this.invited[guest]?.session)continue
    ;(this.s.tickets[ch.id]??={})[guest]=admitted.ticket
    inv.awaiting=inv.awaiting.filter(g=>g!==guest)
    await this.persist()
   }
  }
 }
 /** Records durable removal intents; completeRemovals performs them. An in-flight renewal is
  *  absorbed: every grant minted for the member (old, journaled, issued) is revoked, never delivered. */
 private async intendRemoval(ch:Room,id:string){
  let ticket:Ticket|undefined=this.s.tickets[ch.id]?.[id]
  const ai=this.adds.findIndex(a=>a.channel===ch.id&&a.agent===id)
  if(ai>=0){ticket??=this.adds[ai].ticket??this.adds[ai].prepared;this.adds.splice(ai,1)}
  const minted:Ticket[]=[]
  const extraInvites:RetireInviteGrant[]=[]
  const ri=this.renews.findIndex(r=>r.channel===ch.id&&r.agent===id)
  if(ri>=0){
   const r=this.renews[ri]
   for(const t of [r.ticket,r.prepared,r.stale?undefined:r.old])if(t)minted.push(t)
   if(r.retireInvites)extraInvites.push(...r.retireInvites)
   this.renews.splice(ri,1)
  }
  for(const inv of this.invites){
   if(inv.channel!==ch.id)continue
   // A departing admitter loses its grant (the owner keeps admitting); a departing person-link guest spends the link.
   if(inv.admitter===id&&!inv.admitterRetired&&inv.admitterTicket)extraInvites.push({inviteId:inv.inviteId,kind:'admitter',ticket:inv.admitterTicket})
   if(inv.mode==='person'&&(inv.joined?.includes(id)||inv.policy.recipient===id)){
    if(!inv.admitterRetired&&inv.admitterTicket)extraInvites.push({inviteId:inv.inviteId,kind:'admitter',ticket:inv.admitterTicket})
    if(!inv.claimRetired)extraInvites.push({inviteId:inv.inviteId,kind:'claim',ticket:inv.claimTicket})
   }
  }
  const addUniqueInvites=(dst:RetireInviteGrant[],src:RetireInviteGrant[])=>{
   for(const g of src){
    if(!dst.some(x=>x.inviteId===g.inviteId&&x.kind===g.kind&&x.ticket.cid===g.ticket.cid))dst.push(g)
   }
  }
  // Minted grants are retired (status checked first), so a journaled-but-never-activated
  // grant cannot wedge the removal the way a plain revoke of an unknown grant would.
  const cur=this.s.removals.find(r=>r.channel===ch.id&&r.agent===id)
  if(cur){this.addExtra(cur,minted);if(extraInvites.length)addUniqueInvites(cur.extraInvites??=[],extraInvites);return}
  if(ch.members.includes(id)||ticket||minted.length||extraInvites.length){
   const dedupedInvites:RetireInviteGrant[]=[]
   addUniqueInvites(dedupedInvites,extraInvites)
   const r:Removal={channel:ch.id,agent:id,ticket,...(dedupedInvites.length?{extraInvites:dedupedInvites}:{}) }
   this.addExtra(r,minted)
   this.s.removals.push(r)
  }
 }
 private addExtra(r:Removal,ts:Ticket[]){
  for(const t of ts){
   if(t.cid===r.ticket?.cid||r.extra?.some(x=>x.cid===t.cid))continue
   ;(r.extra??=[]).push(t)
  }
 }
 /** Revokes a grant unless the host already reports it inactive (journaled-only, revoked, expired). */
 private async retire(t:Ticket){
  const a=this.conn().access
  if(typeof a.active==='function'&&!(await net(()=>a.active!(t))))return
  await net(()=>a.revoke(t))
 }
 /** Replays removal intents: revoke parent admitter/claim grants, then channel grants, then commit. */
 private async completeRemovals(){
  const access=this.conn().access
  while(this.s.removals.length){
   const r=this.s.removals[0]
   // Retire parent admitter grants before derived child channel grants.
   if(r.extraInvites?.length){
    const ordered=[...r.extraInvites].sort((a,b)=>a.kind===b.kind?0:a.kind==='admitter'?-1:1)
    for(const inv of ordered){
     const rec=this.invites.find(x=>x.inviteId===inv.inviteId)
     if(rec&&((inv.kind==='admitter'&&rec.admitterRetired)||(inv.kind==='claim'&&rec.claimRetired)))continue
     if(typeof access.revokeInviteGrant==='function')await net(()=>access.revokeInviteGrant!(inv.ticket,inv.kind,inv.inviteId))
     if(rec){
      if(inv.kind==='admitter')rec.admitterRetired=true
      else rec.claimRetired=true
     }
     await this.persist()
    }
   }
   // Resolve the previous ticket before removing the member from the MLS group.
   if(r.ticket)await this.retire(r.ticket)
   for(const t of r.extra??[])await this.retire(t)
   const ch=this.s.rooms.find(c=>c.id===r.channel)
   for(let attempt=0;ch&&ch.members.includes(r.agent);attempt++){
    if(attempt>=3)throw new Retry('membership change pending')
    this.ctlRoom(2*ch.members.length+2)
    await this.prepareCommit(ch)
    if(!ch.members.includes(r.agent))break
    this.ctlRoom(2*ch.members.length+2)
    const from=this.s.groups[ch.id].epoch
    const x=await mls.remove(this.s.groups[ch.id],r.agent)
    if(await this.commitOwnerChange(ch,{op:'remove',channel:ch.id,member:r.agent,epoch:from,commit:x.commit,next:x.group},ch.members.filter(m=>m!==r.agent)))break
   }
   if(this.s.tickets[r.channel])delete this.s.tickets[r.channel][r.agent]
   if(this.s.renewedAt)delete this.s.renewedAt[pairKey(r.channel,r.agent)]
   this.s.removals.shift()
   await this.persist()
  }
  for(const [id,link] of Object.entries(this.s.agents)){
   if(link.status!=='revoking')continue
   await this.toAgent(id,{kind:'revoked'})
   this.s.agents[id]={...link,packages:[],status:'revoked'}
   this.s.members=this.s.members.filter(m=>m.id!==id)
   await this.persist()
  }
  for(const id of Object.keys(this.invited)){
   const stillIn=this.s.rooms.some(c=>c.members.includes(id))
   if(!stillIn){
    delete this.invited[id]
    this.s.members=this.s.members.filter(m=>m.id!==id)
   }
  }
 }
 /** Persisted changes are published; completion is reported only once the node confirmed them. */
 private async publish(confirm:boolean){
  await this.persist()
  this.emit()
  await this.flushCtl()
  await this.flushPosts()
  await this.persist()
  if(confirm&&this.s.ctl.length)throw new CourierError('not-ready','change saved; delivery to the node is pending and will retry')
 }
 private async begin(){
  this.conn()
  await this.resumeFence()
  await this.completeRemovals()
  await this.completeAdditions()
 }

 addAgent(name:string,invitation:string){return this.op(async()=>{
  await this.begin()
  const label=cleanLabel(name,'agent name')
  const inv=await parseInvitation(invitation)
  if(inv.id===this.me)throw new CourierError('forbidden','owner cannot be added as agent')
  if(this.s.agents[inv.id]||this.s.members.some(m=>m.id===inv.id))throw new CourierError('conflict','agent already added or revoked; create a fresh agent identity')
  // A new agent joins the workspace's first room (when it has space); add it to other rooms with setMembers.
  const home=this.s.rooms.slice(0,1).filter(ch=>ch.members.length<MAX_ROOM_MEMBERS)
  const usable:string[]=[]
  for(const p of inv.packages)if(await mls.usablePackage(inv.id,p))usable.push(p)
  if(home.length>usable.length)throw new CourierError('exhausted','not enough usable agent key packages')
  this.s.members.push({id:inv.id,name:label,role:'agent',paused:false})
  this.s.agents[inv.id]={session:inv.session,packages:usable,inSeq:0,outCursor:0,status:'active'}
  for(const ch of home)await this.intendAddition(ch,inv.id)
  await this.persist()
  await this.completeAdditions()
  await this.publish(false)
 })}
 removeAgent(id:string){return this.op(async()=>{
  if(id===this.me)throw new CourierError('forbidden','owner cannot be removed')
  this.conn()
  const link=this.s.agents[id],inv=this.invited[id]
  if((!link||link.status==='revoked')&&!inv)throw new CourierError('not-found','unknown agent')
  for(const ch of this.s.rooms)await this.intendRemoval(ch,id)
  if(link)link.status='revoking'
  await this.persist()
  await this.completeRemovals()
  await this.publish(true)
 })}
 pause(id:string,paused:boolean){return this.op(async()=>{
  if(typeof paused!=='boolean')throw new CourierError('invalid-input','paused must be boolean')
  await this.begin()
  this.activeAgent(id)
  const m=this.s.members.find(x=>x.id===id) as Member
  if(m.paused===paused)return
  m.paused=paused
  for(const ch of this.s.rooms)if(ch.members.includes(id))await this.sendMeta(ch)
  await this.publish(false)
 })}
 createRoom(name:string){return this.op(async()=>{
  await this.begin()
  const n=cleanLabel(name,'room name')
  // A new room starts with the owner and every active, unpaused agent.
  const want=Object.entries(this.s.agents).filter(([id,l])=>l.status==='active'&&!this.s.members.find(m=>m.id===id)?.paused).map(([id])=>id).slice(0,MAX_ROOM_MEMBERS-1)
  const id=rid('ch_')
  this.s.groups[id]=await mls.createGroup(this.s.device,id)
  const ch:Room={id,name:n,members:[this.me]}
  this.s.rooms.push(ch)
  for(const m of want)await this.intendAddition(ch,m)
  await this.persist()
  // An agent without a fresh key package joins on a later refresh, once it has published one.
  await this.completeAdditions()
  await this.publish(false)
  return id
 })}
 renameRoom(room:string,name:string){return this.op(async()=>{
  await this.begin()
  const ch=this.room(room),n=cleanLabel(name,'room name')
  if(ch.name===n)return
  ch.name=n
  await this.sendMeta(ch)
  await this.publish(false)
 })}
 setMembers(room:string,members:string[]){return this.op(async()=>{
  await this.begin()
  await this.applyMembers(this.room(room),this.wanted(members))
 })}
 /** Sets a room's agents. People who joined through an invite link stay in the room. */
 setAgents(room:string,agents:string[]){return this.op(async()=>{
  await this.begin()
  const ch=this.room(room)
  if(!Array.isArray(agents)||!agents.every(isStr))throw new CourierError('invalid-input','agents must be ids')
  for(const id of agents)if(id!==this.me&&this.s.agents[id]?.status!=='active')throw new CourierError('not-found','unknown agent')
  const people=ch.members.filter(m=>m!==this.me&&!this.s.agents[m]&&!!this.invited[m])
  await this.applyMembers(ch,unique([this.me,...people,...agents]))
 })}
 private async applyMembers(ch:Room,want:string[]){
  if(want.length>MAX_ROOM_MEMBERS)throw new CourierError('invalid-input',`a room holds at most ${MAX_ROOM_MEMBERS} members`)
  const removed=unique([...ch.members,...this.adds.filter(a=>a.channel===ch.id).map(a=>a.agent)]).filter(m=>!want.includes(m)),added=want.filter(m=>!ch.members.includes(m))
  if(!removed.length&&!added.length)return
  for(const id of added)if(!this.s.agents[id])throw new CourierError('forbidden','people join a room through an invite link')
  for(const id of removed)await this.intendRemoval(ch,id)
  for(const id of added)await this.intendAddition(ch,id)
  await this.persist()
  await this.completeRemovals()
  await this.completeAdditions()
  await this.publish(removed.length>0)
 }
 send(channel:string,text:string,mentions:string[],replyTo?:string,task?:Post['task'],a2a?:unknown){return this.op(async()=>{
  const ch=this.room(channel)
  const postId=rid('m_')
  const at=Date.now()
  const resolvedA2a=a2a??defaultA2AForPost(this.me,this.me,'ROLE_USER',channel,postId,at,text,replyTo,task)
  const post=parsePost({t:'post',id:postId,room:channel,text,at,mentions,replyTo,task,a2a:resolvedA2a},ch,this.me)
  if(!post)throw new CourierError('invalid-input','invalid message: text, mentions must be room members')
  if(replyTo!==undefined&&!this.s.messages.some(m=>m.id===replyTo&&m.room===channel))throw new CourierError('invalid-input','reply target not in room')
  if(this.busy(channel)){
   try{await this.begin()}catch(e){if(!(e instanceof Retry))throw e;this.online=false}
   if(this.busy(channel))throw new CourierError('not-ready','membership change pending; retry later')
  }
  await this.sealPost(ch,post)
  await this.publish(false)
 })}
 /** The room's first active, unpaused agent admits claims automatically; the owner admits on open as well. */
 private admitterFor(ch:Room):string|undefined{
  return ch.members.find(id=>id!==this.me&&this.s.agents[id]?.status==='active'&&!this.s.members.find(m=>m.id===id)?.paused&&!this.removing(ch.id,id))
 }
 createInvite(room:string,opts?:{mode?:InviteMode;recipient?:string;baseUrl?:string;role?:'human'|'agent'}):Promise<CreatedInvite>{return this.op(async()=>{
  await this.begin()
  const ch=this.room(room)
  const role=opts?.role??'human'
  if(role!=='human'&&role!=='agent')throw new CourierError('invalid-input','invite role must be human or agent')
  const a=this.conn().access
  if(typeof a.issueInviteGrants!=='function'||!a.spaceId)throw new CourierError('not-ready','invite links are unavailable on this connection')
  const mode:InviteMode=opts?.mode??(opts?.recipient!==undefined?'person':'anyone')
  if(mode!=='anyone'&&mode!=='person')throw new CourierError('invalid-input','invite mode must be anyone or person')
  let parsedRecipient:ReturnType<typeof parseVerifiedRecipient>|undefined
  if(mode==='person'){
   if(!isStr(opts?.recipient))throw new CourierError('invalid-input','a person invite needs an email address or wallet')
   try{parsedRecipient=parseVerifiedRecipient(opts.recipient)}
   catch(e){throw new CourierError('invalid-input',(e as Error).message)}
  }else if(opts?.recipient!==undefined)throw new CourierError('invalid-input','an anyone invite has no recipient')
  const admitter=this.admitterFor(ch)
  const admitterSession=admitter?this.s.agents[admitter].session:undefined
  if(admitter)this.ctlRoom(1)
  const inviteId=rid('inv_')
  const claimPair=newClaimKeyPair()
  // Grants first: the link stops working when its claim grant ends (one fixed lifetime, clamped by the node).
  const grants=await net(()=>a.issueInviteGrants!({inviteId,channel:ch.id,expiresAt:new Date(Date.now()+INVITE_LIFETIME_MS).toISOString(),claimDid:claimPair.did,...(admitterSession?{admitterSession}:{})}))
  const revokeGrants=async()=>{
   if(typeof a.revokeInviteGrant!=='function')return
   if(grants.admitterTicket)await a.revokeInviteGrant(grants.admitterTicket,'admitter',inviteId).catch(()=>undefined)
   await a.revokeInviteGrant(grants.claimTicket,'claim',inviteId).catch(()=>undefined)
  }
  const expiresAt=new Date(Math.min(grants.claimTicket.expires,grants.admitterTicket?.expires??Infinity)).toISOString()
  let host:string
  try{host=String((JSON.parse(grants.claimTicket.wire) as {host?:string}).host)}catch{host='https://node.tinycloud.xyz'}
  let policy:InvitePolicy
  try{
   policy=mls.signInvitePolicy(this.s.device,{
    inviteId,room:ch.id,mode,owner:this.me,account:a.account,spaceId:a.spaceId,
    ...(admitter?{admitter,admitterSession}:{}),
    ...(parsedRecipient?.kind==='did'?{recipient:parsedRecipient.value}:{}),
    ...(parsedRecipient?{recipientIdentifier:parsedRecipient}:{}),
    expiresAt,role,
   })
   const kv=await net(()=>a.kv(ch.id))
   await net(()=>createInviteJson(kv,invitePolicyKey(inviteId),policy))
  }catch(e){await revokeGrants();throw e}
  try{
   this.invites.push({
    inviteId,channel:ch.id,mode,...(parsedRecipient?{recipient:parsedRecipient.value}:{}),createdAt:Date.now(),expiresAt,claimDid:claimPair.did,policy,claimTicket:grants.claimTicket,
    ...(admitter?{admitter,admitterSession}:{}),
    ...(grants.admitterTicket?{admitterTicket:grants.admitterTicket}:{}),
    joined:[],delegated:[],
   })
   if(admitter&&grants.admitterTicket)await this.toAgent(admitter,{kind:'invite-auth',inviteId,channel:ch.id,policy,admitterTicket:grants.admitterTicket})
   await this.publish(false)
  }catch(e){
   if(!this.committed)await revokeGrants()
   throw e
  }
  const url=buildInviteUrl({v:2,inviteId,room:ch.id,owner:this.me,account:a.account,spaceId:a.spaceId,host,claimKey:claimPair,claimTicket:grants.claimTicket},opts?.baseUrl)
  return {inviteId,url,mode,...(parsedRecipient?{recipient:parsedRecipient.value}:{}),expiresAt}
 })}
 private inviteActive(inv:OwnerInvite){
  return !inv.off&&!inv.claimRetired&&Date.parse(inv.expiresAt)>Date.now()&&!(inv.mode==='person'&&(inv.joined?.length??0)>0)
 }
 listInvites(room?:string):InviteInfo[]{
  return this.invites.filter(inv=>room===undefined||inv.channel===room).map(inv=>({
   inviteId:inv.inviteId,room:inv.channel,mode:inv.mode,...(inv.recipient?{recipient:inv.recipient}:{}),
   createdAt:new Date(inv.createdAt).toISOString(),expiresAt:inv.expiresAt,joined:inv.joined?.length??0,active:this.inviteActive(inv),
  }))
 }
 revokeInvite(inviteId:string){return this.op(async()=>{
  const inv=this.invites.find(x=>x.inviteId===inviteId)
  if(!inv)throw new CourierError('not-found','unknown invite')
  if(inv.off)return
  inv.off=true;inv.offAt=Date.now()
  if(inv.admitter&&this.s.agents[inv.admitter]?.status==='active'){this.ctlRoom(1);await this.toAgent(inv.admitter,{kind:'invite-off',inviteId})}
  await this.persist()
  try{await this.retireSpentInvites()}catch(e){if(!(e instanceof Retry))throw e;this.online=false}
  await this.publish(false)
 })}
 /** Links that are off, expired or used stop accepting claims; their grants are retired once no admitted guest still depends on them. */
 private async retireSpentInvites(){
  const a=this.conn().access
  for(const inv of this.invites){
   if(this.inviteActive(inv))continue
   const ch=this.s.rooms.find(c=>c.id===inv.channel)
   // Apply any admission already in the room's log first, so a guest it let in keeps its admitter grant until renewed.
   if(ch&&!inv.admitterRetired&&this.s.fence?.channel!==ch.id)await this.catchUp(ch)
   const kv=await net(()=>a.kv(inv.channel))
   if(!inv.statusSent&&Date.parse(inv.expiresAt)>Date.now()){
    const state=inv.off?'off':'used'
    await net(async()=>createInviteJson(kv,inviteStatusKey(inv.inviteId),await signInviteStatus(this.s.device,inv.inviteId,state),()=>true))
    inv.statusSent=true;await this.persist()
   }
   // Turned-off links lose their claim grant at once; a used person link keeps it until its guest holds an owner-issued ticket.
   if(inv.off&&!inv.claimRetired){
    if(typeof a.revokeInviteGrant==='function'&&Date.parse(inv.expiresAt)>Date.now())await net(()=>a.revokeInviteGrant!(inv.claimTicket,'claim',inv.inviteId))
    inv.claimRetired=true;await this.persist()
   }
   const spentPerson=inv.mode==='person'&&(inv.joined?.length??0)>0
   if(!inv.admitterRetired&&inv.admitterTicket&&!(inv.delegated?.length)&&(inv.off||spentPerson||Date.parse(inv.expiresAt)<=Date.now())){
    if(typeof a.revokeInviteGrant==='function'&&Date.parse(inv.expiresAt)>Date.now())await net(()=>a.revokeInviteGrant!(inv.admitterTicket!,'admitter',inv.inviteId))
    inv.admitterRetired=true;await this.persist()
   }
  }
 }
 importHistory(archive:{rooms:Room[];messages:Post[]}){return this.op(async()=>{
  if(!isObj(archive)||!Array.isArray(archive.rooms)||!Array.isArray(archive.messages))throw new CourierError('invalid-input','invalid history archive')
  const account=this.conn().access.account
  let sanitized:{rooms:Room[];messages:Post[]}
  try{
   sanitized=importHistoryArchive({v:2,kind:'courier-history-archive',account,exportedAt:new Date(0).toISOString(),rooms:archive.rooms,messages:archive.messages},account)
  }catch(e){
   throw new CourierError('invalid-input',(e as Error)?.message??'invalid history archive')
  }
  this.s.importedRooms=clone(sanitized.rooms)
  this.s.importedMessages=clone(sanitized.messages)
  await this.persist()
 })}
 private async flushOwnerInvitePub(kv:unknown,inv:OwnerInvite,ch:Room){
  const p=inv.pendingPub
  if(!p)return
  if(!await this.publishable())throw new Retry('backup not confirmed')
  await net(()=>createInviteJson(kv,p.commitKey,p.commitRec))
  await net(()=>createInviteJson(kv,p.welcomeKey,p.welcomeRec))
  await net(()=>createInviteJson(kv,p.admittedKey,p.admittedRec))
  delete inv.pendingPub
  await this.sendMeta(ch)
  await this.persist()
 }
 private async reconcileInvites(){
  const a=this.conn().access
  // 1. Apply admissions an admitter agent recorded while this device was away.
  for(const ch of this.s.rooms){
   if(this.s.fence?.channel===ch.id)continue
   try{await this.catchUp(ch)}catch(e){if(!(e instanceof Retry))throw e;this.online=false}
  }
  await this.fillAwaiting()
  // 2. The owner admits claims itself when the link has no working admitter agent, or a claim has waited past the grace period.
  for(const inv of this.invites){
   const ch=this.s.rooms.find(c=>c.id===inv.channel)
   if(!ch)continue
   const kv=await net(()=>a.kv(ch.id))
   if(inv.pendingPub){await this.flushOwnerInvitePub(kv,inv,ch);continue}
   if(!this.inviteActive(inv)||this.busy(ch.id))continue
   const admitterLive=!!inv.admitter&&!inv.admitterRetired&&ch.members.includes(inv.admitter)&&this.admitterFor(ch)!==undefined&&this.s.agents[inv.admitter]?.status==='active'&&!this.s.members.find(m=>m.id===inv.admitter)?.paused
   const guests=claimGuests(inv.inviteId,await net(()=>listInviteKeys(kv,inviteClaimsPrefix(inv.inviteId))))
   // The grace period runs from when this workspace first saw the claim.
   const seen=inv.seen??={}
   for(const g of Object.keys(seen))if(!guests.includes(g))delete seen[g]
   for(const g of guests){
    if(!this.inviteActive(inv))break
    if(ch.members.includes(g)||inv.joined?.includes(g)){inv.joined=unique([...(inv.joined??[]),g]);delete seen[g];continue}
    if(await net(()=>readInviteJson(kv,inviteWelcomeKey(inv.inviteId,g))))continue
    // A room is full at MAX_ROOM_MEMBERS: further claims wait until someone leaves.
    if(ch.members.length>=MAX_ROOM_MEMBERS)break
    const claimRaw=await net(()=>readInviteJson(kv,inviteClaimKey(inv.inviteId,g)))
    let claim:Awaited<ReturnType<typeof verifyJoinClaim>>
    try{
     claim=claimRaw?await verifyJoinClaim(claimRaw,inv.inviteId,inv.channel):undefined
     if(claim&&(claim.guest!==g||!(await verifyRecipientBinding(inv.policy,claim,{verifyEmail:this.verifyEmail}))))claim=undefined
    }catch{claim=undefined}
    // A claim that does not check out is skipped; the others are still admitted.
    if(!claim||seen[g]===-1)continue
    seen[g]??=Date.now()
    if(admitterLive&&Date.now()-seen[g]<OWNER_ADMIT_GRACE_MS)continue
    await this.admitClaim(inv,ch,claim)
   }
  }
  await this.retireSpentInvites()
 }
 /** Owner admission of one verified claim: the commit record goes in first, then the welcome and admitted records. */
 private async admitClaim(inv:OwnerInvite,ch:Room,claim:NonNullable<Awaited<ReturnType<typeof verifyJoinClaim>>>){
  const a=this.conn().access
  await this.persist()
  await this.prepareCommit(ch)
  if(!this.inviteActive(inv)||ch.members.includes(claim.guest)||ch.members.length>=MAX_ROOM_MEMBERS)return
  this.ctlRoom(2*ch.members.length+2)
  const ticket=parseTicket(await net(()=>a.issue(ch.id,claim.guest,claim.session)),ch.id)
  if(!ticket||ticket.subject!==claim.guest)throw new CourierError('conflict','node issued an invalid grant')
  const name=guestName(claim.name,this.s.members.filter(m=>m.id!==claim.guest).map(m=>m.name))
  const role=guestRole(inv.policy,claim.role)
  const from=this.s.groups[ch.id].epoch
  let r:Awaited<ReturnType<typeof mls.add>>
  try{r=await mls.add(this.s.groups[ch.id],claim.guest,claim.keyPackage)}
  catch(e){
   await this.retire(ticket).catch(()=>undefined)
   // A claim whose key package cannot be added is set aside; the guest can claim again from another device.
   if(e instanceof mls.MlsFailure){(inv.seen??={})[claim.guest]=-1;await this.persist();return}
   throw e
  }
  await this.commitOwnerChange(ch,{op:'admit',channel:ch.id,member:claim.guest,epoch:from,commit:r.commit,next:r.group,welcome:r.welcome,ticket,
   admit:{inviteId:inv.inviteId,session:claim.session,name,role}},[...ch.members,claim.guest])
 }
 refresh(){return this.op(async()=>{
  if(this.s.fault||!connectedOf(this.t))return
  const before=JSON.stringify(this.s)
  try{await this.resumeFence()}catch(e){if(!(e instanceof Retry))throw e;this.online=false}
  try{await this.reconcileInvites()}catch(e){if(!(e instanceof Retry))throw e;this.online=false}
  try{await this.completeRemovals()}catch(e){if(!(e instanceof Retry))throw e;this.online=false}
  await this.flushCtl()
  await this.flushPosts()
  for(const id of Object.keys(this.s.agents)){
   if(this.s.agents[id].status!=='active')continue
   try{await this.pullAgent(id)}catch(e){if(!(e instanceof Retry))throw e;this.online=false}
  }
  if(!this.s.removals.length)try{await this.completeAdditions();await this.flushCtl()}catch(e){if(!(e instanceof Retry))throw e;this.online=false}
  try{await this.planRenewals();await this.completeRenewals()}catch(e){if(!(e instanceof Retry))throw e;this.online=false}
  for(const ch of this.s.rooms){
   try{await this.drain(ch.id)}catch(e){if(!(e instanceof Retry))throw e;this.online=false}
  }
  await this.saveIfChanged(before)
 },false)}

 /** Agent outbox: signed key package batches, read in order; gaps are retried, never skipped. */
 private async pullAgent(id:string){
  const link=this.s.agents[id]
  const prefix=outbox(id)
  const seqs=await this.listSeqs(prefix)
  while(seqs.has(link.outCursor)){
   const seq=link.outCursor
   const value=await net(()=>this.t.read(prefix+seqKey(seq)))
   if(value===undefined)return
   const b=await decodeFrame(value,{from:id,to:this.me,dir:'out',seq})
   const pk=b?.kind==='packages'&&Array.isArray(b.packages)&&b.packages.length<=MAX_HELD_PACKAGES?b.packages:undefined
   if(!pk||!pk.every(isStr)){link.stalled=true;this.s.rejected++;return}
   link.packages=(await Promise.all(link.packages.map(async p=>await mls.usablePackage(id,p)?p:''))).filter(Boolean)
   for(const p of pk as string[]){
    if(link.packages.length>=MAX_HELD_PACKAGES)break
    if(!link.packages.includes(p)&&await mls.usablePackage(id,p))link.packages.push(p)
   }
   delete link.stalled;link.outCursor++
  }
 }
 protected onPost(post:Post){
  if(post.sender===this.me||!post.mentions.includes(this.me))return
  const woken=(this.s.woken??=[])
  if(woken.includes(post.id))return
  const wakes=(this.s.wakes??=[])
  wakes.push(post)
  if(wakes.length>MAX_WAKES)wakes.splice(0,wakes.length-MAX_WAKES)
  woken.push(post.id)
  if(woken.length>MAX_WOKEN)woken.splice(0,woken.length-MAX_WOKEN)
 }
 takeWakes(){return this.op(async()=>{
  const w=this.s.wakes??[]
  if(!w.length)return []
  this.s.wakes=[]
  await this.persist()
  return w
 },false)}
}

/**
 * Workspace options. `backup` keeps the member's own encrypted backup in sync and restores it into an empty vault.
 * One device holds the active copy: once another device restores, this one stops sending (code `superseded`).
 */
export interface WorkspaceOptions{verifyEmail?:EmailProofVerifier;backup?:BackupSyncOptions}
/** Opens the vault with backups; a copy another device has taken over is refused with code `superseded`. */
async function withBackup(vault:Vault,backup:BackupSyncOptions,fresh=false):Promise<Vault>{
 try{return fresh?await freshBackedUpVault(vault,backup):await backedUpVault(vault,backup)}
 catch(e){if((e as {code?:unknown})?.code==='superseded')throw new CourierError('superseded',SUPERSEDED_MESSAGE);throw e}
}

export async function ownerWorkspace(transport:Transport,vault:Vault,opts?:WorkspaceOptions):Promise<OwnerWorkspace>{
 if(!connectedOf(transport))throw new CourierError('not-ready','owner workspace requires a connected transport')
 if(opts?.backup)vault=await withBackup(vault,opts.backup)
 let s=loadState<OwnerState>(await vault.load(),'owner')
 let fresh=false
 if(!s){
  const device=await mls.device(1)
  const general=rid('ch_')
  s={v:V,kind:'owner',device,pending:[],ctl:[],rejected:0,tails:{},seqs:{},tickets:{},removals:[],
   members:[{id:device.id,name:'Owner',role:'human',paused:false}],
   rooms:[{id:general,name:'General',members:[device.id]}],
   groups:{[general]:await mls.createGroup(device,general)},messages:[],agents:{},wakes:[],woken:[]}
  fresh=true
 }
 const ws=new OwnerEngine(transport,vault,s)
 ws.setEmailVerifier(opts?.verifyEmail)
 try{await ws.boot(fresh)}catch(e){ws.close();throw e}
 return ws
}

/** Explicit owner device re-enrollment: generates a new MLS identity, writes v2 authority, and initializes fresh workspace state. */
export async function rebindOwnerWorkspace(transport:Transport,vault:Vault,opts?:WorkspaceOptions):Promise<OwnerWorkspace>{
 const c=connectedOf(transport)
 if(!c)throw new CourierError('not-ready','owner workspace requires a connected transport')
 if(await vault.load()!==undefined)throw new CourierError('conflict','vault is already initialized; use a fresh vault on re-enrollment')
 if(opts?.backup)vault=await withBackup(vault,opts.backup,true)
 if(typeof c.access.rebind!=='function')throw new CourierError('not-ready','access adapter does not support explicit rebind')
 const device=await mls.device(1)
 await c.access.rebind(device.id)
 const general=rid('ch_')
 const s:OwnerState={v:V,kind:'owner',device,pending:[],ctl:[],rejected:0,tails:{},seqs:{},tickets:{},removals:[],
  members:[{id:device.id,name:'Owner',role:'human',paused:false}],
  rooms:[{id:general,name:'General',members:[device.id]}],
  groups:{[general]:await mls.createGroup(device,general)},messages:[],agents:{},wakes:[],woken:[]}
 const ws=new OwnerEngine(transport,vault,s)
 ws.setEmailVerifier(opts?.verifyEmail)
 await ws.importHistory({rooms:[],messages:[]})
 try{await ws.boot(true)}catch(e){ws.close();throw e}
 return ws
}

// ---- agent ---------------------------------------------------------------------
interface PendingAdmit{
 inviteId:string;channel:string;policy:InvitePolicy;admitterTicket:Ticket;
 status:'watching'|'publishing'|'admitted'|'failed'|'revoked';error?:string;
 done?:string[];
 offPending?:boolean // turned off while an admission was being published
 pendingPub?:{
  guest:string;commitKey:string;commitRec:DelegatedCommitRecord;
  welcomeKey:string;welcomeRec:InviteWelcomeRecord;
  admittedKey:string;admittedRec:InviteAdmittedRecord;
  // Applied once the commit record is in the log. Absent on records written before the group advanced.
  next?:Group;room?:Room;member?:Member;applied?:boolean
 }
}
interface ChannelMeta{owner:string;account?:string;spaceId?:string;host?:string;enrollmentMode?:'device'|'invite'}
interface AgentState extends BaseState{
 kind:'agent';invitation:string;session:string;owner?:string;status:'unpinned'|'active'|'revoked'
 enrollmentMode?:'device'|'invite'
 channelMeta?:Record<string,ChannelMeta>
 inCursor:number;outSeq:number;tickets:Record<string,Ticket>
 streamTicketSeq?:Record<string,number>
 ackedTicketCids?:Record<string,string>
 inviteAuths?:PendingAdmit[]
 halt?:string  // control log halted at inCursor (corrupt/unappliable); re-fetched each sync, resumes on valid repair
 nextCheck?:number;wakes:Post[];woken:string[]
 replacements?:Record<string,Ticket> // signed candidates, separate from confirmed grants
 lookup?:{at:number;next:number;found?:{seq:number;ticket:Ticket}}
 ahead?:Record<string,number> // channel -> seq of a 'ticket' frame installed ahead of the cursor
}

class AgentEngine extends Core<AgentState> implements Agent{
 private verified=false
 /** Ticket currently installed in this process's Access, per channel. */
 private installed=new Map<string,Ticket>()
 private admitterCache=new Map<string,AdmitterHandle>()
 private sseControllers=new Map<string,AbortController>()
 private activeHint?:()=>void
 private deliveryUnlisten?:()=>void
 private verifyEmail?:EmailProofVerifier
 setEmailVerifier(fn?:EmailProofVerifier){this.verifyEmail=fn}
 get id(){return this.me}
 invitation(){return this.s.invitation}
 tickets():Record<string,Ticket>{return clone(this.s.tickets)}
 private channelOwner(ch:string):string|undefined{return this.s.channelMeta?.[ch]?.owner??this.s.owner}
 private isInviteChannel(ch:string):boolean{return (this.s.channelMeta?.[ch]?.enrollmentMode??this.s.enrollmentMode)==='invite'}
 async sseTargets():Promise<SseTarget[]>{
  const c=connectedOf(this.t)
  const defaultSpace=c?.access.spaceId
  if(!c||this.closed)return []
  const out:SseTarget[]=[]
  const sessionH=c.access.sessionHooks?.()
  if(sessionH&&this.s.enrollmentMode!=='invite'&&defaultSpace){
   out.push({hooks:sessionH,spaceId:defaultSpace,pathPrefix:`${ROOT}devices/${this.me}/in`})
  }
  if(typeof c.access.hooks==='function'){
   for(const ch of Object.keys(this.s.groups)){
    const h=await c.access.hooks(ch).catch(()=>undefined)
    const chSpace=c.access.channelSpaceId?.(ch)??this.s.channelMeta?.[ch]?.spaceId??defaultSpace
    if(h&&chSpace)out.push({hooks:h,spaceId:chSpace,pathPrefix:`${STREAM}${ch}`})
   }
  }
  if(defaultSpace){
   for(const auth of this.s.inviteAuths??[]){
    if(auth.status!=='watching'&&auth.status!=='publishing')continue
    try{
     const handle=await this.admitterHandleFor(auth)
     const ah=await handle.hooks()
     if(ah)out.push({hooks:ah,spaceId:defaultSpace,pathPrefix:`${INVITES}${auth.inviteId}/claims`})
    }catch{/* retry on next sync */}
   }
  }
  return out
 }
 snapshot():Snapshot{
  const joined=Object.keys(this.s.groups).length>0||(this.s.enrollmentMode!=='invite'&&this.s.inCursor>0)
  return clone({...this.base(),connected:this.base().connected&&joined&&this.s.status==='active'&&!this.s.halt,members:this.s.members,rooms:this.s.rooms,messages:this.s.messages})
 }
 subscribe(listener:(s:Snapshot)=>void){this.listeners.add(listener);return ()=>{this.listeners.delete(listener)}}
 listen(hint:()=>void):()=>void{
  this.activeHint=hint
  const c=connectedOf(this.t)
  if(c&&!this.deliveryUnlisten){
   try{this.deliveryUnlisten=c.delivery.listen?.(hint,()=>Object.keys(this.s.groups))}catch{/* optional */}
  }
  const h=c?.access.sessionHooks?.()
  const spaceId=c?.access.spaceId
  if(h&&spaceId&&this.s.enrollmentMode!=='invite'&&!this.sseControllers.has('inbox')){
   const ac=new AbortController()
   this.sseControllers.set('inbox',ac)
   void (async()=>{
    try{
     for await (const _ev of h.subscribe([{space:spaceId,service:'kv',pathPrefix:`${ROOT}devices/${this.me}/in`}],{signal:ac.signal,onReady:hint})){
      if(ac.signal.aborted||this.closed)break
      hint()
     }
    }catch{/* fallback polling recovers */}
   })()
  }
  void this.syncInviteListeners()
  return ()=>{
   this.activeHint=undefined
   try{this.deliveryUnlisten?.()}catch{/* ignore */}
   this.deliveryUnlisten=undefined
   for(const ac of this.sseControllers.values())ac.abort()
   this.sseControllers.clear()
  }
 }
 private async syncInviteListeners(){
  const hint=this.activeHint
  const c=connectedOf(this.t)
  if(!hint||!c||!c.access.spaceId||this.closed)return
  const watching=new Set((this.s.inviteAuths??[]).filter(a=>a.status==='watching').map(a=>`invite:${a.inviteId}`))
  for(const [k,ac] of this.sseControllers){
   if(k.startsWith('invite:')&&!watching.has(k)){ac.abort();this.sseControllers.delete(k)}
  }
  for(const auth of this.s.inviteAuths??[]){
   const key=`invite:${auth.inviteId}`
   if(auth.status!=='watching'||this.sseControllers.has(key))continue
   try{
    const handle=await this.admitterHandleFor(auth)
    const hooks=await handle.hooks()
    if(!hooks||!this.activeHint||this.closed)continue
    const ac=new AbortController()
    this.sseControllers.set(key,ac)
    const spaceId=c.access.spaceId
    void (async()=>{
     try{
      for await (const _ev of hooks.subscribe([{space:spaceId,service:'kv',pathPrefix:`${INVITES}${auth.inviteId}/claims`}],{signal:ac.signal,onReady:hint})){
       if(ac.signal.aborted||this.closed)break
       hint()
      }
     }catch{/* fallback recovers */}
    })()
   }catch{/* will retry on next sync */}
  }
 }
 close():Promise<void>{
  if(this.closed)return this.closeVault()
  this.closed=true
  this.activeHint=undefined
  try{this.deliveryUnlisten?.()}catch{/* ignore */}
  this.deliveryUnlisten=undefined
  for(const ac of this.sseControllers.values())ac.abort()
  this.sseControllers.clear()
  return this.closeVault()
 }
 protected canUse(c:string){return this.installed.has(c)}
 /** Installs `ticket`, atomically replacing whatever this process holds for the channel. */
 private async install(c:Connected,channel:string,ticket:Ticket){
  await c.access.accept(ticket,this.me,this.installed.get(channel))
  this.installed.set(channel,ticket)
 }
 private uninstall(channel:string){
  this.installed.delete(channel)
  try{this.conn().access.forget?.(channel)}catch{/* ignore */}
 }
 /** A later frame may replace or withdraw a candidate before it is needed.
  * On a failed activation keep the current ticket. Transient errors retain
  * the candidate too, so no additional owner action is required. */
 private async activateCandidate(channel:string){
  const ticket=this.s.replacements?.[channel]
  if(!ticket)return
  if(ticket.expires>Date.now()+EXPIRED_MS){
   try{
    await this.install(this.conn(),channel,ticket)
    this.s.tickets[channel]=ticket
   }catch(e){
    const code=(e as {code?:unknown})?.code
    if(code==='invalid-input'||code==='conflict'||code==='forbidden')this.s.rejected++
    else if(code!=='revoked')return
   }
  }
  delete this.s.replacements![channel]
 }
 /** Pin the owner only from the node's trusted authority record; install every held ticket. */
 private async ready():Promise<Connected|undefined>{
  const c=connectedOf(this.t)
  if(!c||this.s.status==='revoked')return undefined
  if(!this.verified){
   if(this.s.enrollmentMode==='invite'&&isStr(this.s.owner)&&DID.test(this.s.owner)){
    this.verified=true
   }else{
    const auth=await net(()=>c.access.authority())
    if(!isStr(auth)||!DID.test(auth))throw new Retry('owner authority not published yet')
    if(this.s.owner===undefined){this.s.owner=auth;this.s.status='active';await this.persist()}
    else if(this.s.owner!==auth){this.s.fault='owner authority changed';throw new CourierError('conflict','owner authority does not match the pinned owner')}
    this.verified=true
   }
  }
  for(const ch of Object.keys(this.s.replacements??{}))await this.activateCandidate(ch)
  // Per channel: a stale (e.g. revoked while offline) ticket only blocks its own channel.
  // Only the newest held ticket is ever tried; lapsed ones wait for the owner's replacement.
  for(const [ch,ticket] of Object.entries(this.s.tickets)){
   if(this.installed.get(ch)?.cid===ticket.cid||ticket.expires<=Date.now()+EXPIRED_MS)continue
   try{await this.install(c,ch,ticket)}catch{/* retried next sync */}
  }
  return c
 }
 private async sync(){
  if(this.s.fault)return
  const c=await this.ready()
  if(!c)return
  await this.flushCtl()
  if(this.s.enrollmentMode!=='invite')await this.pull()
  if(this.s.fault||this.s.halt||this.s.status!=='active')return
  await this.ready()
  await this.reconcileChannelTickets()
  await this.reconcileChannelCommits()
  await this.ready()
  await this.flushPosts()
  for(const ch of Object.keys(this.s.groups)){
   try{await this.drain(ch)}catch(e){if(!(e instanceof Retry))throw e;this.online=false}
  }
  await this.processInviteAuths()
  if(this.s.enrollmentMode!=='invite')await this.replenish()
 }
 refresh(){return this.op(async()=>{
  if(!connectedOf(this.t))throw new CourierError('not-ready','not connected')
  const before=JSON.stringify(this.s)
  try{await this.sync()}
  catch(e){if(!(e instanceof Retry))throw e;this.online=false}
  finally{await this.saveIfChanged(before)}
 },false)}
 takeWakes(){return this.op(async()=>{
  const w=this.s.wakes
  if(!w.length)return []
  this.s.wakes=[]
  await this.persist()
  return w
 },false)}
 send(channel:string,text:string,mentions:string[],replyTo?:string,task?:Post['task'],a2a?:unknown){return this.op(async()=>{
  if(connectedOf(this.t)){
   const before=JSON.stringify(this.s)
   try{await this.sync()}catch(e){if(!(e instanceof Retry))throw e;this.online=false}
   await this.saveIfChanged(before)
  }
  if(this.s.status==='revoked')throw new CourierError('revoked','agent was removed by the owner')
  if(this.s.status!=='active'||(!this.channelOwner(channel)&&!this.s.owner)||(!this.isInviteChannel(channel)&&!this.s.inCursor))throw new CourierError('not-ready','agent has not been added by an owner yet')
  if(this.s.halt)throw new CourierError('not-ready','owner control log halted: '+this.s.halt)
  const ch=this.s.rooms.find(c=>c.id===channel)
  const g=this.s.groups[channel]
  if(!ch||!g)throw new CourierError('not-found','unknown room')
  if(!this.canUse(channel)||this.s.tickets[channel]?.expires<=Date.now())throw new CourierError('not-ready','room access unavailable')
  if(!sameSet(ch.members,g.members))throw new CourierError('not-ready','membership update pending')
  if(this.s.members.find(m=>m.id===this.me)?.paused)throw new CourierError('paused','agent is paused by the owner')
  const postId=rid('m_')
  const at=Date.now()
  const senderRole=this.s.members.find(m=>m.id===this.me)?.role==='human'?'ROLE_USER':'ROLE_AGENT'
  const resolvedA2a=a2a??defaultA2AForPost(this.channelOwner(channel)??this.s.owner??this.me,this.me,senderRole,channel,postId,at,text,replyTo,task)
  const post=parsePost({t:'post',id:postId,room:channel,text,at,mentions,replyTo,task,a2a:resolvedA2a},ch,this.me)
  if(!post||new TextEncoder().encode(JSON.stringify(post)).length>256*1024)throw new CourierError('invalid-input','invalid or oversized message')
  if(replyTo!==undefined&&!this.s.messages.some(m=>m.id===replyTo&&m.room===channel))throw new CourierError('invalid-input','reply target not in room')
  // Local echo is confirmed once persisted; the exact ciphertext is appended now or on a later refresh.
  await this.sealPost(ch,post)
  await this.persist()
  this.emit()
  try{if(await this.ready())await this.flushPosts()}catch(e){if(!(e instanceof Retry))throw e;this.online=false}
  await this.persist()
 })}

 /** Owner control log: strictly in order, gaps retried, corrupt frames halt (never skipped). */
 private async pull(){
  const owner=this.s.owner as string
  const prefix=inbox(this.me)
  const seqs=await this.listSeqs(prefix)
  while(seqs.has(this.s.inCursor)&&this.s.status==='active'&&!this.s.fault){
   const seq=this.s.inCursor
   const value=await net(()=>this.t.read(prefix+seqKey(seq)))
   if(value===undefined){this.s.halt='missing control record';return}
   const raw=await decodeFrame(value,{from:owner,to:this.me,dir:'in',seq})
   const body=raw&&checkOwnerBody(raw)
   if(!body){this.s.halt='corrupt control frame '+seq;return}
   const bk=clone(this.s),acc=new Map(this.installed)
   try{await this.apply(body,owner,seq)}
   catch(e){
    if(e instanceof Retry)throw e
    await this.restore(bk);this.installed=acc
    this.s.halt='control frame '+seq+' could not be applied';return
   }
   delete this.s.halt
   this.s.inCursor++
   await this.persist()
  }
  if([...seqs].some(n=>n>this.s.inCursor))this.s.halt='control gap'
 }
 /** True only when Access definitively refuses the held grant (revoked/expired/dropped), not on network errors. */
 private async lostAuthority(c:string):Promise<boolean>{
  if(!this.installed.has(c))return false
  try{await this.conn().access.kv(c);return false}
  catch(e){const code=(e as {code?:unknown})?.code;return code==='revoked'||code==='forbidden'}
 }
 /**
  * Scans a bounded window of the ordered control log past the cursor for the newest owner-signed
  * replacement ticket for `c` and installs it. Stops at a corrupt frame, a removal of `c` or a
  * revocation: authority that is about to be withdrawn is never installed early.
  */
 private async installAhead(c:string,owner:string):Promise<boolean>{
  const conn=this.conn(),prefix=inbox(this.me)
  // Resume a bounded scan at the same commit, even after a cold restart. Never
  // consume the old ratchet just because its successor ticket is several pages away.
  const seqs=await this.listSeqs(prefix)
  const at=this.s.inCursor
  if(this.s.lookup?.at!==at)this.s.lookup={at,next:at+1}
  const scan=this.s.lookup
  for(let i=0;i<LOOKAHEAD&&seqs.has(scan.next);i++){
   const seq=scan.next
   const value=await net(()=>this.t.read(prefix+seqKey(seq)))
   if(value===undefined)throw new Retry('waiting for control record')
   const raw=await decodeFrame(value,{from:owner,to:this.me,dir:'in',seq})
   const body=raw&&checkOwnerBody(raw)
   if(!body)throw new Retry('waiting for valid control record')
   if(body.kind==='revoked'||(body.kind==='removed'&&body.channel===c)){
    delete this.s.lookup
    return false
   }
   if(body.kind==='ticket'&&body.channel===c&&body.ticket.subject===this.me&&body.ticket.expires>Date.now()+EXPIRED_MS)scan.found={seq,ticket:body.ticket}
   scan.next++
  }
  if(seqs.has(scan.next))throw new Retry('continuing grant lookup')
  const found=scan.found
  if(!found)throw new Retry('waiting for a replacement grant')
  try{await this.install(conn,c,found.ticket)}
  catch{throw new Retry('replacement grant pending acceptance')}
  delete this.s.lookup
  if(this.s.replacements)delete this.s.replacements[c]
  this.s.tickets[c]=found.ticket
  ;(this.s.ahead??={})[c]=found.seq
  return true
 }
 private dropChannel(id:string){
  delete this.s.groups[id];delete this.s.tails[id];delete this.s.seqs[id];delete this.s.tickets[id]
  if(this.s.channelMeta)delete this.s.channelMeta[id]
  if(this.s.replacements)delete this.s.replacements[id]
  if(this.s.ahead)delete this.s.ahead[id]
  this.installed.delete(id);this.conn().access.forget?.(id)
  this.s.pending=this.s.pending.filter(p=>p.channel!==id)
  this.s.rooms=this.s.rooms.filter(c=>c.id!==id)
  this.s.messages=this.s.messages.filter(m=>m.room!==id)
  this.s.wakes=this.s.wakes.filter(m=>m.room!==id)
 }
 private async apply(b:OwnerBody,owner:string,seq:number){
  switch(b.kind){
   case 'revoked':
    for(const id of this.installed.keys())this.conn().access.forget?.(id)
    this.s.status='revoked';this.s.groups={};this.s.rooms=[];this.s.wakes=[];this.s.messages=[]
    this.s.pending=[];this.s.tickets={};this.s.tails={};this.s.seqs={};this.installed.clear();delete this.s.ahead;delete this.s.replacements;delete this.s.lookup
    return
   case 'removed':return this.dropChannel(b.channel)
   case 'welcome':{
    if(this.s.groups[b.channel])throw new Error('duplicate welcome')
    const c=this.conn()
    this.s.groups[b.channel]=await mls.join(this.s.device,owner,b.channel,b.welcome)
    // A ticket revoked while offline must not wedge the log before its 'removed' frame.
    try{await this.install(c,b.channel,b.ticket)}catch{/* retried by ready() */}
    this.s.tickets[b.channel]=b.ticket
    delete this.s.tails[b.channel];delete this.s.seqs[b.channel]
    return
   }
   case 'ticket':{
    // Never resurrects: a replacement for a channel we do not hold (removed earlier in the
    // log) or naming another subject is counted and skipped, never installed.
    if(!this.s.groups[b.channel]||b.ticket.subject!==this.me){this.s.rejected++;return}
    const ahead=this.s.ahead?.[b.channel]
    if(ahead!==undefined){
     if(seq<ahead)return // superseded by a newer replacement already installed
     delete this.s.ahead![b.channel]
    }
    if(this.s.tickets[b.channel]?.cid===b.ticket.cid)return
    // Stage only the latest signed candidate. Activate before a dependent
    // commit or after the batch, so a later removal wins without a new grant.
    ;(this.s.replacements??={})[b.channel]=b.ticket
    return
   }
   case 'commit':{
    // Admissions recorded in the room's log come before a later owner commit.
    if(this.s.groups[b.channel]&&this.s.groups[b.channel].epoch<b.epoch)await this.catchUpTo(b.channel,b.epoch)
    const g=this.s.groups[b.channel]
    // Already applied from the room's log: the recorded commit at that epoch is this one.
    if(g&&g.epoch>b.epoch&&await this.recordedOwnerCommit(b.channel,owner,b.epoch,b.commit))return
    if(!g||g.epoch!==b.epoch)throw new Error('commit does not follow the current epoch')
    await this.activateCandidate(b.channel)
    // Never flush an offline send across a membership boundary. The owner
    // has fenced this epoch. Finish bounded catch-up before advancing.
    try{
     if(!this.canUse(b.channel))throw new Retry('reinstall channel authority')
     await this.drain(b.channel)
    }catch(e){
     if(!(e instanceof Retry)||(this.canUse(b.channel)&&!(await this.lostAuthority(b.channel))))throw e
     // The held grant was revoked or lapsed (e.g. owner signed out) and its replacement is
     // ordered after this commit. Skip catch-up only on an explicit removal.
     if(await this.installAhead(b.channel,owner))await this.drain(b.channel)
     else this.uninstall(b.channel)
    }
    delete this.s.lookup
    if(this.canUse(b.channel)&&this.s.tails[b.channel]?.cursor.more)throw new Retry('replaying previous epoch')
    const next=await mls.advance(this.s.groups[b.channel],owner,b.commit)
    if(!next.members.includes(this.me))return this.dropChannel(b.channel)
    this.s.groups[b.channel]=next
    this.dropStale()
    return
   }
   case 'meta':{
    if(this.s.groups[b.channel]&&this.s.groups[b.channel].epoch<b.epoch)await this.catchUpTo(b.channel,b.epoch)
    // The room moved on through recorded admissions; the owner sends fresh metadata once it has applied them.
    if(this.s.groups[b.channel]&&this.s.groups[b.channel].epoch>b.epoch&&this.channelOwner(b.channel))return
    await this.applySealedMeta(b.channel,owner,b.epoch,b.packet)
    return
   }
   case 'invite-auth':{
    if(b.policy.admitter!==this.me||!mls.verifyInvitePolicy(owner,b.policy)||b.admitterTicket.channel!==b.channel){
     throw new Error('invalid invite-auth policy')
    }
    const auths=this.s.inviteAuths??=[]
    if(!auths.some(x=>x.inviteId===b.inviteId)){
     auths.push({inviteId:b.inviteId,channel:b.channel,policy:b.policy,admitterTicket:b.admitterTicket,status:'watching'})
    }
    void this.syncInviteListeners()
    return
   }
   case 'invite-off':{
    const auth=this.s.inviteAuths?.find(x=>x.inviteId===b.inviteId)
    // An admission being published is finished first; the link stops right after it.
    if(auth?.status==='publishing')auth.offPending=true
    else if(auth){auth.status='revoked';delete auth.error}
    void this.syncInviteListeners()
    return
   }
  }
 }
 private async applySealedMeta(channel:string,owner:string,epoch:number,packet:string){
  const g=this.s.groups[channel]
  if(!g||g.epoch!==epoch)throw new Error('metadata out of sequence')
  const r=await mls.open(g,packet)
  const inner=parseJson(r.body)
  if(r.sender!==owner&&r.sender!==this.me&&!g.members.includes(r.sender))throw new Error('bad meta sender')
  if(!isObj(inner)||inner.t!=='meta'||inner.v!==V||inner.e!==epoch||!Array.isArray(inner.members))throw new Error('bad metadata')
  const ch=parseRoom(inner.room,channel)
  const ms=inner.members.map(parseMember)
  if(!ch||ms.some(m=>!m||!ch.members.includes(m.id)))throw new Error('bad metadata')
  if(!ch.members.includes(this.me)||!ch.members.includes(owner)||!sameSet(ch.members,r.group.members))throw new Error('bad meta membership')
  this.s.groups[channel]=r.group
  const members=ms as Member[]
  const idx=this.s.rooms.findIndex(c=>c.id===ch.id)
  if(idx<0)this.s.rooms.push(ch);else this.s.rooms[idx]=ch
  for(const row of members){
   const i=this.s.members.findIndex(m=>m.id===row.id)
   if(i<0)this.s.members.push(row);else this.s.members[i]=row
  }
  const known=new Set(this.s.rooms.flatMap(c=>c.members))
  this.s.members=this.s.members.filter(m=>known.has(m.id))
 }
 private async admitterHandleFor(auth:PendingAdmit):Promise<AdmitterHandle>{
  const cached=this.admitterCache.get(auth.inviteId)
  if(cached)return cached
  const c=this.conn()
  if(typeof c.access.openAdmitter!=='function')throw new Retry('admitter unavailable')
  const h=await c.access.openAdmitter(auth.admitterTicket,auth.inviteId,auth.channel)
  this.admitterCache.set(auth.inviteId,h)
  return h
 }
 /** Reconciles direct replacement tickets written to streams/<ch>/tickets/<me>/<seq> (for invite-joined guests). */
 private async reconcileChannelTickets(){
  const c=connectedOf(this.t)
  if(!c)return
  for(const ch of Object.keys(this.s.groups)){
   const owner=this.channelOwner(ch)
   if(!owner||!this.canUse(ch))continue
   let kv:unknown
   try{kv=await c.access.kv(ch)}catch{continue}
   const seqMap=this.s.streamTicketSeq??={}
   for(let step=0;step<16;step++){
    const seq=seqMap[ch]??0
    let rec:unknown
    try{rec=await readInviteJson(kv,channelTicketKey(ch,this.me,seq))}catch{break}
    if(!isObj(rec)||rec.v!==1||!isStr(rec.frame))break
    const bodyRaw=await decodeFrame(rec.frame,{from:owner,to:this.me,dir:'in',seq})
    const body=bodyRaw&&checkOwnerBody(bodyRaw)
    if(!body||body.kind!=='ticket'||body.channel!==ch||body.ticket.subject!==this.me){this.s.rejected++;seqMap[ch]=seq+1;break}
    if(this.s.tickets[ch]?.cid!==body.ticket.cid&&body.ticket.expires>Date.now()+EXPIRED_MS){
     ;(this.s.replacements??={})[ch]=body.ticket
     await this.activateCandidate(ch)
    }
    if(this.s.tickets[ch]?.cid!==body.ticket.cid)break
    seqMap[ch]=seq+1
   }
   const curTicket=this.s.tickets[ch]
   const acked=(this.s.ackedTicketCids??={})
   if(this.isInviteChannel(ch)&&curTicket&&(seqMap[ch]??0)>0&&acked[ch]!==curTicket.cid){
    try{
     const sig=await mls.sign(this.s.device,ticketAckCanon(ch,this.me,curTicket.cid))
     await createInviteJson(kv,channelTicketAckKey(ch,this.me,curTicket.cid),{v:1,channel:ch,guest:this.me,cid:curTicket.cid,sig})
     acked[ch]=curTicket.cid
     await this.persist()
    }catch{/* retried next sync */}
   }
  }
 }
 /** Reconciles delegated watcher commits or owner channel commits posted to streams/<ch>/commits/<epoch>. */
 private async reconcileChannelCommits(){
  const c=connectedOf(this.t)
  if(!c)return
  for(const ch of Object.keys(this.s.groups)){
   if(!this.channelOwner(ch)||!this.canUse(ch))continue
   try{await this.reconcileRoom(ch)}catch(e){if(!(e instanceof Retry))throw e;this.online=false}
  }
 }
 /** True when the room's log holds this owner commit at `epoch`. */
 private async recordedOwnerCommit(ch:string,owner:string,epoch:number,commit:string):Promise<boolean>{
  if(!this.canUse(ch))return false
  let rec:unknown
  try{rec=await readInviteJson(await this.conn().access.kv(ch),commitKey(ch,epoch))}catch{throw new Retry('room log unavailable')}
  const ownerRec=rec&&isObj(rec)?await verifyOwnerCommitRecord(rec,owner,ch):undefined
  return !!ownerRec&&ownerRec.epoch===epoch&&ownerRec.commit===commit
 }
 /** Applies recorded commits until the room reaches `epoch`; Retry while they are not readable yet. */
 private async catchUpTo(ch:string,epoch:number){
  if(this.canUse(ch))await this.reconcileRoom(ch,epoch)
  if((this.s.groups[ch]?.epoch??epoch)<epoch)throw new Retry('waiting for earlier room changes')
 }
 /** Applies the commit records in one room's log, oldest first. Returns once none is left to apply. */
 private async reconcileRoom(ch:string,upTo?:number){
  const c=this.conn()
  const owner=this.channelOwner(ch)
  if(!owner)return
  let kv:unknown
  try{kv=await c.access.kv(ch)}catch{throw new Retry('room unavailable')}
  for(let step=0;step<16;step++){
   const g=this.s.groups[ch]
   if(!g||(upTo!==undefined&&g.epoch>=upTo))return
   let rec:unknown
   try{rec=await readInviteJson(kv,commitKey(ch,g.epoch))}catch{throw new Retry('room log unavailable')}
   if(!rec||!isObj(rec))return
   if(rec.v===1&&rec.channel===ch&&rec.epoch===g.epoch&&isStr(rec.commit)&&isObj(rec.auth)){
    const auth=rec.auth as unknown as DelegatedAdmitAuth
    if(auth.admitter===this.me){
     // Our own admission: apply the state prepared for it.
     const mine=(this.s.inviteAuths??[]).find(x=>x.pendingPub?.commitKey===commitKey(ch,g.epoch)&&x.pendingPub.next&&!x.pendingPub.applied)
     if(!mine||JSON.stringify(mine.pendingPub!.commitRec)!==JSON.stringify(rec))return
     this.applyAdmit(mine)
     await this.persist()
     continue
    }
    await this.drain(ch).catch(()=>undefined)
    if(this.s.tails[ch]?.cursor.more)throw new Retry('replaying previous epoch')
    const when=admissionTime(rec.admittedAt,auth.policy?.expiresAt)
    const at=typeof when==='number'?when:Infinity
    const expires=Date.parse(auth.policy?.expiresAt)
    // Expiry is judged when the admitter let the guest in, not when this device reads the record.
    const next=await mls.advance(this.s.groups[ch],owner,rec.commit,auth,{now:Math.min(Date.now(),Number.isFinite(expires)?expires:Date.now(),at)})
    this.s.groups[ch]=next
    const existingCh=this.s.rooms.find(x=>x.id===ch)
    if(existingCh&&!existingCh.members.includes(auth.guest))existingCh.members.push(auth.guest)
    if(!this.s.members.some(m=>m.id===auth.guest)){
     const admRaw=await readInviteJson(kv,inviteAdmittedKey(auth.policy.inviteId,auth.guest)).catch(()=>undefined)
     const adm=admRaw?await verifyInviteAdmitted(admRaw,auth.admitter,auth.policy.inviteId,ch):undefined
     const name=guestName(adm?.name??'Member',this.s.members.map(m=>m.name))
     this.s.members.push({id:auth.guest,name,role:adm?guestRole(auth.policy,adm.role):'agent',paused:false})
    }
    this.dropStale()
    await this.persist()
    continue
   }
   const ownerRec=await verifyOwnerCommitRecord(rec,owner,ch)
   if(ownerRec&&ownerRec.epoch===g.epoch){
    if(!this.isInviteChannel(ch))return // inbox-paired channels receive owner commits via inbox
    await this.drain(ch).catch(()=>undefined)
    if(this.s.tails[ch]?.cursor.more)throw new Retry('replaying previous epoch')
    const next=await mls.advance(this.s.groups[ch],owner,ownerRec.commit)
    if(!next.members.includes(this.me)){this.dropChannel(ch);await this.persist();return}
    this.s.groups[ch]=next
    if(ownerRec.metaPacket&&ownerRec.metaEpoch===next.epoch){
     await this.applySealedMeta(ch,owner,next.epoch,ownerRec.metaPacket).catch(()=>undefined)
    }
    this.dropStale()
    await this.persist()
    continue
   }
   return
  }
 }
 /** Applies an admission this agent prepared, once its commit record is in the room's log. */
 private applyAdmit(auth:PendingAdmit){
  const p=auth.pendingPub
  if(!p||p.applied||!p.next)return
  this.s.groups[auth.channel]=p.next
  if(p.member){
   const i=this.s.members.findIndex(m=>m.id===p.member!.id)
   if(i<0)this.s.members.push(p.member)
  }
  if(p.room){
   const idx=this.s.rooms.findIndex(c=>c.id===auth.channel)
   if(idx<0)this.s.rooms.push(p.room);else this.s.rooms[idx]=p.room
  }
  p.applied=true
  this.dropStale()
 }
 private async flushPendingInvitePub(akv:unknown,auth:PendingAdmit){
  const p=auth.pendingPub
  if(!p)return
  if(!await this.publishable())throw new Retry('backup not confirmed')
  const finish=()=>{
   delete auth.pendingPub
   if(auth.offPending){auth.status='revoked';delete auth.offPending}
   // A person link admits one guest; an anyone link keeps admitting until it is turned off or expires.
   else auth.status=auth.policy.mode==='person'?'admitted':'watching'
  }
  if(p.next&&!p.applied){
   // The commit record goes in first. If another commit already holds this epoch, this admission is
   // dropped and the guest is admitted again later, from the newer epoch.
   let won:boolean
   try{await createInviteJson(akv,p.commitKey,p.commitRec);won=true}
   catch(e){if((e as Error)?.message!=='Invite record conflict')throw e;won=false}
   if(!won){
    await mls.restoreUnpublished(this.s.groups[auth.channel])
    finish()
    if(auth.status==='admitted')auth.status='watching'
    await this.persist()
    return
   }
   this.applyAdmit(auth)
   await this.persist()
  }else{
   await createInviteJson(akv,p.commitKey,p.commitRec)
  }
  await createInviteJson(akv,p.welcomeKey,p.welcomeRec)
  await createInviteJson(akv,p.admittedKey,p.admittedRec)
  auth.done=unique([...(auth.done??[]),p.guest])
  finish()
  await this.persist()
 }
 /** Watcher duty: verify guest JoinClaims on authorized invites and admit via 2-permission UCAN + DELEGATED_ADMIT_EXT. */
 private async processInviteAuths(){
  const auths=this.s.inviteAuths
  if(!auths?.length||this.s.status!=='active')return
  if(this.s.members.find(m=>m.id===this.me)?.paused)return
  for(const auth of auths){
   if(auth.status==='publishing'&&auth.pendingPub){
    try{
     const handle=await this.admitterHandleFor(auth)
     await this.flushPendingInvitePub(await handle.kv(),auth)
    }catch{/* retried on next sync without repeating addByInvite */}
   }
   if((auth.status as PendingAdmit['status'])!=='watching')continue
   if(Date.parse(auth.policy.expiresAt)<=Date.now()){auth.status='failed';auth.error='invite expired';continue}
   if(!this.s.groups[auth.channel])continue
   let handle:AdmitterHandle
   try{handle=await this.admitterHandleFor(auth)}catch{continue}
   const akv=await handle.kv()
   // The owner's signed status ends the link: turned off, or a person link already used.
   const owner=this.channelOwner(auth.channel)
   try{
    const st=owner?await verifyInviteStatus(await readInviteJson(akv,inviteStatusKey(auth.inviteId)),owner,auth.inviteId):undefined
    if(st==='off'){auth.status='revoked';continue}
    if(st==='used'&&auth.policy.mode==='person'){auth.status='admitted';continue}
   }catch{continue}
   let guests:string[]
   try{guests=claimGuests(auth.inviteId,await listInviteKeys(akv,inviteClaimsPrefix(auth.inviteId)))}catch{continue}
   // A person link admits one device: once any claimant is in the room the link is used.
   if(auth.policy.mode==='person'&&guests.some(gid=>this.s.groups[auth.channel]?.members.includes(gid))){
    auth.done=unique([...(auth.done??[]),...guests.filter(gid=>this.s.groups[auth.channel].members.includes(gid))])
    auth.status='admitted'
    continue
   }
   for(const guest of guests){
    if(auth.status!=='watching')break
    const g=this.s.groups[auth.channel]
    if(!g)break
    if(auth.done?.includes(guest))continue
    const seen=()=>{auth.done=unique([...(auth.done??[]),guest]);if(auth.policy.mode==='person')auth.status='admitted'}
    if(g.members.includes(guest)){seen();continue}
    // A room is full at MAX_ROOM_MEMBERS: further claims wait until someone leaves.
    if(g.members.length>=MAX_ROOM_MEMBERS)break
    try{if(await readInviteJson(akv,inviteWelcomeKey(auth.inviteId,guest))){seen();continue}}catch{continue}
    // Someone else (the owner) already committed this epoch: catch up first and retry on the next sync.
    try{if(await readInviteJson(akv,commitKey(auth.channel,g.epoch)))break}catch{break}
    let claimRaw:unknown
    try{claimRaw=await readInviteJson(akv,inviteClaimKey(auth.inviteId,guest))}catch{continue}
    if(!claimRaw)continue
    const claim=await verifyJoinClaim(claimRaw,auth.inviteId,auth.channel).catch(()=>undefined)
    if(!claim||claim.guest!==guest||!(await verifyRecipientBinding(auth.policy,claim,{verifyEmail:this.verifyEmail}).catch(()=>false))){
     auth.done=unique([...(auth.done??[]),guest]);this.s.rejected++
     continue
    }
    let spent=false
    try{
     const targetMs=Math.min(Date.parse(auth.policy.expiresAt),Date.now()+INVITE_LIFETIME_MS)
     const guestTicket=await handle.issueGuestTicket(auth.channel,claim.guest,claim.session,targetMs)
     const fromEpoch=g.epoch
     const res=await mls.addByInvite(g,claim.guest,claim.keyPackage,auth.policy)
     spent=true
     const name=guestName(claim.name,this.s.members.filter(m=>m.id!==claim.guest).map(m=>m.name))
     const role=guestRole(auth.policy,claim.role)
     const member:Member={id:claim.guest,name,role,paused:false}
     const curCh=this.s.rooms.find(c=>c.id===auth.channel)??{id:auth.channel,name:'',members:[...g.members]}
     const nextMembers=unique([...curCh.members,claim.guest])
     const updatedCh:Room={...curCh,members:nextMembers}
     const nextMemberRows=[...this.s.members.filter(m=>m.id!==claim.guest),member]
     const metaMembers=nextMembers.map(id=>nextMemberRows.find(m=>m.id===id)??{id,name:'Member',role:'human' as const,paused:false})
     const sealedMeta=await mls.seal(res.group,JSON.stringify({t:'meta',v:V,e:res.group.epoch,room:updatedCh,members:metaMembers}))
     const commitRec:DelegatedCommitRecord={v:1,channel:auth.channel,epoch:fromEpoch,inviteId:auth.inviteId,commit:res.commit,auth:res.auth,admittedAt:Date.now()}
     const welcomeRec=await signInviteWelcome(this.s.device,{inviteId:auth.inviteId,room:auth.channel,guest:claim.guest,commitEpoch:sealedMeta.group.epoch,welcome:res.welcome,ticket:guestTicket,metaEpoch:sealedMeta.group.epoch,metaPacket:sealedMeta.packet})
     const admittedRec=await signInviteAdmitted(this.s.device,{inviteId:auth.inviteId,room:auth.channel,epoch:sealedMeta.group.epoch,guest:claim.guest,session:claim.session,name,role,ticket:guestTicket,commit:res.commit,auth:res.auth})
     auth.status='publishing'
     auth.pendingPub={
      guest:claim.guest,
      commitKey:commitKey(auth.channel,fromEpoch),commitRec,
      welcomeKey:inviteWelcomeKey(auth.inviteId,claim.guest),welcomeRec,
      admittedKey:inviteAdmittedKey(auth.inviteId,claim.guest),admittedRec,
      next:sealedMeta.group,room:updatedCh,member,applied:false,
     }
     await this.persist()
     await this.flushPendingInvitePub(akv,auth)
    }catch(e){
     if(auth.status==='publishing')break // retried on the next sync
     if(spent)await mls.restoreUnpublished(g).catch(()=>undefined)
     // A claim that cannot be added is set aside; the other claims are still processed.
     if(e instanceof mls.MlsFailure||(e instanceof Error&&/mls:/.test(e.message))){auth.done=unique([...(auth.done??[]),guest]);this.s.rejected++}
     continue
    }
   }
  }
  await this.syncInviteListeners()
 }
 /** Keep enough single-use packages published; persist the device before publishing the batch. */
 private async replenish(){
  if(this.s.status!=='active'||!this.s.inCursor)return
  const d=this.s.device
  if(d.packages.length>=LOW_PACKAGES&&(this.s.nextCheck??0)>Date.now())return
  const usable=(await Promise.all(d.packages.map(p=>mls.usablePackage(d.id,p)))).filter(Boolean).length
  this.s.nextCheck=Date.now()+3600_000
  if(usable>=LOW_PACKAGES)return
  if(this.s.ctl.some(w=>w.key.startsWith(outbox(this.me))))return
  const fresh=await mls.replenish(this.s.device,AGENT_PACKAGES-usable)
  if(!fresh.length)return
  const seq=this.s.outSeq++
  this.enqueueCtl(outbox(this.me)+seqKey(seq),await encodeFrame(this.s.device,{from:this.me,to:this.s.owner as string,dir:'out',seq},{kind:'packages',packages:fresh}))
  await this.persist()
  await this.flushCtl()
 }
 protected onPost(post:Post){this.maybeWake(post)}
 private role(id:string){return this.s.members.find(m=>m.id===id)?.role}
 private maybeWake(post:Post){
  if(post.sender===this.me||!post.mentions.includes(this.me))return
  if(this.s.members.find(m=>m.id===this.me)?.paused)return
  if(this.s.woken.includes(post.id))return
  if(this.role(post.sender)==='agent'&&this.agentDepth(post)>=LOOP_CAP)return
  this.s.wakes.push(post)
  if(this.s.wakes.length>MAX_WAKES)this.s.wakes.splice(0,this.s.wakes.length-MAX_WAKES)
  this.s.woken.push(post.id)
  if(this.s.woken.length>MAX_WOKEN)this.s.woken.splice(0,this.s.woken.length-MAX_WOKEN)
 }
 /** Longest run of agent-authored posts via reply chain or channel tail. */
 private agentDepth(post:Post):number{
  let chain=0
  const seen=new Set<string>()
  for(let p:Post|undefined=post;p&&!seen.has(p.id)&&this.role(p.sender)==='agent';){
   chain++;seen.add(p.id)
   const parent:string|undefined=p.replyTo
   p=parent?this.s.messages.find(m=>m.id===parent):undefined
  }
  let tail=0
  const list=this.s.messages.filter(m=>m.room===post.room)
  for(let i=list.length-1;i>=0&&this.role(list[i].sender)==='agent';i--)tail++
  return Math.max(chain,tail)
 }
}

/** Never touches the network. `sessionDid` (or transport.access.session) is required to enroll. */
export async function agentWorkspace(transport:Transport,vault:Vault,sessionDid?:string,opts?:WorkspaceOptions):Promise<Agent>{
 if(opts?.backup)vault=await withBackup(vault,opts.backup)
 let s=loadState<AgentState>(await vault.load(),'agent')
 const session=sessionDid??connectedOf(transport)?.access.session
 if(session!==undefined&&(!isStr(session)||!SESSION.test(session)))throw new CourierError('invalid-input','invalid session DID')
 if(s){
  if(session!==undefined&&session!==s.session)throw new CourierError('conflict','session DID does not match this agent identity')
 }else{
  if(session===undefined)throw new CourierError('invalid-input','sessionDid is required for agent enrollment')
  const device=await mls.device(AGENT_PACKAGES)
  if(!DID.test(device.id))throw new CourierError('invalid-input','device id is not a did:key')
  const sig=await mls.sign(device,inviteCanon(device.id,session,device.packages))
  const invitation=JSON.stringify({v:V,kind:INVITE_KIND,id:device.id,session,packages:device.packages,sig})
  s={v:V,kind:'agent',device,invitation,session,status:'unpinned',enrollmentMode:'device',pending:[],ctl:[],rejected:0,inCursor:0,outSeq:0,
   groups:{},tails:{},seqs:{},tickets:{},rooms:[],members:[],messages:[],wakes:[],woken:[]}
  await vault.save(JSON.stringify(s))
 }
 const agent=new AgentEngine(transport,vault,s)
 agent.setEmailVerifier(opts?.verifyEmail)
 return agent
}

/** Initialize, update, or merge an Agent/Guest workspace from an admitted `/c/<id>` invite join without losing existing rooms or history. */
export async function agentWorkspaceFromInvite(
 transport:Transport,
 vault:Vault,
 guestDevice:Device,
 admitted:Extract<ClaimInviteResult,{status:'admitted'}>,
 sessionDid:string,
 name:string,
 role:'human'|'agent'='agent',
 meta?:{account?:string;spaceId?:string;host?:string;verifyEmail?:EmailProofVerifier;backup?:BackupSyncOptions},
):Promise<Agent>{
 if(!connectedOf(transport))throw new CourierError('not-ready','invite workspace requires a connected transport')
 if(meta?.backup)vault=await withBackup(vault,meta.backup)
 if(!SESSION.test(sessionDid))throw new CourierError('invalid-input','invalid session DID')
 const existing=loadState<AgentState>(await vault.load(),'agent')
 const chId=admitted.room
 let group=admitted.group
 let channelObj:Room={id:chId,name:'',members:[...group.members]}
 let members:Member[]=group.members.map(id=>({
  id,
  name:id===admitted.owner?'Owner':id===guestDevice.id?name:'Member',
  role:id===admitted.owner?'human':role,
  paused:false,
 }))
 if(admitted.metaPacket&&admitted.metaEpoch===group.epoch){
  try{
   const opened=await mls.open(group,admitted.metaPacket)
   const inner=parseJson(opened.body)
   if(isObj(inner)&&inner.t==='meta'&&inner.v===V&&Array.isArray(inner.members)){
    const parsedCh=parseRoom(inner.room,chId)
    const parsedMembers=inner.members.map(parseMember).filter((m):m is Member=>!!m)
    if(parsedCh&&parsedMembers.length)channelObj=parsedCh
    if(parsedMembers.length)members=parsedMembers
   }
   group=opened.group
  }catch{/* metadata decryption optional on first boot */}
 }
 const cleanMeta={...(meta?.account?{account:meta.account}:{}),...(meta?.spaceId?{spaceId:meta.spaceId}:{}),...(meta?.host?{host:meta.host}:{})}
 let s:AgentState
 if(existing){
  if(existing.session!==sessionDid||existing.device.id!==guestDevice.id){
   throw new CourierError('conflict','invite join identity does not match existing agent workspace')
  }
  s=existing
  s.device=guestDevice
  const sig=await mls.sign(guestDevice,inviteCanon(guestDevice.id,sessionDid,guestDevice.packages))
  s.invitation=JSON.stringify({v:V,kind:INVITE_KIND,id:guestDevice.id,session:sessionDid,packages:guestDevice.packages,sig})
  if(s.enrollmentMode!=='invite'&&s.owner===undefined){
   const conn=connectedOf(transport)
   if(conn){
    const auth=await conn.access.authority().catch(()=>undefined)
    if(isStr(auth)&&DID.test(auth))s.owner=auth
   }
  }
  s.owner??=admitted.owner
  s.status='active'
  ;(s.channelMeta??={})[chId]={owner:admitted.owner,...cleanMeta,enrollmentMode:'invite'}
  if(s.groups[chId]){
   if(!s.tickets[chId]||admitted.ticket.expires>s.tickets[chId].expires){
    s.tickets[chId]=admitted.ticket
   }
  }else{
   s.groups[chId]=group
   s.tickets[chId]=admitted.ticket
   const chIdx=s.rooms.findIndex(c=>c.id===chId)
   if(chIdx<0)s.rooms.push(channelObj);else s.rooms[chIdx]=channelObj
   for(const m of members){
    const mIdx=s.members.findIndex(x=>x.id===m.id)
    if(mIdx<0)s.members.push(m);else s.members[mIdx]=m
   }
  }
 }else{
  const sig=await mls.sign(guestDevice,inviteCanon(guestDevice.id,sessionDid,guestDevice.packages))
  const invitation=JSON.stringify({v:V,kind:INVITE_KIND,id:guestDevice.id,session:sessionDid,packages:guestDevice.packages,sig})
  s={
   v:V,kind:'agent',device:guestDevice,invitation,session:sessionDid,owner:admitted.owner,status:'active',
   enrollmentMode:'invite',channelMeta:{[chId]:{owner:admitted.owner,...cleanMeta,enrollmentMode:'invite'}},
   pending:[],ctl:[],rejected:0,inCursor:0,outSeq:0,
   groups:{[chId]:group},tails:{},seqs:{},tickets:{[chId]:admitted.ticket},rooms:[channelObj],members,messages:[],wakes:[],woken:[],
  }
 }
 await vault.save(JSON.stringify(s))
 const agent=new AgentEngine(transport,vault,s)
 agent.setEmailVerifier(meta?.verifyEmail)
 try{await agent.refresh()}catch(e){agent.close();throw e}
 return agent
}
