// How a guest proves to be the person an invite names. Every member checks the proof on its own, offline, from
// the join record alone: no network, no clock but the join's signed time, and the same answer everywhere.
//
// A proof is made for one join. What it is bound to (`JoinBinding`) is the invite, the room, the joining device and the
// recipient; credential proofs are bound to the exact credential too:
//   wallet-signature                 the wallet signs `walletProofMessage`
//   tinycloud.email-proof/v1         a credential bound to a did:key: that key signs `holderBindingMessage`
//   tinycloud.x-verification/v2      the same
//   tinycloud.email-key-held/v1      the same
//   tinycloud.email-held/v1          a credential bound to a wallet account: the account signs a presentation (EIP-4361)
//   tinycloud.x-held/v1              for `PROOF_HOST` with `joinNonce` as its nonce and the credential's hash as its resource
//
// The pins below follow the credential issuer. The digest of a profile changes when the issuer changes what that profile
// accepts, for X the enabled verification methods, so a new digest here ships together with that change at the issuer.
import {ed25519} from '@noble/curves/ed25519.js'
import {secp256k1} from '@noble/curves/secp256k1.js'
import {sha256} from '@noble/hashes/sha2.js'
import {keccak_256} from '@noble/hashes/sha3.js'
import {base64urlnopad} from '@scure/base'
import {
  checkReturnedPresentation, EMAIL_HELD_ROW, EMAIL_KEY_HELD_ROW, parseIssuerSet, sdHash, selectDisclosures, verifyHeldEmailCredential,
  verifyHeldKeyEmailCredential, verifyHeldXCredential, X_HELD_ROW, type IssuerSet,
} from '@tinycloud/sdk-core/held-credentials'
import {CLOCK_SKEW_MS, didKeyOf, ed25519KeyOfDid} from './capability.js'
import {canonicalDevice, canonicalEmail, canonicalXAccountId, hasKeys, InviteFailure, isObj, type Recipient} from './recipient.js'

/** The site that asks an account to present a credential for a join. */
export const PROOF_HOST='courier.tinycloud.xyz'
/** Longest a presentation may be valid. */
export const PRESENTATION_LIFETIME_MS=3*60_000

export const ISSUED_CREDENTIALS=['tinycloud.email-proof/v1','tinycloud.x-verification/v2','tinycloud.email-key-held/v1'] as const
export const PRESENTED_CREDENTIALS=['tinycloud.email-held/v1','tinycloud.x-held/v1'] as const
/** Credentials bound to a did:key, and credentials bound to a wallet account. */
export type KeyCredentialType=typeof ISSUED_CREDENTIALS[number]
export type AccountCredentialType=typeof PRESENTED_CREDENTIALS[number]
export type CredentialType=KeyCredentialType|AccountCredentialType

export type ProofEvidence=
  |{type:'wallet-signature';signature:string}
  /** `credential` is the compact SD-JWT. `binding` is the holder key's signature over `holderBindingMessage`. */
  |{type:KeyCredentialType;credential:string;holder:string;binding:string}
  |{type:AccountCredentialType;credential:string;siwe:{message:string;signature:string}}
export interface RecipientProof{
  kind:'email'|'x'|'wallet'
  /** The recipient's value, exactly as the invite has it. */
  identifier:string
  evidence:ProofEvidence
}
/** What a proof is made for. Nothing in it can differ between making the proof and joining with it. */
export interface JoinBinding{inviteId:string;room:string;guest:string;recipient:Recipient}

/**
 * Checks one credential offline and returns the value it proves, in the recipient's written form, or throws. `holder` is
 * the did:key or account that made the proof, `at` the join's signed time (ms).
 */
export type CredentialVerifier=(input:{credential:string;holder:string;at:number})=>string
/** Replaces the built-in verifier of a credential type. */
export type RecipientVerifiers=Partial<Record<CredentialType,CredentialVerifier>>

const enc=new TextEncoder()
const dec=new TextDecoder('utf-8',{fatal:true})
const refuse=(message:string):never=>{throw new InviteFailure(message,'proof')}
const MAX_CREDENTIAL=16_384
const isKeyCredential=(t:unknown):t is KeyCredentialType=>(ISSUED_CREDENTIALS as readonly unknown[]).includes(t)
const isAccountCredential=(t:unknown):t is AccountCredentialType=>(PRESENTED_CREDENTIALS as readonly unknown[]).includes(t)
/** The kind of recipient a credential type proves, and the one claim that says so. */
const CLAIMS:Readonly<Record<CredentialType,{kind:'email'|'x';claim:'email'|'xAccountId'}>>={
  'tinycloud.email-proof/v1':{kind:'email',claim:'email'},
  'tinycloud.email-key-held/v1':{kind:'email',claim:'email'},
  'tinycloud.email-held/v1':{kind:'email',claim:'email'},
  'tinycloud.x-verification/v2':{kind:'x',claim:'xAccountId'},
  'tinycloud.x-held/v1':{kind:'x',claim:'xAccountId'},
}
const canonicalClaim=(claim:'email'|'xAccountId',v:unknown)=>claim==='email'?canonicalEmail(v):canonicalXAccountId(v)

// ---------- what gets signed ----------
const bindingLines=(b:JoinBinding)=>[b.inviteId,b.room,b.guest,b.recipient.kind,b.recipient.value]
/** The nonce of a presentation for this join: 64 hex characters. Pass it to OpenKey's `presentCredential`. */
export function joinNonce(b:JoinBinding):string{
  return Array.from(sha256(enc.encode(['xyz.tinycloud.courier/mls/v4/join-proof',...bindingLines(b)].join('\n'))),x=>x.toString(16).padStart(2,'0')).join('')
}
/** What the did:key that holds `credential` signs to use it for this join. */
export function holderBindingMessage(b:JoinBinding,credential:string):Uint8Array{
  return enc.encode(['xyz.tinycloud.courier/mls/v4/holder-binding',...bindingLines(b),sdHash(credential)].join('\n'))
}
/** What the wallet signs to join (EIP-191). It is shown to the person, so every line says what it is. */
export function walletProofMessage(b:JoinBinding):string{
  return ['Join a TinyCloud Courier room','','This proves the invite is for this wallet. It costs nothing and gives no access to the wallet.','',
    'Version: 4',`Invite: ${b.inviteId}`,`Room: ${b.room}`,`Device: ${b.guest}`,`Recipient kind: ${b.recipient.kind}`,`Recipient: ${b.recipient.value}`].join('\n')
}

// ---------- making a proof ----------
export function walletProof(b:JoinBinding,signature:string):RecipientProof{
  return {kind:'wallet',identifier:b.recipient.value,evidence:{type:'wallet-signature',signature}}
}
/** The profile a compact credential names, unverified. */
function profileOf(credential:string):string|undefined{
  try{const p=JSON.parse(dec.decode(base64urlnopad.decode(credential.split('~',1)[0]!.split('.')[1]!))) as unknown;return isObj(p)&&typeof p.profile==='string'?p.profile:undefined}catch{return undefined}
}
function forBinding(b:JoinBinding,type:CredentialType){
  const {kind,claim}=CLAIMS[type]
  if(b.recipient.kind!==kind)refuse(`this invite needs ${b.recipient.kind==='x'?'an X':`a ${b.recipient.kind}`} proof`)
  return {kind,claim}
}
/** True when `credential` shows `claim`, nothing else that its issuer said, and has nothing after it. */
function showsOnly(credential:string,claim:string):boolean{
  const [,...shown]=credential.split('~')
  try{const d=shown.length===2&&shown[1]===''?segment(shown[0]!):undefined;return Array.isArray(d)&&d[1]===claim}catch{return false}
}
const SHOWS_MORE='the credential must show who the invite is for, and nothing else'
/** A proof from a credential bound to a did:key: `holderSeed` is that key's seed. Discloses only the claim that is matched. */
export function credentialProof(b:JoinBinding,a:{credential:string;holderSeed:Uint8Array}):RecipientProof{
  const type=profileOf(a.credential)
  if(!isKeyCredential(type))return refuse('this credential cannot be used here')
  const {kind,claim}=forBinding(b,type)
  let credential:string
  try{credential=selectDisclosures(a.credential,[claim])}catch{return refuse('this credential is damaged')}
  return {kind,identifier:b.recipient.value,evidence:{type,credential,holder:didKeyOf(ed25519.getPublicKey(a.holderSeed)),binding:base64urlnopad.encode(ed25519.sign(holderBindingMessage(b,credential),a.holderSeed))}}
}
/** A proof from what a wallet account presented for `joinNonce(b)`: the `presentation` that `openkey.presentCredential()` returns.
 * Ask OpenKey to disclose only the claim of the recipient: `email` or `xAccountId`. */
export function presentedProof(b:JoinBinding,presentation:{sdJwt:string;siwe:{message:string;signature:string}}):RecipientProof{
  const type=profileOf(presentation.sdJwt)
  if(!isAccountCredential(type))return refuse('this credential cannot be used here')
  const {kind,claim}=forBinding(b,type)
  if(!showsOnly(presentation.sdJwt,claim))return refuse(SHOWS_MORE)
  return {kind,identifier:b.recipient.value,evidence:{type,credential:presentation.sdJwt,siwe:{message:presentation.siwe.message,signature:presentation.siwe.signature}}}
}

// ---------- the issuer's credentials ----------
/** One key of one issuer. */
export interface IssuerKey{issuer:string;kid:string;/** base64url Ed25519 public key. */publicKey:string}
export const CREDENTIAL_ISSUER:Readonly<IssuerKey>=Object.freeze({
  issuer:'did:web:issuer.credentials.org',
  kid:'did:web:issuer.credentials.org#controller',
  publicKey:'eEJI4xEobto4HtQ7Pg9R1vBOwcpfGRTlXDG5QfqLnGQ',
})
/** The exact type of a credential the issuer hands out for ten minutes. */
export interface IssuedProfile{profile:string;profileVersion:number;vct:string;descriptorDigest:string;claim:'email'|'xAccountId'}
export const EMAIL_PROOF_PROFILE:Readonly<IssuedProfile>=Object.freeze({
  profile:'tinycloud.email-proof/v1',profileVersion:1,vct:'opencredentials.email/v1',descriptorDigest:'1tg-qphmKBVtNwzVg9xyz-xxqt_xtMXAsQyXw46m8S0',claim:'email',
})
export const X_VERIFICATION_PROFILE:Readonly<IssuedProfile>=Object.freeze({
  profile:'tinycloud.x-verification/v2',profileVersion:1,vct:'opencredentials.x-verification/v2',descriptorDigest:'MjRPMmSezD9lcS1dmWgJCE-755fHwmy_g56nO0BQXxY',claim:'xAccountId',
})
const ISSUED_LIFETIME_SECONDS=600
const HOLDER_BINDING_DOMAIN='tinycloud.credentials/holder-binding/v1'
const segment=(raw:string):unknown=>JSON.parse(dec.decode(base64urlnopad.decode(raw)))

/** Checks a ten-minute credential against one issuer key and one exact profile. */
export function issuedCredentialVerifier(pin:IssuedProfile,key:IssuerKey=CREDENTIAL_ISSUER):CredentialVerifier{
  const publicKey=base64urlnopad.decode(key.publicKey)
  return({credential,holder,at})=>{
    const no=(why:string):never=>refuse(`credential ${why}`)
    const parts=credential.split('~')
    if(parts.length<2||parts.at(-1)!==''||parts.length>10||parts.slice(1,-1).some(d=>d===''))no('is malformed')
    const jwt=parts[0]!.split('.')
    if(jwt.length!==3)no('is malformed')
    const [h,p,s]=jwt as [string,string,string]
    let header:unknown,payload:unknown,signature:Uint8Array
    try{header=segment(h);payload=segment(p);signature=base64urlnopad.decode(s)}catch{return no('is malformed')}
    if(!isObj(header)||!hasKeys(header,['alg'],['typ','kid'])||header.alg!=='EdDSA'||(header.typ!==undefined&&header.typ!=='vc+sd-jwt')||(header.kid!==undefined&&header.kid!==key.kid))no('has an unknown header')
    let signed=false
    try{signed=signature.length===64&&ed25519.verify(signature,enc.encode(`${h}.${p}`),publicKey,{zip215:false})}catch{signed=false}
    if(!signed||!isObj(payload))return no('is not signed by its issuer')
    if(payload.iss!==key.issuer)no('is from another issuer')
    if(payload.profile!==pin.profile||payload.profileVersion!==pin.profileVersion||payload.vct!==pin.vct||payload.descriptorDigest!==pin.descriptorDigest)no('is of another type')
    const b=payload.holderBinding
    if(payload.sub!==holder||!isObj(b)||!hasKeys(b,['did','signingDomain'])||b.did!==holder||b.signingDomain!==HOLDER_BINDING_DOMAIN)no('belongs to another key')
    const {iat,nbf,exp}=payload as {iat:number;nbf:number;exp:number}
    if(![iat,nbf,exp].every(Number.isSafeInteger)||iat!==nbf||exp<=iat||exp-iat>ISSUED_LIFETIME_SECONDS)no('has a malformed window')
    if(at+CLOCK_SKEW_MS<nbf*1000)no('is not valid yet')
    if(at>=exp*1000)no('has expired')
    if(typeof payload.jti!=='string'||!payload.jti)no('has no id')
    const digests=payload._sd
    if(payload._sd_alg!=='sha-256'||!Array.isArray(digests)||new Set(digests).size!==digests.length)return no('has malformed claims')
    const claims=new Map<string,unknown>()
    for(const d of parts.slice(1,-1)){
      let x:unknown
      try{x=segment(d)}catch{return no('has malformed claims')}
      if(!digests.includes(base64urlnopad.encode(sha256(enc.encode(d))))||!Array.isArray(x)||x.length!==3||typeof x[0]!=='string'||typeof x[1]!=='string'||claims.has(x[1])||Object.hasOwn(payload,x[1]))return no('has malformed claims')
      claims.set(x[1],x[2])
    }
    return canonicalClaim(pin.claim,claims.get(pin.claim))??no(`does not disclose ${pin.claim}`)
  }
}

/** The held-credential policy for one issuer key. */
export function heldIssuerSet(key:Pick<IssuerKey,'publicKey'>=CREDENTIAL_ISSUER):IssuerSet{
  const {issuer,kid}=CREDENTIAL_ISSUER, rows=[EMAIL_HELD_ROW,EMAIL_KEY_HELD_ROW,X_HELD_ROW]
  return parseIssuerSet({format:'tinycloud.credentials-issuers/v1',version:1,issuers:[{
    issuerDid:issuer,kid,alg:'EdDSA',publicKey:key.publicKey,vcts:[...new Set(rows.map(r=>r.vct))],profiles:rows.map(r=>r.profile),
    notBefore:'2020-01-01T00:00:00Z',retiredAt:null,notAfter:null,
  }]},{didMethods:{issuer:['web']}})
}
/** Checks a held credential, which carries no profile digest: its row in the SDK is the pin. */
export function heldCredentialVerifier(type:'tinycloud.email-held/v1'|'tinycloud.x-held/v1'|'tinycloud.email-key-held/v1',issuerSet:IssuerSet=heldIssuerSet()):CredentialVerifier{
  const {claim}=CLAIMS[type]
  return({credential,holder,at})=>{
    const o={now:new Date(at),issuerSet,acceptedIssuers:[{issuerDid:CREDENTIAL_ISSUER.issuer,kid:CREDENTIAL_ISSUER.kid}],didMethods:{issuer:['web']}}
    const {claims}=type==='tinycloud.email-key-held/v1'?verifyHeldKeyEmailCredential(credential,{...o,holderDid:holder})
      :type==='tinycloud.email-held/v1'?verifyHeldEmailCredential(credential,{...o,owner:holder}):verifyHeldXCredential(credential,{...o,owner:holder})
    return canonicalClaim(claim,claims[claim])??refuse(`credential does not disclose ${claim}`)
  }
}
/** The verifiers every Courier ships with. */
export const RECIPIENT_VERIFIERS:Readonly<Record<CredentialType,CredentialVerifier>>=Object.freeze({
  'tinycloud.email-proof/v1':issuedCredentialVerifier(EMAIL_PROOF_PROFILE),
  'tinycloud.x-verification/v2':issuedCredentialVerifier(X_VERIFICATION_PROFILE),
  'tinycloud.email-key-held/v1':heldCredentialVerifier('tinycloud.email-key-held/v1'),
  'tinycloud.email-held/v1':heldCredentialVerifier('tinycloud.email-held/v1'),
  'tinycloud.x-held/v1':heldCredentialVerifier('tinycloud.x-held/v1'),
})

// ---------- checking a proof ----------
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
const siweField=(message:string,name:string)=>{const m=new RegExp(`^${name}: (.+)$`,'m').exec(message);return m?Date.parse(m[1]!):Number.NaN}
/** The account that presented `credential` for this join. */
function presenterOf(e:{credential:string;siwe:{message:string;signature:string}},b:JoinBinding,at:number):string{
  const address=e.siwe.message.split('\n')[1]??''
  if(!/^0x[0-9a-fA-F]{40}$/.test(address))return refuse('the credential was not presented by an account')
  const account=`did:pkh:eip155:1:${address}`
  try{checkReturnedPresentation({sdJwt:e.credential,siwe:e.siwe},{now:new Date(at),audience:PROOF_HOST,account})}
  catch(cause){return refuse(`the credential was not presented for this join (${(cause as Error).message})`)}
  // The message has passed a strict parse, so each field is there once.
  if(!e.siwe.message.split('\n').includes(`Nonce: ${joinNonce(b)}`))return refuse('the credential was presented for another join')
  const from=siweField(e.siwe.message,'Issued At'), to=siweField(e.siwe.message,'Expiration Time')
  if(!(from<=at&&at<to&&to-from<=PRESENTATION_LIFETIME_MS))return refuse('the confirmation is too old; confirm again')
  return account
}
/** Check that `proof` shows, at `at`, that the device in `b` belongs to the recipient in `b`. Throws an `InviteFailure` with code `proof`. */
export function checkRecipientProof(proof:unknown,b:JoinBinding,opts:{at:number;recipients?:RecipientVerifiers}):void{
  const {kind,value}=b.recipient
  if(!isObj(proof))return refuse(`invite needs ${kind==='email'?'an email':kind==='x'?'an X':'a wallet'} proof`)
  if(!hasKeys(proof,['kind','identifier','evidence'])||!isObj(proof.evidence))return refuse('malformed proof')
  if(proof.kind!==kind||proof.identifier!==value)return refuse(`proof is for a different ${kind==='email'?'address':kind==='x'?'X account':'wallet'}`)
  const e=proof.evidence as Record<string,unknown>
  if(e.type==='wallet-signature'){
    if(kind!=='wallet'||!hasKeys(e,['type','signature'])||typeof e.signature!=='string')return refuse('malformed wallet proof')
    if(recoverEip191(walletProofMessage(b),e.signature)!==value.slice(value.lastIndexOf(':')+1))refuse('wallet proof does not verify')
    return
  }
  const {type,credential}=e
  if((!isKeyCredential(type)&&!isAccountCredential(type))||CLAIMS[type].kind!==kind)return refuse('this kind of proof does not fit the invite')
  if(typeof credential!=='string'||credential.length>MAX_CREDENTIAL||!/^[\x21-\x7e]+$/.test(credential))return refuse('malformed credential')
  if(!showsOnly(credential,CLAIMS[type].claim))return refuse(SHOWS_MORE)
  let holder:string
  if(isKeyCredential(type)){
    if(!hasKeys(e,['type','credential','holder','binding'])||typeof e.binding!=='string'||!canonicalDevice(e.holder))return refuse('malformed proof')
    holder=e.holder as string
    let bound=false
    try{bound=ed25519.verify(base64urlnopad.decode(e.binding),holderBindingMessage(b,credential),ed25519KeyOfDid(holder)!,{zip215:false})}catch{bound=false}
    if(!bound)refuse('the credential is not bound to this join')
  }else{
    const siwe=e.siwe
    if(!hasKeys(e,['type','credential','siwe'])||!isObj(siwe)||!hasKeys(siwe,['message','signature'])||typeof siwe.message!=='string'||typeof siwe.signature!=='string')return refuse('malformed proof')
    holder=presenterOf({credential,siwe:{message:siwe.message,signature:siwe.signature}},b,opts.at)
  }
  let proven:string
  try{proven=(opts.recipients?.[type]??RECIPIENT_VERIFIERS[type])({credential,holder,at:opts.at})}
  catch(cause){if(cause instanceof InviteFailure)throw cause;return refuse(`credential does not verify (${(cause as Error).message})`)}
  if(proven!==value)refuse(`credential is for a different ${kind==='email'?'address':'X account'}`)
}
/** When a proof starts to count (ms): the start of its confirmation. Without one it counts at once: 0. */
export function proofStart(proof:RecipientProof|undefined):number{
  return proof&&'siwe' in proof.evidence?siweField(proof.evidence.siwe.message,'Issued At')||0:0
}
/** When a proof ends (ms): the earliest of its credential's end and its confirmation's end. A wallet signature has none. */
export function proofExpiry(proof:RecipientProof):number{
  const e=proof.evidence
  if(e.type==='wallet-signature')return Number.POSITIVE_INFINITY
  let end=Number.NEGATIVE_INFINITY
  try{const p=segment(e.credential.split('~',1)[0]!.split('.')[1]!);if(isObj(p)&&typeof p.exp==='number')end=p.exp*1000}catch{/* damaged: it has ended */}
  return 'siwe' in e?Math.min(end,siweField(e.siwe.message,'Expiration Time')||Number.NEGATIVE_INFINITY):end
}
