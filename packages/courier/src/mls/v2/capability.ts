// Courier capability proofs: offline, deterministic verification of the authority a device holds
// in a wallet-rooted room.
//
// A CapabilityProof is a chain:
//   1. root: a wallet-signed EIP-4361 SIWE CACAO issued by the room account (did:pkh:eip155),
//   2. hops: 0..4 Ed25519 UCAN JWTs, each signed by the previous link's audience,
//   3. terminal binding: the last audience is the device did:key that signs the MLS message.
// Every rule below depends only on the proof bytes, the room binding and a signed time `at`, so
// every member reaches the same answer for the same record.
import {ed25519} from '@noble/curves/ed25519.js'
import {blake3} from '@noble/hashes/blake3.js'
import {sha256} from '@noble/hashes/sha2.js'
import {base32, base58, base64urlnopad} from '@scure/base'
import {parseSignedSiweCacao} from '@tinycloud/sdk-core'
import {canonicalJson} from '../../canonical-json.js'

export const COURIER_SERVICE='tinycloud.courier'
export const COURIER_ABILITY_NAMES=['room.create','room.admit','room.remove','invite.issue','agent.add','room.post','room.join'] as const
export type CourierAbility=typeof COURIER_ABILITY_NAMES[number]
export const fullAbility=(a:CourierAbility)=>`${COURIER_SERVICE}/${a}`
/** Longest a wallet root may live, from its first valid moment to its expiry. */
export const MAX_ROOT_LIFETIME_MS=90*86_400_000
export const MAX_HOPS=4
/** Tolerated clock difference between a writer's signed `at` and a link's window. */
export const CLOCK_SKEW_MS=5*60_000
export const TERMINAL_FACT_KEY='xyz.tinycloud.policy/delegationMode'

export interface CapabilityProof{
  /** base64url DAG-CBOR SIWE CACAO signed by the account wallet. */
  root:string
  /** Compact Ed25519 UCAN JWTs, root-most first. */
  hops?:string[]
}
export interface VerifiedCapability{
  account:string
  holder:string
  ability:CourierAbility
  /** Delegation CIDs, root first. */
  cids:string[]
  notBefore:number
  expiresAt:number
}
/** Revoked delegation CIDs with the signed revocation time (ms). */
export type RevokedSet=ReadonlyMap<string,number>
export interface CapabilityCheck{
  account:string
  room:string
  /** Any one of these abilities is enough. */
  ability:CourierAbility|readonly CourierAbility[]
  holder:string
  /** Signed time of the action being authorized (ms). */
  at:number
  revoked?:RevokedSet
}

export class CapabilityError extends Error {constructor(message:string){super(`capability: ${message}`);this.name='CapabilityError'}}
const fail=(message:string):never=>{throw new CapabilityError(message)}
const enc=new TextEncoder()
const dec=new TextDecoder('utf-8',{fatal:true})

// ---------- identifiers ----------
const ACCOUNT=/^did:pkh:eip155:([1-9]\d{0,11}):(0x[0-9a-fA-F]{40})$/
const ROOM=/^[A-Za-z0-9_-]{1,128}$/
/** Lowercase canonical `did:pkh:eip155:<chain>:<addr>`, or undefined. */
export function canonicalAccount(did:unknown):string|undefined{
  if(typeof did!=='string')return undefined
  const m=ACCOUNT.exec(did)
  return m?`did:pkh:eip155:${m[1]}:${m[2]!.toLowerCase()}`:undefined
}
export function validRoomId(room:unknown):room is string{return typeof room==='string'&&ROOM.test(room)}
/** The space every Courier capability lives in: the account's `agents` space. */
export function courierSpace(account:string){
  const a=canonicalAccount(account)??fail('invalid account')
  return `tinycloud:${a.slice('did:'.length)}:agents`
}
/** The ReCap resource for a Courier path in the account's space (`rooms/` or `rooms/<roomId>`). */
export function courierResource(account:string,path:string){return `${courierSpace(account)}/courier/${path}`}
const bareDid=(did:string)=>did.split('#',1)[0]!
const ED_PREFIX=new Uint8Array([0xed,0x01])
export function ed25519KeyOfDid(did:unknown):Uint8Array|undefined{
  if(typeof did!=='string')return undefined
  const bare=bareDid(did)
  if(!bare.startsWith('did:key:z')||bare.length>80)return undefined
  let raw:Uint8Array
  try{raw=base58.decode(bare.slice(9))}catch{return undefined}
  if(raw.length!==34||raw[0]!==0xed||raw[1]!==0x01)return undefined
  return raw.slice(2)
}
export function didKeyOf(publicKey:Uint8Array){
  if(publicKey.length!==32)fail('bad ed25519 key')
  const out=new Uint8Array(34);out.set(ED_PREFIX);out.set(publicKey,2)
  return 'did:key:z'+base58.encode(out)
}

// ---------- canonical digest ----------
/** `sha256(canonicalJson(value))`, the bytes placed in MLS authenticatedData. */
export function authDigest(value:unknown):Uint8Array{return sha256(enc.encode(canonicalJson(value)))}
export function authDigestB64(value:unknown){return base64urlnopad.encode(authDigest(value))}

// ---------- links ----------
type Attenuation=Record<string,Record<string,unknown>>
interface Link{
  cid:string
  issuer:string
  audience:string
  att:Attenuation
  prf:readonly string[]
  notBefore:number
  expiresAt:number
  terminal:boolean
}
/** The blake3-256 digest inside a JWT's delegation CID. */
export const ucanDigest=(jwt:string)=>blake3(enc.encode(jwt))
/** CIDv1, raw codec, blake3-256 multihash, base32 multibase: the TinyCloud delegation CID with this digest. */
export function cidOfDigest(digest:Uint8Array){
  if(digest.length!==32)fail('bad delegation digest')
  const bytes=new Uint8Array(4+digest.length)
  bytes.set([0x01,0x55,0x1e,0x20]);bytes.set(digest,4)
  return 'b'+base32.encode(bytes).toLowerCase().replace(/=+$/,'')
}
/** The TinyCloud delegation CID of a JWT. */
export const ucanCid=(jwt:string)=>cidOfDigest(ucanDigest(jwt))
const isObj=(x:unknown):x is Record<string,unknown>=>!!x&&typeof x==='object'&&!Array.isArray(x)
function isTerminalFact(fct:unknown){
  const facts=Array.isArray(fct)?fct:[fct]
  return facts.some(f=>isObj(f)&&f[TERMINAL_FACT_KEY]==='terminal')
}
function checkAtt(att:unknown):Attenuation{
  if(!isObj(att)||Object.keys(att).length===0)return fail('link has no attenuation')
  for(const [res,abilities] of Object.entries(att)){
    if(!res||!isObj(abilities)||Object.keys(abilities).length===0)fail('link has a malformed attenuation')
  }
  return att as Attenuation
}
function parseTime(iso:string|undefined,what:string):number|undefined{
  if(iso===undefined)return undefined
  const ms=Date.parse(iso)
  return Number.isFinite(ms)?ms:fail(`root ${what} is not a time`)
}
async function rootLink(raw:string,account:string):Promise<Link>{
  if(typeof raw!=='string'||!raw||raw.length>96*1024)fail('malformed root')
  let parsed:Awaited<ReturnType<typeof parseSignedSiweCacao>>
  try{parsed=await parseSignedSiweCacao(raw)}catch(e){return fail(`root is not a valid wallet delegation (${(e as Error).message})`)}
  if(canonicalAccount(parsed.issuer)!==account)fail('root is not signed by the room account')
  const issued=parseTime(parsed.issuedAt,'issued-at')!
  const notBefore=parseTime(parsed.notBefore,'not-before')??issued
  const expiresAt=parseTime(parsed.expiresAt,'expiry')??fail('root has no expiry')
  if(expiresAt<=notBefore)fail('root window is empty')
  if(expiresAt-notBefore>MAX_ROOT_LIFETIME_MS)fail('root lives longer than 90 days')
  return {cid:parsed.cid,issuer:account,audience:bareDid(parsed.audience),att:checkAtt(parsed.attenuation),prf:parsed.proofs,notBefore,expiresAt,terminal:parsed.delegationMode==='terminal'}
}
function jsonPart(part:string){
  try{return JSON.parse(dec.decode(base64urlnopad.decode(part))) as unknown}catch{return fail('hop is not base64url JSON')}
}
function hopLink(jwt:string):Link{
  if(typeof jwt!=='string'||jwt.length>32*1024)fail('malformed hop')
  const parts=jwt.split('.')
  if(parts.length!==3)fail('hop is not a compact JWT')
  const [h,p,s]=parts as [string,string,string]
  const header=jsonPart(h), payload=jsonPart(p)
  if(!isObj(header)||header.alg!=='EdDSA')fail('hop is not EdDSA')
  if(!isObj(payload))return fail('hop payload is not an object')
  const iss=payload.iss, aud=payload.aud
  if(typeof iss!=='string'||typeof aud!=='string'||!aud)fail('hop has no issuer or audience')
  const key=ed25519KeyOfDid(iss)??fail('hop issuer is not an Ed25519 did:key')
  let sig:Uint8Array
  try{sig=base64urlnopad.decode(s)}catch{return fail('hop signature is not base64url')}
  let ok=false
  try{ok=sig.length===64&&ed25519.verify(sig,enc.encode(`${h}.${p}`),key)}catch{ok=false}
  if(!ok)fail('hop signature does not verify')
  const exp=payload.exp, nbf=payload.nbf
  if(typeof exp!=='number'||!Number.isFinite(exp))fail('hop has no expiry')
  if(nbf!==undefined&&(typeof nbf!=='number'||!Number.isFinite(nbf)))fail('hop not-before is not a number')
  const prf=payload.prf??[]
  if(!Array.isArray(prf)||prf.some(x=>typeof x!=='string'))fail('hop proofs are malformed')
  return {
    cid:ucanCid(jwt),issuer:bareDid(iss as string),audience:bareDid(aud as string),att:checkAtt(payload.att),prf:prf as string[],
    notBefore:typeof nbf==='number'?nbf*1000:Number.NEGATIVE_INFINITY,expiresAt:(exp as number)*1000,terminal:isTerminalFact(payload.fct),
  }
}

// ---------- containment ----------
/** Compare resources without the scheme and with the account address in one case (wallets sign it checksummed). */
function stripScheme(r:string){
  const bare=r.startsWith('tinycloud://')?r.slice('tinycloud://'.length):r
  return bare.replace(/^(tinycloud:pkh:eip155:\d+:)(0x[0-9a-fA-F]{40})(?=:)/,(_,p:string,a:string)=>p+a.toLowerCase())
}
/** True when `child` names the same resource as `parent` or one below it. */
export function resourceExtends(child:string,parent:string){
  const c=stripScheme(child), p=stripScheme(parent)
  if(c===p)return true
  if(p.endsWith('/'))return c.startsWith(p)
  return c.startsWith(p+'/')
}
/** `invite.issue` lets its holder mint single-room `room.join` tickets for invite links. */
function abilityCovers(child:string,parent:string){
  if(child===parent)return true
  if(parent.endsWith('/*')&&child.startsWith(parent.slice(0,-1))&&child!=='tinycloud.kv/sync')return true
  return child===fullAbility('room.join')&&parent===fullAbility('invite.issue')
}
function contained(child:Attenuation,parent:Attenuation){
  for(const [res,abilities] of Object.entries(child)){
    for(const ability of Object.keys(abilities)){
      const covered=Object.entries(parent).some(([pres,pabs])=>resourceExtends(res,pres)&&Object.keys(pabs).some(pa=>abilityCovers(ability,pa)))
      if(!covered)return false
    }
  }
  return true
}
/** True when `att` grants `ability` on room `room` of `account`. `room.join` must name one room. */
function grants(att:Attenuation,account:string,room:string,ability:CourierAbility){
  const target=courierResource(account,`rooms/${room}`)
  const full=fullAbility(ability)
  return Object.entries(att).some(([res,abilities])=>{
    if(!(full in abilities))return false
    if(ability==='room.join')return stripScheme(res)===target
    return resourceExtends(target,res)
  })
}

// ---------- verification ----------
/** Parse and verify every link without a room binding. Returns the links, root first. */
async function verifyChain(proof:CapabilityProof,account:string,at:number,revoked?:RevokedSet):Promise<Link[]>{
  if(!isObj(proof)||typeof proof.root!=='string')fail('malformed proof')
  const hops=proof.hops??[]
  if(!Array.isArray(hops)||hops.length>MAX_HOPS)fail(`proof has more than ${MAX_HOPS} hops`)
  const links:Link[]=[await rootLink(proof.root,account)]
  for(const jwt of hops){
    const parent=links[links.length-1]!
    const child=hopLink(jwt)
    if(parent.terminal)fail('a terminal delegation cannot be delegated further')
    if(child.issuer!==parent.audience)fail('hop is not issued by the previous audience')
    if(!child.prf.includes(parent.cid))fail('hop does not cite its parent')
    if(child.expiresAt>parent.expiresAt)fail('hop outlives its parent')
    if(!Number.isFinite(child.notBefore))child.notBefore=parent.notBefore
    if(child.notBefore<parent.notBefore)fail('hop starts before its parent')
    if(child.expiresAt<=child.notBefore)fail('hop window is empty')
    if(!contained(child.att,parent.att))fail('hop grants more than its parent')
    links.push(child)
  }
  for(const link of links){
    if(at+CLOCK_SKEW_MS<link.notBefore)fail('delegation is not valid yet')
    if(at>link.expiresAt)fail('delegation has expired')
    const revokedAt=revoked?.get(link.cid)
    if(revokedAt!==undefined&&at>=revokedAt)fail('delegation was revoked')
  }
  return links
}

/** Verify that `check.holder` holds one of `check.ability` on `check.room` for `check.account`. Throws CapabilityError. */
export async function verifyCapabilityProof(proof:CapabilityProof,check:CapabilityCheck):Promise<VerifiedCapability>{
  const account=canonicalAccount(check.account)??fail('invalid account')
  if(!validRoomId(check.room))fail('invalid room')
  if(!Number.isFinite(check.at))fail('invalid time')
  const holder=bareDid(check.holder)
  if(!ed25519KeyOfDid(holder))fail('holder is not an Ed25519 did:key')
  const links=await verifyChain(proof,account,check.at,check.revoked)
  const last=links[links.length-1]!
  if(last.audience!==holder)fail('proof is not delegated to the signing device')
  const wanted=(Array.isArray(check.ability)?check.ability:[check.ability]) as CourierAbility[]
  const ability=wanted.find(a=>grants(last.att,account,check.room,a))
  if(!ability)return fail(`proof does not grant ${wanted.join(' or ')} on this room`)
  return {
    account,holder,ability,cids:links.map(l=>l.cid),
    notBefore:Math.max(...links.map(l=>l.notBefore)),expiresAt:Math.min(...links.map(l=>l.expiresAt)),
  }
}

/** The audience a proof ends at, after verifying its chain (no room or ability check). */
export async function proofHolder(proof:CapabilityProof,account:string,at:number):Promise<string>{
  const a=canonicalAccount(account)??fail('invalid account')
  const links=await verifyChain(proof,a,at)
  return links[links.length-1]!.audience
}
/** Every link of a proof, root first, after verifying the chain. `expiresAt` is ms. */
export async function proofLinks(proof:CapabilityProof,account:string,at:number,revoked?:RevokedSet):Promise<{cid:string;audience:string;expiresAt:number}[]>{
  const a=canonicalAccount(account)??fail('invalid account')
  return (await verifyChain(proof,a,at,revoked)).map(({cid,audience,expiresAt})=>({cid,audience,expiresAt}))
}
/** CIDs of every link in a proof, root first, after verifying the chain. */
export async function proofCids(proof:CapabilityProof,account:string,at:number):Promise<string[]>{
  const a=canonicalAccount(account)??fail('invalid account')
  return (await verifyChain(proof,a,at)).map(l=>l.cid)
}

// ---------- issuing hops ----------
export interface UcanFields{
  /** Ed25519 seed of the issuer. */
  seed:Uint8Array
  audience:string
  att:Attenuation
  prf:string[]
  /** Seconds. */
  exp:number
  nbf?:number
  terminal?:boolean
  nonce?:string
}
/** Sign one attenuation hop as a compact EdDSA UCAN JWT. */
export function issueUcan(f:UcanFields):string{
  const pub=ed25519.getPublicKey(f.seed)
  const did=didKeyOf(pub)
  // The shape TinyCloud nodes accept at POST /delegate: UCAN 0.10.0, the signer's JWK, and a key DID URL.
  const header={alg:'EdDSA',jwk:{kty:'OKP',crv:'Ed25519',x:base64urlnopad.encode(pub)},typ:'JWT',ucv:'0.10.0'}
  const payload:Record<string,unknown>={iss:`${did}#${did.slice('did:key:'.length)}`,aud:f.audience,att:f.att,prf:f.prf,exp:Math.floor(f.exp),
    ...(f.nbf!==undefined?{nbf:Math.floor(f.nbf)}:{}),...(f.terminal?{fct:[{[TERMINAL_FACT_KEY]:'terminal'}]}:{}),
    nnc:f.nonce??`urn:uuid:${crypto.randomUUID()}`}
  const h=base64urlnopad.encode(enc.encode(JSON.stringify(header)))
  const p=base64urlnopad.encode(enc.encode(JSON.stringify(payload)))
  const s=base64urlnopad.encode(ed25519.sign(enc.encode(`${h}.${p}`),f.seed))
  return `${h}.${p}.${s}`
}
/** The CID and audience of the last link of a proof, without verification (for building children). */
export async function lastLink(proof:CapabilityProof):Promise<{cid:string;audience:string;expiresAt:number;space?:string}>{
  const hops=proof.hops??[]
  if(hops.length){const l=hopLink(hops[hops.length-1]!);return {cid:l.cid,audience:l.audience,expiresAt:l.expiresAt,...spaceOf(l.att)}}
  const r=await parseSignedSiweCacao(proof.root)
  const exp=r.expiresAt?Date.parse(r.expiresAt):Number.POSITIVE_INFINITY
  return {cid:r.cid,audience:bareDid(r.audience),expiresAt:exp,...spaceOf(r.attenuation as Attenuation)}
}
/** The agents space exactly as the parent names it: nodes compare resource names byte for byte. */
function spaceOf(att:Attenuation):{space?:string}{
  for(const res of Object.keys(att)){const i=res.indexOf('/courier/');if(i>0)return {space:res.slice(0,i)}}
  return {}
}
/** The agents space as the wallet signed it in `proof`. */
export async function proofSpace(proof:CapabilityProof,account:string):Promise<string>{return (await lastLink(proof)).space??courierSpace(account)}
/** Delegate part of `proof` to `audience` with one more hop signed by the current holder's seed. */
export async function delegate(proof:CapabilityProof,args:{seed:Uint8Array;audience:string;account:string;grants:{path:string;abilities:CourierAbility[]}[];extra?:Attenuation;expiresAt:number;notBefore?:number;terminal?:boolean}):Promise<CapabilityProof>{
  const parent=await lastLink(proof)
  const att:Attenuation={}
  for(const g of args.grants){
    const res=`${parent.space??courierSpace(args.account)}/courier/${g.path}`
    att[res]={...(att[res]??{}),...Object.fromEntries(g.abilities.map(a=>[fullAbility(a),[{}]]))}
  }
  for(const [res,abilities] of Object.entries(args.extra??{}))att[res]={...(att[res]??{}),...abilities}
  const exp=Math.min(args.expiresAt,parent.expiresAt)
  const jwt=issueUcan({seed:args.seed,audience:args.audience,att,prf:[parent.cid],exp:Math.floor(exp/1000),
    ...(args.notBefore!==undefined?{nbf:Math.ceil(args.notBefore/1000)}:{}),...(args.terminal?{terminal:true}:{})})
  return {root:proof.root,hops:[...(proof.hops??[]),jwt]}
}
