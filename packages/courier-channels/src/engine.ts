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
import {ROOT} from './contract.js'
import type {Transport,Vault,Workspace,Snapshot,Post,Member,Channel} from './contract.js'
import type {Connected,Ticket,Cursor,LogItem} from './ports.js'

type Device=Awaited<ReturnType<typeof mls.device>>
type Group=Awaited<ReturnType<typeof mls.createGroup>>
type Write={key:string;value:string}
type Task=NonNullable<Post['task']>
export type ErrorCode='invalid-input'|'not-found'|'forbidden'|'exhausted'|'revoked'|'paused'|'closed'|'not-ready'|'conflict'|'corrupt-vault'
export class CourierError extends Error{
 constructor(readonly code:ErrorCode,message:string){super(message);this.name='CourierError'}
}
/** Network failure: retried later, never treated as corrupt data. */
class Retry extends Error{}
async function net<T>(fn:()=>Promise<T>):Promise<T>{
 try{return await fn()}catch(e){if(e instanceof Retry)throw e;throw new Retry('network unavailable')}
}

export interface Agent{
 id:string;
 invitation():string;
 snapshot():Snapshot;
 refresh():Promise<void>;
 send(channel:string,text:string,mentions:string[],replyTo?:string,task?:Post['task']):Promise<void>;
 takeWakes():Promise<Post[]>;
 close():void;
}
export interface OwnerWorkspace extends Workspace{
 setRoomMembers(room:string,members:string[]):Promise<void>;
}

// ---- limits and validation -------------------------------------------------
const V=3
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
 |{kind:'removed';channel:string}
 |{kind:'revoked'}
type AgentBody={kind:'packages';packages:string[]}
type Head={from:string;to:string;dir:'in'|'out';seq:number}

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
function parsePost(raw:unknown,ch:Channel,sender:string):Post|undefined{
 if(!isObj(raw)||raw.t!=='post'||raw.channel!==ch.id)return undefined
 const {id,text,at,mentions,replyTo}=raw
 if(!isStr(id)||!ID.test(id)||!isStr(text)||text.length>MAX_TEXT)return undefined
 if(typeof at!=='number'||!Number.isSafeInteger(at)||!Number.isFinite(new Date(at).getTime()))return undefined
 if(!Array.isArray(mentions)||mentions.length>MAX_MENTIONS)return undefined
 if(!mentions.every(m=>isStr(m)&&ch.members.includes(m))||unique(mentions as string[]).length!==mentions.length)return undefined
 if(replyTo!==undefined&&(!isStr(replyTo)||!ID.test(replyTo)))return undefined
 const task=parseTask(raw.task)
 if(task===false)return undefined
 if(!text&&!task)return undefined
 const post:Post={id,channel:ch.id,sender,text,at,mentions:[...mentions as string[]]}
 if(replyTo!==undefined)post.replyTo=replyTo
 if(task)post.task=task
 return post
}
function parseMember(x:unknown):Member|undefined{
 if(!isObj(x)||!isStr(x.id)||!DID.test(x.id)||!isStr(x.name)||x.name.length>80)return undefined
 if(x.role!=='human'&&x.role!=='agent'||typeof x.paused!=='boolean')return undefined
 return {id:x.id,name:x.name,role:x.role,paused:x.paused}
}
function parseChannel(x:unknown,id:string):Channel|undefined{
 if(!isObj(x)||x.id!==id||!isStr(x.room)||!isStr(x.name)||x.room.length>80||x.name.length>80)return undefined
 if(x.visibility!=='room'&&x.visibility!=='private')return undefined
 if(!Array.isArray(x.members)||!x.members.every(m=>isStr(m)&&DID.test(m)))return undefined
 return {id,room:x.room,name:x.name,visibility:x.visibility,members:unique(x.members as string[])}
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
 v:3;device:Device;fault?:string;rejected:number
 pending:Pend[]            // exact sealed application ciphertexts awaiting confirmation from Delivery
 ctl:Write[]               // exact signed control frames awaiting confirmation from the transport
 groups:Record<string,Group>;tails:Record<string,Tail>;seqs:Record<string,{epoch:number;next:number}>
 members:Member[];channels:Channel[];messages:Post[]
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
 constructor(protected t:Transport,protected vault:Vault,protected s:S){}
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
  this.s.messages=this.s.messages.filter(m=>!(m.sender===this.me&&ids.has(m.channel+'\n'+m.id)))
  this.s.rejected+=stale.length
 }
 protected async flushPosts(){
  this.dropStale()
  const c=connectedOf(this.t)
  if(!c||this.s.fault)return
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
 protected view(c:string,members:string[]):Channel{
  const ch=this.s.channels.find(x=>x.id===c)
  return ch?{...ch,members:[...members]}:{id:c,room:'',name:'',visibility:'private',members:[...members]}
 }
 /** Seal locally; the exact ciphertext is persisted before any append is attempted. */
 protected async sealPost(ch:Channel,post:Post){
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
  if(!isObj(raw)||raw.v!==V||raw.e!==E||raw.sender!==item.sender||raw.channel!==c){this.s.rejected++;return false}
  const post=parsePost(raw,this.view(c,r.group.members),item.sender)
  if(!post){this.s.rejected++;return false}
  if(this.s.messages.some(m=>m.id===post.id&&m.channel===c))return true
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
  return {me:this.me,connected:this.online&&!this.s.fault&&!this.closed,pending:this.s.pending.length+this.s.ctl.length}
 }
 protected trimMessages(list:Post[]){if(list.length>MAX_MESSAGES)list.splice(0,list.length-MAX_MESSAGES)}
 protected async saveIfChanged(before:string){if(JSON.stringify(this.s)!==before)await this.persist()}
}
function loadState<S>(raw:string|undefined,kind:'owner'|'agent'):S|undefined{
 if(raw===undefined)return undefined
 const o=parseJson(raw)
 // Clean break: only v3 vaults. Older relay-era vaults are refused, never migrated.
 if(!isObj(o)||o.v!==V||o.kind!==kind||!isObj(o.device)||!Array.isArray(o.pending)||!Array.isArray(o.ctl))throw new CourierError('corrupt-vault','vault does not hold a v3 '+kind+' workspace')
 return o as S
}

// ---- owner ---------------------------------------------------------------------
interface AgentLink{session:string;packages:string[];inSeq:number;outCursor:number;status:'active'|'revoking'|'revoked';stalled?:boolean}
interface Removal{channel:string;agent:string;ticket?:Ticket;extra?:Ticket[]}
interface Addition{channel:string;agent:string;ticket?:Ticket;prepared?:Ticket}
/**
 * Durable ticket replacement for a current member: issue (journal `prepared`, receipt `ticket`),
 * then a signed 'ticket' frame (`frame` = its inbox key), then retire `old` once that frame is
 * confirmed by the node. `stale`: old was already inactive or lapsed, nothing to retire.
 */
interface Renewal{channel:string;agent:string;old:Ticket;stale?:boolean;prepared?:Ticket;ticket?:Ticket;frame?:string}
interface OwnerState extends BaseState{
 kind:'owner';agents:Record<string,AgentLink>;tickets:Record<string,Record<string,Ticket>>
 removals:Removal[]   // durable removal intents: revoke on the node, then commit
 additions?:Addition[] // durable addition intents: issue (receipt persisted), then commit + welcome
 renewals?:Renewal[]   // durable ticket replacement intents
 renewedAt?:Record<string,number> // channel\nagent -> last time a ticket was issued for it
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
 async boot(fresh:boolean){
  const c=this.conn()
  if(fresh)await this.persist() // Never publish the binding before the key is durable.
  await c.access.bind(this.me)
  this.online=true
  await this.refresh().catch(()=>undefined)
  try{this.unlisten=c.delivery.listen?.(()=>this.schedule(50))}catch{/* hints are optional */}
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
  return clone({...this.base(),members:this.s.members,channels:this.s.channels,messages:this.s.messages})
 }
 subscribe(listener:(s:Snapshot)=>void){this.listeners.add(listener);return ()=>{this.listeners.delete(listener)}}
 close(){
  if(this.closed)return
  this.closed=true
  if(this.timer)clearTimeout(this.timer)
  try{this.unlisten?.()}catch{/* ignore */}
  this.listeners.clear()
  this.vault.close()
 }

 private channel(id:string):Channel{
  const ch=this.s.channels.find(c=>c.id===id)
  if(!ch)throw new CourierError('not-found','unknown channel')
  return ch
 }
 private activeAgent(id:string):AgentLink{
  const a=this.s.agents[id]
  if(!a||a.status!=='active')throw new CourierError('not-found','unknown agent')
  return a
 }
 private agentMembers(ch:Channel){return ch.members.filter(m=>m!==this.me&&this.s.agents[m]?.status==='active')}
 private roster(room:string):string[]|undefined{
  const home=room==='Home'?this.s.channels.find(c=>c.room==='Home'&&c.name==='general'&&c.visibility==='room'):undefined
  const anchor=home??this.s.channels.find(c=>c.room===room&&c.visibility==='room')
  return anchor&&[...anchor.members]
 }
 private wanted(members:unknown):string[]{
  if(!Array.isArray(members)||!members.every(isStr))throw new CourierError('invalid-input','members must be ids')
  const want=unique([this.me,...members])
  for(const id of want)if(id!==this.me)this.activeAgent(id)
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
 private async sendMeta(ch:Channel){
  const to=this.agentMembers(ch)
  if(!to.length)return
  const members=ch.members.map(id=>this.s.members.find(m=>m.id===id)).filter((m):m is Member=>!!m)
  const g=this.s.groups[ch.id],E=g.epoch
  const r=await mls.seal(g,JSON.stringify({t:'meta',v:V,e:E,channel:ch,members}))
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
  for(const ch of this.s.channels){
   for(const [agent,t] of Object.entries(this.s.tickets[ch.id]??{})){
    if(!ch.members.includes(agent)||this.s.agents[agent]?.status!=='active')continue
    if(this.removing(ch.id,agent)||this.renews.some(r=>r.channel===ch.id&&r.agent===agent))continue
    const lapsed=t.expires<=now+EXPIRED_MS
    let stale=t.expires<=now
    let need=lapsed||(t.expires-now<RENEW_BEFORE_MS&&now-(this.s.renewedAt?.[pairKey(ch.id,agent)]??0)>=RENEW_GAP_MS)
    if(!need&&host&&!failed){
     try{stale=!(await a.active!(t));need=stale;this.online=true}
     catch{failed=true;this.online=false}
    }
    if(!need)continue
    this.renews.push(stale?{channel:ch.id,agent,old:t,stale:true}:{channel:ch.id,agent,old:t})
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
  const ch=this.s.channels.find(c=>c.id===r.channel),link=this.s.agents[r.agent]
  if(!ch||!link||link.status!=='active'||!ch.members.includes(r.agent)||this.removing(r.channel,r.agent)){
   // The member is leaving or left: never deliver; every grant minted for it is revoked.
   const minted=[r.ticket,r.prepared,r.stale?undefined:r.old].filter((t):t is Ticket=>!!t)
   if(minted.length){
    const cur=this.s.removals.find(x=>x.channel===r.channel&&x.agent===r.agent)
    if(cur)this.addExtra(cur,minted)
    else{const x:Removal={channel:r.channel,agent:r.agent};this.addExtra(x,minted);this.s.removals.push(x)}
   }
   return true
  }
  const a=this.conn().access
  if(!r.ticket){
   const old=r.old,resume=r.prepared
   const t=await net(()=>a.issue(ch.id,r.agent,link.session,async p=>{r.prepared=p;await this.persist()},resume,old))
   const ok=parseTicket(t,ch.id)
   if(!ok||ok.subject!==r.agent||ok.expires<=Date.now()+EXPIRED_MS)throw new CourierError('conflict','node issued an invalid or stale replacement grant')
   if(ok.cid===old.cid){(this.s.renewedAt??={})[k]=Date.now();return true}
   r.ticket=ok;delete r.prepared
   await this.persist()
  }
  if(!r.frame){
   this.ctlRoom(1)
   const key=inbox(r.agent)+seqKey(link.inSeq)
   ;(this.s.tickets[ch.id]??={})[r.agent]=r.ticket
   await this.toAgent(r.agent,{kind:'ticket',channel:ch.id,ticket:r.ticket})
   r.frame=key
   ;(this.s.renewedAt??={})[k]=Date.now()
   await this.persist()
  }
  await this.flushCtl()
  // The superseded grant stays valid until the replacement frame is confirmed by the node.
  if(this.s.ctl.some(w=>w.key===r.frame))return false
  if(!r.stale)await this.retire(r.old)
  return true
 }
 private busy(c:string){return this.s.removals.some(r=>r.channel===c)||this.adds.some(a=>a.channel===c)}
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
 private async intendAddition(ch:Channel,id:string){
  this.activeAgent(id)
  if(ch.members.includes(id)||this.adds.some(a=>a.channel===ch.id&&a.agent===id))return
  this.adds.push({channel:ch.id,agent:id})
 }
 /** Replays addition intents in order. A receipt is persisted before the commit; stale ones are reissued. */
 private async completeAdditions(){
  while(this.adds.length){
   const a=this.adds[0]
   const ch=this.s.channels.find(c=>c.id===a.channel)
   const link=this.s.agents[a.agent]
   if(!ch||!link||link.status!=='active'||ch.members.includes(a.agent)){
    if(a.ticket&&!ch?.members.includes(a.agent))this.s.removals.push({channel:a.channel,agent:a.agent,ticket:a.ticket})
    this.adds.shift();await this.persist();continue
   }
   await this.addMember(ch,a)
   this.adds.shift()
   await this.sendMeta(ch)
   await this.persist()
  }
 }
 /** Adds one agent: node grant first, then the (state-spending) commit, persisted immediately. */
 private async addMember(ch:Channel,a:Addition){
  const id=a.agent,link=this.activeAgent(id)
  await this.usablePackage(id,link)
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
  await this.settle(ch.id)
  const ticket=a.ticket as Ticket
  const pkg=link.packages.shift() as string
  const from=this.s.groups[ch.id].epoch
  const r=await mls.add(this.s.groups[ch.id],id,pkg)
  this.s.groups[ch.id]=r.group
  for(const a of this.agentMembers(ch))await this.toAgent(a,{kind:'commit',channel:ch.id,epoch:from,commit:r.commit})
  ch.members.push(id)
  ;(this.s.tickets[ch.id]??={})[id]=ticket
  ;(this.s.renewedAt??={})[pairKey(ch.id,id)]=Date.now()
  await this.toAgent(id,{kind:'welcome',channel:ch.id,welcome:r.welcome,ticket})
 }
 /** Records durable removal intents; completeRemovals performs them. An in-flight renewal is
  *  absorbed: every grant minted for the member (old, journaled, issued) is revoked, never delivered. */
 private async intendRemoval(ch:Channel,id:string){
  let ticket:Ticket|undefined=this.s.tickets[ch.id]?.[id]
  const ai=this.adds.findIndex(a=>a.channel===ch.id&&a.agent===id)
  if(ai>=0){ticket??=this.adds[ai].ticket??this.adds[ai].prepared;this.adds.splice(ai,1)}
  const minted:Ticket[]=[]
  const ri=this.renews.findIndex(r=>r.channel===ch.id&&r.agent===id)
  if(ri>=0){
   const r=this.renews[ri]
   for(const t of [r.ticket,r.prepared,r.stale?undefined:r.old])if(t)minted.push(t)
   this.renews.splice(ri,1)
  }
  // Minted grants are retired (status checked first), so a journaled-but-never-activated
  // grant cannot wedge the removal the way a plain revoke of an unknown grant would.
  const cur=this.s.removals.find(r=>r.channel===ch.id&&r.agent===id)
  if(cur){this.addExtra(cur,minted);return}
  if(ch.members.includes(id)||ticket||minted.length){
   const r:Removal={channel:ch.id,agent:id,ticket}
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
 /** Replays removal intents: revoke on the node (confirmed), then commit, then finalize revocations. */
 private async completeRemovals(){
  while(this.s.removals.length){
   const r=this.s.removals[0]
   // Resolve the previous ticket before removing the member from the MLS group.
   if(r.ticket)await this.retire(r.ticket)
   for(const t of r.extra??[])await this.retire(t)
   const ch=this.s.channels.find(c=>c.id===r.channel)
   if(ch&&ch.members.includes(r.agent)){
    this.ctlRoom(2*ch.members.length+2)
    await this.settle(ch.id)
    const from=this.s.groups[ch.id].epoch
    const x=await mls.remove(this.s.groups[ch.id],r.agent)
    this.s.groups[ch.id]=x.group
    ch.members=ch.members.filter(m=>m!==r.agent)
    for(const a of this.agentMembers(ch))await this.toAgent(a,{kind:'commit',channel:ch.id,epoch:from,commit:x.commit})
    if(this.s.agents[r.agent]&&this.s.agents[r.agent].status!=='revoked')await this.toAgent(r.agent,{kind:'removed',channel:ch.id})
    await this.sendMeta(ch)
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
  await this.completeRemovals()
  await this.completeAdditions()
 }

 addAgent(name:string,invitation:string){return this.op(async()=>{
  await this.begin()
  const label=cleanLabel(name,'agent name')
  const inv=await parseInvitation(invitation)
  if(inv.id===this.me)throw new CourierError('forbidden','owner cannot be added as agent')
  if(this.s.agents[inv.id]||this.s.members.some(m=>m.id===inv.id))throw new CourierError('conflict','agent already added or revoked; create a fresh agent identity')
  const home=this.s.channels.filter(c=>c.room==='Home'&&c.visibility==='room')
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
  const link=this.s.agents[id]
  if(!link||link.status==='revoked')throw new CourierError('not-found','unknown agent')
  for(const ch of this.s.channels)await this.intendRemoval(ch,id)
  link.status='revoking'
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
  for(const ch of this.s.channels)if(ch.members.includes(id))await this.sendMeta(ch)
  await this.publish(false)
 })}
 createChannel(room:string,name:string,visibility:'room'|'private',members:string[]){return this.op(async()=>{
  await this.begin()
  const r=cleanLabel(room,'room'),n=cleanLabel(name,'channel name')
  if(visibility!=='room'&&visibility!=='private')throw new CourierError('invalid-input','visibility must be room or private')
  const supplied=this.wanted(members)
  if(this.s.channels.some(c=>c.room===r&&c.name===n))throw new CourierError('conflict','channel already exists in room')
  const roster=this.roster(r)
  let want:string[]
  if(visibility==='room')want=roster??supplied
  else{
   const allowed=roster??[this.me]
   if(!supplied.every(m=>allowed.includes(m)))throw new CourierError('forbidden','private channel members must belong to the room')
   want=supplied
  }
  for(const id of want)if(id!==this.me&&!this.s.agents[id].packages.length)throw new CourierError('exhausted','agent has no unused key packages')
  const id=rid('ch_')
  this.s.groups[id]=await mls.createGroup(this.s.device,id)
  const ch:Channel={id,room:r,name:n,visibility,members:[this.me]}
  this.s.channels.push(ch)
  for(const m of want)if(m!==this.me)await this.intendAddition(ch,m)
  await this.persist()
  await this.completeAdditions()
  await this.publish(false)
  return id
 })}
 setMembers(channel:string,members:string[]){return this.op(async()=>{
  await this.begin()
  const ch=this.channel(channel)
  if(ch.visibility!=='private')throw new CourierError('forbidden','room-wide membership follows the room; use setRoomMembers')
  const want=this.wanted(members)
  const allowed=this.roster(ch.room)??[this.me]
  if(!want.every(m=>allowed.includes(m)))throw new CourierError('forbidden','private channel members must belong to the room')
  const removed=unique([...ch.members,...this.adds.filter(a=>a.channel===ch.id).map(a=>a.agent)]).filter(m=>!want.includes(m)),added=want.filter(m=>!ch.members.includes(m))
  if(!removed.length&&!added.length)return
  for(const id of removed)await this.intendRemoval(ch,id)
  for(const id of added)await this.intendAddition(ch,id)
  await this.persist()
  await this.completeRemovals()
  await this.completeAdditions()
  await this.publish(removed.length>0)
 })}
 setRoomMembers(room:string,members:string[]){return this.op(async()=>{
  await this.begin()
  const r=cleanLabel(room,'room')
  const rooms=this.s.channels.filter(c=>c.room===r&&c.visibility==='room')
  if(!rooms.length)throw new CourierError('not-found','unknown room')
  const want=this.wanted(members)
  const inRoom=this.s.channels.filter(c=>c.room===r)
  let removing=false
  // Cascade: leaving the room removes the member from its private channels too.
  for(const ch of inRoom){
   const ids=unique([...ch.members,...this.adds.filter(a=>a.channel===ch.id).map(a=>a.agent)])
   for(const id of ids)if(!want.includes(id)){await this.intendRemoval(ch,id);removing=true}
  }
  for(const ch of rooms)for(const id of want)if(!ch.members.includes(id))await this.intendAddition(ch,id)
  await this.persist()
  await this.completeRemovals()
  await this.completeAdditions()
  await this.publish(removing)
 })}
 send(channel:string,text:string,mentions:string[],replyTo?:string){return this.op(async()=>{
  const ch=this.channel(channel)
  const post=parsePost({t:'post',id:rid('m_'),channel,text,at:Date.now(),mentions,replyTo},ch,this.me)
  if(!post)throw new CourierError('invalid-input','invalid message: text, mentions must be channel members')
  if(replyTo!==undefined&&!this.s.messages.some(m=>m.id===replyTo&&m.channel===channel))throw new CourierError('invalid-input','reply target not in channel')
  if(this.busy(channel)){
   try{await this.begin()}catch(e){if(!(e instanceof Retry))throw e;this.online=false}
   if(this.busy(channel))throw new CourierError('not-ready','membership change pending; retry later')
  }
  await this.sealPost(ch,post)
  await this.publish(false)
 })}
 refresh(){return this.op(async()=>{
  if(this.s.fault||!connectedOf(this.t))return
  const before=JSON.stringify(this.s)
  try{await this.completeRemovals()}catch(e){if(!(e instanceof Retry))throw e;this.online=false}
  await this.flushCtl()
  await this.flushPosts()
  for(const id of Object.keys(this.s.agents)){
   if(this.s.agents[id].status!=='active')continue
   try{await this.pullAgent(id)}catch(e){if(!(e instanceof Retry))throw e;this.online=false}
  }
  if(!this.s.removals.length)try{await this.completeAdditions();await this.flushCtl()}catch(e){if(!(e instanceof Retry)&&!(e instanceof CourierError&&e.code==='exhausted'))throw e;this.online=false}
  try{await this.planRenewals();await this.completeRenewals()}catch(e){if(!(e instanceof Retry))throw e;this.online=false}
  for(const ch of this.s.channels){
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
}

export async function ownerWorkspace(transport:Transport,vault:Vault):Promise<OwnerWorkspace>{
 if(!connectedOf(transport))throw new CourierError('not-ready','owner workspace requires a connected transport')
 let s=loadState<OwnerState>(await vault.load(),'owner')
 let fresh=false
 if(!s){
  const device=await mls.device(1)
  const general=rid('ch_')
  s={v:V,kind:'owner',device,pending:[],ctl:[],rejected:0,tails:{},seqs:{},tickets:{},removals:[],
   members:[{id:device.id,name:'Owner',role:'human',paused:false}],
   channels:[{id:general,room:'Home',name:'general',visibility:'room',members:[device.id]}],
   groups:{[general]:await mls.createGroup(device,general)},messages:[],agents:{}}
  fresh=true
 }
 const ws=new OwnerEngine(transport,vault,s)
 try{await ws.boot(fresh)}catch(e){ws.close();throw e}
 return ws
}

// ---- agent ---------------------------------------------------------------------
interface AgentState extends BaseState{
 kind:'agent';invitation:string;session:string;owner?:string;status:'unpinned'|'active'|'revoked'
 inCursor:number;outSeq:number;tickets:Record<string,Ticket>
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
 get id(){return this.me}
 invitation(){return this.s.invitation}
 snapshot():Snapshot{
  return clone({...this.base(),connected:this.base().connected&&this.s.inCursor>0&&this.s.status==='active'&&!this.s.halt,members:this.s.members,channels:this.s.channels,messages:this.s.messages})
 }
 close(){if(this.closed)return;this.closed=true;this.vault.close()}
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
   const auth=await net(()=>c.access.authority())
   if(!isStr(auth)||!DID.test(auth))throw new Retry('owner authority not published yet')
   if(this.s.owner===undefined){this.s.owner=auth;this.s.status='active';await this.persist()}
   else if(this.s.owner!==auth){this.s.fault='owner authority changed';throw new CourierError('conflict','owner authority does not match the pinned owner')}
   this.verified=true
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
  await this.pull()
  if(this.s.fault||this.s.halt||this.s.status!=='active')return
  await this.ready()
  await this.flushPosts()
  for(const ch of Object.keys(this.s.groups)){
   try{await this.drain(ch)}catch(e){if(!(e instanceof Retry))throw e;this.online=false}
  }
  await this.replenish()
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
 send(channel:string,text:string,mentions:string[],replyTo?:string,task?:Post['task']){return this.op(async()=>{
  if(connectedOf(this.t)){
   const before=JSON.stringify(this.s)
   try{await this.sync()}catch(e){if(!(e instanceof Retry))throw e;this.online=false}
   await this.saveIfChanged(before)
  }
  if(this.s.status==='revoked')throw new CourierError('revoked','agent was removed by the owner')
  if(this.s.status!=='active'||!this.s.owner||!this.s.inCursor)throw new CourierError('not-ready','agent has not been added by an owner yet')
  if(this.s.halt)throw new CourierError('not-ready','owner control log halted: '+this.s.halt)
  const ch=this.s.channels.find(c=>c.id===channel)
  const g=this.s.groups[channel]
  if(!ch||!g)throw new CourierError('not-found','unknown channel')
  if(!this.canUse(channel)||this.s.tickets[channel]?.expires<=Date.now())throw new CourierError('not-ready','channel authority unavailable')
  if(!sameSet(ch.members,g.members))throw new CourierError('not-ready','membership update pending')
  if(this.s.members.find(m=>m.id===this.me)?.paused)throw new CourierError('paused','agent is paused by the owner')
  const post=parsePost({t:'post',id:rid('m_'),channel,text,at:Date.now(),mentions,replyTo,task},ch,this.me)
  if(!post||new TextEncoder().encode(JSON.stringify(post)).length>256*1024)throw new CourierError('invalid-input','invalid or oversized message')
  if(replyTo!==undefined&&!this.s.messages.some(m=>m.id===replyTo&&m.channel===channel))throw new CourierError('invalid-input','reply target not in channel')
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
  if(this.s.replacements)delete this.s.replacements[id]
  if(this.s.ahead)delete this.s.ahead[id]
  this.installed.delete(id);this.conn().access.forget?.(id)
  this.s.pending=this.s.pending.filter(p=>p.channel!==id)
  this.s.channels=this.s.channels.filter(c=>c.id!==id)
  this.s.messages=this.s.messages.filter(m=>m.channel!==id)
  this.s.wakes=this.s.wakes.filter(m=>m.channel!==id)
 }
 private async apply(b:OwnerBody,owner:string,seq:number){
  switch(b.kind){
   case 'revoked':
    for(const id of this.installed.keys())this.conn().access.forget?.(id)
    this.s.status='revoked';this.s.groups={};this.s.channels=[];this.s.wakes=[];this.s.messages=[]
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
    const g=this.s.groups[b.channel]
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
    const g=this.s.groups[b.channel]
    if(!g||g.epoch!==b.epoch)throw new Error('metadata out of sequence')
    const r=await mls.open(g,b.packet)
    const inner=parseJson(r.body)
    if(r.sender!==owner||!isObj(inner)||inner.t!=='meta'||inner.v!==V||inner.e!==b.epoch||!Array.isArray(inner.members))throw new Error('bad metadata')
    const ch=parseChannel(inner.channel,b.channel)
    const ms=inner.members.map(parseMember)
    if(!ch||ms.some(m=>!m||!ch.members.includes(m.id)))throw new Error('bad metadata')
    if(!ch.members.includes(this.me)||!ch.members.includes(owner)||!sameSet(ch.members,r.group.members))throw new Error('bad meta membership')
    this.s.groups[b.channel]=r.group
    const members=ms as Member[]
    const idx=this.s.channels.findIndex(c=>c.id===ch.id)
    if(idx<0)this.s.channels.push(ch);else this.s.channels[idx]=ch
    for(const r of members){
     const i=this.s.members.findIndex(m=>m.id===r.id)
     if(i<0)this.s.members.push(r);else this.s.members[i]=r
    }
    const known=new Set(this.s.channels.flatMap(c=>c.members))
    this.s.members=this.s.members.filter(m=>known.has(m.id))
    return
   }
  }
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
  const list=this.s.messages.filter(m=>m.channel===post.channel)
  for(let i=list.length-1;i>=0&&this.role(list[i].sender)==='agent';i--)tail++
  return Math.max(chain,tail)
 }
}

/** Never touches the network. `sessionDid` (or transport.access.session) is required to enroll. */
export async function agentWorkspace(transport:Transport,vault:Vault,sessionDid?:string):Promise<Agent>{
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
  s={v:V,kind:'agent',device,invitation,session,status:'unpinned',pending:[],ctl:[],rejected:0,inCursor:0,outSeq:0,
   groups:{},tails:{},seqs:{},tickets:{},channels:[],members:[],messages:[],wakes:[],woken:[]}
  await vault.save(JSON.stringify(s))
 }
 return new AgentEngine(transport,vault,s)
}
