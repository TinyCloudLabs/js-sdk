// Courier invites: v3 InvitePolicy signed under an invite.issue capability, and the ticket that lets a guest join
// with an MLS External Commit while nobody else is online. See bundle.ts for the link itself.
//
// What a guest needs to join:
//   account, room, spaceId, host  the room and the TinyCloud node that stores it
//   inviteKey                     Ed25519 seed of the invite did:key the ticket is delegated to
//   inviteTicket                  capability proof: account -> manager -> invite did:key, room.join on one room
//   metaKey                       32-byte key for the encrypted room name and roster
// The guest delegates the ticket one more hop to its own device with inviteKey, so the record that
// joins is signed by the guest device and proves the invite in one chain.
import {ed25519} from '@noble/curves/ed25519.js'
import {secp256k1} from '@noble/curves/secp256k1.js'
import {sha256} from '@noble/hashes/sha2.js'
import {keccak_256} from '@noble/hashes/sha3.js'
import {base64urlnopad} from '@scure/base'
import {canonicalJson} from '../../canonical-json.js'
import {
  canonicalAccount, delegate, didKeyOf, ed25519KeyOfDid, lastLink, proofAudiences, validRoomId, verifyCapabilityProof,
  type CapabilityProof, type RevokedSet,
} from './capability.js'

export const DEFAULT_APP_ORIGIN='https://courier.tinycloud.xyz'
export const INVITE_LIFETIME_MS=30*86_400_000
const enc=new TextEncoder()
const POLICY_LABEL=enc.encode('xyz.tinycloud.courier/mls/v2/invite-policy\n')

export type InviteMode='anyone'|'person'
export interface Recipient{kind:'email'|'wallet'|'did';value:string}
export interface InvitePolicyV3{
  v:3
  inviteId:string
  account:string
  room:string
  spaceId:string
  mode:InviteMode
  recipient?:Recipient
  role?:'human'|'agent'
  /** did:key whose seed is the link's inviteKey. Join tickets must pass through it. */
  inviteDid:string
  /** ms. */
  expiresAt:number
  /** did:key that signs the policy; holds invite.issue through `proof`. */
  issuer:string
  proof:CapabilityProof
  /** Signed issue time (ms). */
  at:number
  sig:string
}
export interface RecipientProof{
  kind:'email'|'wallet'
  identifier:string
  /** Stored email credential record (email). */
  credential?:unknown
  /** EIP-191 signature over walletProofMessage (wallet). */
  sig?:string
  /** did:key the email credential is bound to, when it is not the joining device (an agent's session key). */
  holder?:string
  /** Ed25519 signature by `holder` over holderBindingMessage, handing the credential to the joining device. */
  binding?:string
}
export function holderBindingMessage(a:{inviteId:string;room:string;guest:string}){
  return enc.encode(['xyz.tinycloud.courier/mls/v2/holder-binding',a.inviteId,a.room,a.guest].join('\n'))
}
/** Bind an email credential held by `holderSeed` to the joining device for one invite. */
export function bindHolder(holderSeed:Uint8Array,a:{inviteId:string;room:string;guest:string}):{holder:string;binding:string}{
  return {holder:didKeyOf(ed25519.getPublicKey(holderSeed)),binding:base64urlnopad.encode(ed25519.sign(holderBindingMessage(a),holderSeed))}
}
export interface InviteJoin{policy:InvitePolicyV3;recipient?:RecipientProof}
export type EmailProofVerifier=(input:{record:unknown;email:string;holderDid:string;sessionDid:string;now:number})=>Promise<boolean>
export interface RecipientVerifiers{email?:EmailProofVerifier}

/** `proof`: the email or wallet proof is missing, ended or for someone else; another proof can still work. */
export type InviteFailureCode='proof'
export class InviteFailure extends Error {constructor(message:string,readonly code?:InviteFailureCode){super(`invite: ${message}`);this.name='InviteFailure'}}
const fail=(message:string,code?:InviteFailureCode):never=>{throw new InviteFailure(message,code)}
const isObj=(x:unknown):x is Record<string,unknown>=>!!x&&typeof x==='object'&&!Array.isArray(x)

let defaultEmailVerifier:EmailProofVerifier|undefined
/** Register the email credential verifier used when none is passed (the CLI registers the pinned issuer's). */
export function setEmailVerifier(fn:EmailProofVerifier|undefined){defaultEmailVerifier=fn}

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

export function parseRecipient(raw:string):Recipient{
  const t=raw.trim()
  // A device is named by the one canonical form of its key, the form its records are signed under.
  const key=ed25519KeyOfDid(t)
  if(key&&didKeyOf(key)===t)return {kind:'did',value:t}
  const w=canonicalAccount(t)
  if(w)return {kind:'wallet',value:w}
  if(t.length<=254&&/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(t))return {kind:'email',value:t.toLowerCase()}
  return fail('a person invite needs an email address, a wallet (did:pkh:eip155) or a did:key')
}
function validRecipient(r:unknown):r is Recipient{
  if(!isObj(r)||typeof r.value!=='string')return false
  try{const p=parseRecipient(r.value);return p.kind===r.kind&&p.value===r.value}catch{return false}
}

function policyBytes(p:Omit<InvitePolicyV3,'sig'>){
  const body=canonicalJson(p)
  const out=new Uint8Array(POLICY_LABEL.length+enc.encode(body).length)
  out.set(POLICY_LABEL);out.set(enc.encode(body),POLICY_LABEL.length)
  return out
}
function policyShape(p:unknown):asserts p is InvitePolicyV3{
  if(!isObj(p)||p.v!==3)fail('not an invite policy this Courier reads')
  const q=p as unknown as InvitePolicyV3
  if(typeof q.inviteId!=='string'||!canonicalAccount(q.account)||q.account!==canonicalAccount(q.account)||!validRoomId(q.room))fail('malformed invite policy')
  if(typeof q.spaceId!=='string'||!q.spaceId)fail('malformed invite policy')
  if(q.mode!=='anyone'&&q.mode!=='person')fail('malformed invite mode')
  if(q.mode==='person'?!validRecipient(q.recipient):q.recipient!==undefined)fail('malformed invite recipient')
  if(q.role!==undefined&&q.role!=='human'&&q.role!=='agent')fail('malformed invite role')
  if(!ed25519KeyOfDid(q.inviteDid)||q.inviteId!==inviteIdFor(q.inviteDid))fail('invite id does not match its key')
  if(!Number.isSafeInteger(q.expiresAt)||!Number.isSafeInteger(q.at)||q.expiresAt<=q.at)fail('malformed invite window')
  if(!ed25519KeyOfDid(q.issuer)||typeof q.sig!=='string'||!isObj(q.proof))fail('malformed invite signer')
}

/** Verify a policy's signature and its issuer's invite.issue capability on the room. */
export async function verifyInvitePolicy(raw:unknown,opts:{account:string;room:string;revoked?:RevokedSet}):Promise<InvitePolicyV3>{
  policyShape(raw)
  const p=raw
  if(p.account!==canonicalAccount(opts.account)||p.room!==opts.room)fail('invite is for a different room')
  const {sig,...rest}=p
  let ok=false
  try{ok=ed25519.verify(base64urlnopad.decode(sig),policyBytes(rest),ed25519KeyOfDid(p.issuer)!)}catch{ok=false}
  if(!ok)fail('invite policy signature does not verify')
  await verifyCapabilityProof(p.proof,{account:p.account,room:p.room,ability:'invite.issue',holder:p.issuer,at:p.at,revoked:opts.revoked})
  return p
}

export function walletProofMessage(a:{inviteId:string;room:string;guest:string;wallet:string}){
  return ['TinyCloud Courier invite: wallet proof',`inviteId:${a.inviteId}`,`room:${a.room}`,`guest:${a.guest}`,`wallet:${a.wallet.toLowerCase()}`].join('\n')
}
function recoverEip191(message:string,sigHex:string):string|undefined{
  if(!/^0x[0-9a-fA-F]{130}$/.test(sigHex))return undefined
  try{
    const sig=Uint8Array.from({length:65},(_,i)=>Number.parseInt(sigHex.slice(2+i*2,4+i*2),16))
    const v=sig[64]!
    const rec=v===27||v===0?0:v===28||v===1?1:undefined
    if(rec===undefined)return undefined
    const raw=enc.encode(message)
    const digest=keccak_256(new Uint8Array([...enc.encode(`\x19Ethereum Signed Message:\n${raw.length}`),...raw]))
    const pub=secp256k1.recoverPublicKey(Uint8Array.from([rec,...sig.subarray(0,64)]),digest,{prehash:false})
    const uncompressed=secp256k1.Point.fromBytes(pub).toBytes(false)
    return '0x'+Array.from(keccak_256(uncompressed.subarray(1)).subarray(12),b=>b.toString(16).padStart(2,'0')).join('')
  }catch{return undefined}
}

/**
 * Verify a guest's self-join under an invite, deterministically from signed data:
 * the policy and its invite.issue chain, the ticket passing through the invite did:key to the guest,
 * the invite window at `at`, and for a person invite the recipient's email or wallet proof.
 */
export async function verifyInviteJoin(join:InviteJoin,opts:{account:string;room:string;guest:string;at:number;ticket:CapabilityProof;revoked?:RevokedSet;recipients?:RecipientVerifiers}):Promise<void>{
  if(!isObj(join))fail('malformed invite join')
  const policy=await verifyInvitePolicy(join.policy,opts)
  if(opts.at>policy.expiresAt)fail('invite has expired')
  const auds=await proofAudiences(opts.ticket,policy.account,opts.at,opts.revoked)
  if(auds.length<2||auds[auds.length-1]!==opts.guest||auds[auds.length-2]!==policy.inviteDid)fail('ticket does not come from this invite')
  if(policy.mode==='anyone')return
  const r=policy.recipient!
  if(r.kind==='did'){if(opts.guest!==r.value)fail('invite is for a different device');return}
  const proof=join.recipient
  if(!isObj(proof)||proof.kind!==r.kind)return fail(r.kind==='email'?'invite needs an email proof':'invite needs a wallet proof','proof')
  if(r.kind==='wallet'){
    if(proof.identifier!==r.value||typeof proof.sig!=='string')fail('wallet proof is for a different wallet','proof')
    const msg=walletProofMessage({inviteId:policy.inviteId,room:policy.room,guest:opts.guest,wallet:r.value})
    const addr=r.value.slice(r.value.lastIndexOf(':')+1)
    if(recoverEip191(msg,proof.sig!)!==addr)fail('wallet proof does not verify','proof')
    return
  }
  if(proof.identifier.trim().toLowerCase()!==r.value)fail('email proof is for a different address','proof')
  const verifier=opts.recipients?.email??defaultEmailVerifier
  if(!verifier){const e=new InviteFailure('no email credential verifier is available') as InviteFailure&{fatal:boolean};e.fatal=true;throw e}
  let sessionDid=''
  if(proof.holder!==undefined){
    const key=ed25519KeyOfDid(proof.holder)
    let bound=false
    try{bound=!!key&&typeof proof.binding==='string'&&ed25519.verify(base64urlnopad.decode(proof.binding),holderBindingMessage({inviteId:policy.inviteId,room:policy.room,guest:opts.guest}),key)}catch{bound=false}
    if(!bound)fail('email proof holder binding does not verify','proof')
    sessionDid=proof.holder
  }
  const ok=await verifier!({record:proof.credential,email:r.value,holderDid:opts.guest,sessionDid,now:opts.at}).catch(()=>false)
  if(!ok)fail('email proof does not verify','proof')
}
/** When an email credential ends (ms), as it says itself. A wallet signature has no end. */
export function proofExpiry(proof:RecipientProof):number{
  if(proof.kind!=='email'||!isObj(proof.credential))return Number.POSITIVE_INFINITY
  const t=Date.parse(String(proof.credential.expiresAt??''))
  return Number.isFinite(t)?t:Number.POSITIVE_INFINITY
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
export interface IssuedInvite{policy:InvitePolicyV3;ticket:CapabilityProof;inviteSeed:Uint8Array;link:InviteLink}
/** Sign a v3 policy and mint its room.join ticket, delegated from the issuer's invite.issue proof. */
export async function issueInvite(args:{
  seed:Uint8Array
  proof:CapabilityProof
  account:string
  room:string
  spaceId:string
  host:string
  metaKey:Uint8Array
  mode:InviteMode
  recipient?:Recipient
  role?:'human'|'agent'
  at?:number
  expiresAt?:number
}):Promise<IssuedInvite>{
  const account=canonicalAccount(args.account)??fail('invalid account')
  if(!validRoomId(args.room))fail('invalid room')
  if(args.mode==='person'&&!args.recipient)fail('a person invite needs a recipient')
  if(args.mode==='anyone'&&args.recipient)fail('an invite for anyone names no recipient')
  const at=args.at??Date.now()
  const issuer=didKeyOf(ed25519.getPublicKey(args.seed))
  const inviteSeed=ed25519.utils.randomSecretKey()
  const inviteDid=didKeyOf(ed25519.getPublicKey(inviteSeed))
  const inviteId=inviteIdFor(inviteDid)
  const expiresAt=args.expiresAt??at+INVITE_LIFETIME_MS
  // The ticket ends with the invite. Someone who joined then holds a ticket of their own, cut from the approval behind the invite.
  const ticket=await delegate(args.proof,{seed:args.seed,audience:inviteDid,account,grants:[{path:`rooms/${args.room}`,abilities:['room.join']}],extra:inviteAccess(args.spaceId,args.room,inviteId),expiresAt})
  const body:Omit<InvitePolicyV3,'sig'>={v:3,inviteId,account,room:args.room,spaceId:args.spaceId,mode:args.mode,
    ...(args.recipient?{recipient:args.recipient}:{}),...(args.role?{role:args.role}:{}),inviteDid,expiresAt,issuer,proof:args.proof,at}
  const policy:InvitePolicyV3={...body,sig:base64urlnopad.encode(ed25519.sign(policyBytes(body),args.seed))}
  await verifyInvitePolicy(policy,{account,room:args.room})
  return {policy,ticket,inviteSeed,link:{v:4,account,room:args.room,spaceId:args.spaceId,host:args.host,inviteKey:inviteSeed,inviteTicket:ticket,metaKey:args.metaKey}}
}
/** The guest's final hop: the invite did:key delegates room.join on the room to the guest device. */
export async function ticketForGuest(link:InviteLink,guest:string):Promise<CapabilityProof>{
  return delegate(link.inviteTicket,{seed:link.inviteKey,audience:guest,account:link.account,grants:[{path:`rooms/${link.room}`,abilities:['room.join']}],extra:inviteAccess(link.spaceId,link.room,inviteIdOfLink(link),guest),expiresAt:Number.POSITIVE_INFINITY})
}

/** The ticket of an invite's own link inside `proof`: the first hop that hands the room to the invite key, signed by `issuer` when that is given. */
export async function linkTicket(proof:CapabilityProof,inviteDid:string,issuer?:string):Promise<{cid:string;expiresAt:number}|undefined>{
  const {root,hops=[]}=proof
  let from=(await lastLink({root})).audience
  for(let n=1;n<=hops.length;n++){
    const {cid,audience,expiresAt}=await lastLink({root,hops:hops.slice(0,n)})
    if(audience===inviteDid&&(issuer===undefined||from===issuer))return {cid,expiresAt}
    from=audience
  }
  return undefined
}

// ---------- the invite a link stands for ----------
/** Everything a guest needs to join: what the link says plus what its sealed bundle holds. */
export interface InviteLink{
  v:4
  account:string
  room:string
  spaceId:string
  host:string
  inviteKey:Uint8Array
  inviteTicket:CapabilityProof
  metaKey:Uint8Array
}
export const inviteIdOfLink=(link:InviteLink)=>inviteIdFor(didKeyOf(ed25519.getPublicKey(link.inviteKey)))
