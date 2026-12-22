// State from older Courier versions. The vault of 0.15 is carried over once (`upgradeVault`); anything older is
// recognised only to say what to do next.
import {ed25519} from '@noble/curves/ed25519.js'
import {base64urlnopad} from '@scure/base'
import {canonicalAccount, didKeyOf, lastLink, validRoomId, type CapabilityProof} from './capability.js'
import {inviteIdFor, type InviteLink} from './invite.js'

export const OLD_VAULT_MESSAGE='This Courier profile is from an older Courier version. Run `courier connect --profile <name> --reset` to set it up again.'
export const STALE_REQUEST_MESSAGE="This connect request was started by an older Courier and can't be finished. Run `courier connect --profile <name> --reset` to start a new one."
/** The recovery line for a stored vault, or undefined when it is a current vault. */
export function legacyVaultMessage(raw:unknown,profile='<name>'):string|undefined{
  if(!raw||typeof raw!=='object')return undefined
  const v=(raw as {v?:unknown}).v
  if(typeof v==='number'&&v<5)return OLD_VAULT_MESSAGE.replace('<name>',profile)
  return undefined
}

// ---------- the vault of Courier 0.15 ----------
/** How a guest entry keeps the invite it joined with, to join again after losing its place without reading it again. */
export interface SavedInvite extends Omit<InviteLink,'inviteKey'|'metaKey'>{inviteKey:string;metaKey:string}
export const saveInvite=(l:InviteLink):SavedInvite=>({...l,inviteKey:base64urlnopad.encode(l.inviteKey),metaKey:base64urlnopad.encode(l.metaKey)})
export const loadInvite=(l:SavedInvite):InviteLink=>({...l,inviteKey:base64urlnopad.decode(l.inviteKey),metaKey:base64urlnopad.decode(l.metaKey)})
/** What a device keeps of an invite it made: the link, and the ticket's id at the node, which is what ends it. */
export interface SavedLink{url:string;ticketCid:string}
/** An invite turned off whose ticket the node still accepts, for the guests who joined before. */
export interface HeldTicket{cid:string;guests:string[]}

const isObj=(x:unknown):x is Record<string,unknown>=>!!x&&typeof x==='object'&&!Array.isArray(x)
/** The ticket's id, when the ticket is a delegation to the key of invite `inviteId`. */
async function ticketCidOf(ticket:unknown,inviteId:string):Promise<string>{
  const t=ticket as CapabilityProof
  if(!isObj(ticket)||typeof t.root!=='string'||!Array.isArray(t.hops)||!t.hops.length)throw new Error('no ticket')
  const last=await lastLink(t)
  if(inviteIdFor(last.audience)!==inviteId)throw new Error('another invite')
  return last.cid
}
/** Read a link as Courier 0.15 saved it. Undefined when it is not whole. */
async function readOldLink(url:unknown):Promise<{inviteId:string;ticketCid:string;link:InviteLink}|undefined>{
  try{
    const q=new URLSearchParams(new URL(url as string).hash.slice(1)), get=(k:string)=>q.get(k)??''
    const inviteKey=base64urlnopad.decode(get('inviteKey')), metaKey=base64urlnopad.decode(get('metaKey')), account=canonicalAccount(get('account')), room=get('room')
    if(q.get('v')!=='3'||inviteKey.length!==32||metaKey.length!==32||!account||!validRoomId(room)||!get('spaceId'))return undefined
    const inviteTicket=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(base64urlnopad.decode(get('inviteTicket')))) as CapabilityProof
    const inviteId=inviteIdFor(didKeyOf(ed25519.getPublicKey(inviteKey)))
    return {inviteId,ticketCid:await ticketCidOf(inviteTicket,inviteId),link:{v:4,account,room,spaceId:get('spaceId'),host:new URL(get('host')).origin,inviteKey,inviteTicket,metaKey}}
  }catch{return undefined}
}
/**
 * The vault of Courier 0.15 (v5) in today's shape (v6), as a new object: the given one is not changed and nothing is
 * stored. Invites whose saved link cannot be read are named in `unread`, to be turned off and reported.
 */
export async function upgradeVault(old:Record<string,unknown>):Promise<Record<string,unknown>>{
  const links:Record<string,SavedLink>={}, rooms:Record<string,unknown>={}, unread=new Set<string>()
  for(const [id,url] of Object.entries(isObj(old.links)?old.links:{})){
    const read=await readOldLink(url)
    if(read?.inviteId===id)links[id]={url:url as string,ticketCid:read.ticketCid}
    else unread.add(id)
  }
  for(const [id,room] of Object.entries(old.rooms as Record<string,Record<string,unknown>>)){
    const {url,holding,...rest}=room
    const held:Record<string,HeldTicket>={}
    for(const [inviteId,h] of Object.entries(isObj(holding)?holding:{})){
      const {ticket,guests}=(isObj(h)?h:{}) as {ticket?:unknown;guests?:string[]}
      try{held[inviteId]={cid:await ticketCidOf(ticket,inviteId),guests:[...guests!]}}catch{unread.add(inviteId)}
    }
    const joined=room.via==='invite'?await readOldLink(url):undefined
    rooms[id]={...rest,...(Object.keys(held).length?{holding:held}:{}),...(joined?.link.room===id?{invite:saveInvite(joined.link)}:{})}
  }
  return {...old,v:6,links,rooms,...(unread.size?{unread:[...unread]}:{})}
}
