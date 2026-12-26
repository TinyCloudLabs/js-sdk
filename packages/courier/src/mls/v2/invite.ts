// Courier invites: v4 InvitePolicy signed under an invite.issue capability, and the ticket that lets a guest join
// with an MLS External Commit while nobody else is online. See bundle.ts for the link itself.
//
// An invite is one of three modes, and nothing else:
//   anyone  whoever has the link, any number of times
//   once    whoever uses the link first; it ends within 24 hours
//   for     one named recipient, once (recipient.ts for who, proof.ts for how that is shown)
//
// What a guest needs to join:
//   account, room, spaceId, host  the room and the TinyCloud node that stores it
//   inviteKey                     Ed25519 seed of the invite did:key the ticket is delegated to
//   inviteTicket                  capability proof: account -> manager -> invite did:key, room.join on one room
//   metaKey                       32-byte key for the encrypted room name and roster
// The guest delegates the ticket one more hop to its own device with inviteKey, so the record that
// joins is signed by the guest device and proves the invite in one chain.
//
// The policy names the ticket (its id at the node) and ends at the same moment, so every manager knows from the policy
// alone what to end, and a join counts only when it comes through exactly that ticket. It also names the room's server,
// and a link for any other server is not taken for this invite.
import {ed25519} from '@noble/curves/ed25519.js'
import {sha256} from '@noble/hashes/sha2.js'
import {base64urlnopad} from '@scure/base'
import {canonicalJson} from '../../canonical-json.js'
import {hostOf} from '../space.js'
import {
  canonicalAccount, CLOCK_SKEW_MS, delegate, didKeyOf, ed25519KeyOfDid, lastLink, proofLinks, validRoomId, verifyCapabilityProof,
  type CapabilityProof, type RevokedSet,
} from './capability.js'
import {checkRecipientProof, type JoinBinding, type RecipientProof, type RecipientVerifiers} from './proof.js'
import {hasKeys, InviteFailure, isObj, isRecipientKind, validRecipient, type InviteFailureCode, type Recipient} from './recipient.js'

export const DEFAULT_APP_ORIGIN='https://courier.tinycloud.xyz'
/** How long an invite for anyone, or for one recipient, lasts. */
export const INVITE_LIFETIME_MS=30*86_400_000
/** Longest a `once` invite may last, counted from when it was signed. */
export const ONCE_LIFETIME_MS=86_400_000
const enc=new TextEncoder()
const POLICY_LABEL=enc.encode('xyz.tinycloud.courier/mls/v4/invite-policy\n')

export const INVITE_MODES=['anyone','once','for'] as const
export type InviteMode=typeof INVITE_MODES[number]
interface InvitePolicyBase{
  v:4
  inviteId:string
  account:string
  room:string
  spaceId:string
  /** Origin of the TinyCloud node that stores the room. */
  host:string
  /** did:key whose seed is the link's inviteKey. The ticket is delegated to it. */
  inviteDid:string
  /** The ticket's delegation id at the node. */
  ticketCid:string
  /** When the invite and its ticket end (ms, a whole second). */
  expiresAt:number
  /** did:key that signs the policy; holds invite.issue through `proof`. */
  issuer:string
  proof:CapabilityProof
  /** Signed issue time (ms). */
  at:number
  sig:string
}
/** `once` and `for` are spent by the first device that joins. */
export type InvitePolicyV4=InvitePolicyBase&({mode:'anyone'}|{mode:'once'}|{mode:'for';recipient:Recipient})
type Unsigned<T>=T extends unknown?Omit<T,'sig'>:never
export type UnsignedInvitePolicyV4=Unsigned<InvitePolicyV4>
/** True for an invite that one device uses up. */
export const isOneTime=(policy:{mode:InviteMode})=>policy.mode!=='anyone'

export interface InviteJoin{policy:InvitePolicyV4;recipient?:RecipientProof}

const fail=(message:string,code?:InviteFailureCode):never=>{throw new InviteFailure(message,code)}

/** The invite id is derived from the invite did:key, so a link needs no separate id. */
export function inviteIdFor(inviteDid:string){return 'iv'+base64urlnopad.encode(sha256(enc.encode(inviteDid))).slice(0,22)}
export const INVITES='xyz.tinycloud.courier/invites/'
export const invitePolicyKey=(inviteId:string)=>`${INVITES}${inviteId}/policy.json`
export const inviteStatusKey=(inviteId:string)=>`${INVITES}${inviteId}/status`
/** True for the status an invite has once it is turned off. */
export function isOffStatus(raw:string|undefined):boolean{
  if(!raw)return false
  try{return (JSON.parse(raw) as {status?:unknown}).status==='off'}catch{return false}
}

function policyBytes(p:UnsignedInvitePolicyV4){
  const body=enc.encode(canonicalJson(p))
  const out=new Uint8Array(POLICY_LABEL.length+body.length)
  out.set(POLICY_LABEL);out.set(body,POLICY_LABEL.length)
  return out
}
const POLICY_KEYS=['v','inviteId','account','room','spaceId','host','mode','inviteDid','ticketCid','expiresAt','issuer','proof','at','sig'] as const
/** A policy is read whole or not at all: an unknown version, mode, recipient kind or key makes it another Courier's. */
function policyShape(p:unknown):asserts p is InvitePolicyV4{
  if(!isObj(p))fail('not an invite policy')
  const q=p as unknown as InvitePolicyV4&{recipient?:unknown}
  if(q.v!==4)fail('this invite needs a different Courier version',Number.isSafeInteger(q.v)&&(q.v as number)>4?'newer':undefined)
  if(!(INVITE_MODES as readonly unknown[]).includes(q.mode))fail('unknown invite mode','newer')
  if(q.mode==='for'&&isObj(q.recipient)&&!isRecipientKind(q.recipient.kind))fail('unknown kind of recipient','newer')
  if(!hasKeys(p as Record<string,unknown>,q.mode==='for'?[...POLICY_KEYS,'recipient']:POLICY_KEYS))fail('malformed invite policy')
  if(q.mode==='for'&&!validRecipient(q.recipient))fail('malformed invite recipient')
  if(typeof q.inviteId!=='string'||!canonicalAccount(q.account)||q.account!==canonicalAccount(q.account)||!validRoomId(q.room))fail('malformed invite policy')
  if(typeof q.spaceId!=='string'||!q.spaceId||!q.host||q.host!==hostOf(q.host))fail('malformed invite policy')
  if(!ed25519KeyOfDid(q.inviteDid)||q.inviteId!==inviteIdFor(q.inviteDid))fail('invite id does not match its key')
  if(typeof q.ticketCid!=='string'||!/^b[a-z2-7]{58}$/.test(q.ticketCid))fail('malformed invite ticket')
  if(!Number.isSafeInteger(q.expiresAt)||q.expiresAt%1000!==0||!Number.isSafeInteger(q.at)||q.expiresAt<=q.at)fail('malformed invite window')
  if(q.mode==='once'&&q.expiresAt-q.at>ONCE_LIFETIME_MS)fail('a one-time invite lasts 24 hours at most')
  if(!ed25519KeyOfDid(q.issuer)||typeof q.sig!=='string'||!isObj(q.proof))fail('malformed invite signer')
}

/** Verify a policy's signature and its issuer's invite.issue capability on the room. */
export async function verifyInvitePolicy(raw:unknown,opts:{account:string;room:string;revoked?:RevokedSet}):Promise<InvitePolicyV4>{
  policyShape(raw)
  const p=raw
  if(p.account!==canonicalAccount(opts.account)||p.room!==opts.room)fail('invite is for a different room')
  const {sig,...rest}=p as InvitePolicyV4
  let ok=false
  try{ok=ed25519.verify(base64urlnopad.decode(sig),policyBytes(rest as UnsignedInvitePolicyV4),ed25519KeyOfDid(p.issuer)!)}catch{ok=false}
  if(!ok)fail('invite policy signature does not verify')
  await verifyCapabilityProof(p.proof,{account:p.account,room:p.room,ability:'invite.issue',holder:p.issuer,at:p.at,revoked:opts.revoked})
  return p
}

/** What the proof of a `for` invite is made for. Undefined when the joining device needs no proof. */
export function joinBindingOf(policy:InvitePolicyV4,guest:string):JoinBinding|undefined{
  return policy.mode==='for'&&policy.recipient.kind!=='did'?{inviteId:policy.inviteId,room:policy.room,guest,recipient:policy.recipient}:undefined
}
/**
 * Verify a guest's self-join under an invite, deterministically from signed data: the policy and its invite.issue
 * chain, the ticket the policy names handed on to the guest, the invite window at `at`, and for a named recipient the
 * proof of who the guest is. Whether a one-time invite is already spent is for the room's history (room-mls.ts).
 */
export async function verifyInviteJoin(join:InviteJoin,opts:{account:string;room:string;guest:string;at:number;ticket:CapabilityProof;revoked?:RevokedSet;recipients?:RecipientVerifiers}):Promise<void>{
  if(!isObj(join)||!hasKeys(join,['policy'],['recipient']))return fail('malformed invite join')
  const policy=await verifyInvitePolicy(join.policy,opts)
  if(opts.at+CLOCK_SKEW_MS<policy.at)fail('the join is dated before the invite')
  if(opts.at>policy.expiresAt)fail('invite has expired','expired')
  const links=await proofLinks(opts.ticket,policy.account,opts.at,opts.revoked)
  const own=links.at(-1), ticket=links.at(-2)
  if(links.length<3||own!.audience!==opts.guest||ticket!.audience!==policy.inviteDid||ticket!.cid!==policy.ticketCid)fail('ticket does not come from this invite')
  if(ticket!.expiresAt!==policy.expiresAt)fail('ticket does not end with this invite')
  if(policy.mode==='for'&&policy.recipient.kind==='did'&&opts.guest!==policy.recipient.value)fail('invite is for a different device')
  const binding=joinBindingOf(policy,opts.guest)
  if(binding)checkRecipientProof(join.recipient,binding,{at:opts.at,...(opts.recipients?{recipients:opts.recipients}:{})})
  else if(join.recipient!==undefined)fail('this invite needs no proof')
}

// ---------- node access ----------
type Access=Record<string,Record<string,unknown>>
/**
 * The node access a ticket carries, so a guest can read and write the room while nobody else is online: read the
 * room's streams, details, revocations and its own invite, write commits and messages, and listen for changes.
 * With `guest`, messages are limited to that device's own stream.
 */
export function inviteAccess(spaceId:string,room:string,inviteId:string,guest?:string):Access{
  const base='xyz.tinycloud.courier'
  const kv=(path:string,...actions:string[])=>({[`${spaceId}/kv/${base}/${path}`]:Object.fromEntries(actions.map(a=>[`tinycloud.kv/${a}`,[{}]]))})
  return {
    ...kv(`streams/${room}/`,'get','list'),
    ...kv(`rooms/${room}/`,'get'),
    ...kv(`invites/${inviteId}/`,'get'),
    ...kv(`invites/${inviteId}/requests/`,'put'),
    ...kv('revocations/','get','list'),
    ...kv(`streams/${room}/commits/`,'put'),
    ...kv(`streams/${room}/msg/${guest?`${guest}/`:''}`,'put'),
    [`${spaceId}/hooks/kv/${base}/streams/${room}`]:{'tinycloud.hooks/subscribe':[{}]},
  }
}

// ---------- issuing ----------
export interface IssuedInvite{policy:InvitePolicyV4;ticket:CapabilityProof;inviteSeed:Uint8Array;link:InviteLink}
/** Who an invite is for: `recipient` with `for`, and only then. */
export type InviteFor={mode:'anyone'|'once';recipient?:undefined}|{mode:'for';recipient:Recipient}
/**
 * Mint an invite's room.join ticket, delegated from the issuer's invite.issue proof, and sign the v4 policy that names it.
 * Both end at the same second: at `expiresAt`, or earlier when the issuer's own approval ends earlier.
 */
export async function issueInvite(args:InviteFor&{
  seed:Uint8Array
  proof:CapabilityProof
  account:string
  room:string
  spaceId:string
  host:string
  metaKey:Uint8Array
  at?:number
  expiresAt?:number
}):Promise<IssuedInvite>{
  const account=canonicalAccount(args.account)??fail('invalid account')
  if(!validRoomId(args.room))fail('invalid room')
  const host=hostOf(args.host)??fail('the node host must use https')
  const at=args.at??Date.now()
  const issuer=didKeyOf(ed25519.getPublicKey(args.seed))
  const inviteSeed=ed25519.utils.randomSecretKey()
  const inviteDid=didKeyOf(ed25519.getPublicKey(inviteSeed))
  const inviteId=inviteIdFor(inviteDid)
  const wanted=args.expiresAt??at+(args.mode==='once'?ONCE_LIFETIME_MS:INVITE_LIFETIME_MS)
  // Someone who joined then holds a ticket of their own, cut from the approval behind the invite.
  const ticket=await delegate(args.proof,{seed:args.seed,audience:inviteDid,account,grants:[{path:`rooms/${args.room}`,abilities:['room.join']}],extra:inviteAccess(args.spaceId,args.room,inviteId),expiresAt:wanted})
  const {cid:ticketCid,expiresAt}=await lastLink(ticket)
  if(expiresAt<=at)fail('the approval behind this invite has ended')
  const body={v:4,inviteId,account,room:args.room,spaceId:args.spaceId,host,mode:args.mode,
    ...(args.recipient!==undefined?{recipient:args.recipient}:{}),inviteDid,ticketCid,expiresAt,issuer,proof:args.proof,at} as UnsignedInvitePolicyV4
  const policy={...body,sig:base64urlnopad.encode(ed25519.sign(policyBytes(body),args.seed))} as InvitePolicyV4
  await verifyInvitePolicy(policy,{account,room:args.room})
  return {policy,ticket,inviteSeed,link:{v:5,account,room:args.room,spaceId:args.spaceId,host,inviteKey:inviteSeed,inviteTicket:ticket,metaKey:args.metaKey,expiresAt,oneTime:isOneTime(policy)}}
}
/** The guest's final hop: the invite did:key delegates room.join on the room to the guest device. */
export async function ticketForGuest(link:InviteLink,guest:string):Promise<CapabilityProof>{
  return delegate(link.inviteTicket,{seed:link.inviteKey,audience:guest,account:link.account,grants:[{path:`rooms/${link.room}`,abilities:['room.join']}],extra:inviteAccess(link.spaceId,link.room,inviteIdOfLink(link),guest),expiresAt:Number.POSITIVE_INFINITY})
}

// ---------- the invite a link stands for ----------
/** Everything a guest needs to join: what the link says plus what its sealed bundle holds. */
export interface InviteLink{
  v:5
  account:string
  room:string
  spaceId:string
  host:string
  inviteKey:Uint8Array
  inviteTicket:CapabilityProof
  metaKey:Uint8Array
  /** When the invite ends (ms). */
  expiresAt:number
  /** The invite works for one device only. */
  oneTime:boolean
}
export const inviteIdOfLink=(link:InviteLink)=>inviteIdFor(didKeyOf(ed25519.getPublicKey(link.inviteKey)))
