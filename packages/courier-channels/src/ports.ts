import type {Transport} from './contract.js'
export interface Ticket {cid:string;channel:string;subject:string;expires:number;wire:string}
export interface Access {
  // always authenticated owner account, lower case did:pkh:eip155:chain:address
  account:string
  // Agent session DID. Absent for owner.
  session?:string
  forget?(channel:string):void
  // owner-only. true = confirmed active on the host; false = confirmed inactive, expired or missing.
  // Throws on transient failures (callers must not renew on a throw). Agents throw.
  active(ticket:Ticket):Promise<boolean>
  // owner-only. Durable receipt returned only on verified activation. `replace` names the grant this one
  // supersedes for the same (channel, agent); it stays active until the caller revoke()s it after delivery.
  issue(channel:string,agent:string,session:string,prepared?:(ticket:Ticket)=>Promise<void>,resume?:Ticket,replace?:Ticket):Promise<Ticket>
  // owner-only. Confirmed revocation. Revoking a superseded grant never forgets its successor.
  revoke(ticket:Ticket):Promise<void>
  // agent-only. Authenticate and cache the exact signed grant for stream access. With `replace` (or a strictly
  // newer expiry) the channel's grant is swapped only once the successor is confirmed active; idempotent.
  accept(ticket:Ticket,agent:string,replace?:Ticket):Promise<void>
  // Only for authenticated owners. Create-once binding, or verify identical.
  bind(owner:string):Promise<void>
  // Both roles. Trusted fetch from owner's reserved path. Never from peer inputs.
  authority():Promise<string|undefined>
  // Narrow SDK KV service: owner session or scoped client for this channel.
  kv(channel:string):Promise<unknown>
}
export const STREAM='xyz.tinycloud.channels/streams/'
export const AUTH='xyz.tinycloud.channels/authority/owner'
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
  // change hints only. Return unsubscribe; never sole catch-up mechanism.
  listen?(hint:()=>void):()=>void
}
export type Connected=Transport & {access:Access;delivery:Delivery}
