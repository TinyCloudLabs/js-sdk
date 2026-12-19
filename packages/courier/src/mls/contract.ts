// Device id is the Ed25519 did:key of the signer. Roles come from the owner.
export interface Member {id:string; name:string; role:'human'|'agent'; paused:boolean}
/** One room is one MLS group. `members` are device ids; the owner device is always first. */
export interface Room {id:string; name:string; members:string[]}
export interface Post {id:string; room:string; sender:string; asAccount?:string; text:string; at:number; mentions:string[]; replyTo?:string; task?:{id:string; state:string; contextId:string; artifacts?:{name:string;text:string}[]}; a2a?:unknown}
/** `anyone`: a reusable link, each guest is admitted separately. `person`: one use, bound to a verified email or wallet. */
export type InviteMode='anyone'|'person'
/** `expiresAt` is when the link stops working. */
export interface CreatedInvite {inviteId:string; url:string; mode:InviteMode; recipient?:string; expiresAt?:string}
export interface InviteInfo {inviteId:string; room:string; mode:InviteMode; recipient?:string; createdAt:string; expiresAt?:string; joined:number; active:boolean}
/** `superseded`: another device took over this workspace; it no longer sends (see the workspace `backup` option). */
export interface Snapshot {me:string; members:Member[]; rooms:Room[]; messages:Post[]; connected:boolean; pending:number; superseded?:boolean}
export interface Workspace {
 pendingAgents?():Promise<{id:string;invitation:string}[]>;
 snapshot():Snapshot;
 subscribe(listener:(s:Snapshot)=>void):()=>void;
 addAgent(name:string, invitation:string):Promise<void>;
 removeAgent(id:string):Promise<void>;
 pause(id:string,paused:boolean):Promise<void>;
 createRoom(name:string):Promise<string>;
 renameRoom?(room:string,name:string):Promise<void>;
 setMembers(room:string,members:string[]):Promise<void>;
 /** Sets which agents are in a room. People who joined through an invite link stay in. */
 setAgents?(room:string,agents:string[]):Promise<void>;
 send(room:string,text:string,mentions:string[],replyTo?:string,task?:Post['task'],a2a?:unknown):Promise<void>;
 createInvite?(room:string,opts?:{mode?:InviteMode;recipient?:string;role?:'human'|'agent';baseUrl?:string}):Promise<CreatedInvite>;
 listInvites?(room?:string):InviteInfo[];
 revokeInvite?(inviteId:string):Promise<void>;
 revokeDevice?(id:string,cid?:string):Promise<void>;
 importHistory?(archive:{rooms:Room[];messages:Post[]}):Promise<void>;
 refresh():Promise<void>;
 /** Stops the workspace. Resolves once its vault is closed (and, with backups, the last change is backed up). */
 close():void|Promise<void>;
}
export interface Vault {
 load():Promise<string|undefined>;
 save(serialized:string):Promise<void>;
 close():void|Promise<void>;
 /**
  * Optional: runs before anything is sent, with the state it is sent from when that is not saved yet. An error with
  * code `superseded` stops this workspace from sending.
  */
 beforePublish?(state?:string):Promise<void>;
 /** Optional: true once another device has taken over this workspace. */
 superseded?():boolean;
}
export interface Transport {read(key:string):Promise<string|undefined>; create(key:string,value:string):Promise<void>; list(prefix:string):Promise<string[]>}
export const ROOT='xyz.tinycloud.courier/';
