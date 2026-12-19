import type {Transport} from './contract.js'
export interface Ticket {cid:string;channel:string;subject:string;expires:number;wire:string}
export interface HookEventLike {
  type:string;space:string;service:string;ability:string;path?:string;actor:string;epoch:string;eventIndex:number;timestamp:string
}
export interface HooksLike {
  subscribe(
    subscriptions:Array<{space:string;service:'kv';pathPrefix?:string;abilities?:string[]}>,
    options?:{ttlSeconds?:number;signal?:AbortSignal;onReady?:()=>void},
  ):AsyncIterable<HookEventLike>
}
export interface InviteGrantsRequest {
  inviteId:string;channel:string;expiresAt:string;claimDid:string;admitterSession?:string
}
export interface InviteExternalGrantsRequest {
  inviteId:string;channel:string;expiresAt:string;inviteDid:string
}
export interface AdmitterHandle {
  kv():Promise<unknown>
  hooks():Promise<HooksLike|undefined>
  issueGuestTicket(channel:string,guest:string,guestSession:string,expiresMs:number):Promise<Ticket>
}
export interface Access {
  // always authenticated owner account, lower case did:pkh:eip155:chain:address
  account:string
  // Space ID (optional on legacy fixtures, set on live access adapters)
  spaceId?:string
  // Node origin host URL (set on live access adapters so invite links carry the matching host)
  readonly host?:string
  // Agent session DID. Absent for owner.
  session?:string
  // Wallet-rooted CapabilityProof for this device (v2).
  capabilityProof?(signerDid?:string):import('./capabilities.js').CapabilityProof|undefined
  forget?(channel:string):void
  channelSpaceId?(channel:string):string|undefined
  // owner-only. true = confirmed active on the host; false = confirmed inactive, expired or missing.
  // Throws on transient failures (callers must not renew on a throw). Agents throw.
  active(ticket:Ticket):Promise<boolean>
  // owner-only. Durable receipt returned only on verified activation. `replace` names the grant this one
  // supersedes for the same (channel, agent); it stays active until the caller revoke()s it after delivery.
  issue(channel:string,agent:string,session:string,prepared?:(ticket:Ticket)=>Promise<void>,resume?:Ticket,replace?:Ticket):Promise<Ticket>
  // owner-only. Mint single-use invite claim ticket and optional per-invite sub-delegatable admitter ticket.
  issueInviteGrants?(req:InviteGrantsRequest):Promise<{claimTicket:Ticket;admitterTicket?:Ticket}>
  // v2 manager/owner. Mint a room-scoped, sub-delegatable invite ticket for offline External Commit joins.
  issueInviteExternalGrant?(req:InviteExternalGrantsRequest):Promise<Ticket>
  // v2: revoke an arbitrary delegation CID on the node (Layer 1 immediate block).
  revokeDelegation?(cid:string):Promise<void>
  // owner-only. Confirmed revocation. Revoking a superseded grant never forgets its successor.
  revoke(ticket:Ticket):Promise<void>
  // owner-only. Confirmed revocation of an invite claim or admitter grant with exact scope verification.
  revokeInviteGrant?(ticket:Ticket,kind:'admitter'|'claim',inviteId:string):Promise<void>
  // agent-only. Authenticate and cache the exact signed grant for stream access. With `replace` (or a strictly
  // newer expiry) the channel's grant is swapped only once the successor is confirmed active; idempotent.
  accept(ticket:Ticket,agent:string,replace?:Ticket):Promise<void>
  // agent-only. Activate a single-use per-invite admitter ticket on an isolated client for sub-delegation.
  openAdmitter?(ticket:Ticket,inviteId:string,channel:string):Promise<AdmitterHandle>
  // Only for authenticated owners. Create-once binding, or verify identical.
  bind(owner:string):Promise<void>
  // Explicit owner re-enrollment: writes versioned v2 authority record. Never silent.
  rebind?(owner:string):Promise<void>
  // Both roles. Trusted fetch from owner's reserved path. Never from peer inputs.
  authority():Promise<string|undefined>
  // Narrow SDK KV service: owner session or scoped client for this channel.
  kv(channel:string):Promise<unknown>
  // Scoped SSE hooks service for a channel (or undefined when running without live hooks).
  hooks?(channel:string):Promise<HooksLike|undefined>
  // Main session SSE hooks (e.g. for agent device inbox), if supported by runtime.
  sessionHooks?():HooksLike|undefined
}
export const STREAM='xyz.tinycloud.courier/streams/'
export const ROOMS='xyz.tinycloud.courier/rooms/'
export const REVOCATIONS='xyz.tinycloud.courier/revocations/'
export const AUTH='xyz.tinycloud.courier/authority/owner'
export const INVITES='xyz.tinycloud.courier/invites/'
export interface Cursor { seen:Record<string,number>; token?:string; holes?:Record<string,number[]>; [key:string]:unknown }
export interface LogItem {key:string;sender:string;epoch:number;seq:number;value:string}
export interface Delivery {
  // An owner-owned epoch marker fences writers before the last old-epoch drain.
  fence(channel:string,epoch:number,owner:string):Promise<void>
  closed(channel:string,epoch:number,owner:string):Promise<boolean>
  // exact immutable conditional create with lost-ack reconciliation
  append(channel:string,epoch:number,sender:string,seq:number,value:string):Promise<void>
  // drain current epoch in sender sequence, bounded. Only advance state in supplied cursor
  // AFTER visit succeeds. false=skip corrupt data record. Network errors retry. Fresh cursor {seen:{}}.
  drain(channel:string,epoch:number,senders:string[],cursor:Cursor,visit:(item:LogItem)=>Promise<boolean>):Promise<void>
  // Real-time change hints (SSE with polling fallback). Return unsubscribe; never sole catch-up mechanism.
  listen?(hint:()=>void,channels?:()=>Iterable<string>):()=>void
}
export type Connected=Transport & {access:Access;delivery:Delivery}
