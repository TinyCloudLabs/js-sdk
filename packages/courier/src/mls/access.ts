/**
 * Courier channel access over the real TinyCloud SDK (no v2 relay, no fallback, browser safe).
 *
 * Owner client (web wrapper): {address, sessionDid, delegateTo, revokeDelegation, getDelegationStatus} with SDK shapes:
 *   delegateTo(did, PermissionEntry[], {expiry:ms, disableSubDelegation:true, requireActivation:true})
 *     -> {delegation:PortableDelegation, prompted}
 *   revokeDelegation(cid) -> DelegationResult<{revoked:true,cid}>
 *   getDelegationStatus(cid) -> DelegationResult<{cid,status,exists,active,revoked,expired,...}>
 * Owner kv: IKVService on the account's `agents` space.
 * Agent: main restored session node (credentialHolderDid === session) whose initial session holds AUTH get,
 *   kv = that node's IKVService on the agents space (authority reads only), and fresh() -> a new restored
 *   TinyCloudNode per channel. Each channel grant is installed only on its own fresh node through
 *   activateValidatedRuntimeDelegation with an exact effective-permission check; never on the main node.
 * Per-channel grant (terminal compact UCAN, activated on the host):
 *   get,list,sync  STREAM+channel+'/'
 *   put            STREAM+channel+'/'+agent+'/'
 *
 * Renewal: the SDK clamps a child grant's expiry to the owner session's expiry. A grant shorter than
 * MIN_GRANT_MS is refused before activation (owner must sign in again) so renewal cannot churn.
 * issue(..., replace) mints a successor for the same (channel, agent); it does not revoke `replace`:
 * the caller delivers the successor, then revoke(replace). revoke() never forgets a newer grant.
 * accept(ticket, agent, replace) swaps the channel's grant only after the successor is confirmed active.
 */
import type {PortableDelegation, ValidatedRuntimeDelegation} from '@tinycloud/node-sdk/core'
import {ed25519} from '@noble/curves/ed25519.js'
import {base58, base64urlnopad} from '@scure/base'
import {sameSpace} from './space.js'
import {AUTH, INVITES, REVOCATIONS, ROOMS, STREAM, type Access, type AdmitterHandle, type HooksLike, type Ticket} from './ports.js'
import type {CapabilityProof} from './capabilities.js'

export class AccessError extends Error {
  constructor(readonly code:'invalid-input'|'forbidden'|'conflict'|'revoked'|'not-ready'|'unavailable',message:string){super(message);this.name='AccessError'}
}
const fail=(code:AccessError['code'],m:string):never=>{throw new AccessError(code,m)}

export const GRANT_EXPIRY_MS=7*86_400_000
/** Invite link grants (claim + admitter) live as long as the link: one fixed lifetime, matching agent grants. */
export const INVITE_GRANT_EXPIRY_MS=30*86_400_000
/** Shortest grant the owner will activate. A shorter one means the owner session is about to end (SDK clamp). */
export const MIN_GRANT_MS=2*86_400_000
/** How long a confirmed-active status is trusted before the next kv() rechecks it. The host still enforces every request. */
export const STATUS_TTL_MS=30_000
const MARGIN_MS=60_000
const RETRIES=4
const ACCOUNT=/^did:pkh:eip155:(\d{1,12}):(0x[0-9a-f]{40})$/
const DEVICE=/^did:key:z6Mk[1-9A-HJ-NP-Za-km-z]{44}$/
const CHANNEL=/^[A-Za-z0-9_-]{1,128}$/
const INVITE_ID=/^[A-Za-z0-9_-]{8,128}$/
const GET='tinycloud.kv/get',LIST='tinycloud.kv/list',PUT='tinycloud.kv/put',SYNC='tinycloud.kv/sync',SUBSCRIBE='tinycloud.hooks/subscribe'

type R<T>={ok:true;data:T}|{ok:false;error:{code?:string;message?:string;meta?:{status?:number}}}
interface Status{cid:string;status:string;exists?:boolean;active:boolean;revoked:boolean;expired:boolean}
interface OwnerClient{
  readonly sessionDid:string
  address:string
  delegateTo(did:string,perms:unknown[],o:Record<string,unknown>):Promise<{delegation:PortableDelegation}>
  revokeDelegation(cid:string):Promise<R<{revoked:true;cid:string}>>
  getDelegationStatus(cid:string):Promise<R<Status>>
}
interface KV{
  get(key:string,options?:Record<string,unknown>):Promise<R<{data:unknown}>>
  put(key:string,value:unknown,o?:Record<string,unknown>):Promise<R<unknown>>
}
interface SessionNode{readonly credentialHolderDid:string}
interface FreshNode extends SessionNode{
  getDelegationStatus(cid:string):Promise<R<Status>>
  kvForSpace(spaceId:string):unknown
  delegateTo?(did:string,perms:unknown[],o:Record<string,unknown>):Promise<{delegation:PortableDelegation}>
  revokeDelegation?(cid:string):Promise<unknown>
}
export type PermissionEntry={service:string;space?:string;path:string;actions:string[];caveats?:unknown[]}
export type Activate=(node:unknown,d:PortableDelegation,o:{host:string;authorize:(p:readonly PermissionEntry[])=>boolean})=>Promise<ValidatedRuntimeDelegation>
export interface NodeAccessHooksFactory{
  channelHooks?:(d:PortableDelegation,host:string)=>HooksLike|undefined
}

const fn=(o:unknown,names:string[],what:string)=>{
  if(!o||typeof o!=='object')fail('invalid-input',`${what} is required`)
  for(const n of names)if(typeof (o as Record<string,unknown>)[n]!=='function')fail('invalid-input',`${what} lacks ${n}()`)
}
const sleep=(ms:number)=>new Promise(r=>setTimeout(r,ms))
async function retry<T>(op:()=>Promise<T>):Promise<T>{
  let last:unknown
  for(let i=0;i<RETRIES;i++){
    try{return await op()}catch(e){if(e instanceof AccessError&&e.code!=='unavailable')throw e;last=e}
    await sleep(50*2**i)
  }
  throw last instanceof AccessError?last:new AccessError('unavailable','TinyCloud host unavailable')
}
const unwrap=<T>(r:R<T>,what:string):T=>{
  if(!r||typeof r!=='object')fail('unavailable',`${what}: no result`)
  if(!r.ok)fail('unavailable',`${what} failed${r.error?.code?` (${r.error.code})`:''}`)
  return (r as {data:T}).data
}
const notFound=(r:R<unknown>)=>r.ok===false&&(r.error?.code==='NOT_FOUND'||r.error?.code==='DELEGATION_NOT_FOUND')

function parseAccount(account:string,spaceId:string){
  const m=ACCOUNT.exec(account)??fail('invalid-input','account must be a lower-case did:pkh:eip155 account')
  // Space must be the account's own agents space: tinycloud:pkh:eip155:<chain>:<address>:agents
  if(!sameSpace(spaceId,`tinycloud:pkh:eip155:${m[1]}:${m[2]}:agents`))fail('forbidden','space is not the account agents space')
  return {chain:Number(m[1]),address:m[2]}
}
// Plain http is accepted only for a node on this machine.
const LOOPBACK=new Set(['localhost','127.0.0.1','[::1]'])
const originOf=(host:unknown)=>{
  let u:URL
  try{u=new URL(String(host))}catch{return fail('invalid-input','invalid host')}
  if(typeof host!=='string'||(u.protocol!=='https:'&&!(u.protocol==='http:'&&LOOPBACK.has(u.hostname))))fail('invalid-input','invalid host')
  return u.origin
}
function verifyHost(host:unknown,expected:string){
  let actual:string
  try{actual=originOf(host)}catch{return fail('forbidden','grant host is malformed')}
  if(actual!==expected)fail('forbidden','grant is for another host')
}
const checkChannel=(c:string)=>{if(typeof c!=='string'||!CHANNEL.test(c))fail('invalid-input','invalid channel id')}
const checkInviteId=(id:string)=>{if(typeof id!=='string'||!INVITE_ID.test(id))fail('invalid-input','invalid invite id')}
const checkDevice=(d:string,what:string)=>{if(typeof d!=='string'||!DEVICE.test(d))fail('invalid-input',`${what} must be an Ed25519 did:key`)}

/**
 * The exact capability set for one agent in one channel (KV + SSE hooks without trailing slash). Nothing wider.
 */
export function channelPermissions(channel:string,agent:string,spaceId:string):PermissionEntry[]{
  checkChannel(channel);checkDevice(agent,'agent')
  return [
    {service:'tinycloud.kv',space:spaceId,path:`${STREAM}${channel}/`,actions:['get','list','sync']},
    {service:'tinycloud.kv',space:spaceId,path:`${STREAM}${channel}/msg/${agent}/`,actions:['put']},
    {service:'tinycloud.kv',space:spaceId,path:REVOCATIONS,actions:['get','list']},
    {service:'tinycloud.hooks',space:spaceId,path:`kv/${STREAM}${channel}`,actions:['subscribe']},
  ]
}
/**
 * v3 offline invite link permissions (sub-delegatable): room-scoped External Commit join, KV read/sync/write on
 * commits + messages, metadata read, revocation list read, invite policy/status read, and room SSE subscribe.
 */
export function inviteExternalPermissions(inviteId:string,channel:string,spaceId:string):PermissionEntry[]{
  checkInviteId(inviteId);checkChannel(channel)
  return [
    {service:'tinycloud.courier',space:spaceId,path:`rooms/${channel}`,actions:['room.join']},
    {service:'tinycloud.kv',space:spaceId,path:`${STREAM}${channel}/`,actions:['get','list','sync']},
    {service:'tinycloud.kv',space:spaceId,path:`${STREAM}${channel}/commits/`,actions:['put']},
    {service:'tinycloud.kv',space:spaceId,path:`${STREAM}${channel}/msg/`,actions:['put']},
    {service:'tinycloud.kv',space:spaceId,path:`${ROOMS}${channel}/meta.json`,actions:['get']},
    {service:'tinycloud.kv',space:spaceId,path:`${ROOMS}${channel}/meta-enc.json`,actions:['get']},
    {service:'tinycloud.kv',space:spaceId,path:`${INVITES}${inviteId}/policy.json`,actions:['get']},
    {service:'tinycloud.kv',space:spaceId,path:`${INVITES}${inviteId}/status`,actions:['get']},
    {service:'tinycloud.kv',space:spaceId,path:REVOCATIONS,actions:['get','list']},
    {service:'tinycloud.hooks',space:spaceId,path:`kv/${STREAM}${channel}`,actions:['subscribe']},
  ]
}
/** Invite link permissions: read policy + authority + per-guest welcomes, create a per-guest claim, subscribe to welcomes. */
export function inviteClaimPermissions(inviteId:string,spaceId:string):PermissionEntry[]{
  checkInviteId(inviteId)
  return [
    {service:'tinycloud.kv',space:spaceId,path:`${INVITES}${inviteId}/policy.json`,actions:['get']},
    {service:'tinycloud.kv',space:spaceId,path:`${INVITES}${inviteId}/status`,actions:['get']},
    {service:'tinycloud.kv',space:spaceId,path:`${INVITES}${inviteId}/welcomes/`,actions:['get']},
    {service:'tinycloud.kv',space:spaceId,path:`${INVITES}${inviteId}/claims/`,actions:['put']},
    {service:'tinycloud.kv',space:spaceId,path:AUTH,actions:['get']},
    {service:'tinycloud.hooks',space:spaceId,path:`kv/${INVITES}${inviteId}/welcomes`,actions:['subscribe']},
  ]
}
/**
 * Per-invite watcher admitter permissions (sub-delegatable): scoped strictly to the single channel
 * and single inviteId, with zero access to `me/` or other channels.
 */
export function inviteAdmitterPermissions(inviteId:string,channel:string,spaceId:string):PermissionEntry[]{
  checkInviteId(inviteId);checkChannel(channel)
  return [
    {service:'tinycloud.kv',space:spaceId,path:`${STREAM}${channel}/`,actions:['get','list','sync','put']},
    {service:'tinycloud.hooks',space:spaceId,path:`kv/${STREAM}${channel}`,actions:['subscribe']},
    {service:'tinycloud.kv',space:spaceId,path:`${INVITES}${inviteId}/`,actions:['get','list']},
    {service:'tinycloud.kv',space:spaceId,path:`${INVITES}${inviteId}/welcomes/`,actions:['put']},
    {service:'tinycloud.kv',space:spaceId,path:`${INVITES}${inviteId}/admitted/`,actions:['put']},
    {service:'tinycloud.hooks',space:spaceId,path:`kv/${INVITES}${inviteId}/claims`,actions:['subscribe']},
  ]
}

const fullService=(s:unknown)=>s==='kv'||s==='tinycloud.kv'?'tinycloud.kv':s==='hooks'||s==='tinycloud.hooks'?'tinycloud.hooks':s==='courier'||s==='tinycloud.courier'?'tinycloud.courier':''
const fullAction=(svc:string,a:unknown)=>typeof a==='string'?(a.includes('/')?a:`${svc}/${a}`):fail('forbidden','grant action is malformed')

function expectedMapFrom(perms:PermissionEntry[]){
  const out=new Map<string,string[]>()
  for(const p of perms){
    const svc=fullService(p.service)
    if(!svc)fail('forbidden','grant names an unexpected service')
    out.set(`${svc}\0${p.path}`,p.actions.map(a=>fullAction(svc,a)))
  }
  return out
}

/** Exact match of resource entries against a required permission set. */
function exactEntries(entries:unknown,want:Map<string,string[]>,spaceId:string){
  if(!Array.isArray(entries))fail('forbidden','grant lacks resource breakdown')
  const seen=new Set<string>()
  for(const r of entries as PermissionEntry[]){
    if(!r||typeof r!=='object')fail('forbidden','grant resource is malformed')
    const svc=fullService(r.service)
    if(!svc||!sameSpace(r.space,spaceId))fail('forbidden','grant names another service or space')
    if(r.caveats!==undefined&&!(Array.isArray(r.caveats)&&r.caveats.length===0))fail('forbidden','grant carries caveats')
    const key=`${svc}\0${r.path}`
    const acts=want.get(key)??fail('forbidden','grant names an unexpected path')
    if(!Array.isArray(r.actions))fail('forbidden','grant actions are malformed')
    const got=[...new Set(r.actions.map(a=>fullAction(svc,a)))].sort()
    if(seen.has(key)||got.join()!==[...acts].sort().join())fail('forbidden','grant actions differ from the expected scope')
    seen.add(key)
  }
  if(seen.size!==want.size)fail('forbidden','grant is missing a required scope')
}

function exactScope(entries:unknown,channel:string,agent:string,spaceId:string){
  exactEntries(entries,expectedMapFrom(channelPermissions(channel,agent,spaceId)),spaceId)
}
export function exactAdmitterScope(entries:unknown,inviteId:string,channel:string,spaceId:string){
  exactEntries(entries,expectedMapFrom(inviteAdmitterPermissions(inviteId,channel,spaceId)),spaceId)
}
export function exactClaimScope(entries:unknown,inviteId:string,spaceId:string){
  exactEntries(entries,expectedMapFrom(inviteClaimPermissions(inviteId,spaceId)),spaceId)
}
export function exactInviteExternalScope(entries:unknown,inviteId:string,channel:string,spaceId:string){
  exactEntries(entries,expectedMapFrom(inviteExternalPermissions(inviteId,channel,spaceId)),spaceId)
}

function verifyCommon(
  d:PortableDelegation,
  o:{delegate:string;account:string;spaceId:string;host:string;disableSubDelegation:boolean;now?:number;maxMs?:number},
){
  const now=o.now??Date.now()
  const {address,chain}=parseAccount(o.account,o.spaceId)
  if(!d||typeof d!=='object'||typeof d.cid!=='string'||!d.cid||typeof d.delegationHeader?.Authorization!=='string')fail('forbidden','malformed grant')
  if(d.delegateDID!==o.delegate)fail('forbidden','grant is not for this session')
  if(!sameSpace(d.spaceId,o.spaceId))fail('forbidden','grant is for another space')
  if(String(d.ownerAddress).toLowerCase()!==address||Number(d.chainId)!==chain)fail('forbidden','grant is from another account')
  verifyHost(d.host,originOf(o.host))
  if(d.disableSubDelegation!==o.disableSubDelegation)fail('forbidden',o.disableSubDelegation?'grant must be terminal':'grant must permit sub-delegation')
  const exp=d.expiry instanceof Date?d.expiry.getTime():NaN
  if(!Number.isFinite(exp)||exp<=now+MARGIN_MS)fail('forbidden','grant expired')
  if(exp>now+(o.maxMs??GRANT_EXPIRY_MS)+MARGIN_MS)fail('forbidden','grant expiry too long')
  return exp
}

/** Validate a portable channel grant locally. Throws forbidden on any mismatch. Signed checks happen on activation. */
export function verifyGrant(d:PortableDelegation,o:{channel:string;agent:string;session:string;account:string;spaceId:string;host:string;now?:number}){
  const exp=verifyCommon(d,{delegate:o.session,account:o.account,spaceId:o.spaceId,host:o.host,disableSubDelegation:true,now:o.now})
  exactScope(d.resources,o.channel,o.agent,o.spaceId)
  return exp
}

export function verifyAdmitterTicket(t:Ticket,o:{inviteId:string;channel:string;session:string;account:string;spaceId:string;host:string;now?:number}){
  if(!t||typeof t!=='object'||t.channel!==o.channel)fail('forbidden','admitter ticket channel mismatch')
  const d=decode(t)
  const exp=verifyCommon(d,{delegate:o.session,account:o.account,spaceId:o.spaceId,host:o.host,disableSubDelegation:false,now:o.now,maxMs:INVITE_GRANT_EXPIRY_MS})
  exactAdmitterScope(d.resources,o.inviteId,o.channel,o.spaceId)
  return {delegation:d,expires:exp}
}

export function verifyClaimTicket(t:Ticket,o:{inviteId:string;claimDid:string;account:string;spaceId:string;host:string;now?:number}){
  if(!t||typeof t!=='object'||t.subject!==o.claimDid)fail('forbidden','claim ticket subject mismatch')
  const d=decode(t)
  const exp=verifyCommon(d,{delegate:o.claimDid,account:o.account,spaceId:o.spaceId,host:o.host,disableSubDelegation:true,now:o.now,maxMs:INVITE_GRANT_EXPIRY_MS})
  exactClaimScope(d.resources,o.inviteId,o.spaceId)
  return {delegation:d,expires:exp}
}
export function verifyInviteExternalTicket(t:Ticket,o:{inviteId:string;channel:string;inviteDid:string;account:string;spaceId:string;host:string;now?:number}){
  if(!t||typeof t!=='object'||t.channel!==o.channel||t.subject!==o.inviteDid)fail('forbidden','invite ticket channel or subject mismatch')
  const d=decode(t)
  const exp=verifyCommon(d,{delegate:o.inviteDid,account:o.account,spaceId:o.spaceId,host:o.host,disableSubDelegation:false,now:o.now,maxMs:INVITE_GRANT_EXPIRY_MS})
  exactInviteExternalScope(d.resources,o.inviteId,o.channel,o.spaceId)
  return {delegation:d,expires:exp}
}

// In-module transport codec (same JSON shape as the SDK's serializeDelegation), no runtime SDK import.
const MAX_WIRE=64_000
export function encodeDelegation(d:PortableDelegation):string{return JSON.stringify({...d,expiry:d.expiry.toISOString()})}
export function decodeDelegation(wire:string):PortableDelegation{
  if(typeof wire!=='string'||wire.length>MAX_WIRE)fail('invalid-input','malformed ticket')
  let p:Record<string,unknown>
  try{p=JSON.parse(wire)}catch{return fail('invalid-input','malformed ticket')}
  if(!p||typeof p!=='object'||Array.isArray(p)||typeof p.cid!=='string'||typeof p.expiry!=='string')fail('invalid-input','malformed ticket')
  const expiry=new Date(p.expiry as string)
  if(Number.isNaN(expiry.getTime())||expiry.toISOString()!==p.expiry)fail('invalid-input','malformed ticket expiry')
  return {...p,expiry} as unknown as PortableDelegation
}
function encode(d:PortableDelegation,channel:string,agent:string):Ticket{
  return {cid:d.cid,channel,subject:agent,expires:d.expiry.getTime(),wire:encodeDelegation(d)}
}
function decode(t:Ticket):PortableDelegation{
  if(!t||typeof t!=='object')fail('invalid-input','malformed ticket')
  const d=decodeDelegation(t.wire)
  if(d.cid!==t.cid||d.expiry.getTime()!==t.expires)fail('forbidden','ticket header does not match its grant')
  return d
}
// Read the issuer from the compact signed payload. An unknown issuer never
// authorizes using a private status response as evidence of revocation.
function ticketIssuer(d:PortableDelegation):string|undefined{
  try{
    const segments=d.delegationHeader.Authorization.split('.')
    if(segments.length!==3||segments.some(x=>!x))return
    const {iss}=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(base64urlnopad.decode(segments[1])))
    if(typeof iss==='string')return iss.split('#',1)[0]
  }catch{return undefined}
}

async function status(c:{getDelegationStatus(cid:string):Promise<R<Status>>},cid:string){
  const s=unwrap(await c.getDelegationStatus(cid),'delegation status')
  if(!s||typeof s!=='object'||s.cid!==cid)fail('forbidden','status for another delegation')
  return s
}
const isActive=(s:Status)=>s.status==='active'&&s.active===true&&s.revoked===false&&s.expired===false&&s.exists===true
/**
 * Revocation is settled only on a well-formed terminal verdict (SDK DelegationStatusSchema flag rules):
 * revoked | expired | not_found (when visible to the caller). Unavailable requires a retry.
 * A revoked verdict tolerates `expired` either way (older nodes report both). Anything else is unsettled.
 */
const isDead=(s:Status)=>{
  if(s.active!==false||typeof s.exists!=='boolean'||typeof s.revoked!=='boolean'||typeof s.expired!=='boolean')return false
  switch(s.status){
    case 'revoked':return s.exists&&s.revoked
    case 'expired':return s.exists&&!s.revoked&&s.expired
    case 'not_found':return !s.exists&&!s.revoked&&!s.expired
    default:return false
  }
}

type AuthRecord={v:1|2;account:string;owner:string;generation?:number;rotatedAt?:string;previousOwner?:string}
const authRecord=(account:string,owner:string)=>({v:1,account,owner})
function readAuthRecord(v:unknown,account:string):AuthRecord{
  let r:Partial<AuthRecord>
  try{r=(typeof v==='string'?JSON.parse(v):v) as Partial<AuthRecord>}catch{return fail('forbidden','authority record invalid')}
  if((r?.v!==1&&r?.v!==2)||r.account!==account||typeof r.owner!=='string'||!DEVICE.test(r.owner))fail('forbidden','authority record invalid or for another account')
  return r as AuthRecord
}
async function getAuthorityRecord(kv:KV,account:string):Promise<AuthRecord|undefined>{
  const r=await retry(async()=>{const x=await kv.get(AUTH,{prefix:'',source:'network'});if(!x||typeof x!=='object'||(!x.ok&&x.error?.code!=='KV_NOT_FOUND'&&x.error?.code!=='NOT_FOUND'))fail('unavailable','authority read failed');return x})
  if(!r.ok)return undefined
  return readAuthRecord((r.data as {data:unknown})?.data,account)
}
async function getAuthority(kv:KV,account:string){
  return (await getAuthorityRecord(kv,account))?.owner
}

export function ownerAccess(client:unknown,kv:unknown,account:string,spaceId:string,host:string,ownerHooks?:HooksLike,capabilityProof?:CapabilityProof):Access{
  fn(client,['delegateTo','revokeDelegation','getDelegationStatus'],'owner client')
  fn(kv,['get','put'],'owner kv')
  const c=client as OwnerClient,k=kv as KV
  const {address,chain}=parseAccount(account,spaceId)
  const origin=originOf(host)
  if(typeof c.address!=='string'||c.address.toLowerCase()!==address)fail('forbidden','client is not signed in as the account')
  const live=new Map<string,string>() // channel\0agent -> latest confirmed-active cid issued by this instance
  const minting=new Set<string>()      // channel\0agent with a delegateTo in flight
  const verify=(d:PortableDelegation,channel:string,agent:string,session:string)=>verifyGrant(d,{channel,agent,session,account,spaceId,host:origin})
  /** A ticket this account issued for exactly (channel, agent). Expiry and session are not checked (it may be stale). */
  const owned=(t:Ticket,channel:string,agent:string,what:string)=>{
    if(!t||typeof t!=='object'||t.channel!==channel||t.subject!==agent)fail('invalid-input',`${what} ticket is for another channel or agent`)
    const d=decode(t)
    verifyHost(d.host,origin)
    if(!sameSpace(d.spaceId,spaceId)||String(d.ownerAddress).toLowerCase()!==address||Number(d.chainId)!==chain)fail('forbidden',`${what} ticket is from another account`)
    exactScope(d.resources,channel,agent,spaceId)
    return d
  }
  const sessionKey=()=>{
    const did=c.sessionDid?.split('#',1)[0]
    if(!did||!DEVICE.test(did))fail('unavailable','owner session key unavailable')
    return did
  }
  // Proofless status is private to the issuer. Check the key again after
  // awaiting the reply so a rotation cannot turn a hidden grant into a miss.
  const issuerStatus=async(cid:string,issuer:string)=>{
    if(sessionKey()!==issuer)fail('unavailable','owner session changed')
    const r=await c.getDelegationStatus(cid)
    if(sessionKey()!==issuer)fail('unavailable','owner session changed')
    if(r&&notFound(r))return false
    const s=unwrap(r,'delegation status')
    if(!s||s.cid!==cid)fail('forbidden','status for another delegation')
    if(isActive(s))return true
    if(isDead(s))return false
    return fail('unavailable','grant status is not settled yet')
  }
  // A scoped revoke can reach earlier sessions' tickets. For those tickets
  // only the revoke endpoint can confirm success or an absent target.
  const confirmRevoked=(cid:string,sameIssuer:boolean)=>{
    const issuer=sameIssuer?sessionKey():undefined
    return retry(async()=>{
      const r=await c.revokeDelegation(cid)
      if(r?.ok===true){
        if(r.data?.revoked!==true||r.data.cid!==cid)fail('forbidden','revocation receipt does not match')
        if(!issuer)return
      }else if(!issuer){
        if(r?.ok===false&&(notFound(r)||(r.error?.code==='REVOCATION_FAILED'&&
          r.error.meta?.status===403&&/cannot find parent delegation/i.test(r.error.message??''))))return
        return fail('unavailable','scoped revocation not confirmed')
      }
      if(await issuerStatus(cid,issuer!))fail('unavailable','revocation confirmation pending')
    })
  }
  /** Best effort for grants nobody can hold: refused or orphaned ones. Never throws. */
  const revokeQuiet=async(cid:string)=>{try{await confirmRevoked(cid,false)}catch{/* expires on its own */}}
  /** Latest only: record the successor; an orphan this instance issued (neither it nor `replaced`) is revoked. */
  const adopt=async(slot:string,cid:string,replaced?:string)=>{
    const prev=live.get(slot)
    live.set(slot,cid)
    if(prev&&prev!==cid&&prev!==replaced)await revokeQuiet(prev)
  }
  return {
    account,spaceId,
    capabilityProof:()=>capabilityProof,
    async revokeDelegation(cid){
      if(typeof cid!=='string'||!cid)fail('invalid-input','revocation cid is required')
      await confirmRevoked(cid,false)
    },
    async issueInviteExternalGrant(req){
      checkInviteId(req.inviteId);checkChannel(req.channel);checkDevice(req.inviteDid,'invite key')
      const expiresMs=Date.parse(req.expiresAt)
      const now=Date.now()
      if(!Number.isFinite(expiresMs)||expiresMs<=now+MARGIN_MS||expiresMs>now+INVITE_GRANT_EXPIRY_MS+MARGIN_MS){
        fail('invalid-input','invite expiry out of bounds')
      }
      const ttlMs=Math.min(INVITE_GRANT_EXPIRY_MS,Math.max(MARGIN_MS+1000,expiresMs-now))
      const res=await c.delegateTo(req.inviteDid,inviteExternalPermissions(req.inviteId,req.channel,spaceId),{
        expiry:ttlMs,disableSubDelegation:false,requireActivation:true,
      })
      const gd=res?.delegation??fail('unavailable','delegateTo returned no invite delegation')
      try{
        verifyCommon(gd,{delegate:req.inviteDid,account,spaceId,host:origin,disableSubDelegation:false,maxMs:INVITE_GRANT_EXPIRY_MS})
        exactInviteExternalScope(gd.resources,req.inviteId,req.channel,spaceId)
        const s=await retry(()=>status(c,gd.cid))
        if(!isActive(s))fail('not-ready','invite grant was not activated')
        return encode(gd,req.channel,req.inviteDid)
      }catch(e){
        if(typeof gd?.cid==='string'&&gd.cid)await revokeQuiet(gd.cid)
        throw e
      }
    },
    async active(ticket){
      if(!ticket||typeof ticket!=='object')fail('invalid-input','malformed ticket')
      checkChannel(ticket.channel);checkDevice(ticket.subject,'agent')
      const d=owned(ticket,ticket.channel,ticket.subject,'queried')
      // retire() skips the revoke call for a confirmed inactive ticket. Release its
      // slot for a later re-add, without ever forgetting a newer grant.
      const inactive=()=>{
        const slot=ticket.channel+'\0'+ticket.subject
        if(live.get(slot)===d.cid)live.delete(slot)
        return false
      }
      if(d.expiry.getTime()<=Date.now())return inactive()
      const issuer=ticketIssuer(d)
      if(!issuer||issuer!==sessionKey())return true
      return (await retry(()=>issuerStatus(d.cid,issuer)))||inactive()
    },
    async issue(channel,agent,session,prepared,resume,replace){
      checkChannel(channel);checkDevice(agent,'agent');checkDevice(session,'session')
      const slot=`${channel}\0${agent}`
      const old=replace===undefined?undefined:owned(replace,channel,agent,'replaced')
      if(minting.has(slot))fail('conflict','a grant for this channel is being issued')
      minting.add(slot)
      try{
        if(resume){
          const d=owned(resume,channel,agent,'resumed')
          if(old&&old.cid===d.cid)fail('invalid-input','a ticket cannot replace itself')
          if(d.delegateDID!==session)fail('forbidden','grant is not for this session')
          if(d.expiry.getTime()>Date.now()){
            const issuer=ticketIssuer(d)
            if(!issuer||issuer!==sessionKey()){
              await confirmRevoked(d.cid,false)
            }else if(await retry(()=>issuerStatus(d.cid,issuer))){
              if(d.expiry.getTime()>Date.now()+MARGIN_MS){
                verify(d,channel,agent,session)
                await adopt(slot,d.cid,old?.cid)
                return encode(d,channel,agent)
              }
              await confirmRevoked(d.cid,true)
            }
          }
          if(live.get(slot)===d.cid)live.delete(slot)
        }
        if(live.has(slot)&&!old)fail('conflict','agent already holds a grant for this channel')
        let saved:string|undefined
        const floor=Date.now()+MIN_GRANT_MS
        const check=(d:PortableDelegation)=>{
          verify(d,channel,agent,session)
          if(d.expiry.getTime()<floor)fail('not-ready','owner session ends too soon to issue a channel grant; sign in again')
        }
        const onPrepared=async(d:PortableDelegation)=>{
          check(d)
          await prepared!(encode(d,channel,agent))
          saved=d.cid
        }
        const res=await c.delegateTo(session,channelPermissions(channel,agent,spaceId),{expiry:GRANT_EXPIRY_MS,disableSubDelegation:true,requireActivation:true,...(prepared?{onPrepared}:{})})
        const d=res?.delegation??fail('unavailable','delegateTo returned no delegation')
        try{
          if(prepared&&saved!==d.cid)fail('unavailable','pre-activation journal was not confirmed')
          check(d)
        }catch(e){if(typeof d?.cid==='string'&&d.cid)await revokeQuiet(d.cid);throw e}
        const s=await retry(()=>status(c,d.cid))
        if(!isActive(s))fail('not-ready','grant was not activated')
        await adopt(slot,d.cid,old?.cid)
        return encode(d,channel,agent)
      }finally{minting.delete(slot)}
    },
    async issueInviteGrants(req){
      checkInviteId(req.inviteId);checkChannel(req.channel);checkDevice(req.claimDid,'claim key')
      const expiresMs=Date.parse(req.expiresAt)
      const now=Date.now()
      if(!Number.isFinite(expiresMs)||expiresMs<=now+MARGIN_MS||expiresMs>now+INVITE_GRANT_EXPIRY_MS+MARGIN_MS){
        fail('invalid-input','invite expiry out of bounds')
      }
      if(req.admitterSession!==undefined)checkDevice(req.admitterSession,'admitter session')
      const ttlMs=Math.min(INVITE_GRANT_EXPIRY_MS,Math.max(MARGIN_MS+1000,expiresMs-now))
      const claimRes=await c.delegateTo(req.claimDid,inviteClaimPermissions(req.inviteId,spaceId),{
        expiry:ttlMs,disableSubDelegation:true,requireActivation:true,
      })
      const cd=claimRes?.delegation??fail('unavailable','delegateTo returned no claim delegation')
      let claimTicket:Ticket
      try{
        verifyCommon(cd,{delegate:req.claimDid,account,spaceId,host:origin,disableSubDelegation:true,maxMs:INVITE_GRANT_EXPIRY_MS})
        exactClaimScope(cd.resources,req.inviteId,spaceId)
        const s=await retry(()=>status(c,cd.cid))
        if(!isActive(s))fail('not-ready','claim grant was not activated')
        claimTicket=encode(cd,req.channel,req.claimDid)
      }catch(e){if(typeof cd?.cid==='string'&&cd.cid)await revokeQuiet(cd.cid);throw e}
      if(!req.admitterSession)return {claimTicket}
      const admRes=await c.delegateTo(req.admitterSession,inviteAdmitterPermissions(req.inviteId,req.channel,spaceId),{
        expiry:ttlMs,disableSubDelegation:false,requireActivation:true,
      })
      const ad=admRes?.delegation??fail('unavailable','delegateTo returned no admitter delegation')
      try{
        verifyCommon(ad,{delegate:req.admitterSession,account,spaceId,host:origin,disableSubDelegation:false,maxMs:INVITE_GRANT_EXPIRY_MS})
        exactAdmitterScope(ad.resources,req.inviteId,req.channel,spaceId)
        const s=await retry(()=>status(c,ad.cid))
        if(!isActive(s))fail('not-ready','admitter grant was not activated')
        return {claimTicket,admitterTicket:encode(ad,req.channel,req.admitterSession)}
      }catch(e){
        await revokeQuiet(claimTicket.cid)
        if(typeof ad?.cid==='string'&&ad.cid)await revokeQuiet(ad.cid)
        throw e
      }
    },
    async revoke(ticket){
      const d=owned(ticket,ticket.channel,ticket.subject,'revoked')
      await confirmRevoked(d.cid,ticketIssuer(d)===sessionKey())
      // A superseded grant's revocation must not forget its successor.
      const slot=`${ticket.channel}\0${ticket.subject}`
      if(live.get(slot)===d.cid)live.delete(slot)
    },
    async revokeInviteGrant(ticket,kind,inviteId){
      checkInviteId(inviteId)
      const d=decode(ticket)
      verifyHost(d.host,origin)
      if(!sameSpace(d.spaceId,spaceId)||String(d.ownerAddress).toLowerCase()!==address||Number(d.chainId)!==chain)fail('forbidden','revoked invite grant is from another account')
      if(kind==='claim')exactClaimScope(d.resources,inviteId,spaceId)
      else exactAdmitterScope(d.resources,inviteId,ticket.channel,spaceId)
      await confirmRevoked(d.cid,ticketIssuer(d)===sessionKey())
    },
    async accept(){fail('forbidden','owners do not accept grants')},
    async bind(owner){
      checkDevice(owner,'owner device')
      const cur=await getAuthority(k,account)
      if(cur!==undefined){if(cur!==owner)fail('conflict','account is bound to another owner device');return}
      const r=await retry(async()=>{const x=await k.put(AUTH,JSON.stringify(authRecord(account,owner)),{prefix:'',ifNoneMatch:'*'});if(!x?.ok&&!/PRECONDITION|CONFLICT|412/.test(String(x?.error?.code)))fail('unavailable','authority write failed');return x})
      if(!r.ok&&await getAuthority(k,account)!==owner)fail('conflict','account is bound to another owner device')
    },
    async rebind(owner){
      checkDevice(owner,'owner device')
      const prev=await getAuthorityRecord(k,account)
      if(prev?.owner===owner)return
      const next:AuthRecord={
        v:2,account,owner,generation:(prev?.generation??1)+1,rotatedAt:new Date().toISOString(),
        ...(prev?.owner?{previousOwner:prev.owner}:{}),
      }
      const r=await retry(async()=>{const x=await k.put(AUTH,JSON.stringify(next),{prefix:'',contentType:'application/json'});if(!x?.ok)fail('unavailable','authority rebind failed');return x})
      if(!r.ok)fail('unavailable','authority rebind failed')
    },
    authority:()=>getAuthority(k,account),
    host:origin,
    async kv(channel){checkChannel(channel);return k},
    async hooks(channel){checkChannel(channel);return ownerHooks},
    sessionHooks:()=>ownerHooks,
  }
}

/** did:key of a private Ed25519 JWK, after checking d derives x. Never exposes d. */
function jwkDid(key:unknown){
  const j=key as {kty?:string;crv?:string;x?:string;d?:string}
  if(j?.kty!=='OKP'||j.crv!=='Ed25519'||typeof j.x!=='string'||typeof j.d!=='string')fail('invalid-input','session key must be a private Ed25519 JWK')
  let pub:Uint8Array
  try{pub=ed25519.getPublicKey(base64urlnopad.decode(j.d as string))}catch{return fail('invalid-input','session key is malformed')}
  if(base64urlnopad.encode(pub)!==j.x)fail('invalid-input','session key is inconsistent')
  return `did:key:z${base58.encode(Uint8Array.from([0xed,0x01,...pub]))}`
}

/** Explicit seam: identical to agentAccess with the activation function supplied (tests only). */
export function agentAccessWith(
  activate:Activate,
  node:unknown,
  kv:unknown,
  account:string,
  spaceId:string,
  session:string,
  agent:string,
  host:string,
  key:unknown,
  fresh?:()=>Promise<unknown>,
  hooksFactory?:NodeAccessHooksFactory,
):Access{
  if(typeof activate!=='function')fail('invalid-input','activation is required')
  if(typeof fresh!=='function')fail('invalid-input','fresh node factory is required')
  fn(kv,['get'],'agent session kv')
  parseAccount(account,spaceId);checkDevice(agent,'agent');checkDevice(session,'session')
  const origin=originOf(host)
  const holder=(n:unknown)=>(n as SessionNode|undefined)?.credentialHolderDid
  if(jwkDid(key)!==session||holder(node)!==session)fail('forbidden','node is not running the session key')
  const authKv=kv as KV
  type Ch={cid:string;wire:string;expires:number;kv:KV;node:FreshNode;checked:number;delegation:PortableDelegation;hooks?:HooksLike}
  const channels=new Map<string,Ch>(),pending=new Set<string>()
  // Only drops the grant it checked: a successor swapped in meanwhile is never erased.
  const drop=(channel:string,ch:Ch,code:AccessError['code'],m:string):never=>{if(channels.get(channel)===ch)channels.delete(channel);return fail(code,m)}
  const active=async(channel:string)=>{
    const ch=channels.get(channel)??fail('forbidden','no accepted grant for this channel')
    const now=Date.now()
    if(ch.expires<=now+MARGIN_MS)drop(channel,ch,'revoked','channel grant expired')
    if(now-ch.checked>=STATUS_TTL_MS){
      // unavailable throws (fail closed) and keeps the channel so the next request revalidates
      const s=await retry(()=>status(ch.node,ch.cid))
      if(!isActive(s))drop(channel,ch,'revoked','channel grant is no longer active')
      if(channels.get(channel)===ch)ch.checked=Date.now()
    }
    return channels.get(channel)===ch?ch:(channels.get(channel)??fail('forbidden','no accepted grant for this channel'))
  }
  return {
    account,spaceId,session,host:origin,
    forget(channel){channels.delete(channel)},
    channelSpaceId(){return spaceId},
    async active(){return fail('forbidden','agents cannot query grant status')},
    async issue(){return fail('forbidden','agents cannot issue grants')},
    async revoke(){fail('forbidden','agents cannot revoke grants')},
    async accept(ticket,who,replace){
      if(who!==agent||(ticket?.subject!==agent&&ticket?.subject!==session))fail('forbidden','ticket is for another agent')
      checkChannel(ticket.channel)
      const d=decode(ticket),channel=ticket.channel
      let replaced:string|undefined
      if(replace!==undefined){
        if(!replace||typeof replace!=='object'||replace.channel!==channel||(replace.subject!==agent&&replace.subject!==session))fail('invalid-input','replaced ticket is for another channel or agent')
        replaced=decode(replace).cid
        if(replaced===d.cid)fail('invalid-input','a ticket cannot replace itself')
      }
      const prev=channels.get(channel)
      if(prev){
        if(prev.cid===d.cid){
          if(prev.wire!==ticket.wire)fail('forbidden','grant does not match the installed ticket')
          return
        }
        // Latest only: replace the named predecessor, or any strictly older grant. Stale replays conflict.
        if(prev.cid!==replaced&&!(d.expiry.getTime()>prev.expires))fail('conflict','channel already has a newer accepted grant')
      }
      if(pending.has(channel))fail('conflict','channel grant is being accepted')
      pending.add(channel)
      try{
        let expires:number
        let checkScope:(entries:unknown)=>void
        try{
          if(ticket.subject!==agent)fail('forbidden','ticket is for another agent')
          expires=verifyGrant(d,{channel,agent,session,account,spaceId,host:origin})
          checkScope=(entries)=>exactScope(entries,channel,agent,spaceId)
        }catch(primaryErr){
          const policyRes=Array.isArray(d.resources)?d.resources.find(r=>fullService(r?.service)==='tinycloud.kv'&&typeof r?.path==='string'&&r.path.startsWith(INVITES)&&r.path.endsWith('/policy.json')):undefined
          const candId=typeof policyRes?.path==='string'?policyRes.path.slice(INVITES.length,-'/policy.json'.length):''
          if(!INVITE_ID.test(candId))throw primaryErr
          expires=verifyCommon(d,{delegate:session,account,spaceId,host:origin,disableSubDelegation:true,maxMs:INVITE_GRANT_EXPIRY_MS})
          exactInviteExternalScope(d.resources,candId,channel,spaceId)
          checkScope=(entries)=>exactInviteExternalScope(entries,candId,channel,spaceId)
        }
        const f=await fresh!() as FreshNode
        fn(f,['getDelegationStatus','kvForSpace'],'fresh node')
        if(holder(f)!==session)fail('forbidden','fresh node is not running the session key')
        let a:ValidatedRuntimeDelegation
        try{a=await activate(f,d,{host:origin,authorize:p=>{try{checkScope(p);return true}catch{return false}}})}
        catch(e){if(e instanceof AccessError)throw e;return fail('forbidden','grant activation refused')}
        if(!a||a.cid!==d.cid||a.audience?.split('#',1)[0]!==session||!(a.expiry instanceof Date)||a.expiry.getTime()!==expires)fail('forbidden','activated grant does not match the ticket')
        checkScope(a.effectivePermissions)
        const s=await retry(()=>status(f,d.cid))
        if(!isActive(s))fail('revoked','grant is not active on the host')
        const ckv=f.kvForSpace(spaceId)
        fn(ckv,['get','put'],'channel kv')
        const h=hooksFactory?.channelHooks?.(a.delegation,origin)
        channels.set(channel,{cid:d.cid,wire:ticket.wire,expires,kv:ckv as KV,node:f,checked:Date.now(),delegation:a.delegation,hooks:h})
      }finally{pending.delete(channel)}
    },
    async openAdmitter(ticket,inviteId,channel):Promise<AdmitterHandle>{
      checkInviteId(inviteId);checkChannel(channel)
      const {delegation:d,expires}=verifyAdmitterTicket(ticket,{inviteId,channel,session,account,spaceId,host:origin})
      const f=await fresh!() as FreshNode
      fn(f,['getDelegationStatus','kvForSpace','delegateTo'],'admitter node')
      if(holder(f)!==session)fail('forbidden','admitter node is not running the session key')
      let a:ValidatedRuntimeDelegation
      try{a=await activate(f,d,{host:origin,authorize:p=>{try{exactAdmitterScope(p,inviteId,channel,spaceId);return true}catch{return false}}})}
      catch(e){if(e instanceof AccessError)throw e;return fail('forbidden','admitter grant activation refused')}
      if(!a||a.cid!==d.cid||a.audience?.split('#',1)[0]!==session||!(a.expiry instanceof Date)||a.expiry.getTime()!==expires)fail('forbidden','activated admitter grant mismatch')
      exactAdmitterScope(a.effectivePermissions,inviteId,channel,spaceId)
      const s=await retry(()=>status(f,d.cid))
      if(!isActive(s))fail('revoked','admitter grant is not active on the host')
      const akv=f.kvForSpace(spaceId)
      fn(akv,['get','put','list'],'admitter kv')
      const ahooks=hooksFactory?.channelHooks?.(a.delegation,origin)
      return {
        kv:async()=>akv,
        hooks:async()=>ahooks,
        async issueGuestTicket(ch,guest,guestSession,expiresMs){
          if(ch!==channel)fail('forbidden','admitter cannot issue for another channel')
          checkDevice(guest,'guest');checkDevice(guestSession,'guest session')
          const now=Date.now()
          const maxExp=Math.min(expires,now+GRANT_EXPIRY_MS)
          const targetMs=Math.min(expiresMs,maxExp)
          if(targetMs<=now+MARGIN_MS)fail('not-ready','invite grant expires too soon to issue guest ticket')
          const res=await f.delegateTo!(guestSession,channelPermissions(channel,guest,spaceId),{
            expiry:Math.max(MARGIN_MS+1000,targetMs-now),disableSubDelegation:true,requireActivation:true,
          })
          const gd=res?.delegation??fail('unavailable','admitter delegateTo returned no delegation')
          try{
            verifyGrant(gd,{channel,agent:guest,session:guestSession,account,spaceId,host:origin})
            const gs=await retry(()=>status(f,gd.cid))
            if(!isActive(gs))fail('not-ready','guest ticket was not activated')
          }catch(e){
            if(typeof gd?.cid==='string'&&gd.cid)await f.revokeDelegation?.(gd.cid).catch(()=>undefined)
            throw e
          }
          return encode(gd,channel,guest)
        },
      }
    },
    async bind(){fail('forbidden','only owners bind authority')},
    authority:()=>getAuthority(authKv,account),
    async kv(channel){checkChannel(channel);return (await active(channel)).kv},
    async hooks(channel){checkChannel(channel);return (await active(channel)).hooks},
    sessionHooks:()=>(node as {hooks?:HooksLike}|undefined)?.hooks,
  }
}

export async function openClaimAccessWith(
  activate:Activate,
  freshNode:FreshNode,
  ticket:Ticket,
  o:{inviteId:string;claimDid:string;account:string;spaceId:string;host:string;channelHooks?:(d:PortableDelegation,host:string)=>HooksLike|undefined},
):Promise<{kv:unknown;hooks?:HooksLike;authority:()=>Promise<string|undefined>;delegation:PortableDelegation}>{
  checkInviteId(o.inviteId);checkDevice(o.claimDid,'claim key')
  const origin=originOf(o.host)
  const {delegation:d,expires}=verifyClaimTicket(ticket,{inviteId:o.inviteId,claimDid:o.claimDid,account:o.account,spaceId:o.spaceId,host:origin})
  if((freshNode as SessionNode|undefined)?.credentialHolderDid!==o.claimDid)fail('forbidden','claim node is not running claim key')
  let a:ValidatedRuntimeDelegation
  try{a=await activate(freshNode,d,{host:origin,authorize:p=>{try{exactClaimScope(p,o.inviteId,o.spaceId);return true}catch{return false}}})}
  catch(e){if(e instanceof AccessError)throw e;return fail('forbidden','claim grant activation refused')}
  if(!a||a.cid!==d.cid||a.audience?.split('#',1)[0]!==o.claimDid||!(a.expiry instanceof Date)||a.expiry.getTime()!==expires)fail('forbidden','activated claim grant mismatch')
  exactClaimScope(a.effectivePermissions,o.inviteId,o.spaceId)
  const s=await retry(()=>status(freshNode,d.cid))
  if(!isActive(s))fail('revoked','claim grant is not active')
  const ckv=freshNode.kvForSpace(o.spaceId) as KV
  return {
    kv:ckv,
    hooks:o.channelHooks?.(a.delegation,origin),
    authority:()=>getAuthority(ckv,o.account),
    delegation:a.delegation,
  }
}

export async function openInviteExternalAccessWith(
  activate:Activate,
  freshNode:FreshNode,
  ticket:Ticket,
  o:{inviteId:string;channel:string;inviteDid:string;account:string;spaceId:string;host:string;channelHooks?:(d:PortableDelegation,host:string)=>HooksLike|undefined},
):Promise<{kv:unknown;hooks?:HooksLike;delegation:PortableDelegation;subDelegate?:(targetDid:string,expiresMs:number)=>Promise<Ticket>}>{
  checkInviteId(o.inviteId);checkChannel(o.channel);checkDevice(o.inviteDid,'invite key')
  const origin=originOf(o.host)
  const {delegation:d,expires}=verifyInviteExternalTicket(ticket,{inviteId:o.inviteId,channel:o.channel,inviteDid:o.inviteDid,account:o.account,spaceId:o.spaceId,host:origin})
  if((freshNode as SessionNode|undefined)?.credentialHolderDid!==o.inviteDid)fail('forbidden','invite node is not running invite key')
  let a:ValidatedRuntimeDelegation
  try{a=await activate(freshNode,d,{host:origin,authorize:p=>{try{exactInviteExternalScope(p,o.inviteId,o.channel,o.spaceId);return true}catch{return false}}})}
  catch(e){if(e instanceof AccessError)throw e;return fail('forbidden','invite grant activation refused')}
  if(!a||a.cid!==d.cid||a.audience?.split('#',1)[0]!==o.inviteDid||!(a.expiry instanceof Date)||a.expiry.getTime()!==expires)fail('forbidden','activated invite grant mismatch')
  exactInviteExternalScope(a.effectivePermissions,o.inviteId,o.channel,o.spaceId)
  const s=await retry(()=>status(freshNode,d.cid))
  if(!isActive(s))fail('revoked','invite grant is not active')
  const ckv=freshNode.kvForSpace(o.spaceId) as KV
  return {
    kv:ckv,
    hooks:o.channelHooks?.(a.delegation,origin),
    delegation:a.delegation,
    ...(typeof freshNode.delegateTo==='function'?{
      async subDelegate(targetDid:string,expiresMs:number):Promise<Ticket>{
        checkDevice(targetDid,'guest session')
        const now=Date.now()
        const targetMs=Math.min(expiresMs,expires)
        if(targetMs<=now+MARGIN_MS)fail('not-ready','invite grant expires too soon to sub-delegate')
        const res=await freshNode.delegateTo!(targetDid,inviteExternalPermissions(o.inviteId,o.channel,o.spaceId),{
          expiry:Math.max(MARGIN_MS+1000,targetMs-now),disableSubDelegation:true,requireActivation:true,
        })
        const gd=res?.delegation??fail('unavailable','invite sub-delegation returned no delegation')
        return encode(gd,o.channel,targetDid)
      },
    }:{}),
  }
}
