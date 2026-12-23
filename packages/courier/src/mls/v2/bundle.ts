// Invite links and the sealed invite each one points to.
//
//   https://courier.tinycloud.xyz/join?format=5&courier=0.18.0&cli=1.30.0#k=<key>&t=<ticket>&a=<account>&x=<end>[&o=1][&h=<host>]
//
// The part after the `#` never reaches a web server:
//   k  32-byte Ed25519 seed of the invite did:key
//   t  32-byte digest of the invite ticket's last delegation, which is the ticket's id at the node
//   a  the room's account: chain id, a dot, and the 20 address bytes
//   x  when the invite ends, in seconds
//   o  1 when the invite works for one device only
//   h  the room's node, when it is not the default one
// Everything else a guest needs (room, room key, ticket) is in invites/<inviteId>/bundle.json on that node, sealed with a
// key derived from `k`. The guest reads it with `k` itself, which the ticket already lets read its own invite.
import {ed25519} from '@noble/curves/ed25519.js'
import {base64urlnopad} from '@scure/base'
import {DEFAULT_HOST} from '../../keys.js'
import {sameSpace} from '../space.js'
import {canonicalAccount, cidOfDigest, courierSpace, didKeyOf, issueUcan, lastLink, ucanCid, ucanDigest, validRoomId, verifyCapabilityProof, type CapabilityProof} from './capability.js'
import {linkMarker, linkMarkerQuery, linkProblem, OLD_LINK_MESSAGE} from './compat.js'
import {DEFAULT_APP_ORIGIN, INVITES, inviteIdFor, inviteStatusKey, isOffStatus, type InviteLink} from './invite.js'
import {kvNotFound, kvRefused, MAX_BYTES, type SdkKv} from './node.js'
import {InviteFailure, isObj} from './recipient.js'
import {RoomFailure} from './room-mls.js'
import {gcmOpen, gcmSeal, type Sealed} from './seal.js'

const LABEL='xyz.tinycloud.courier/invite-bundle/v5'
/** How long the guest's own read stays valid (seconds). */
const READ_SECONDS=120
const enc=new TextEncoder()
const dec=new TextDecoder('utf-8',{fatal:true})

export const inviteBundleKey=(inviteId:string)=>`${INVITES}${inviteId}/bundle.json`

// ---------- what can be wrong with a link ----------
/**
 * `expired`: its time is over. `used`: a one-time invite someone joined with. `off`: turned off. `inactive`: it no longer
 * works and the node does not say which of these it is. `unreachable`: try again. `damaged`: the link or what it points
 * to is not intact. `newer`: the invite was made by a newer Courier.
 */
export type InviteProblem='expired'|'used'|'off'|'inactive'|'unreachable'|'damaged'|'newer'
export const INVITE_PROBLEM_MESSAGES:Readonly<Record<InviteProblem,string>>={
  expired:'This invitation has expired. Ask the person who invited you for a new link.',
  used:'This one-time invitation has already been used. Ask the person who invited you for a new link.',
  off:'This invitation was turned off. Ask the person who invited you for a new link.',
  inactive:'This invitation is no longer available. Ask the person who invited you for a new link.',
  unreachable:"Couldn't reach the room's server. Check your connection and try again.",
  damaged:'This invitation link is incomplete or damaged. Ask the person who invited you to send it again.',
  newer:'This invitation needs a newer version of Courier. Update Courier, then open the link again.',
}
const ONE_TIME_OVER='This one-time invitation has already been used or was turned off. Ask the person who invited you for a new link.'
export class InviteLinkProblem extends InviteFailure {
  constructor(readonly problem:InviteProblem,message=INVITE_PROBLEM_MESSAGES[problem]){super('');this.message=message;this.name='InviteLinkProblem'}
}
const damaged=():never=>{throw new InviteLinkProblem('damaged')}
/** A link that this Courier cannot use: older, or made for a newer release. */
export class LinkVersionError extends InviteFailure {constructor(message:string){super('');this.message=message;this.name='LinkVersionError'}}

/**
 * One word for whatever stopped an invite from being opened or used: an `InviteProblem`, `older` for a link of an earlier
 * Courier, `proof` when another proof can still work, or undefined for anything that is not about the invite.
 */
export function inviteProblem(e:unknown):InviteProblem|'older'|'proof'|undefined{
  if(e instanceof InviteLinkProblem)return e.problem
  if(e instanceof LinkVersionError)return e.message===OLD_LINK_MESSAGE?'older':'newer'
  if(e instanceof RoomFailure)return e.code==='invite-used'?'used':e.code==='invite-off'?'off':undefined
  return e instanceof InviteFailure?e.code??'damaged':undefined
}

// ---------- the link ----------
/** What the link itself says, before anything is fetched. */
export interface InviteStub{
  account:string;host:string;inviteKey:Uint8Array;inviteId:string;ticketCid:string
  /** When the invite ends (ms). */
  expiresAt:number
  /** The invite works for one device only. */
  oneTime:boolean
}

function hostOrigin(raw:string):string{
  const url=new URL(raw)
  if(url.protocol!=='https:'&&!(url.protocol==='http:'&&/^(localhost|127\.0\.0\.1)$/.test(url.hostname)))throw new InviteFailure('the node host must use https')
  return url.origin
}
const accountPart=(account:string)=>{
  const [chainId,address]=account.slice('did:pkh:eip155:'.length).split(':') as [string,string]
  return `${chainId}.${base64urlnopad.encode(Uint8Array.from({length:20},(_,i)=>Number.parseInt(address.slice(2+i*2,4+i*2),16)))}`
}
function accountOfPart(raw:string):string|undefined{
  const m=/^([1-9]\d{0,11})\.([A-Za-z0-9_-]{27})$/.exec(raw)
  if(!m)return undefined
  const bytes=base64urlnopad.decode(m[2]!)
  return canonicalAccount(`did:pkh:eip155:${m[1]}:0x${Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('')}`)
}
export function buildInviteLink(link:InviteLink,origin=DEFAULT_APP_ORIGIN):string{
  const hop=link.inviteTicket.hops?.at(-1)
  const account=canonicalAccount(link.account)
  if(!hop||!account)throw new InviteFailure('this invite has no ticket')
  const host=hostOrigin(link.host)
  const q=new URLSearchParams({k:base64urlnopad.encode(link.inviteKey),t:base64urlnopad.encode(ucanDigest(hop)),a:accountPart(account),x:String(link.expiresAt/1000),...(link.oneTime?{o:'1'}:{}),...(host===DEFAULT_HOST?{}:{h:host})})
  return `${origin.replace(/\/+$/,'')}/join?${linkMarkerQuery()}#${q.toString()}`
}
/** Read an invite link. Nothing is fetched. */
export function parseInviteStub(raw:string):InviteStub{
  let url:URL
  try{url=new URL(raw.trim())}catch{throw new InviteFailure('not an invitation link')}
  if(!url.hash&&!linkMarker(raw))throw new InviteFailure('not an invitation link')
  const problem=linkProblem(raw)
  if(problem)throw new LinkVersionError(problem)
  const q=new URLSearchParams(url.hash.replace(/^#/,''))
  try{
    const inviteKey=base64urlnopad.decode(q.get('k')??''), digest=base64urlnopad.decode(q.get('t')??''), account=accountOfPart(q.get('a')??'')
    if(inviteKey.length!==32||digest.length!==32||!account)return damaged()
    const h=q.get('h'), end=q.get('x')??'', one=q.get('o')
    if(!/^[1-9]\d{8,10}$/.test(end)||(one!==null&&one!=='1'))return damaged()
    return {account,host:h===null?DEFAULT_HOST:hostOrigin(h),inviteKey,inviteId:inviteIdFor(didKeyOf(ed25519.getPublicKey(inviteKey))),ticketCid:cidOfDigest(digest),expiresAt:Number(end)*1000,oneTime:one==='1'}
  }catch{return damaged()}
}
/** The stub of an invite this device just made. */
export function stubOf(link:InviteLink):InviteStub{
  const hop=link.inviteTicket.hops?.at(-1)
  if(!hop)throw new InviteFailure('this invite has no ticket')
  return {account:canonicalAccount(link.account)??damaged(),host:hostOrigin(link.host),inviteKey:link.inviteKey,inviteId:inviteIdFor(didKeyOf(ed25519.getPublicKey(link.inviteKey))),ticketCid:ucanCid(hop),expiresAt:link.expiresAt,oneTime:link.oneTime}
}

// ---------- the sealed invite ----------
export interface InviteBundle{v:5;inviteId:string;account:string;host:string;room:string;spaceId:string;metaKey:string;ticket:{root:string;hops:string[]}}

async function bundleKey(stub:InviteStub):Promise<CryptoKey>{
  const ikm=await crypto.subtle.importKey('raw',stub.inviteKey as BufferSource,'HKDF',false,['deriveKey'])
  return crypto.subtle.deriveKey({name:'HKDF',hash:'SHA-256',salt:enc.encode(stub.inviteId),info:enc.encode(LABEL)},ikm,{name:'AES-GCM',length:256},false,['encrypt','decrypt'])
}
const bundleAad=(s:InviteStub)=>enc.encode([LABEL,s.inviteId,s.account,s.host,s.ticketCid,String(s.expiresAt),s.oneTime?'one-time':'reusable'].join('\n'))

export function bundleOf(link:InviteLink):InviteBundle{
  const {account,host,inviteId}=stubOf(link)
  return {v:5,inviteId,account,host,room:link.room,spaceId:link.spaceId,metaKey:base64urlnopad.encode(link.metaKey),ticket:{root:link.inviteTicket.root,hops:[...link.inviteTicket.hops!]}}
}
/** Seal `bundle` for the holder of the link `stub` describes. Returns the text stored at `inviteBundleKey`. */
export async function sealInviteBundle(stub:InviteStub,bundle:InviteBundle):Promise<string>{
  return JSON.stringify({v:5,...await gcmSeal(await bundleKey(stub),enc.encode(JSON.stringify(bundle)),bundleAad(stub))})
}
/** Open a sealed invite and check that every part of it belongs to the link. Anything else is `damaged`. */
export async function openInviteBundle(stub:InviteStub,sealed:string):Promise<InviteLink>{
  try{
    const s=JSON.parse(sealed) as Sealed&{v?:unknown}
    if(!isObj(s)||s.v!==5||typeof s.iv!=='string'||typeof s.ct!=='string')return damaged()
    const b=JSON.parse(dec.decode(await gcmOpen(await bundleKey(stub),s,bundleAad(stub)))) as InviteBundle
    const inviteDid=didKeyOf(ed25519.getPublicKey(stub.inviteKey))
    // 1. This format, and this invite.
    if(!isObj(b)||b.v!==5||b.inviteId!==stub.inviteId)return damaged()
    // 2. The link's account.
    if(canonicalAccount(b.account)!==stub.account)return damaged()
    // 3. The link's node.
    if(b.host!==stub.host)return damaged()
    // 4. The account's own space.
    if(!sameSpace(b.spaceId,courierSpace(stub.account)))return damaged()
    const ticket:CapabilityProof={root:b.ticket.root,hops:b.ticket.hops}
    const hop=b.ticket.hops.at(-1)
    // 5. The ticket the link names, delegated to the link's key.
    if(typeof hop!=='string'||ucanCid(hop)!==stub.ticketCid)return damaged()
    const last=await lastLink(ticket)
    if(last.audience!==inviteDid||last.expiresAt!==stub.expiresAt)return damaged()
    const metaKey=base64urlnopad.decode(b.metaKey)
    if(!validRoomId(b.room)||metaKey.length!==32)return damaged()
    // 6. A ticket to that room whose chain starts at the account. Whether it is still valid now is the node's answer.
    await verifyCapabilityProof(ticket,{account:stub.account,room:b.room,ability:'room.join',holder:inviteDid,at:last.expiresAt})
    return {v:5,account:stub.account,room:b.room,spaceId:b.spaceId,host:stub.host,inviteKey:stub.inviteKey,inviteTicket:ticket,metaKey,expiresAt:stub.expiresAt,oneTime:stub.oneTime}
  }catch{return damaged()}
}

// ---------- reading it ----------
/** The session a guest reads its invite with, shaped for the SDK's `DelegatedAccess`. */
export interface InviteReadSession{
  address:string;chainId:number;spaceId:string
  sessionKey:string
  jwk:{kty:'OKP';crv:'Ed25519';x:string;d:string;alg:'EdDSA'}
  verificationMethod:string
  delegationCid:string
  delegationHeader:{Authorization:string}
  siwe:string;signature:string
}
/**
 * How the guest reaches the node: `new DelegatedAccess(session, delegation, host, invoke, invokeAny)` from the SDK the
 * app uses (node-sdk or web-sdk).
 */
export type InviteAccess=(session:InviteReadSession,delegation:{path:string;resources:unknown[];spaceId:string},host:string)=>{kv:Pick<SdkKv,'get'>}|Promise<{kv:Pick<SdkKv,'get'>}>

export function inviteReadSession(stub:InviteStub,now=Date.now()):InviteReadSession{
  const did=didKeyOf(ed25519.getPublicKey(stub.inviteKey))
  const m=/^did:pkh:eip155:(\d+):(0x[0-9a-f]{40})$/.exec(stub.account)??damaged()
  const jwk={kty:'OKP' as const,crv:'Ed25519' as const,x:base64urlnopad.encode(ed25519.getPublicKey(stub.inviteKey)),d:base64urlnopad.encode(stub.inviteKey),alg:'EdDSA' as const}
  return {
    address:m[2]!,chainId:Number(m[1]),spaceId:courierSpace(stub.account),sessionKey:JSON.stringify(jwk),jwk,
    verificationMethod:`${did}#${did.slice('did:key:'.length)}`,
    // The node already knows the ticket, so its id is what the read cites.
    delegationCid:stub.ticketCid,
    // The SDK's signer wants a well-formed header too. The guest does not have the ticket yet, so this stands in for it:
    // it grants nothing, stays in memory and is never sent.
    delegationHeader:{Authorization:issueUcan({seed:stub.inviteKey,audience:did,att:{},prf:[],exp:now/1000+READ_SECONDS})},
    siwe:'',signature:'',
  }
}
const REVOKED=new Set(['delegation_revoked','delegation_ancestor_revoked'])
/** The node's own error code, from the JSON body the SDK puts at the end of its message. */
export function nodeErrorCode(message:unknown):string|undefined{
  const body=typeof message==='string'?/\{[^]*\}\s*$/.exec(message)?.[0]:undefined
  if(!body)return undefined
  try{const code=(JSON.parse(body) as {code?:unknown}).code;return typeof code==='string'?code:undefined}catch{return undefined}
}
/**
 * Fetch and open the invite a link points to: one read of its own `bundle.json`. When that is gone, one read of the
 * invite's status says why. Reading never uses an invite up, and one that has expired is not asked for. Rejects with an `InviteLinkProblem`, or with a `LinkVersionError` for another format.
 */
export async function resolveInviteLink(from:string|InviteStub,opts:{access:InviteAccess;now?:number}):Promise<InviteLink>{
  const stub=typeof from==='string'?parseInviteStub(from):from
  if((opts.now??Date.now())>stub.expiresAt)throw new InviteLinkProblem('expired')
  const session=inviteReadSession(stub,opts.now)
  const unreachable=():never=>{throw new InviteLinkProblem('unreachable')}
  let kv:Pick<SdkKv,'get'>
  try{kv=(await opts.access(session,{path:'',resources:[1,2],spaceId:session.spaceId},stub.host)).kv}catch{return unreachable()}
  const read=async(key:string):Promise<string|undefined>=>{
    let r:Awaited<ReturnType<SdkKv['get']>>
    try{r=await kv.get(key,{prefix:'',timeout:8000,raw:true,maxResponseBytes:MAX_BYTES})}catch{return unreachable()}
    if(r.ok)return typeof r.data.data==='string'?r.data.data:JSON.stringify(r.data.data)
    if(kvNotFound(r))return undefined
    if(kvRefused(r)||REVOKED.has(nodeErrorCode(r.error.message)??''))throw new InviteLinkProblem('inactive',stub.oneTime?ONE_TIME_OVER:undefined)
    if(r.error.code==='KV_RESPONSE_TOO_LARGE')return damaged()
    return unreachable()
  }
  const sealed=await read(inviteBundleKey(stub.inviteId))
  if(sealed!==undefined)return openInviteBundle(stub,sealed)
  // The sealed invite goes when the invite is turned off, which its status says, or once a one-time invite was used.
  throw new InviteLinkProblem(isOffStatus(await read(inviteStatusKey(stub.inviteId)))?'off':stub.oneTime?'used':'inactive')
}
