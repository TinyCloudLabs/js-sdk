// AES-256-GCM over WebCrypto, as Courier stores ciphertext: a fresh 12-byte IV per seal and the 16-byte tag at the end of `ct`.
import {base64urlnopad} from '@scure/base'

export interface Sealed{iv:string;ct:string}
export async function gcmSeal(key:CryptoKey,plaintext:Uint8Array,aad:Uint8Array):Promise<Sealed>{
  const iv=crypto.getRandomValues(new Uint8Array(12))
  const ct=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:aad as BufferSource},key,plaintext as BufferSource)
  return {iv:base64urlnopad.encode(iv),ct:base64urlnopad.encode(new Uint8Array(ct))}
}
/** Rejects when the tag does not match the key, the IV, the ciphertext and `aad`. */
export async function gcmOpen(key:CryptoKey,s:Sealed,aad:Uint8Array):Promise<Uint8Array>{
  const iv=base64urlnopad.decode(s.iv)
  if(iv.length!==12)throw new Error('bad iv')
  return new Uint8Array(await crypto.subtle.decrypt({name:'AES-GCM',iv:iv as BufferSource,additionalData:aad as BufferSource},key,base64urlnopad.decode(s.ct) as BufferSource))
}
