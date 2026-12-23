// State from older Courier versions, and the saved form of an invite. Rooms made before the current room format are not
// carried over: a saved state of an older format keeps its device key and starts with no rooms.
import {base64urlnopad} from '@scure/base'
import type {InviteLink} from './invite.js'
import {isObj} from './recipient.js'

/** The format of the saved state. */
export const VAULT_FORMAT=7
export const OLD_VAULT_MESSAGE='This Courier profile is from an older Courier version. Run `courier connect --profile <name> --reset` to set it up again.'
export const STALE_REQUEST_MESSAGE="This connect request was started by an older Courier and can't be finished. Run `courier connect --profile <name> --reset` to start a new one."
/** The recovery line for a stored vault that cannot be used at all, or undefined. */
export function legacyVaultMessage(raw:unknown,profile='<name>'):string|undefined{
  if(!isObj(raw))return undefined
  return typeof raw.v==='number'&&raw.v<5?OLD_VAULT_MESSAGE.replace('<name>',profile):undefined
}
/** What to tell the person whose saved rooms are of an older format, or undefined when there were none. */
export function olderRoomsNotice(old:Record<string,unknown>):string|undefined{
  const names=Object.values(isObj(old.rooms)?old.rooms:{}).filter(r=>isObj(r)&&!r.removed).map(r=>`"${String((r as {name?:unknown}).name)}"`)
  if(!names.length)return undefined
  return `This Courier starts with new rooms. ${names.join(', ')} ${names.length===1?'was':'were'} made with an older version and ${names.length===1?'is':'are'} no longer listed. Create a new room and invite everyone again.`
}

/** How a guest entry keeps the invite it joined with, to join again after losing its place without reading it again. */
export interface SavedInvite extends Omit<InviteLink,'inviteKey'|'metaKey'>{inviteKey:string;metaKey:string}
export const saveInvite=(l:InviteLink):SavedInvite=>({...l,inviteKey:base64urlnopad.encode(l.inviteKey),metaKey:base64urlnopad.encode(l.metaKey)})
export const loadInvite=(l:SavedInvite):InviteLink=>({...l,inviteKey:base64urlnopad.decode(l.inviteKey),metaKey:base64urlnopad.decode(l.metaKey)})
/** An invite turned off whose ticket the node still accepts, for the guests who joined before. */
export interface HeldTicket{cid:string;guests:string[]}
