// From what a person types to who an invite is for. Runs once, before the invite is signed: the invite then names a
// permanent X account ID or a wallet address, and nothing here is asked again when someone joins.
import {ed25519} from '@noble/curves/ed25519.js'
import {sha256} from '@noble/hashes/sha2.js'
import {keccak_256} from '@noble/hashes/sha3.js'
import {base64urlnopad} from '@scure/base'
import {ens_normalize} from '@adraffy/ens-normalize'
import {toChecksumAddress} from '@tinycloud/sdk-core/held-credentials'
import {CourierError} from '../../errors.js'
import {canonicalDevice, canonicalEmail, canonicalWallet, canonicalXAccountId, isObj, type Recipient} from './recipient.js'

export type RecipientErrorCode=
  |'recipient-empty'|'recipient-unrecognised'|'recipient-ambiguous'|'recipient-invalid'
  |'x-handle-not-found'|'x-sign-in'|'x-account-limit'|'x-daily-limit'|'x-unavailable'
  |'ens-no-wallet'|'ens-unavailable'|'wallet-contract'
/** Why no recipient came out of what was typed. No invite is made then. */
export class RecipientError extends CourierError{
  declare readonly code:RecipientErrorCode
  /** When the service said so: how long to wait before trying again. */
  readonly retryAfterSeconds?:number
  constructor(code:RecipientErrorCode,message:string,options:ErrorOptions&{retryAfterSeconds?:number}={}){
    super(code,message,options)
    this.name='RecipientError'
    if(options.retryAfterSeconds!==undefined)this.retryAfterSeconds=options.retryAfterSeconds
  }
}
const no=(code:RecipientErrorCode,message:string,options?:ErrorOptions&{retryAfterSeconds?:number}):never=>{throw new RecipientError(code,message,options)}

// ---------- what was typed ----------
/** What a typed recipient is. A handle or a name still has to be looked up. */
export type RecipientInput=Recipient|{kind:'x-handle';handle:string}|{kind:'ens';name:string}
const HANDLE=/^[A-Za-z0-9_]{1,15}$/
const FORMS='Use an email address, @handle, x:<id>, a wallet address, name.eth or a did:key.'
function wallet(raw:string):Recipient{
  const address=raw.slice(raw.lastIndexOf(':')+1), hex=address.slice(2), value=canonicalWallet(raw)
  if(!value)return no('recipient-invalid','That is not a wallet address.')
  // Mixed case is a checksum: when it does not match, a character was mistyped.
  if(hex!==hex.toLowerCase()&&hex!==hex.toUpperCase()&&toChecksumAddress(address.toLowerCase())!==address)return no('recipient-invalid','That wallet address has a typo: its upper and lower case letters do not match. Copy it again.')
  return {kind:'wallet',value}
}
/** Read what a person typed. Nothing is fetched. Throws a `RecipientError`. */
export function parseRecipientInput(text:string):RecipientInput{
  const t=text.trim()
  if(!t)return no('recipient-empty',`Who is the invite for? ${FORMS}`)
  if(/^x:/i.test(t)||t.startsWith('@')){
    const rest=t.startsWith('@')?t:t.slice(2)
    if(/^[0-9]+$/.test(rest)){const value=canonicalXAccountId(rest);return value?{kind:'x',value}:no('recipient-invalid','That is not an X account ID.')}
    const handle=rest.replace(/^@/,'')
    return HANDLE.test(handle)?{kind:'x-handle',handle}:no('recipient-invalid','That is not an X handle. A handle has 1 to 15 letters, digits or underscores.')
  }
  if(/^[0-9]+$/.test(t))return no('recipient-ambiguous',`Digits alone can mean different things. For the X account with that ID, use x:${t}`)
  if(/^did:key:/i.test(t)){const value=canonicalDevice(t);return value?{kind:'did',value}:no('recipient-invalid','That is not a did:key of a Courier device. Ask for the output of `courier id`.')}
  if(/^did:pkh:|^0x/i.test(t))return wallet(t)
  if(t.includes('@')){const value=canonicalEmail(t);return value?{kind:'email',value}:no('recipient-invalid','That is not an email address.')}
  if(/\.eth$/i.test(t)){
    let name=''
    try{name=ens_normalize(t)}catch{/* not a name */}
    return name&&name.length<=255&&name.split('.').length>1?{kind:'ens',name}:no('recipient-invalid','That is not a valid .eth name.')
  }
  return no('recipient-unrecognised',`Courier does not know what that is. ${FORMS}`)
}

// ---------- the services ----------
/** Finds the account behind an X handle. */
export interface XHandleLookup{lookup(handle:string):Promise<{xAccountId:string;handle:string}>}
/** Reads Ethereum mainnet. `resolve` rejects a name that has no wallet, or that points to a contract. */
export interface WalletLookup{
  resolve(name:string):Promise<{address:string;name:string}>
  /** True when the address holds contract code. A wallet that delegates to code (EIP-7702) is still a wallet. */
  isContract(address:string):Promise<boolean>
}
/**
 * Who an invite is for, and the words for it. Only `recipient` goes into the invite. `label` is the handle or name that
 * was looked up, for this device's own list of invites.
 */
export interface ResolvedRecipient{recipient:Recipient;label?:string}
const contract=(what:string):never=>no('wallet-contract',`${what} is a contract, which cannot sign an invite proof. Ask for a personal wallet address, or use their email or X account.`)
/** Look up a typed recipient. Show the result to the person before making the invite from it; do not look it up again. */
export async function resolveRecipient(input:string|RecipientInput,services:{x?:XHandleLookup;wallet?:WalletLookup}={}):Promise<ResolvedRecipient>{
  const r=typeof input==='string'?parseRecipientInput(input):input
  if(r.kind==='x-handle'){
    if(!services.x)return no('x-unavailable','X handles cannot be looked up here. Use x:<id>, their email or their wallet.')
    const found=await services.x.lookup(r.handle), value=canonicalXAccountId(found.xAccountId)
    if(!value||!HANDLE.test(found.handle)||found.handle.toLowerCase()!==r.handle.toLowerCase())return no('x-handle-not-found',`No X account answers to @${r.handle}.`)
    return {recipient:{kind:'x',value},label:`@${found.handle}`}
  }
  if(r.kind==='ens'){
    if(!services.wallet)return no('ens-unavailable','Names cannot be looked up here. Use the wallet address.')
    const found=await services.wallet.resolve(r.name), value=canonicalWallet(found.address)
    return value?{recipient:{kind:'wallet',value},label:r.name}:no('ens-no-wallet',`${r.name} has no wallet address on Ethereum.`)
  }
  if(r.kind==='wallet'&&services.wallet){
    const address=r.value.slice(r.value.lastIndexOf(':')+1)
    // The address is already exact, so an unreachable service only means that nobody warns about a contract.
    if(await services.wallet.isContract(address).catch(()=>false))contract('That address')
  }
  return {recipient:{kind:r.kind,value:r.value}}
}

type Fetch=(url:string,init:RequestInit)=>Promise<Response>
const TIMEOUT_MS=15_000, MAX_REPLY=64*1024
async function postJson(fetcher:Fetch,url:string,body:unknown,headers:Record<string,string>={}):Promise<{status:number;body:Record<string,unknown>;retryAfterSeconds?:number}>{
  const res=await fetcher(url,{method:'POST',headers:{'content-type':'application/json',accept:'application/json',...headers},body:JSON.stringify(body),
    credentials:'omit',cache:'no-store',redirect:'error',signal:AbortSignal.timeout(TIMEOUT_MS)})
  const text=await res.text()
  if(text.length>MAX_REPLY)throw new Error('the reply is too long')
  const json=JSON.parse(text) as unknown
  if(!isObj(json))throw new Error('the reply is not an object')
  const wait=Number(res.headers.get('retry-after')??Number.NaN)
  return {status:res.status,body:json,...(Number.isSafeInteger(wait)&&wait>=0?{retryAfterSeconds:wait}:{})}
}

// ---------- X handles ----------
export const X_LOOKUP_ORIGIN='https://witness.credentials.org'
/** The session an account approved for this device: the message as it was signed, its signature, and the session key. */
export interface XLookupSession{siwe:string;signature:string;seed:Uint8Array}
const X_DOWN="X lookups aren't available right now. Try again in a moment, or use x:<id>, their email or their wallet."
const hex=(b:Uint8Array)=>Array.from(b,x=>x.toString(16).padStart(2,'0')).join('')
/**
 * The X handle lookup of the credential witness. It signs in with the session the account already approved, so nobody is
 * asked for anything; the token stays in memory and is good for handle lookups only.
 */
export function createXHandleLookup(o:{session:XLookupSession;fetch?:Fetch;origin?:string;now?:()=>number}):XHandleLookup{
  const fetcher=o.fetch??((u,i)=>fetch(u,i)), origin=o.origin??X_LOOKUP_ORIGIN, now=o.now??Date.now
  let token:Promise<{value:string;until:number}>|undefined
  const down=(cause?:unknown,retryAfterSeconds?:number):never=>no('x-unavailable',X_DOWN,{cause,...(retryAfterSeconds===undefined?{}:{retryAfterSeconds})})
  const call=async(path:string,body:unknown,headers?:Record<string,string>)=>{try{return await postJson(fetcher,origin+path,body,headers)}catch(e){return down(e)}}
  const signInAgain=(cause?:unknown):never=>no('x-sign-in','Looking up X handles needs a fresh approval of this account. Connect again, or use x:<id>, their email or their wallet.',{cause})
  async function signIn(retry=true):Promise<{value:string;until:number}>{
    const {siwe,signature,seed}=o.session
    const domain=/^(\S+) wants you to sign in with your Ethereum account:$/.exec(siwe.split('\n',1)[0]!)?.[1], address=siwe.split('\n')[1]??''
    if(!domain||!/^0x[0-9a-fA-F]{40}$/.test(address)||!/^Chain ID: 1$/m.test(siwe))return signInAgain()
    const accountDid=`did:pkh:eip155:1:${toChecksumAddress(address.toLowerCase())}`
    const challenge=await call('/v1/x/lookup/challenge',{accountDid})
    const {nonce}=challenge.body
    if(challenge.status!==200)return problem(challenge)
    if(typeof nonce!=='string'||!/^[0-9a-f]{32}$/.test(nonce)||challenge.body.accountDid!==accountDid)return down()
    const message=['opencredentials.x-lookup-session/v1',`domain: ${domain}`,`account: ${accountDid}`,`nonce: ${nonce}`,`siwe-sha256: ${hex(sha256(new TextEncoder().encode(siwe)))}`].join('\n')
    const session=await call('/v1/x/lookup/session',{accountDid,nonce,siwe,siweSignature:signature,sessionKeySignature:base64urlnopad.encode(ed25519.sign(new TextEncoder().encode(message),seed))})
    if(session.status===401&&session.body.error==='challenge_expired'&&retry)return signIn(false)
    if(session.status!==200)return problem(session)
    const until=Date.parse(String(session.body.expiresAt))
    if(typeof session.body.token!=='string'||!session.body.token||!Number.isFinite(until))return down()
    return {value:session.body.token,until}
  }
  function problem(r:{status:number;body:Record<string,unknown>;retryAfterSeconds?:number}):never{
    const wait=r.retryAfterSeconds===undefined?{}:{retryAfterSeconds:r.retryAfterSeconds}
    switch(r.body.error){
      case 'invalid_handle':return no('recipient-invalid','That is not an X handle. A handle has 1 to 15 letters, digits or underscores.')
      case 'x_handle_not_found':return no('x-handle-not-found','No X account has that handle. Check the spelling.')
      case 'account_limit_reached':return no('x-account-limit',"You've looked up many X handles in the last hour. Try again in an hour, or use x:<id>, their email or their wallet.",wait)
      case 'daily_limit_reached':return no('x-daily-limit','X lookups are used up for today. Try again tomorrow, or use x:<id>, their email or their wallet.',wait)
      case 'unauthenticated':return signInAgain()
      default:return down(undefined,r.retryAfterSeconds)
    }
  }
  const start=()=>{const next=token=signIn();next.catch(()=>{if(token===next)token=undefined});return next}
  const signedIn=async()=>{
    const held=token??start(), t=await held
    if(t.until>now()+5_000)return t.value
    if(token===held)token=undefined
    return (await (token??start())).value
  }
  return {
    async lookup(handle){
      const ask=async()=>call('/v1/x/lookup',{handle:`@${handle}`},{authorization:`Bearer ${await signedIn()}`})
      let r=await ask()
      // The token ended early: sign in once more.
      if(r.status===401){token=undefined;r=await ask()}
      if(r.status!==200)return problem(r)
      const xAccountId=canonicalXAccountId(r.body.xAccountId), found=r.body.handle
      if(!xAccountId||typeof found!=='string'||!HANDLE.test(found))return down()
      if(found.toLowerCase()!==handle.toLowerCase())return no('x-handle-not-found','No X account has that handle. Check the spelling.')
      return {xAccountId,handle:found}
    },
  }
}

// ---------- wallets and .eth names ----------
export const ETHEREUM_RPC='https://ethereum-rpc.publicnode.com'
const REGISTRY='0x00000000000c2e074ec69a0dfb2997ba6c7d2e1e'
const RESOLVER='0x0178b8bf', ADDR='0x3b3b57de'
const ENS_DOWN='Names cannot be looked up right now. Try again in a moment, or use the wallet address.'
function namehash(name:string):string{
  let node:Uint8Array=new Uint8Array(32)
  for(const l of name.split('.').reverse())node=keccak_256(new Uint8Array([...node,...keccak_256(new TextEncoder().encode(l))]))
  return hex(node)
}
class Reverted extends Error{}
/**
 * Reads names and code from Ethereum mainnet with plain JSON-RPC calls. A name counts only when its own resolver answers
 * from the chain: no address is ever fetched from a server that the name's owner chose.
 */
export function createWalletLookup(o:{fetch?:Fetch;rpcUrl?:string}={}):WalletLookup{
  const fetcher=o.fetch??((u,i)=>fetch(u,i)), url=o.rpcUrl??ETHEREUM_RPC
  let id=0, mainnet:Promise<void>|undefined
  async function rpc(method:string,params:unknown[]):Promise<string>{
    const {body}=await postJson(fetcher,url,{jsonrpc:'2.0',id:++id,method,params})
    if(isObj(body.error)){
      if(body.error.code===3||/revert/i.test(String(body.error.message)))throw new Reverted('the call was reverted')
      throw new Error('the call failed')
    }
    if(typeof body.result!=='string'||!/^0x[0-9a-fA-F]*$/.test(body.result))throw new Error('the reply is malformed')
    return body.result.toLowerCase()
  }
  const ready=()=>{
    const p=mainnet??=rpc('eth_chainId',[]).then(c=>{if(c!=='0x1')throw new Error('not Ethereum mainnet')})
    p.catch(()=>{if(mainnet===p)mainnet=undefined})
    return p
  }
  /** An address from a call that returns one, or undefined when there is none. */
  async function addressFrom(to:string,data:string):Promise<string|undefined>{
    const out=await rpc('eth_call',[{to,data},'latest'])
    if(out==='0x')return undefined
    if(!/^0x0{24}[0-9a-f]{40}$/.test(out))throw new Error('the reply is malformed')
    return /^0x0{64}$/.test(out)?undefined:`0x${out.slice(26)}`
  }
  const isContract=async(address:string)=>{
    await ready()
    const code=await rpc('eth_getCode',[address,'latest'])
    return code!=='0x'&&!/^0xef0100[0-9a-f]{40}$/.test(code)
  }
  return {
    isContract,
    async resolve(name){
      let address:string|undefined, code=false
      try{
        await ready()
        const node=namehash(name), resolver=await addressFrom(REGISTRY,RESOLVER+node)
        address=resolver&&await addressFrom(resolver,ADDR+node)
        code=!!address&&await isContract(address)
      }catch(cause){
        if(cause instanceof Reverted)address=undefined
        else return no('ens-unavailable',ENS_DOWN,{cause})
      }
      if(!address)return no('ens-no-wallet',`${name} has no wallet address on Ethereum.`)
      return code?contract(name):{address,name}
    },
  }
}
