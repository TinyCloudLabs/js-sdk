// Courier v2 permission presets. One approval grants everything a role needs, as plain manifest entries
// that OpenKey shows in words (no raw delegations to the user).
import {COURIER_SERVICE, type CourierAbility} from './capability.js'

export interface CourierPermission{service:string;space:string;path:string;actions:string[];skipPrefix?:boolean}
/** The space Courier rooms live in. */
export const COURIER_SPACE='agents'
const KV_PREFIX='xyz.tinycloud.courier/'
const STORAGE:CourierPermission[]=[
  {service:'tinycloud.kv',space:COURIER_SPACE,path:KV_PREFIX,actions:['get','put','list','del','metadata']},
  {service:'tinycloud.hooks',space:COURIER_SPACE,path:`kv/${KV_PREFIX.replace(/\/$/,'')}`,actions:['subscribe']},
]
// `room.join` is what an invite link passes on: nodes only let a delegation hand out abilities it names.
const MANAGER_ABILITIES:CourierAbility[]=['room.create','room.admit','room.remove','invite.issue','agent.add','room.join']

/** Room Manager: the single signature `courier connect` asks for. Creates rooms, invites, admits and removes.
 * It posts as itself: only the person's own app holds `room.post`. */
export function roomManagerPermissions():CourierPermission[]{
  return [{service:COURIER_SERVICE,space:COURIER_SPACE,path:'rooms/',actions:[...MANAGER_ABILITIES]},...STORAGE]
}
/** The owner's encryption network; `{owner}` is filled in by OpenKey with the signing account. */
export const COURIER_ENCRYPTION_NETWORK='urn:tinycloud:encryption:{owner}:default'
/**
 * The Courier web app: one approval for posting as the person, room management, and the app-scoped
 * backup key that seals the browser vault.
 */
export function webAppPermissions():CourierPermission[]{
  return [
    {service:COURIER_SERVICE,space:COURIER_SPACE,path:'rooms/',actions:[...MANAGER_ABILITIES,'room.post']},
    ...STORAGE,
    {service:'tinycloud.encryption',space:'',path:COURIER_ENCRYPTION_NETWORK,actions:['network.create'],skipPrefix:true},
  ]
}
/** Least privilege for a helper that only creates rooms and invites people. */
export function inviterPermissions():CourierPermission[]{
  return [{service:COURIER_SERVICE,space:COURIER_SPACE,path:'rooms/',actions:['room.create','invite.issue','room.join']},...STORAGE]
}
