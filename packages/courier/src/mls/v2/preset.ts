// Courier permission presets. One approval grants everything a role needs, as plain manifest entries
// that OpenKey shows in words (no raw delegations to the user).
import {COURIER_SERVICE, type CourierAbility} from './capability.js'

export interface CourierPermission{service:string;space:string;path:string;actions:string[]}
/** The space Courier rooms live in. */
export const COURIER_SPACE='agents'
const KV_PREFIX='xyz.tinycloud.courier/'
const STORAGE:CourierPermission[]=[
  {service:'tinycloud.kv',space:COURIER_SPACE,path:KV_PREFIX,actions:['get','put','list','del','metadata']},
  {service:'tinycloud.hooks',space:COURIER_SPACE,path:`kv/${KV_PREFIX}`,actions:['subscribe']},
]
// Lets the approval end the access it handed out: an invite ticket, a guest's ticket, a removed device's grant.
const REVOKE:CourierPermission={service:'tinycloud.delegation',space:COURIER_SPACE,path:'',actions:['revoke']}
// `room.join` is what an invite link passes on: nodes only let a delegation hand out abilities it names.
const MANAGER_ABILITIES:CourierAbility[]=['room.create','room.admit','room.remove','invite.issue','agent.add','room.join']

/** Room Manager: the single signature `courier connect` asks for. Creates rooms, invites, admits and removes.
 * It posts as itself: only the person's own app holds `room.post`. */
export function roomManagerPermissions():CourierPermission[]{
  return [{service:COURIER_SERVICE,space:COURIER_SPACE,path:'rooms/',actions:[...MANAGER_ABILITIES]},...STORAGE,REVOKE]
}
/**
 * The Courier web app: one approval for posting as the person (`room.post`), managing and joining rooms, and
 * the storage and change notifications those rooms use, and ending the access it handed out.
 */
export function webAppPermissions():CourierPermission[]{
  return [
    {service:COURIER_SERVICE,space:COURIER_SPACE,path:'rooms/',actions:[...MANAGER_ABILITIES,'room.post']},
    ...STORAGE,
    REVOKE,
  ]
}
/** Least privilege for a helper that only creates rooms and invites people. */
export function inviterPermissions():CourierPermission[]{
  return [{service:COURIER_SERVICE,space:COURIER_SPACE,path:'rooms/',actions:['room.create','invite.issue','room.join']},...STORAGE]
}
