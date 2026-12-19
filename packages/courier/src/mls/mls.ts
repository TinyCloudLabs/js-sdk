// Real RFC 9420 MLS for Courier channels, backed by ts-mls.
// - Ciphersuite MLS_128_DHKEMX25519_AES128GCM_SHA256_Ed25519 (WebCrypto: Node 22 + modern browsers).
// - One Ed25519 key per device. Its did:key is the device id and the MLS basic credential identity;
//   the auth service rejects any leaf whose signature key is not the key encoded in its did:key.
// - Only the pinned owner may commit. Welcomes carry an owner signature bound to group, epoch and
//   the joiner's key package ref, verified by the joiner against the pinned owner did.
// - Every state transition returns a new Group; the consumed state is spent and refused afterwards
//   (bounded FIFO of exact digests, backed by a per-member epoch floor and the send high-water).
// - Key packages are single use: join() removes the consumed package from the passed Device in place.
// - replenish() appends fresh packages (same Ed25519 key) to the Device in place and prunes expired ones;
//   callers must persist the mutated Device BEFORE publishing the returned public packages.
// - Failed inbound processing leaves the group unchanged. Successful transitions consume their inputs.
// - Within a process, the send high-water advances past consumed generations when restoring a saved group.
//   Each membership commit marks its input epoch spent. The engine persists the sealed group and its
//   outgoing commit or application packet together before publishing to the transport.
import {ed25519} from '@noble/curves/ed25519.js'
import {base58, base64urlnopad} from '@scure/base'
import {
  clientStateDecoder, clientStateEncoder, contentTypes, createApplicationMessage, createCommit,
  createGroup as mlsCreateGroup, decode, defaultCredentialTypes, defaultProposalTypes, encode,
  generateKeyPackageWithKey, getCiphersuiteImpl, joinGroupWithExtensions, leafNodeSources, makeCustomExtension,
  makeKeyPackageRef, mlsMessageDecoder, mlsMessageEncoder, nodeTypes, privateKeyPackageDecoder,
  privateKeyPackageEncoder, processKeyPackage, processMessage, protocolVersions, wireformats,
  zeroOutUint8Array,
} from 'ts-mls'
import type {
  AuthenticationService, CiphersuiteImpl, ClientState, Credential, IncomingMessageCallback,
  KeyPackage, MlsContext, MlsMessage, PrivateKeyPackage, RatchetTree,
} from 'ts-mls'

export type Device={id:string;secret:string;packages:string[]};
export type Group={state:string;channel:string;members:string[];epoch:number};

const SUITE='MLS_128_DHKEMX25519_AES128GCM_SHA256_Ed25519'
const ATTEST_EXT=0xf0c1
export const DELEGATED_ADMIT_EXT=0xf0c2
const MAX_PACKAGES=256
// Keep packages with at least this much life left; usablePackage refuses anything closer to expiry.
const MIN_REMAINING=2*86400
const MAX_LIFETIME=40*86400
const CLOCK_SKEW=300
const MAX_SEND_SKIP=150 // < ts-mls maximumForwardRatchetSteps (200)
const enc=new TextEncoder()
const dec=new TextDecoder('utf-8',{fatal:true})
const WIRE={keyPackage:'ckp1.',welcome:'cwl1.',commit:'ccm1.',packet:'cpk1.',signature:'csg1.'} as const
type WireKind=keyof typeof WIRE

type StoredPackage={ref:string;pub:string;priv:string}
type DeviceSecret={v:1;kind:'device';id:string;seed:string;packages:StoredPackage[]}
type GroupSecret={v:1;kind:'group';owner:string;me:string;channel:string;client:string;used:string[];usedInvites?:string[]}

export interface VerifiedRecipient{
  kind:'email'|'did'|'wallet'
  value:string
}
/** `anyone`: reusable, each guest admitted once. `person`: one admission, bound to a verified recipient. */
export type InvitePolicyMode='anyone'|'person'
export interface InvitePolicy{
  v:2
  inviteId:string
  room:string
  mode:InvitePolicyMode
  owner:string
  account:string
  spaceId:string
  admitter?:string
  admitterSession?:string
  expiresAt:string
  recipient?:string
  recipientIdentifier?:VerifiedRecipient
  /** Role given to people who join with this link. A guest that joins as an agent stays an agent. */
  role?:'human'|'agent'
  sig:string
}
export interface DelegatedAdmitAuth{
  policy:InvitePolicy
  admitter:string
  guest:string
  keyPackageRef:string
  admitterSig:string
}

export class MlsFailure extends Error {constructor(message:string){super(`mls: ${message}`);this.name='MlsFailure'}}
const fail=(message:string):never=>{throw new MlsFailure(message)}

// ---------- encoding helpers ----------
const b64=(b:Uint8Array)=>base64urlnopad.encode(b)
const unb64=(s:string)=>{try{return base64urlnopad.decode(s)}catch{return fail('malformed base64')}}
function eq(a:Uint8Array,b:Uint8Array){if(a.length!==b.length)return false;let d=0;for(let i=0;i<a.length;i++)d|=a[i]^b[i];return d===0}
function concat(...parts:Uint8Array[]){const out=new Uint8Array(parts.reduce((n,p)=>n+p.length,0));let o=0;for(const p of parts){out.set(p,o);o+=p.length}return out}
function u64(n:bigint){const b=new Uint8Array(8);new DataView(b.buffer).setBigUint64(0,n);return b}
function lp(b:Uint8Array){const l=new Uint8Array(4);new DataView(l.buffer).setUint32(0,b.length);return concat(l,b)}
function wire(kind:WireKind,bytes:Uint8Array){return WIRE[kind]+b64(bytes)}
function unwire(kind:WireKind,s:unknown){
  if(typeof s!=='string'||!s.startsWith(WIRE[kind]))return fail(`expected ${kind}`)
  return unb64(s.slice(WIRE[kind].length))
}
function decodeMessage(kind:WireKind,s:unknown):MlsMessage{
  const m=decode(mlsMessageDecoder,unwire(kind,s))
  if(!m||m.version!==protocolVersions.mls10)return fail(`malformed ${kind}`)
  return m
}
function parseJson<T extends {v:1;kind:string}>(s:unknown,kind:T['kind']):T{
  if(typeof s!=='string')return fail(`malformed ${kind}`)
  let o:unknown
  try{o=JSON.parse(s)}catch{return fail(`malformed ${kind}`)}
  if(!o||typeof o!=='object'||(o as T).v!==1||(o as T).kind!==kind)return fail(`malformed ${kind}`)
  return o as T
}
async function digest(s:string){return b64(new Uint8Array(await crypto.subtle.digest('SHA-256',enc.encode(s))))}

// ---------- did:key ----------
const ED_PREFIX=new Uint8Array([0xed,0x01])
function didFromPublicKey(pub:Uint8Array){
  if(pub.length!==32)return fail('bad ed25519 key')
  return 'did:key:z'+base58.encode(concat(ED_PREFIX,pub))
}
function publicKeyFromDid(did:unknown):Uint8Array|undefined{
  if(typeof did!=='string'||!did.startsWith('did:key:z')||did.length>80)return undefined
  let raw:Uint8Array
  try{raw=base58.decode(did.slice(9))}catch{return undefined}
  if(raw.length!==34||raw[0]!==0xed||raw[1]!==0x01)return undefined
  const pub=raw.slice(2)
  return didFromPublicKey(pub)===did?pub:undefined
}
function identityOf(c:Credential):string|undefined{
  if(c.credentialType!==defaultCredentialTypes.basic||!('identity' in c))return undefined
  try{return dec.decode(c.identity)}catch{return undefined}
}

// ---------- MLS context ----------
const authService:AuthenticationService={
  batchSize:64,
  async validateCredentialBatch(batches){
    for(const batch of batches)for(const item of batch){
      const id=identityOf(item.credential)
      const pub=id===undefined?undefined:publicKeyFromDid(id)
      if(!pub||!eq(pub,item.signaturePublicKey))return {kind:'error',error:'credential is not bound to its did:key'}
      if(item.oldCredential&&identityOf(item.oldCredential.credential)!==id)return {kind:'error',error:'identity change'}
    }
    return {kind:'ok'}
  },
}
let suite:Promise<CiphersuiteImpl>|undefined
async function context():Promise<MlsContext>{
  suite??=getCiphersuiteImpl(SUITE)
  return {cipherSuite:await suite,authService}
}
// The MLS group id travels in cleartext packet headers, so it is a hash binding (owner, channel), not the names.
async function groupIdFor(owner:string,channel:string){
  return new Uint8Array(await crypto.subtle.digest('SHA-256',enc.encode(JSON.stringify(['xyz.tinycloud.courier/mls/v1/group',owner,channel]))))
}

// ---------- spent-state tracking (in-process; fail closed on reuse) ----------
// Exact spent-state digests are a bounded FIFO so long-running daemons and owner tabs do not grow without
// limit. A separate bounded map pins the latest state of each recently active group:
// - epochFloor refuses any state of a (group, member) older than its current epoch or digest,
//   kept LRU-fresh on every transition so groups in use are never evicted ahead of idle ones;
// - sendHigh refuses (resync) a same-epoch state too far behind and burns used generations otherwise;
// - committedEpochs refuses owner re-commits from any sibling state of an already committed epoch.
const MAX_SPENT_STATES=10000
const MAX_TRACKED_GROUPS=10000
const spentStates=new Set<string>()
const spentPackages=new Set<string>()
// groupId|me -> lowest epoch still acceptable for that member's state of that group.
const epochFloor=new Map<string,{epoch:bigint;hash:string}>()
// groupId|epoch -> highest own application send generation produced in this process.
const sendHigh=new Map<string,number>()
// groupId|epoch already committed by this owner in this process: any sibling state at that epoch is refused.
const committedEpochs=new Set<string>()
function epochKey(state:ClientState){return `${b64(state.groupContext.groupId)}|${state.groupContext.epoch}`}
function floorKey(w:GroupSecret,state:ClientState){return `${b64(state.groupContext.groupId)}|${w.me}`}
function requireUncommitted(state:ClientState){if(committedEpochs.has(epochKey(state)))fail('stale group state: epoch already committed')}
function markSpent(hash:string){
  spentStates.add(hash)
  while(spentStates.size>MAX_SPENT_STATES){
    const oldest=spentStates.values().next().value
    if(oldest===undefined)break
    spentStates.delete(oldest)
  }
}
// A digest per active ratchet also catches an evicted receive-only state in
// the same epoch. A send-generation counter alone cannot distinguish it.
function setFloor(key:string,epoch:bigint,hash:string){
  epochFloor.delete(key)
  epochFloor.set(key,{epoch,hash})
  while(epochFloor.size>MAX_TRACKED_GROUPS){
    const oldest=epochFloor.keys().next().value
    if(oldest===undefined)break
    epochFloor.delete(oldest)
  }
}
function requireCurrentEpoch(w:GroupSecret,state:ClientState,hash:string){
  const floor=epochFloor.get(floorKey(w,state))
  if(!floor)return
  if(state.groupContext.epoch<floor.epoch)fail('stale group state: superseded epoch')
  if(hash!==floor.hash)fail('stale group state: resync required')
}
// Digest over the parsed fields, so re-serialising a spent state (whitespace, key order) does not evade refusal.
function stateDigest(w:GroupSecret){return digest(JSON.stringify([w.owner,w.me,w.channel,w.client,w.used,w.usedInvites??[]]))}

// ---------- device ----------
function deviceSecret(me:Device){
  const s=parseJson<DeviceSecret>(me?.secret,'device')
  const seed=unb64(s.seed)
  if(seed.length!==32)fail('malformed device')
  const pub=ed25519.getPublicKey(seed)
  if(didFromPublicKey(pub)!==s.id||me.id!==s.id)fail('device id does not match its key')
  return {s,seed,pub}
}
function credentialFor(id:string):Credential{return {credentialType:defaultCredentialTypes.basic,identity:enc.encode(id)}}
async function freshPackage(id:string,seed:Uint8Array,pub:Uint8Array){
  const ctx=await context()
  return generateKeyPackageWithKey({credential:credentialFor(id),signatureKeyPair:{signKey:seed.slice(),publicKey:pub},cipherSuite:ctx.cipherSuite})
}

/** A new device, or with `from` the device of an Ed25519 seed the caller already holds (its session key). */
export async function device(count:number,from?:Uint8Array):Promise<Device>{
  if(!Number.isInteger(count)||count<0||count>MAX_PACKAGES)fail('invalid key package count')
  if(from&&from.length!==32)fail('a device seed is 32 bytes')
  const ctx=await context()
  const seed=from?from.slice():ed25519.utils.randomSecretKey()
  const pub=ed25519.getPublicKey(seed)
  const id=didFromPublicKey(pub)
  const stored:StoredPackage[]=[]
  for(let i=0;i<count;i++){
    const kp=await freshPackage(id,seed,pub)
    const ref=b64(await makeKeyPackageRef(kp.publicPackage,ctx.cipherSuite.hash))
    const pubWire=wire('keyPackage',encode(mlsMessageEncoder,{wireformat:wireformats.mls_key_package,version:protocolVersions.mls10,keyPackage:kp.publicPackage}))
    stored.push({ref,pub:pubWire,priv:b64(encode(privateKeyPackageEncoder,kp.privatePackage))})
  }
  const secret:DeviceSecret={v:1,kind:'device',id,seed:b64(seed),packages:stored}
  return {id,secret:JSON.stringify(secret),packages:stored.map(p=>p.pub)}
}

// ---------- key package validity ----------
const nowSec=()=>Math.floor(Date.now()/1000)
function mlsVarint(n:number){
  if(n<64)return new Uint8Array([n])
  if(n<16384)return new Uint8Array([0x40|(n>>8),n&0xff])
  return new Uint8Array([0x80|(n>>>24)&0x3f,(n>>>16)&0xff,(n>>>8)&0xff,n&0xff])
}
// RFC 9420 SignWithLabel(KeyPackageTBS). MLSMessage = version(2)|wireformat(2)|KeyPackage, and
// KeyPackage = TBS || opaque signature<V>; a 64-byte Ed25519 sig has the 2-byte varint length 0x4040.
function keyPackageSignatureOk(bytes:Uint8Array,pub:Uint8Array){
  const n=bytes.length
  if(n<4+66||bytes[n-66]!==0x40||bytes[n-65]!==0x40)return false
  const tbs=bytes.subarray(4,n-66), sig=bytes.subarray(n-64)
  const label=enc.encode('MLS 1.0 KeyPackageTBS')
  try{return ed25519.verify(sig,concat(mlsVarint(label.length),label,mlsVarint(tbs.length),tbs),pub)}catch{return false}
}
async function checkPackage(id:string,pkg:unknown,minRemaining:number):Promise<{kp:KeyPackage;notAfter:number}|undefined>{
  try{
    const pub=publicKeyFromDid(id)
    if(!pub||typeof pkg!=='string'||pkg.length>16384)return undefined
    const bytes=unwire('keyPackage',pkg)
    const m=decode(mlsMessageDecoder,bytes)
    if(!m||m.version!==protocolVersions.mls10||m.wireformat!==wireformats.mls_key_package)return undefined
    const kp=m.keyPackage
    // reject trailing/non-canonical bytes
    if(!eq(encode(mlsMessageEncoder,m),bytes))return undefined
    const ctx=await context()
    if(kp.cipherSuite!==ctx.cipherSuite.id||kp.version!==protocolVersions.mls10)return undefined
    const leaf=kp.leafNode
    if(identityOf(leaf.credential)!==id||!eq(leaf.signaturePublicKey,pub))return undefined
    if(leaf.leafNodeSource!==leafNodeSources.key_package||!('lifetime' in leaf))return undefined
    const nb=Number(leaf.lifetime.notBefore), na=Number(leaf.lifetime.notAfter), now=nowSec()
    if(!Number.isSafeInteger(nb)||!Number.isSafeInteger(na)||na<nb||na-nb>MAX_LIFETIME)return undefined
    if(nb>now+CLOCK_SKEW||na<now+minRemaining)return undefined
    if(eq(kp.initKey,leaf.hpkePublicKey))return undefined
    if(!keyPackageSignatureOk(bytes,pub))return undefined
    return {kp,notAfter:na}
  }catch{return undefined}
}
// True only for a well-formed, correctly signed package of this did:key that is not near expiry.
export async function usablePackage(id:string,pkg:string):Promise<boolean>{
  return (await checkPackage(id,pkg,MIN_REMAINING))!==undefined
}

// Generate `count` fresh packages for the same device key, append them durably to `me` in place (public
// list + secret), drop stored packages that are expired/near expiry or already consumed in this process,
// and return ONLY the new public packages. Never returns or re-issues existing packages or private material.
export async function replenish(me:Device,count:number):Promise<string[]>{
  if(!Number.isInteger(count)||count<1||count>MAX_PACKAGES)fail('invalid key package count')
  const {s,seed,pub}=deviceSecret(me)
  if(!Array.isArray(s.packages))fail('malformed device')
  const kept:StoredPackage[]=[]
  for(const p of s.packages){
    if(!p||typeof p.ref!=='string'||typeof p.pub!=='string'||typeof p.priv!=='string')fail('malformed device')
    if(spentPackages.has(p.ref))continue
    if(await checkPackage(s.id,p.pub,MIN_REMAINING))kept.push(p)
  }
  if(kept.length+count>MAX_PACKAGES)fail('too many key packages')
  const ctx=await context()
  const known=new Set(kept.map(p=>p.ref))
  const fresh:StoredPackage[]=[]
  for(let i=0;i<count;i++){
    const kp=await freshPackage(s.id,seed,pub)
    const ref=b64(await makeKeyPackageRef(kp.publicPackage,ctx.cipherSuite.hash))
    if(known.has(ref)||spentPackages.has(ref))fail('key package collision')
    known.add(ref)
    const pubWire=wire('keyPackage',encode(mlsMessageEncoder,{wireformat:wireformats.mls_key_package,version:protocolVersions.mls10,keyPackage:kp.publicPackage}))
    if(!(await checkPackage(s.id,pubWire,MIN_REMAINING)))fail('generated key package failed validation')
    fresh.push({ref,pub:pubWire,priv:b64(encode(privateKeyPackageEncoder,kp.privatePackage))})
  }
  const next:DeviceSecret={...s,packages:[...kept,...fresh]}
  // Commit both fields only after everything succeeded, so a failure leaves `me` untouched.
  me.secret=JSON.stringify(next)
  me.packages=next.packages.map(p=>p.pub)
  return fresh.map(p=>p.pub)
}

// ---------- group state ----------
type Loaded={w:GroupSecret;state:ClientState;hash:string}
function parseGroupSecret(g:Group):GroupSecret{
  if(!g||typeof g.state!=='string')fail('malformed group')
  const w=parseJson<GroupSecret>(g.state,'group')
  if(typeof w.owner!=='string'||typeof w.me!=='string'||typeof w.client!=='string'||!Array.isArray(w.used))fail('malformed group')
  return w
}
async function decodeGroup(g:Group,w:GroupSecret):Promise<ClientState>{
  if(w.channel!==g.channel)fail('group channel mismatch')
  const state=decode(clientStateDecoder,unb64(w.client))
  if(!state)return fail('malformed group state')
  if(!eq(state.groupContext.groupId,await groupIdFor(w.owner,w.channel)))fail('group binding mismatch')
  return state
}
async function load(g:Group):Promise<Loaded>{
  const w=parseGroupSecret(g)
  const hash=await stateDigest(w)
  if(spentStates.has(hash))fail('stale group state')
  const state=await decodeGroup(g,w)
  requireCurrentEpoch(w,state,hash)
  return {w,state,hash}
}
function leaves(tree:RatchetTree){
  const out:{index:number;id:string;key:Uint8Array}[]=[]
  for(let n=0;n<tree.length;n+=2){
    const node=tree[n]
    if(!node||node.nodeType!==nodeTypes.leaf)continue
    const id=identityOf(node.leaf.credential)
    const pub=id===undefined?undefined:publicKeyFromDid(id)
    if(id===undefined||!pub||!eq(pub,node.leaf.signaturePublicKey))fail('unauthenticated leaf in tree')
    out.push({index:n/2,id:id!,key:node.leaf.signaturePublicKey})
  }
  return out
}
function leafOf(tree:RatchetTree,id:string){return leaves(tree).find(l=>l.id===id)}
async function save(w:GroupSecret,state:ClientState,spent?:string):Promise<Group>{
  const members=state.groupActiveState.kind==='active'?leaves(state.ratchetTree).map(l=>l.id):[]
  const next:GroupSecret={...w,client:b64(encode(clientStateEncoder,state))}
  const hash=await stateDigest(next)
  if(spent)markSpent(spent)
  setFloor(floorKey(w,state),state.groupContext.epoch,hash)
  return {state:JSON.stringify(next),channel:w.channel,members,epoch:Number(state.groupContext.epoch)}
}
function requireActive(state:ClientState){if(state.groupActiveState.kind!=='active')fail('not an active member of this group')}
function requireOwner(w:GroupSecret){if(w.me!==w.owner)fail('only the owner may change membership')}
const wipe=(xs:Uint8Array[])=>xs.forEach(zeroOutUint8Array)

function validChannel(channel:unknown):channel is string{return typeof channel==='string'&&channel.length>0&&channel.length<=256}

export async function createGroup(me:Device,channel:string):Promise<Group>{
  if(!validChannel(channel))fail('invalid channel')
  const {s,seed,pub}=deviceSecret(me)
  const ctx=await context()
  const kp=await freshPackage(s.id,seed,pub)
  const state=await mlsCreateGroup({context:ctx,groupId:await groupIdFor(s.id,channel),keyPackage:kp.publicPackage,privateKeyPackage:kp.privatePackage})
  // A (re)created group starts a new epoch history for this (owner, channel) binding.
  return save({v:1,kind:'group',owner:s.id,me:s.id,channel,client:'',used:[]},state)
}

function attestation(groupId:Uint8Array,epoch:bigint,ref:Uint8Array){
  return concat(enc.encode('xyz.tinycloud.courier/mls/v1/welcome'),lp(groupId),u64(epoch),lp(ref))
}
function delegatedAdmitAttestation(groupId:Uint8Array,epoch:bigint,ref:Uint8Array,inviteId:string,guest:string){
  return concat(enc.encode('xyz.tinycloud.courier/mls/v1/delegated-admit'),lp(groupId),u64(epoch),lp(ref),lp(enc.encode(inviteId)),lp(enc.encode(guest)))
}
const WALLET_DID=/^did:pkh:eip155:(\d{1,12}):(0x[0-9a-f]{40})$/
const EMAIL_CANON=/^[^\s@]+@[^\s@]+\.[^\s@]+$/
function validVerifiedRecipient(r:unknown):r is VerifiedRecipient{
  if(!r||typeof r!=='object'||Array.isArray(r))return false
  const rec=r as Partial<VerifiedRecipient>
  if(typeof rec.value!=='string'||!rec.value||rec.value.length>256)return false
  if(rec.kind==='did')return !!publicKeyFromDid(rec.value)
  if(rec.kind==='wallet')return WALLET_DID.test(rec.value)
  if(rec.kind==='email')return rec.value===rec.value.trim().toLowerCase()&&EMAIL_CANON.test(rec.value)
  return false
}
/** Replay key: a person invite is spent once; an anyone invite once per guest. */
const inviteUse=(p:InvitePolicy,guest:string)=>p.mode==='person'?p.inviteId:p.inviteId+'\n'+guest
function invitePolicyBytes(p:Omit<InvitePolicy,'sig'>){
  return enc.encode(JSON.stringify(['xyz.tinycloud.courier/mls/v1/invite-policy',p.v,p.inviteId,p.room,p.mode,p.owner,p.account,p.spaceId,p.admitter??null,p.admitterSession??null,p.expiresAt,p.recipient??null,p.recipientIdentifier??null,...(p.role!==undefined?[p.role]:[])]))
}
export function signInvitePolicy(ownerDevice:Device,fields:Omit<InvitePolicy,'v'|'sig'>):InvitePolicy{
  const {s,seed}=deviceSecret(ownerDevice)
  if(s.id!==fields.owner)fail('invite policy owner does not match device')
  if(!validChannel(fields.room))fail('invalid room')
  if(fields.mode!=='anyone'&&fields.mode!=='person')fail('invalid invite mode')
  if(fields.mode==='person'&&!fields.recipient&&!fields.recipientIdentifier)fail('person invite needs a recipient')
  if(fields.mode==='anyone'&&(fields.recipient||fields.recipientIdentifier))fail('anyone invite cannot name a recipient')
  if(!fields.inviteId||typeof fields.inviteId!=='string'||fields.inviteId.length>128)fail('invalid inviteId')
  const expMs=Date.parse(fields.expiresAt)
  if(!Number.isFinite(expMs))fail('invalid invite expiry')
  if(fields.admitter!==undefined&&!publicKeyFromDid(fields.admitter))fail('invalid admitter id')
  if(fields.recipient!==undefined&&!publicKeyFromDid(fields.recipient))fail('invalid recipient id')
  if(fields.recipientIdentifier!==undefined&&!validVerifiedRecipient(fields.recipientIdentifier))fail('invalid recipient identifier')
  if(fields.role!==undefined&&fields.role!=='human'&&fields.role!=='agent')fail('invalid invite role')
  const body:Omit<InvitePolicy,'sig'>={v:2,...fields}
  return {...body,sig:wire('signature',ed25519.sign(invitePolicyBytes(body),seed))}
}
export function verifyInvitePolicy(ownerDid:string,raw:unknown):raw is InvitePolicy{
  if(!raw||typeof raw!=='object'||Array.isArray(raw))return false
  const p=raw as Partial<InvitePolicy>
  const pub=publicKeyFromDid(ownerDid)
  if(!pub||p.v!==2||p.owner!==ownerDid)return false
  if(p.mode==='person'?!p.recipient&&!p.recipientIdentifier:p.mode!=='anyone'||p.recipient!==undefined||p.recipientIdentifier!==undefined)return false
  if(!validChannel(p.room)||typeof p.inviteId!=='string'||!p.inviteId||p.inviteId.length>128)return false
  if(typeof p.account!=='string'||!p.account||typeof p.spaceId!=='string'||!p.spaceId)return false
  if(typeof p.expiresAt!=='string'||!Number.isFinite(Date.parse(p.expiresAt)))return false
  if(p.admitter!==undefined&&!publicKeyFromDid(p.admitter))return false
  if(p.admitterSession!==undefined&&(typeof p.admitterSession!=='string'||!p.admitterSession))return false
  if(p.recipient!==undefined&&!publicKeyFromDid(p.recipient))return false
  if(p.recipientIdentifier!==undefined&&!validVerifiedRecipient(p.recipientIdentifier))return false
  if(p.role!==undefined&&p.role!=='human'&&p.role!=='agent')return false
  if(typeof p.sig!=='string')return false
  try{
    const sig=unwire('signature',p.sig)
    const {sig:_drop,...rest}=p as InvitePolicy
    return sig.length===64&&ed25519.verify(sig,invitePolicyBytes(rest),pub)
  }catch{return false}
}
function deviceLeafSeed(w:GroupSecret,state:ClientState){
  // A member's MLS signature key is its device seed (same did:key); read it from client state.
  const own=state.signaturePrivateKey
  const seed=own.length===32?own:fail('unsupported key encoding')
  if(didFromPublicKey(ed25519.getPublicKey(seed))!==w.me)fail('device key mismatch')
  return seed
}
function ownerSeed(w:GroupSecret,state:ClientState){
  if(w.me!==w.owner)fail('owner key mismatch')
  return deviceLeafSeed(w,state)
}

export async function add(group:Group,id:string,keyPackage:string):Promise<{group:Group;commit:string;welcome:string}>{
  const {w,state,hash}=await load(group)
  requireOwner(w);requireActive(state);requireUncommitted(state)
  if(!publicKeyFromDid(id))fail('invalid member id')
  if(leafOf(state.ratchetTree,id))fail('already a member')
  const m=decodeMessage('keyPackage',keyPackage)
  if(m.wireformat!==wireformats.mls_key_package)return fail('expected key package')
  const kp:KeyPackage=m.keyPackage
  if(identityOf(kp.leafNode.credential)!==id)fail('key package is not bound to this id')
  const ctx=await context()
  const ref=await makeKeyPackageRef(kp,ctx.cipherSuite.hash)
  if(w.used.includes(b64(ref)))fail('key package already used')
  const proposal=await processKeyPackage({context:ctx,state,keyPackage:kp})
  const epoch=state.groupContext.epoch+1n
  const sig=ed25519.sign(attestation(state.groupContext.groupId,epoch,ref),ownerSeed(w,state))
  const r=await createCommit({context:ctx,state,extraProposals:[proposal],ratchetTreeExtension:true,
    groupInfoExtensions:[makeCustomExtension({extensionType:ATTEST_EXT,extensionData:sig})]})
  if(!r.welcome)fail('no welcome produced')
  if(r.newState.groupContext.epoch!==epoch)fail('unexpected epoch')
  wipe(r.consumed)
  committedEpochs.add(epochKey(state))
  const out=await save({...w,used:[...w.used,b64(ref)]},r.newState,hash)
  return {group:out,commit:wire('commit',encode(mlsMessageEncoder,r.commit)),welcome:wire('welcome',encode(mlsMessageEncoder,r.welcome!))}
}

export async function addByInvite(
  group:Group,
  guestId:string,
  keyPackage:string,
  policy:InvitePolicy,
  now:number=Date.now(),
):Promise<{group:Group;commit:string;welcome:string;auth:DelegatedAdmitAuth}>{
  const {w,state,hash}=await load(group)
  requireActive(state);requireUncommitted(state)
  if(!verifyInvitePolicy(w.owner,policy))fail('invalid invite policy')
  if(!policy.admitter||w.me!==policy.admitter)fail('device is not the authorized invite admitter')
  if(policy.room!==w.channel)fail('invite policy mismatch')
  if(Date.parse(policy.expiresAt)<now)fail('invite expired')
  if(!publicKeyFromDid(guestId))fail('invalid member id')
  if(policy.recipient&&policy.recipient!==guestId)fail('invite is bound to a different recipient')
  if((w.usedInvites??[]).includes(inviteUse(policy,guestId)))fail('invite already used')
  if(leafOf(state.ratchetTree,guestId))fail('already a member')
  const m=decodeMessage('keyPackage',keyPackage)
  if(m.wireformat!==wireformats.mls_key_package)return fail('expected key package')
  const kp:KeyPackage=m.keyPackage
  if(identityOf(kp.leafNode.credential)!==guestId)fail('key package is not bound to this id')
  const ctx=await context()
  const ref=await makeKeyPackageRef(kp,ctx.cipherSuite.hash)
  const refB64=b64(ref)
  if(w.used.includes(refB64))fail('key package already used')
  const proposal=await processKeyPackage({context:ctx,state,keyPackage:kp})
  const epoch=state.groupContext.epoch+1n
  const admitterSig=b64(ed25519.sign(
    delegatedAdmitAttestation(state.groupContext.groupId,epoch,ref,policy.inviteId,guestId),
    deviceLeafSeed(w,state),
  ))
  const extPayload=enc.encode(JSON.stringify({
    v:1,policy,admitter:w.me,guest:guestId,epoch:Number(epoch),ref:refB64,admitterSig,
  }))
  const r=await createCommit({
    context:ctx,
    state,
    extraProposals:[proposal],
    ratchetTreeExtension:true,
    groupInfoExtensions:[makeCustomExtension({extensionType:DELEGATED_ADMIT_EXT,extensionData:extPayload})],
  })
  if(!r.welcome)fail('no welcome produced')
  if(r.newState.groupContext.epoch!==epoch)fail('unexpected epoch')
  wipe(r.consumed)
  committedEpochs.add(epochKey(state))
  const out=await save({...w,used:[...w.used,refB64],usedInvites:[...(w.usedInvites??[]),inviteUse(policy,guestId)]},r.newState,hash)
  const auth:DelegatedAdmitAuth={policy,admitter:w.me,guest:guestId,keyPackageRef:refB64,admitterSig}
  return {group:out,commit:wire('commit',encode(mlsMessageEncoder,r.commit)),welcome:wire('welcome',encode(mlsMessageEncoder,r.welcome!)),auth}
}

export async function remove(group:Group,id:string):Promise<{group:Group;commit:string}>{
  const {w,state,hash}=await load(group)
  requireOwner(w);requireActive(state);requireUncommitted(state)
  if(id===w.owner)fail('owner cannot remove itself')
  const leaf=leafOf(state.ratchetTree,id)??fail('not a member')
  const ctx=await context()
  const r=await createCommit({context:ctx,state,extraProposals:[{proposalType:defaultProposalTypes.remove,remove:{removed:leaf.index}} as never]})
  wipe(r.consumed)
  committedEpochs.add(epochKey(state))
  return {group:await save(w,r.newState,hash),commit:wire('commit',encode(mlsMessageEncoder,r.commit))}
}

export async function join(me:Device,owner:string,channel:string,welcome:string,opts?:{now?:number}):Promise<Group>{
  if(!validChannel(channel))fail('invalid channel')
  const ownerKey=publicKeyFromDid(owner)??fail('invalid owner')
  const {s}=deviceSecret(me)
  if(s.id===owner)fail('owner cannot join its own group')
  const m=decodeMessage('welcome',welcome)
  if(m.wireformat!==wireformats.mls_welcome)return fail('expected welcome')
  const ctx=await context()
  if(m.welcome.cipherSuite!==ctx.cipherSuite.id)fail('unexpected ciphersuite')
  const targets=m.welcome.secrets.map(x=>b64(x.newMember))
  const pkg=s.packages.find(p=>targets.includes(p.ref))??fail('welcome is not for any unused key package of this device')
  if(spentPackages.has(pkg.ref))fail('key package already used')
  const pm=decodeMessage('keyPackage',pkg.pub)
  if(pm.wireformat!==wireformats.mls_key_package)return fail('malformed device package')
  const priv:PrivateKeyPackage|undefined=decode(privateKeyPackageDecoder,unb64(pkg.priv))
  if(!priv)return fail('malformed device package')
  const {state,groupInfoExtensions}=await joinGroupWithExtensions({context:ctx,welcome:m.welcome,keyPackage:pm.keyPackage,privateKeys:priv})
  if(!eq(state.groupContext.groupId,await groupIdFor(owner,channel)))fail('welcome is for a different group')
  const tree=leaves(state.ratchetTree)
  const ownerLeaf=tree.find(l=>l.id===owner)
  if(!ownerLeaf||ownerLeaf.index!==0||!eq(ownerLeaf.key,ownerKey))fail('pinned owner is not the group creator')
  if(!tree.some(l=>l.id===s.id))fail('device is not in the welcomed group')
  const now=opts?.now??Date.now()
  let usedInvites:string[]|undefined
  const ext=groupInfoExtensions.find(e=>e.extensionType===ATTEST_EXT)
  if(ext){
    const ok=ed25519.verify(ext.extensionData as Uint8Array,attestation(state.groupContext.groupId,state.groupContext.epoch,unb64(pkg.ref)),ownerKey)
    if(!ok)fail('welcome not authorized by pinned owner')
  }else{
    const dExt=groupInfoExtensions.find(e=>e.extensionType===DELEGATED_ADMIT_EXT)
    if(!dExt)return fail('welcome not authorized by pinned owner')
    let parsed:Record<string,unknown>
    try{parsed=JSON.parse(dec.decode(dExt.extensionData as Uint8Array)) as Record<string,unknown>}catch{return fail('malformed delegated welcome extension')}
    if(parsed?.v!==1||!verifyInvitePolicy(owner,parsed.policy))return fail('delegated welcome has invalid invite policy')
    const policy=parsed.policy as InvitePolicy
    if(policy.room!==channel||parsed.admitter!==policy.admitter)return fail('delegated welcome policy mismatch')
    if(parsed.guest!==s.id||(policy.recipient&&policy.recipient!==s.id))return fail('delegated welcome guest mismatch')
    if(parsed.epoch!==Number(state.groupContext.epoch)||parsed.ref!==pkg.ref)return fail('delegated welcome binding mismatch')
    if(Date.parse(policy.expiresAt)+CLOCK_SKEW*1000<now)return fail('delegated welcome invite expired')
    const admitterLeaf=tree.find(l=>l.id===parsed.admitter&&l.index!==0)
    const admitterSigRaw=parsed.admitterSig
    if(!admitterLeaf||typeof admitterSigRaw!=='string')return fail('delegated welcome admitter is not an active member')
    const sigOk=ed25519.verify(unb64(admitterSigRaw),delegatedAdmitAttestation(state.groupContext.groupId,state.groupContext.epoch,unb64(pkg.ref),policy.inviteId,s.id),admitterLeaf.key)
    if(!sigOk)return fail('delegated welcome signature invalid')
    usedInvites=[inviteUse(policy,s.id)]
  }
  // Consume the single-use key package in place so the caller persists the reduced device.
  spentPackages.add(pkg.ref)
  const rest:DeviceSecret={...s,packages:s.packages.filter(p=>p.ref!==pkg.ref)}
  me.secret=JSON.stringify(rest)
  me.packages=rest.packages.map(p=>p.pub)
  // An owner-attested welcome (single-use key package) starts a new membership history for this device.
  return save({v:1,kind:'group',owner,me:s.id,channel,client:'',used:[],...(usedInvites?{usedInvites}:{})},state)
}

export async function seal(group:Group,body:string):Promise<{group:Group;packet:string}>{
  if(typeof body!=='string')fail('body must be a string')
  const {w,state:loaded,hash}=await load(group)
  let state=loaded
  requireActive(state)
  const ctx=await context()
  const key=sendKey(state)
  const high=sendHigh.get(key)
  if(high!==undefined){
    const gap=high-sendGeneration(state)
    if(gap>MAX_SEND_SKIP)fail('restored group state is too far behind; resync')
    // Restored older state: burn already-used generations with discarded encryptions so no key/nonce repeats.
    for(let i=0;i<gap;i++){const d=await createApplicationMessage({context:ctx,state,message:new Uint8Array(0)});wipe(d.consumed);state=d.newState}
    if(sendGeneration(state)<high)fail('cannot advance send ratchet')
  }
  const r=await createApplicationMessage({context:ctx,state,message:enc.encode(body)})
  wipe(r.consumed)
  sendHigh.set(key,Math.max(high??0,sendGeneration(r.newState)))
  // Only an explicit rollback after a failed vault save may restore the input.
  return {group:await save(w,r.newState,hash),packet:wire('packet',encode(mlsMessageEncoder,r.message))}
}

function ownLeafIndex(state:ClientState){return state.privatePath.leafIndex}
function sendGeneration(state:ClientState){return state.secretTree.leafNodes[ownLeafIndex(state)*2]?.application.generation??0}
function sendKey(state:ClientState){return `${b64(state.groupContext.groupId)}|${state.groupContext.epoch}|${ownLeafIndex(state)}`}

const rejectAllHandshakes:IncomingMessageCallback=()=>'reject'

export async function open(group:Group,packet:string):Promise<{group:Group;sender:string;body:string}>{
  // Failure anywhere below leaves the input Group valid: nothing is spent until success, the caller must persist the result.
  const {w,state,hash}=await load(group)
  requireActive(state)
  const m=decodeMessage('packet',packet)
  if(m.wireformat!==wireformats.mls_private_message)return fail('expected encrypted application packet')
  const pm=m.privateMessage
  if(!eq(pm.groupId,state.groupContext.groupId))fail('packet is for a different group')
  if(pm.contentType!==contentTypes.application)fail('expected application content')
  // The delivery service sequences commits. Never deliver an older message
  // to a changed audience, even when the library retains decryption keys.
  if(pm.epoch!==state.groupContext.epoch)fail('packet outside current epoch')
  const tree=state.ratchetTree
  const r=await processMessage({context:await context(),state,message:m,callback:rejectAllHandshakes})
  if(r.kind!=='applicationMessage')return fail('expected application message')
  wipe(r.consumed)
  const node=tree![r.senderLeafIndex*2]
  if(!node||node.nodeType!==nodeTypes.leaf)return fail('unknown sender')
  const sender=identityOf(node.leaf.credential)
  const key=sender===undefined?undefined:publicKeyFromDid(sender)
  if(!sender||!key||!eq(key,node.leaf.signaturePublicKey))return fail('unauthenticated sender')
  let body:string
  try{body=dec.decode(r.message)}catch{return fail('body is not utf-8')}
  return {group:await save(w,r.newState,hash),sender,body}
}

export async function advance(group:Group,owner:string,commit:string,auth?:DelegatedAdmitAuth,opts?:{now?:number}):Promise<Group>{
  const {w,state,hash}=await load(group)
  if(owner!==w.owner)fail('owner does not match pinned owner')
  requireActive(state)
  if(w.me===w.owner&&!auth)fail('owner applies its own commits locally')
  const m=decodeMessage('commit',commit)
  if(m.wireformat!==wireformats.mls_private_message)return fail('expected encrypted commit')
  const pm=m.privateMessage
  if(!eq(pm.groupId,state.groupContext.groupId))fail('commit is for a different group')
  if(pm.contentType!==contentTypes.commit)fail('expected commit content')
  if(pm.epoch!==state.groupContext.epoch)fail(pm.epoch<state.groupContext.epoch?'stale commit':'commit from a future epoch')
  const ctx=await context()
  const ownerLeaf=leafOf(state.ratchetTree,owner)?.index??fail('owner not in group')
  if(!auth){
    const callback:IncomingMessageCallback=incoming=>{
      if(incoming.kind!=='commit'||incoming.senderLeafIndex!==ownerLeaf)return 'reject'
      for(const p of incoming.proposals){
        if(p.senderLeafIndex!==ownerLeaf)return 'reject'
        const t=p.proposal.proposalType
        if(t!==defaultProposalTypes.add&&t!==defaultProposalTypes.remove)return 'reject'
        if(t===defaultProposalTypes.remove&&(p.proposal as {remove:{removed:number}}).remove.removed===ownerLeaf)return 'reject'
      }
      return 'accept'
    }
    const r=await processMessage({context:ctx,state,message:m,callback})
    if(r.kind!=='newState'||r.actionTaken!=='accept')return fail('unexpected commit rejected')
    if(r.senderLeafIndex!==ownerLeaf)fail('commit not from owner')
    wipe(r.consumed)
    const removed=r.newState.groupActiveState.kind==='removedFromGroup'
    if(!removed&&r.newState.groupContext.epoch!==state.groupContext.epoch+1n)fail('unexpected epoch')
    return save(w,r.newState,hash)
  }
  if(w.me===auth.admitter)fail('admitter applies its own commits locally')
  if(!verifyInvitePolicy(w.owner,auth.policy))fail('invalid delegated admit policy')
  const policy=auth.policy
  if(policy.room!==w.channel||policy.admitter!==auth.admitter)fail('delegated admit policy mismatch')
  const now=opts?.now??Date.now()
  if(Date.parse(policy.expiresAt)+CLOCK_SKEW*1000<now)fail('delegated admit invite expired')
  if(!publicKeyFromDid(auth.guest))fail('invalid guest id')
  if(policy.recipient&&policy.recipient!==auth.guest)fail('delegated admit recipient mismatch')
  if((w.usedInvites??[]).includes(inviteUse(policy,auth.guest)))fail('invite already used')
  if(w.used.includes(auth.keyPackageRef))fail('key package already used')
  if(leafOf(state.ratchetTree,auth.guest))fail('guest is already a member')
  const admitterLeaf=leafOf(state.ratchetTree,auth.admitter)
  if(!admitterLeaf||admitterLeaf.index===ownerLeaf)return fail('admitter is not an active non-owner member')
  const admitterIdx=admitterLeaf.index
  const sigOk=ed25519.verify(
    unb64(auth.admitterSig),
    delegatedAdmitAttestation(state.groupContext.groupId,state.groupContext.epoch+1n,unb64(auth.keyPackageRef),policy.inviteId,auth.guest),
    admitterLeaf.key,
  )
  if(!sigOk)return fail('delegated admit signature invalid')
  let addedKp:KeyPackage|undefined
  const callback:IncomingMessageCallback=incoming=>{
    if(incoming.kind!=='commit'||incoming.senderLeafIndex!==admitterIdx)return 'reject'
    if(incoming.proposals.length!==1)return 'reject'
    const p=incoming.proposals[0]
    if(p.senderLeafIndex!==admitterIdx||p.proposal.proposalType!==defaultProposalTypes.add)return 'reject'
    const kp=(p.proposal as {add:{keyPackage:KeyPackage}}).add.keyPackage
    if(identityOf(kp.leafNode.credential)!==auth.guest)return 'reject'
    addedKp=kp
    return 'accept'
  }
  const r=await processMessage({context:ctx,state,message:m,callback})
  if(r.kind!=='newState'||r.actionTaken!=='accept'||!addedKp)return fail('unexpected delegated commit rejected')
  if(r.senderLeafIndex!==admitterIdx)return fail('commit not from admitter')
  if(b64(await makeKeyPackageRef(addedKp,ctx.cipherSuite.hash))!==auth.keyPackageRef)fail('delegated commit key package ref mismatch')
  if(r.newState.groupContext.epoch!==state.groupContext.epoch+1n)fail('unexpected epoch')
  wipe(r.consumed)
  if(w.me===w.owner)committedEpochs.add(epochKey(state))
  return save({...w,used:[...w.used,auth.keyPackageRef],usedInvites:[...(w.usedInvites??[]),inviteUse(policy,auth.guest)]},r.newState,hash)
}

// ---------- detached signatures ----------
const SIGN_LABEL=enc.encode('xyz.tinycloud.courier/sign/v1\n')
export async function sign(me:Device,body:string):Promise<string>{
  if(typeof body!=='string')fail('body must be a string')
  const {seed}=deviceSecret(me)
  return wire('signature',ed25519.sign(concat(SIGN_LABEL,enc.encode(body)),seed))
}
export async function verify(id:string,body:string,signature:string):Promise<boolean>{
  try{
    const pub=publicKeyFromDid(id)
    if(!pub||typeof body!=='string')return false
    const sig=unwire('signature',signature)
    return sig.length===64&&ed25519.verify(sig,concat(SIGN_LABEL,enc.encode(body)),pub)
  }catch{return false}
}

// Internal transaction recovery only. Input must be the last durable state of the
// exclusively locked vault, before publication. Never rewind sendHigh.
// Only a state still tracked as spent is restored; one already evicted from the bounded FIFO stays refused
// by the epoch floor / send high-water (fail closed).
export async function restoreUnpublished(group:Group){
 let w:GroupSecret
 try{w=parseGroupSecret(group)}catch{return}
 const hash=await stateDigest(w)
 if(!spentStates.delete(hash))return
 const state=await decodeGroup(group,w)
 committedEpochs.delete(epochKey(state))
 setFloor(floorKey(w,state),state.groupContext.epoch,hash)
}
export function restoreUnpublishedDevice(before:Device,after:Device){
 if(before.id!==after.id)fail('device mismatch')
 const {s}=deviceSecret(before)
 const keep=new Set(deviceSecret(after).s.packages.map(p=>p.ref))
 for(const p of s.packages)if(!keep.has(p.ref))spentPackages.delete(p.ref)
}
