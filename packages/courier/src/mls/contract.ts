// Device id is the Ed25519 did:key of the signer. Roles come from the owner.
export interface Member {id:string; name:string; role:'human'|'agent'; paused:boolean}
/** One room is one MLS group. `members` are device ids; the owner device is always first. */
export interface Room {id:string; name:string; members:string[]}
export interface Post {id:string; room:string; sender:string; text:string; at:number; mentions:string[]; replyTo?:string; task?:{id:string; state:string; contextId:string; artifacts?:{name:string;text:string}[]}; a2a?:unknown}
/** `anyone`: a reusable link. `once`: for whoever uses it first, within 24 hours. `for`: one use, for one named recipient. */
export type InviteMode='anyone'|'once'|'for'
/** Who a `for` invite is for: an email address, an X account's permanent ID, a wallet as did:pkh, or a device's did:key. */
export interface InviteRecipient {kind:'email'|'x'|'wallet'|'did'; value:string}
/** `active`: it can be used. `used`: a one-time invite someone joined with. `off`: turned off. `expired`: its time is over. */
export type InviteState='active'|'used'|'off'|'expired'
/** `expiresAt` is when the link stops working. `label` is what this device calls the recipient; it is stored nowhere else. */
export interface CreatedInvite {inviteId:string; url:string; mode:InviteMode; recipient?:InviteRecipient; label?:string; expiresAt:string}
export interface InviteInfo {inviteId:string; room:string; mode:InviteMode; recipient?:InviteRecipient; label?:string; createdAt:string; expiresAt:string; joined:number; state:InviteState}
export interface Snapshot {me:string; members:Member[]; rooms:Room[]; messages:Post[]; connected:boolean; pending:number}
export interface Vault {
 load():Promise<string|undefined>;
 save(serialized:string):Promise<void>;
 close():void|Promise<void>;
}
export interface Transport {read(key:string):Promise<string|undefined>; create(key:string,value:string):Promise<void>; list(prefix:string):Promise<string[]>}
export const ROOT='xyz.tinycloud.courier/';
