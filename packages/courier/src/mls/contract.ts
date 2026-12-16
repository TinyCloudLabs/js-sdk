// Device id is the Ed25519 did:key of the signer. Roles come from the owner.
export interface Member {id:string; name:string; role:'human'|'agent'; paused:boolean}
export interface Channel {id:string; room:string; name:string; visibility:'room'|'private'; members:string[]}
export interface Post {id:string; channel:string; sender:string; text:string; at:number; mentions:string[]; replyTo?:string; task?:{id:string; state:string; contextId:string; artifacts?:{name:string;text:string}[]}; a2a?:unknown}
export interface CreatedInvite {inviteId:string; url:string; expiresAt:string; mode:'watcher'|'owner-online'}
export interface Snapshot {me:string; members:Member[]; channels:Channel[]; messages:Post[]; connected:boolean; pending:number}
export interface Workspace {
 pendingAgents?():Promise<{id:string;invitation:string}[]>;
 snapshot():Snapshot;
 subscribe(listener:(s:Snapshot)=>void):()=>void;
 addAgent(name:string, invitation:string):Promise<void>;
 removeAgent(id:string):Promise<void>;
 pause(id:string,paused:boolean):Promise<void>;
 createChannel(room:string,name:string,visibility:'room'|'private',members:string[]):Promise<string>;
 setMembers(channel:string,members:string[]):Promise<void>;
 setRoomMembers(room:string,members:string[]):Promise<void>;
 send(channel:string,text:string,mentions:string[],replyTo?:string,task?:Post['task'],a2a?:unknown):Promise<void>;
 createInvite?(channel:string,opts?:{admitter?:string;recipient?:string;ttlMs?:number;baseUrl?:string}):Promise<CreatedInvite>;
 importHistory?(archive:{channels:Channel[];messages:Post[]}):Promise<void>;
 refresh():Promise<void>;
 close():void;
}
export interface Vault {load():Promise<string|undefined>;save(serialized:string):Promise<void>;close():void}
export interface Transport {read(key:string):Promise<string|undefined>; create(key:string,value:string):Promise<void>; list(prefix:string):Promise<string[]>}
export const ROOT='xyz.tinycloud.courier/';
