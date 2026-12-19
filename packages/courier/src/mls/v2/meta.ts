// Courier v2 room metadata. meta.json is the immutable, signed creation record; meta-enc.json holds the
// room name and roster encrypted under the room metaKey, so the node never sees names in cleartext.
import {ed25519} from '@noble/curves/ed25519.js'
import {base64urlnopad} from '@scure/base'
import {canonicalJson} from '../../canonical-json.js'
import {canonicalAccount, didKeyOf, ed25519KeyOfDid, validRoomId, verifyCapabilityProof, type CapabilityProof} from './capability.js'

const enc=new TextEncoder()
const dec=new TextDecoder('utf-8',{fatal:true})
const META_LABEL=enc.encode('xyz.tinycloud.courier/mls/v2/room-meta\n')
export const roomPrefix=(room:string)=>`xyz.tinycloud.courier/rooms/${room}/`
export const metaKeyPath=(room:string)=>`${roomPrefix(room)}meta.json`
export const metaEncKeyPath=(room:string)=>`${roomPrefix(room)}meta-enc.json`

export class MetaFailure extends Error {constructor(message:string){super(`room meta: ${message}`);this.name='MetaFailure'}}
const fail=(message:string):never=>{throw new MetaFailure(message)}

export interface RoomMeta{v:2;account:string;room:string;createdBy:string;at:number;proof:CapabilityProof;sig:string}
export interface RoomRosterEntry{did:string;name:string;role:'human'|'agent';account?:string}
export interface RoomDetails{v:2;room:string;name:string;roster:RoomRosterEntry[];at:number}
export interface SealedDetails{v:2;room:string;iv:string;ct:string}

export function newMetaKey(){return crypto.getRandomValues(new Uint8Array(32))}
const metaBytes=(m:Omit<RoomMeta,'sig'>)=>{const b=enc.encode(canonicalJson(m));const o=new Uint8Array(META_LABEL.length+b.length);o.set(META_LABEL);o.set(b,META_LABEL.length);return o}
export function signRoomMeta(seed:Uint8Array,f:{account:string;room:string;proof:CapabilityProof;at?:number}):RoomMeta{
  const body:Omit<RoomMeta,'sig'>={v:2,account:canonicalAccount(f.account)??fail('invalid account'),room:f.room,createdBy:didKeyOf(ed25519.getPublicKey(seed)),at:f.at??Date.now(),proof:f.proof}
  return {...body,sig:base64urlnopad.encode(ed25519.sign(metaBytes(body),seed))}
}
export async function verifyRoomMeta(raw:unknown,account:string,room:string):Promise<RoomMeta>{
  const m=raw as RoomMeta
  if(!m||m.v!==2||m.account!==canonicalAccount(account)||m.room!==room||!validRoomId(room)||!Number.isSafeInteger(m.at))fail('malformed room meta')
  const key=ed25519KeyOfDid(m.createdBy)??fail('malformed room meta')
  const {sig,...rest}=m
  let ok=false
  try{ok=ed25519.verify(base64urlnopad.decode(sig),metaBytes(rest),key)}catch{ok=false}
  if(!ok)fail('room meta signature does not verify')
  await verifyCapabilityProof(m.proof,{account:m.account,room,ability:'room.create',holder:m.createdBy,at:m.at})
  return m
}
async function aesKey(metaKey:Uint8Array){
  if(metaKey.length!==32)fail('metaKey must be 32 bytes')
  return crypto.subtle.importKey('raw',metaKey as BufferSource,'AES-GCM',false,['encrypt','decrypt'])
}
export async function sealDetails(metaKey:Uint8Array,d:RoomDetails):Promise<SealedDetails>{
  const iv=crypto.getRandomValues(new Uint8Array(12))
  const ct=new Uint8Array(await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:enc.encode(`xyz.tinycloud.courier/mls/v2/meta-enc\n${d.room}`)},await aesKey(metaKey),enc.encode(JSON.stringify(d))))
  return {v:2,room:d.room,iv:base64urlnopad.encode(iv),ct:base64urlnopad.encode(ct)}
}
export async function openDetails(metaKey:Uint8Array,s:SealedDetails,room:string):Promise<RoomDetails>{
  if(!s||s.v!==2||s.room!==room)fail('malformed sealed room details')
  let pt:ArrayBuffer
  try{pt=await crypto.subtle.decrypt({name:'AES-GCM',iv:base64urlnopad.decode(s.iv) as BufferSource,additionalData:enc.encode(`xyz.tinycloud.courier/mls/v2/meta-enc\n${room}`)},await aesKey(metaKey),base64urlnopad.decode(s.ct) as BufferSource)}
  catch{return fail('room details do not open with this key')}
  const d=JSON.parse(dec.decode(new Uint8Array(pt))) as RoomDetails
  if(d?.v!==2||d.room!==room||typeof d.name!=='string'||!Array.isArray(d.roster))fail('malformed room details')
  return d
}
