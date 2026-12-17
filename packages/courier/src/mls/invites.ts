import {ed25519} from '@noble/curves/ed25519.js'
import {secp256k1} from '@noble/curves/secp256k1.js'
import {keccak_256} from '@noble/hashes/sha3.js'
import {base58, base64urlnopad} from '@scure/base'
import {encode} from 'ts-mls'
import * as mls from './mls.js'
import type {DelegatedAdmitAuth, Device, Group, InvitePolicy, VerifiedRecipient} from './mls.js'
import type {HooksLike, Ticket} from './ports.js'
import {INVITES} from './ports.js'
import {commitKey} from './delivery.js'

export const DEFAULT_INVITE_BASE_URL='https://courier.tinycloud.xyz'
export const INVITE_DEFAULT_TTL_MS=24*3600_000
export const INVITE_MAX_TTL_MS=7*86_400_000

const INVITE_ID=/^[A-Za-z0-9_-]{8,128}$/
const DEVICE=/^did:key:z6Mk[1-9A-HJ-NP-Za-km-z]{44}$/
const CHANNEL=/^[A-Za-z0-9_-]{1,128}$/
const ACCOUNT=/^did:pkh:eip155:(\d{1,12}):(0x[0-9a-f]{40})$/
const SESSION=/^did:[a-z0-9]{1,16}:[A-Za-z0-9._:%-]{1,256}$/
const MAX_KV_BYTES=512*1024
const enc=new TextEncoder()
const dec=new TextDecoder('utf-8',{fatal:true})

export interface ClaimKeyPair{
  did:string
  jwk:{kty:'OKP';crv:'Ed25519';x:string;d:string}
}
export interface InviteLinkPayload{
  v:1
  inviteId:string
  channel:string
  owner:string
  account:string
  spaceId:string
  host:string
  claimKey:ClaimKeyPair
  claimTicket:Ticket
}
export interface JoinVerifiedProof{
  kind:'email'|'wallet'
  identifier:string
  credential?:unknown
  message?:string
  sig?:string
}
export type EmailProofVerifier=(input:{
  record:unknown
  email:string
  holderDid:string
  sessionDid:string
  now:number
})=>Promise<boolean>
let registeredEmailVerifier:EmailProofVerifier|undefined
export function setDefaultEmailVerifier(fn:EmailProofVerifier|undefined){registeredEmailVerifier=fn}
export function getDefaultEmailVerifier():EmailProofVerifier|undefined{return registeredEmailVerifier}

export function parseVerifiedRecipient(raw:string):VerifiedRecipient{
  const trimmed=raw.trim()
  if(DEVICE.test(trimmed))return {kind:'did',value:trimmed}
  const wm=/^did:pkh:eip155:(\d{1,12}):(0x[0-9a-fA-F]{40})$/.exec(trimmed)
  if(wm)return {kind:'wallet',value:`did:pkh:eip155:${wm[1]}:${wm[2].toLowerCase()}`}
  if(trimmed.length<=254&&/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed))return {kind:'email',value:trimmed.toLowerCase()}
  throw Error('Invalid recipient identifier (expected did:key, did:pkh:eip155 wallet DID, or email address)')
}

export function walletProofMessage(args:{
  inviteId:string
  channel:string
  guest:string
  session:string
  wallet:string
}):string{
  return [
    'TinyCloud Courier Invite Wallet Proof v1',
    `inviteId:${args.inviteId}`,
    `channel:${args.channel}`,
    `guest:${args.guest}`,
    `session:${args.session}`,
    `wallet:${args.wallet.toLowerCase()}`,
  ].join('\n')
}

function normalizeRecoveryBit(v:number):0|1|undefined{
  if(v===0||v===1)return v
  if(v===27)return 0
  if(v===28)return 1
  if(v>=35)return ((v-35)%2) as 0|1
  return undefined
}

function verifyEip191Signature(expectedAddress:string,message:string,sigHex:string):boolean{
  if(!/^0x[0-9a-fA-F]{40}$/.test(expectedAddress)||!/^0x[0-9a-fA-F]{130}$/.test(sigHex))return false
  try{
    const sigBytes=new Uint8Array(65)
    for(let i=0;i<65;i++)sigBytes[i]=Number.parseInt(sigHex.slice(2+i*2,4+i*2),16)
    const recovery=normalizeRecoveryBit(sigBytes[64]!)
    if(recovery===undefined)return false
    const recoveredSig=Uint8Array.from([recovery,...sigBytes.subarray(0,64)])
    const raw=enc.encode(message)
    const prefix=enc.encode(`\x19Ethereum Signed Message:\n${raw.length}`)
    const prefixed=new Uint8Array(prefix.length+raw.length)
    prefixed.set(prefix,0)
    prefixed.set(raw,prefix.length)
    const digest=keccak_256(prefixed)
    const rec=secp256k1.recoverPublicKey(recoveredSig,digest,{prehash:false})
    const uncomp=secp256k1.Point.fromBytes(rec).toBytes(false)
    const addrBytes=keccak_256(uncomp.subarray(1)).subarray(12)
    const recoveredAddr='0x'+Array.from(addrBytes,(b)=>b.toString(16).padStart(2,'0')).join('')
    return recoveredAddr===expectedAddress.toLowerCase()
  }catch{return false}
}

export interface JoinClaim{
  v:1
  inviteId:string
  channel:string
  guest:string
  session:string
  name:string
  role:'human'|'agent'
  keyPackage:string
  claimedAt:number
  verifiedProof?:JoinVerifiedProof
  sig:string
  sessionSig?:string
}
export interface InviteWelcomeRecord{
  v:1
  inviteId:string
  channel:string
  guest:string
  commitEpoch:number
  welcome:string
  ticket:Ticket
  admitter:string
  metaEpoch?:number
  metaPacket?:string
  sig:string
}
export interface InviteAdmittedRecord{
  v:1
  inviteId:string
  channel:string
  epoch:number
  guest:string
  session:string
  name:string
  role:'human'|'agent'
  admitter:string
  ticket:Ticket
  commit:string
  auth?:DelegatedAdmitAuth
  sig:string
}
export interface DelegatedCommitRecord{
  v:1
  channel:string
  epoch:number
  inviteId:string
  commit:string
  auth:DelegatedAdmitAuth
}
export interface ClaimAccessHandle{
  kv:unknown
  hooks?:HooksLike
  authority():Promise<string|undefined>
}
export type ClaimInviteResult=
  |{status:'admitted';alreadyJoined?:boolean;inviteId:string;channel:string;owner:string;policy:InvitePolicy;group:Group;ticket:Ticket;admitter:string;metaEpoch?:number;metaPacket?:string}
  |{status:'pending-owner';inviteId:string;channel:string;owner:string;policy:InvitePolicy}
  |{status:'pending-watcher';inviteId:string;channel:string;owner:string;policy:InvitePolicy}

type KvRes<T>={ok:true;data:T}|{ok:false;error?:{code?:string;meta?:{status?:number|string}}}
interface InviteKv{
  get(key:string,o?:Record<string,unknown>):Promise<KvRes<{data:unknown}>>
  put(key:string,val:unknown,o?:Record<string,unknown>):Promise<KvRes<unknown>>
}

const isObj=(x:unknown):x is Record<string,unknown>=>typeof x==='object'&&x!==null&&!Array.isArray(x)
const isStr=(x:unknown):x is string=>typeof x==='string'
function checkId(id:unknown,re:RegExp,what:string):string{
  if(!isStr(id)||!re.test(id))throw Error(`Invalid ${what}`)
  return id
}
function checkOrigin(raw:unknown):string{
  if(!isStr(raw))throw Error('Invalid invite host')
  const u=new URL(raw)
  if(u.protocol!=='https:'&&(u.protocol!=='http:'||!['localhost','127.0.0.1'].includes(u.hostname)))throw Error('Invalid invite host')
  return u.origin
}
function cleanName(name:unknown):string{
  if(!isStr(name))throw Error('Invalid name')
  const v=name.trim()
  if(!v||v.length>80||/[\u0000-\u001f\u007f]/.test(v))throw Error('Invalid name')
  return v
}
function asKv(x:unknown):InviteKv{
  const k=x as InviteKv|null
  if(!k||typeof k.get!=='function'||typeof k.put!=='function')throw Error('Invite KV unavailable')
  return k
}

export function invitePolicyKey(inviteId:string){return `${INVITES}${checkId(inviteId,INVITE_ID,'inviteId')}/policy.json`}
export function inviteClaimKey(inviteId:string){return `${INVITES}${checkId(inviteId,INVITE_ID,'inviteId')}/claim`}
export function inviteWelcomeKey(inviteId:string){return `${INVITES}${checkId(inviteId,INVITE_ID,'inviteId')}/welcome`}
export function inviteAdmittedKey(inviteId:string){return `${INVITES}${checkId(inviteId,INVITE_ID,'inviteId')}/admitted`}
export {commitKey}

export function newClaimKeyPair():ClaimKeyPair{
  const secret=ed25519.utils.randomSecretKey()
  const pub=ed25519.getPublicKey(secret)
  const did=`did:key:z${base58.encode(Uint8Array.from([0xed,0x01,...pub]))}`
  return {did,jwk:{kty:'OKP',crv:'Ed25519',x:base64urlnopad.encode(pub),d:base64urlnopad.encode(secret)}}
}

export function verifyClaimKeyPair(raw:unknown):ClaimKeyPair{
  if(!isObj(raw)||!isObj(raw.jwk))throw Error('Invalid invite claim key')
  const did=checkId(raw.did,DEVICE,'claimKey.did')
  const {kty,crv,x,d}=raw.jwk
  if(kty!=='OKP'||crv!=='Ed25519'||!isStr(x)||!isStr(d))throw Error('Invalid invite claim JWK')
  const pub=ed25519.getPublicKey(base64urlnopad.decode(d))
  if(base64urlnopad.encode(pub)!==x)throw Error('Inconsistent invite claim JWK')
  const expectedDid=`did:key:z${base58.encode(Uint8Array.from([0xed,0x01,...pub]))}`
  if(expectedDid!==did)throw Error('Claim DID mismatch')
  return {did,jwk:{kty:'OKP',crv:'Ed25519',x,d}}
}

function parseTicketObj(x:unknown,channel:string,subject?:string):Ticket{
  if(!isObj(x)||!isStr(x.cid)||!isStr(x.subject)||!isStr(x.wire)||x.channel!==channel||!Number.isSafeInteger(x.expires)){
    throw Error('Invalid invite ticket')
  }
  if(subject!==undefined&&x.subject!==subject)throw Error('Ticket subject mismatch')
  if(x.cid.length>512||x.subject.length>512||x.wire.length>65536)throw Error('Oversized invite ticket')
  return {cid:x.cid,channel,subject:x.subject,expires:x.expires as number,wire:x.wire}
}

export function buildInviteUrl(payload:InviteLinkPayload,baseUrl:string=DEFAULT_INVITE_BASE_URL):string{
  checkOrigin(baseUrl)
  checkId(payload.inviteId,INVITE_ID,'inviteId')
  const origin=new URL(baseUrl).origin
  const fragment=base64urlnopad.encode(enc.encode(JSON.stringify(payload)))
  return `${origin}/c/${encodeURIComponent(payload.inviteId)}#${fragment}`
}

export function parseInviteUrl(rawUrl:string):InviteLinkPayload{
  let u:URL
  try{u=new URL(rawUrl.trim())}catch{throw Error('Invalid invite URL')}
  if(u.protocol!=='https:'&&(u.protocol!=='http:'||!['localhost','127.0.0.1'].includes(u.hostname)))throw Error('Invalid invite URL protocol')
  const match=/^\/c\/([A-Za-z0-9_-]{8,128})$/.exec(u.pathname)
  if(!match)throw Error('Invalid invite URL path')
  const inviteId=match[1]
  const rawFrag=u.hash.startsWith('#')?u.hash.slice(1):''
  if(!rawFrag||rawFrag.length>131072)throw Error('Invite URL is missing its key fragment')
  let parsed:Record<string,unknown>
  try{parsed=JSON.parse(dec.decode(base64urlnopad.decode(rawFrag))) as Record<string,unknown>}catch{throw Error('Malformed invite fragment')}
  if(!isObj(parsed)||parsed.v!==1||parsed.inviteId!==inviteId)throw Error('Invite URL payload mismatch')
  const channel=checkId(parsed.channel,CHANNEL,'channel')
  const owner=checkId(parsed.owner,DEVICE,'owner')
  const account=checkId(parsed.account,ACCOUNT,'account')
  const spaceId=isStr(parsed.spaceId)&&parsed.spaceId?parsed.spaceId:(()=>{throw Error('Invalid spaceId')})()
  const host=checkOrigin(parsed.host)
  const claimKey=verifyClaimKeyPair(parsed.claimKey)
  const claimTicket=parseTicketObj(parsed.claimTicket,channel,claimKey.did)
  return {v:1,inviteId,channel,owner,account,spaceId,host,claimKey,claimTicket}
}

const CLAIM_SIGN_LABEL=enc.encode('xyz.tinycloud.courier/sign/v1\n')
const claimBody=(c:Omit<JoinClaim,'sig'|'sessionSig'>)=>JSON.stringify(['xyz.tinycloud.courier/mls/v1/claim',c.v,c.inviteId,c.channel,c.guest,c.session,c.name,c.role,c.keyPackage,c.claimedAt,c.verifiedProof??null])
export async function signJoinClaim(
  guest:Device,
  fields:Omit<JoinClaim,'v'|'guest'|'sig'|'sessionSig'>,
  sessionJwk?:{kty:'OKP';crv:'Ed25519';x:string;d:string},
):Promise<JoinClaim>{
  const body:Omit<JoinClaim,'sig'|'sessionSig'>={v:1,guest:guest.id,...fields}
  const canonical=claimBody(body)
  const sig=await mls.sign(guest,canonical)
  let sessionSig:string|undefined
  if(sessionJwk){
    const bodyBytes=enc.encode(canonical)
    const msg=new Uint8Array(CLAIM_SIGN_LABEL.length+bodyBytes.length)
    msg.set(CLAIM_SIGN_LABEL,0)
    msg.set(bodyBytes,CLAIM_SIGN_LABEL.length)
    sessionSig=`csg1.${base64urlnopad.encode(ed25519.sign(msg,base64urlnopad.decode(sessionJwk.d)))}`
  }
  return {...body,sig,...(sessionSig?{sessionSig}:{}) }
}
function parseVerifiedProof(raw:unknown):JoinVerifiedProof|undefined|false{
  if(raw===undefined)return undefined
  if(!isObj(raw))return false
  if(raw.kind!=='email'&&raw.kind!=='wallet')return false
  if(!isStr(raw.identifier)||!raw.identifier||raw.identifier.length>256)return false
  if(raw.sig!==undefined&&!isStr(raw.sig))return false
  if(raw.message!==undefined&&!isStr(raw.message))return false
  return {
    kind:raw.kind,
    identifier:raw.identifier,
    ...(raw.credential!==undefined?{credential:raw.credential}:{}),
    ...(isStr(raw.message)?{message:raw.message}:{}),
    ...(isStr(raw.sig)?{sig:raw.sig}:{}),
  }
}
export async function verifyJoinClaim(raw:unknown,expectedInviteId?:string,expectedChannel?:string):Promise<JoinClaim|undefined>{
  if(!isObj(raw)||raw.v!==1)return undefined
  const {inviteId,channel,guest,session,name,role,keyPackage,claimedAt,sig,sessionSig}=raw
  if(!isStr(inviteId)||!INVITE_ID.test(inviteId)||(expectedInviteId&&inviteId!==expectedInviteId))return undefined
  if(!isStr(channel)||!CHANNEL.test(channel)||(expectedChannel&&channel!==expectedChannel))return undefined
  if(!isStr(guest)||!DEVICE.test(guest)||!isStr(session)||!SESSION.test(session))return undefined
  if(role!=='human'&&role!=='agent')return undefined
  if(!isStr(name)||!name.trim()||name.length>80||/[\u0000-\u001f\u007f]/.test(name))return undefined
  if(!isStr(keyPackage)||!Number.isSafeInteger(claimedAt)||!isStr(sig))return undefined
  if(sessionSig!==undefined&&!isStr(sessionSig))return undefined
  const verifiedProof=parseVerifiedProof(raw.verifiedProof)
  if(verifiedProof===false)return undefined
  if(!(await mls.usablePackage(guest,keyPackage)))return undefined
  const body:Omit<JoinClaim,'sig'|'sessionSig'>={v:1,inviteId,channel,guest,session,name,role,keyPackage,claimedAt:claimedAt as number,...(verifiedProof?{verifiedProof}:{}) }
  const canonical=claimBody(body)
  if(!(await mls.verify(guest,canonical,sig)))return undefined
  if(sessionSig!==undefined&&!(await mls.verify(session,canonical,sessionSig)))return undefined
  return {...body,sig,...(sessionSig!==undefined?{sessionSig}:{}) }
}
export async function verifyRecipientBinding(
  policy:InvitePolicy,
  claim:JoinClaim,
  opts:{verifyEmail?:EmailProofVerifier;now?:number}={},
):Promise<boolean>{
  if(policy.recipient&&policy.recipient!==claim.guest)return false
  const id=policy.recipientIdentifier
  if(!id)return true
  if(id.kind==='did')return claim.guest===id.value
  if(id.kind==='wallet'){
    if(claim.verifiedProof?.kind!=='wallet'||claim.verifiedProof.identifier.toLowerCase()!==id.value.toLowerCase())return false
    const expectedMessage=walletProofMessage({
      inviteId:claim.inviteId,
      channel:claim.channel,
      guest:claim.guest,
      session:claim.session,
      wallet:id.value,
    })
    if(claim.verifiedProof.message!==expectedMessage||typeof claim.verifiedProof.sig!=='string')return false
    const addr=id.value.slice(id.value.lastIndexOf(':')+1)
    return verifyEip191Signature(addr,expectedMessage,claim.verifiedProof.sig)
  }
  if(id.kind==='email'){
    if(claim.verifiedProof?.kind!=='email'||claim.verifiedProof.identifier.trim().toLowerCase()!==id.value.toLowerCase())return false
    const verifier=opts.verifyEmail??registeredEmailVerifier
    if(!verifier)return false
    return verifier({
      record:claim.verifiedProof.credential,
      email:id.value,
      holderDid:claim.guest,
      sessionDid:claim.sessionSig?claim.session:'',
      now:opts.now??Date.now(),
    }).catch(()=>false)
  }
  return false
}

const welcomeBody=(w:Omit<InviteWelcomeRecord,'sig'>)=>JSON.stringify(['xyz.tinycloud.courier/mls/v1/invite-welcome',w.v,w.inviteId,w.channel,w.guest,w.commitEpoch,w.welcome,w.ticket,w.admitter,w.metaEpoch??null,w.metaPacket??null])
export async function signInviteWelcome(signer:Device,fields:Omit<InviteWelcomeRecord,'v'|'admitter'|'sig'>):Promise<InviteWelcomeRecord>{
  const body:Omit<InviteWelcomeRecord,'sig'>={v:1,admitter:signer.id,...fields}
  return {...body,sig:await mls.sign(signer,welcomeBody(body))}
}
export async function verifyInviteWelcome(raw:unknown,expectedSigner:string,inviteId:string,channel:string,guest:string):Promise<InviteWelcomeRecord|undefined>{
  if(!isObj(raw)||raw.v!==1||raw.inviteId!==inviteId||raw.channel!==channel||raw.guest!==guest||raw.admitter!==expectedSigner)return undefined
  if(!Number.isSafeInteger(raw.commitEpoch)||!isStr(raw.welcome)||!isStr(raw.sig))return undefined
  let ticket:Ticket
  try{ticket=parseTicketObj(raw.ticket,channel,guest)}catch{return undefined}
  const metaEpoch=raw.metaEpoch===undefined?undefined:Number.isSafeInteger(raw.metaEpoch)?raw.metaEpoch as number:null
  const metaPacket=raw.metaPacket===undefined?undefined:isStr(raw.metaPacket)?raw.metaPacket:null
  if(metaEpoch===null||metaPacket===null)return undefined
  const body:Omit<InviteWelcomeRecord,'sig'>={v:1,inviteId,channel,guest,commitEpoch:raw.commitEpoch as number,welcome:raw.welcome,ticket,admitter:expectedSigner,...(metaEpoch!==undefined?{metaEpoch}:{}),...(metaPacket!==undefined?{metaPacket}:{})}
  if(!(await mls.verify(expectedSigner,welcomeBody(body),raw.sig)))return undefined
  return {...body,sig:raw.sig}
}

const admittedBody=(a:Omit<InviteAdmittedRecord,'sig'>)=>JSON.stringify(['xyz.tinycloud.courier/mls/v1/invite-admitted',a.v,a.inviteId,a.channel,a.epoch,a.guest,a.session,a.name,a.role,a.admitter,a.ticket,a.commit,a.auth??null])
export async function signInviteAdmitted(signer:Device,fields:Omit<InviteAdmittedRecord,'v'|'admitter'|'sig'>):Promise<InviteAdmittedRecord>{
  const body:Omit<InviteAdmittedRecord,'sig'>={v:1,admitter:signer.id,...fields}
  return {...body,sig:await mls.sign(signer,admittedBody(body))}
}
export async function verifyInviteAdmitted(raw:unknown,expectedSigner:string,inviteId:string,channel:string):Promise<InviteAdmittedRecord|undefined>{
  if(!isObj(raw)||raw.v!==1||raw.inviteId!==inviteId||raw.channel!==channel||raw.admitter!==expectedSigner)return undefined
  if(!Number.isSafeInteger(raw.epoch)||!isStr(raw.guest)||!DEVICE.test(raw.guest)||!isStr(raw.session)||!SESSION.test(raw.session))return undefined
  if((raw.role!=='human'&&raw.role!=='agent')||!isStr(raw.name)||!raw.name.trim()||raw.name.length>80||/[\u0000-\u001f\u007f]/.test(raw.name)||!isStr(raw.commit)||!isStr(raw.sig))return undefined
  let ticket:Ticket
  try{ticket=parseTicketObj(raw.ticket,channel,raw.guest)}catch{return undefined}
  const body:Omit<InviteAdmittedRecord,'sig'>={v:1,inviteId,channel,epoch:raw.epoch as number,guest:raw.guest,session:raw.session,name:raw.name,role:raw.role,admitter:expectedSigner,ticket,commit:raw.commit,...(raw.auth?{auth:raw.auth as DelegatedAdmitAuth}:{})}
  if(!(await mls.verify(expectedSigner,admittedBody(body),raw.sig)))return undefined
  return {...body,sig:raw.sig}
}

export async function readInviteJson<T=unknown>(kvObj:unknown,key:string):Promise<T|undefined>{
  const kv=asKv(kvObj)
  const r=await kv.get(key,{prefix:'',source:'network',timeout:8000,maxResponseBytes:MAX_KV_BYTES})
  if(!r.ok){
    const code=r.error?.code
    const status=Number(r.error?.meta?.status)
    if(code==='KV_NOT_FOUND'||code==='NOT_FOUND'||status===404)return undefined
    throw Error(`Invite read failed (${code??status})`)
  }
  const data=r.data.data
  if(typeof data==='string'){try{return JSON.parse(data) as T}catch{return undefined}}
  return data as T
}

export async function createInviteJson(kvObj:unknown,key:string,value:unknown,sameMatch?:(existing:unknown)=>boolean):Promise<'created'|'matched'>{
  const kv=asKv(kvObj)
  const serialized=JSON.stringify(value)
  if(enc.encode(serialized).length>MAX_KV_BYTES)throw Error('Invite record too large')
  const r=await kv.put(key,serialized,{prefix:'',ifNoneMatch:'*',contentType:'application/json',timeout:8000})
  if(r.ok)return 'created'
  const code=r.error?.code
  const status=Number(r.error?.meta?.status)
  if(code==='KV_PRECONDITION_FAILED'||status===412){
    const existing=await readInviteJson(kvObj,key)
    if(existing!==undefined&&JSON.stringify(existing)===serialized)return 'matched'
    if(existing!==undefined&&sameMatch?.(existing))return 'matched'
    throw Error('Invite record conflict')
  }
  throw Error(`Invite write failed (${code??status})`)
}

const sleep=(ms:number,signal?:AbortSignal)=>new Promise<void>((resolve)=>{
  if(signal?.aborted){resolve();return}
  const t=setTimeout(()=>{signal?.removeEventListener('abort',done);resolve()},ms)
  function done(){clearTimeout(t);signal?.removeEventListener('abort',done);resolve()}
  signal?.addEventListener('abort',done,{once:true})
})

/**
 * Guest claim entrypoint (browser or CLI): reads & verifies owner InvitePolicy against trusted AUTH,
 * writes single-use idempotent JoinClaim, and either returns `pending-owner` (browser-only inviter)
 * or waits via SSE + fallback polling for watcher admission (`welcome`), joining MLS immediately.
 */
export async function claimInvite(args:{
  url:string
  guestDevice:Device
  guestSession:string
  guestSessionJwk?:{kty:'OKP';crv:'Ed25519';x:string;d:string}
  name:string
  role?:'human'|'agent'
  claimAccess:ClaimAccessHandle
  existingGroup?:Group
  verifiedProof?:JoinVerifiedProof
  waitMs?:number
  signal?:AbortSignal
}):Promise<ClaimInviteResult>{
  const link=parseInviteUrl(args.url)
  const role=args.role??'agent'
  const clean=cleanName(args.name)
  if(!DEVICE.test(args.guestDevice.id)||!SESSION.test(args.guestSession))throw Error('Invalid guest identity')
  const authority=await args.claimAccess.authority()
  if(!authority||authority!==link.owner)throw Error('Owner authority mismatch')
  const policy=await readInviteJson<unknown>(args.claimAccess.kv,invitePolicyKey(link.inviteId))
  if(!mls.verifyInvitePolicy(link.owner,policy))throw Error('Invite policy missing or invalid signature')
  if(policy.inviteId!==link.inviteId||policy.channel!==link.channel||policy.account!==link.account||policy.spaceId!==link.spaceId){
    throw Error('Invite policy does not match link')
  }
  if(policy.recipient&&policy.recipient!==args.guestDevice.id)throw Error('Invite is restricted to a different recipient')
  if(policy.recipientIdentifier?.kind==='did'&&policy.recipientIdentifier.value!==args.guestDevice.id)throw Error('Invite is restricted to a different recipient')
  if(policy.recipientIdentifier?.kind==='email'&&(!args.verifiedProof||args.verifiedProof.kind!=='email'||args.verifiedProof.identifier.toLowerCase()!==policy.recipientIdentifier.value.toLowerCase())){
    throw Error(`Invite requires a verified email credential for ${policy.recipientIdentifier.value}`)
  }
  if(policy.recipientIdentifier?.kind==='wallet'&&(!args.verifiedProof||args.verifiedProof.kind!=='wallet'||args.verifiedProof.identifier.toLowerCase()!==policy.recipientIdentifier.value.toLowerCase()||!args.verifiedProof.sig)){
    throw Error(`Invite requires wallet proof for ${policy.recipientIdentifier.value}`)
  }
  if(Date.now()>Date.parse(policy.expiresAt))throw Error('Invite expired')

  const existingWelcomeRaw=await readInviteJson(args.claimAccess.kv,inviteWelcomeKey(link.inviteId))
  if(existingWelcomeRaw){
    const w=(policy.admitter?await verifyInviteWelcome(existingWelcomeRaw,policy.admitter,link.inviteId,link.channel,args.guestDevice.id):undefined)
      ??await verifyInviteWelcome(existingWelcomeRaw,link.owner,link.inviteId,link.channel,args.guestDevice.id)
    if(!w)throw Error('Invite already claimed by another device')
    if(args.existingGroup&&args.existingGroup.channel===link.channel&&args.existingGroup.members.includes(args.guestDevice.id)){
      return {status:'admitted',alreadyJoined:true,inviteId:link.inviteId,channel:link.channel,owner:link.owner,policy,group:args.existingGroup,ticket:w.ticket,admitter:w.admitter,...(w.metaEpoch!==undefined?{metaEpoch:w.metaEpoch}:{}),...(w.metaPacket?{metaPacket:w.metaPacket}:{})}
    }
    const group=await mls.join(args.guestDevice,link.owner,link.channel,w.welcome)
    return {status:'admitted',inviteId:link.inviteId,channel:link.channel,owner:link.owner,policy,group,ticket:w.ticket,admitter:w.admitter,...(w.metaEpoch!==undefined?{metaEpoch:w.metaEpoch}:{}),...(w.metaPacket?{metaPacket:w.metaPacket}:{})}
  }

  const kp=args.guestDevice.packages.at(-1)
  if(!kp||!(await mls.usablePackage(args.guestDevice.id,kp)))throw Error('Guest device has no usable key packages')
  const claim=await signJoinClaim(args.guestDevice,{
    inviteId:link.inviteId,channel:link.channel,session:args.guestSession,name:clean,role,keyPackage:kp,claimedAt:Date.now(),
    ...(args.verifiedProof?{verifiedProof:args.verifiedProof}:{}),
  },args.guestSessionJwk)
  await createInviteJson(
    args.claimAccess.kv,
    inviteClaimKey(link.inviteId),
    claim,
    (existing)=>isObj(existing)&&existing.v===1&&existing.inviteId===link.inviteId&&existing.channel===link.channel&&existing.guest===args.guestDevice.id&&existing.session===args.guestSession,
  )

  if(!policy.admitter){
    return {status:'pending-owner',inviteId:link.inviteId,channel:link.channel,owner:link.owner,policy}
  }

  const deadline=Date.now()+(args.waitMs??15_000)
  let wakeResolve:(()=>void)|undefined
  const wake=()=>{const r=wakeResolve;wakeResolve=undefined;r?.()}
  const ac=new AbortController()
  const onAbort=()=>ac.abort()
  args.signal?.addEventListener('abort',onAbort,{once:true})
  if(args.claimAccess.hooks){
    const sub=args.claimAccess.hooks.subscribe(
      [{space:link.spaceId,service:'kv',pathPrefix:`${INVITES}${link.inviteId}/welcome`}],
      {signal:ac.signal,onReady:wake},
    )
    void (async()=>{try{for await (const _ev of sub)wake()}catch{/* fallback poll */}})()
  }
  try{
    while(true){
      const raw=await readInviteJson(args.claimAccess.kv,inviteWelcomeKey(link.inviteId))
      if(raw){
        const w=await verifyInviteWelcome(raw,policy.admitter,link.inviteId,link.channel,args.guestDevice.id)
          ??await verifyInviteWelcome(raw,link.owner,link.inviteId,link.channel,args.guestDevice.id)
        if(!w)throw Error('Invalid invite welcome record')
        const group=await mls.join(args.guestDevice,link.owner,link.channel,w.welcome)
        return {status:'admitted',inviteId:link.inviteId,channel:link.channel,owner:link.owner,policy,group,ticket:w.ticket,admitter:w.admitter,...(w.metaEpoch!==undefined?{metaEpoch:w.metaEpoch}:{}),...(w.metaPacket?{metaPacket:w.metaPacket}:{})}
      }
      const left=deadline-Date.now()
      if(left<=0||args.signal?.aborted)return {status:'pending-watcher',inviteId:link.inviteId,channel:link.channel,owner:link.owner,policy}
      await Promise.race([
        new Promise<void>((r)=>{wakeResolve=r}),
        sleep(Math.min(left,500),ac.signal),
      ])
    }
  }finally{
    ac.abort()
    args.signal?.removeEventListener('abort',onAbort)
  }
}

export {encode as tlsEncode}
