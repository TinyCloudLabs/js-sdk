// Who an invite is for. Each kind has exactly one written form, so everyone who reads an invite compares the
// same text: an email address in lower case, an X account's permanent numeric ID, a wallet on Ethereum mainnet, or the
// did:key of one device.
import {canonicalAccount, didKeyOf, ed25519KeyOfDid} from './capability.js'

export type RecipientKind='email'|'x'|'wallet'|'did'
export interface Recipient{kind:RecipientKind;value:string}

/**
 * `proof`: the proof is missing, ended or for someone else; another proof can still work. `expired`: the invite ended.
 * `newer`: the invite uses something this Courier does not know.
 */
export type InviteFailureCode='proof'|'expired'|'newer'
export class InviteFailure extends Error {constructor(message:string,readonly code?:InviteFailureCode){super(`invite: ${message}`);this.name='InviteFailure'}}

export const isObj=(x:unknown):x is Record<string,unknown>=>!!x&&typeof x==='object'&&!Array.isArray(x)
/** True when `x` has every key of `required`, and no key outside `required` and `optional`. */
export function hasKeys(x:Record<string,unknown>,required:readonly string[],optional:readonly string[]=[]):boolean{
  return required.every(k=>Object.hasOwn(x,k)&&x[k]!==undefined)&&Object.keys(x).every(k=>required.includes(k)||optional.includes(k))
}

const LOCAL=/^[a-z0-9!#$%&'*+\-/=?^_`{|}~]+(\.[a-z0-9!#$%&'*+\-/=?^_`{|}~]+)*$/
const DOMAIN_LABEL=/^[a-z0-9]([a-z0-9-]*[a-z0-9])?$/
/** The address in lower case, or undefined when it is not an ASCII address that a credential can name. */
export function canonicalEmail(raw:unknown):string|undefined{
  if(typeof raw!=='string')return undefined
  const v=raw.trim()
  if(v.length<3||v.length>254||!/^[\x21-\x7e]+$/.test(v))return undefined
  const lower=v.toLowerCase(), at=lower.lastIndexOf('@'), local=lower.slice(0,at), domain=lower.slice(at+1)
  if(at<1||local.length>64||local.startsWith('+')||!LOCAL.test(local)||!domain.includes('.')||domain.split('.').some(l=>l.length>63||!DOMAIN_LABEL.test(l)))return undefined
  return lower
}
/** An X account's permanent ID: 1 to 20 digits without a leading zero. Text always, never a number. */
export function canonicalXAccountId(raw:unknown):string|undefined{
  return typeof raw==='string'&&/^[1-9][0-9]{0,19}$/.test(raw)?raw:undefined
}
/**
 * The wallet as `did:pkh:eip155:1:0x<lower case>`. One address is the same wallet on every chain, so any chain is read
 * and mainnet is written. Undefined for anything else, and for the zero address.
 */
export function canonicalWallet(raw:unknown):string|undefined{
  const did=typeof raw==='string'&&/^0x[0-9a-fA-F]{40}$/.test(raw)?`did:pkh:eip155:1:${raw}`:raw
  const account=canonicalAccount(did)
  if(!account)return undefined
  const address=account.slice(account.lastIndexOf(':')+1)
  return /^0x0{40}$/.test(address)?undefined:`did:pkh:eip155:1:${address}`
}
/** A device's did:key in the one form its records are signed under. */
export function canonicalDevice(raw:unknown):string|undefined{
  const key=ed25519KeyOfDid(raw)
  return key&&didKeyOf(key)===raw?raw as string:undefined
}
const CANONICAL:Readonly<Record<RecipientKind,(raw:unknown)=>string|undefined>>={email:canonicalEmail,x:canonicalXAccountId,wallet:canonicalWallet,did:canonicalDevice}
export const isRecipientKind=(x:unknown):x is RecipientKind=>typeof x==='string'&&Object.hasOwn(CANONICAL,x)
/** The recipient of kind `kind`, in its one written form. */
export function recipientOf(kind:RecipientKind,raw:string):Recipient{
  const value=isRecipientKind(kind)?CANONICAL[kind](raw):undefined
  if(value===undefined)throw new InviteFailure('malformed invite recipient')
  return {kind,value}
}
/** True only for a recipient that already is in its one written form, with nothing else beside it. */
export function validRecipient(r:unknown):r is Recipient{
  return isObj(r)&&hasKeys(r,['kind','value'])&&isRecipientKind(r.kind)&&typeof r.value==='string'&&CANONICAL[r.kind](r.value)===r.value
}
/** `0x1234…abcd` */
export const shortAddress=(address:string)=>`${address.slice(0,6)}…${address.slice(-4)}`
/** What to call a recipient on screen when there is no label for it. Never an account ID or a wallet DID. */
export function describeRecipient(r:Recipient):string{
  if(r.kind==='email')return r.value
  if(r.kind==='x')return 'X account'
  if(r.kind==='wallet')return shortAddress(r.value.slice(r.value.lastIndexOf(':')+1))
  return `${r.value.slice(0,14)}…${r.value.slice(-4)}`
}
