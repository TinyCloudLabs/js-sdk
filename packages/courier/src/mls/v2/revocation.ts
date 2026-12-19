// Courier v2 revocation tombstones. Node revocation (revokeDelegation) stops a delegation at the node at once;
// the tombstone lets every room member verify the revocation offline, because node status is issuer-private.
import {ed25519} from '@noble/curves/ed25519.js'
import {base64urlnopad} from '@scure/base'
import {canonicalJson} from '../../canonical-json.js'
import {canonicalAccount, didKeyOf, ed25519KeyOfDid, verifyCapabilityProof, type CapabilityProof} from './capability.js'

const enc=new TextEncoder()
const LABEL=enc.encode('xyz.tinycloud.courier/mls/v2/revocation\n')
export const REVOCATIONS='xyz.tinycloud.courier/revocations/'
export const revocationKey=(cid:string)=>`${REVOCATIONS}${cid}.json`
const CID=/^b[a-z2-7]{20,120}$/

export class RevocationFailure extends Error {constructor(message:string){super(`revocation: ${message}`);this.name='RevocationFailure'}}
const fail=(message:string):never=>{throw new RevocationFailure(message)}

export interface Tombstone{v:1;account:string;room:string;cid:string;at:number;by:string;proof:CapabilityProof;sig:string}
const bytes=(t:Omit<Tombstone,'sig'>)=>{const b=enc.encode(canonicalJson(t));const o=new Uint8Array(LABEL.length+b.length);o.set(LABEL);o.set(b,LABEL.length);return o}

/** Sign a tombstone for `cid` under a room.remove proof held by `seed`. */
export function signTombstone(seed:Uint8Array,f:{account:string;room:string;cid:string;proof:CapabilityProof;at?:number}):Tombstone{
  if(!CID.test(f.cid))fail('malformed delegation id')
  const body:Omit<Tombstone,'sig'>={v:1,account:canonicalAccount(f.account)??fail('invalid account'),room:f.room,cid:f.cid,at:f.at??Date.now(),by:didKeyOf(ed25519.getPublicKey(seed)),proof:f.proof}
  return {...body,sig:base64urlnopad.encode(ed25519.sign(bytes(body),seed))}
}
export async function verifyTombstone(raw:unknown,account:string):Promise<Tombstone>{
  const t=raw as Tombstone
  if(!t||t.v!==1||t.account!==canonicalAccount(account)||typeof t.cid!=='string'||!CID.test(t.cid)||!Number.isSafeInteger(t.at))fail('malformed tombstone')
  const key=ed25519KeyOfDid(t.by)??fail('malformed tombstone')
  const {sig,...rest}=t
  let ok=false
  try{ok=ed25519.verify(base64urlnopad.decode(sig),bytes(rest),key)}catch{ok=false}
  if(!ok)fail('tombstone signature does not verify')
  await verifyCapabilityProof(t.proof,{account:t.account,room:t.room,ability:'room.remove',holder:t.by,at:t.at})
  return t
}
/** Fold verified tombstones into the revoked set used by capability checks (earliest time wins). */
export function revokedSet(tombstones:Tombstone[]):Map<string,number>{
  const out=new Map<string,number>()
  for(const t of tombstones){const prev=out.get(t.cid);if(prev===undefined||t.at<prev)out.set(t.cid,t.at)}
  return out
}
