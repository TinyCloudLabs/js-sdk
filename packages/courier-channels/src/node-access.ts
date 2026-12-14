import {agentAccessWith,type Activate} from './access.js'
import type {Access} from './ports.js'
const realActivate:Activate=async(node,d,o)=>{
  const {activateValidatedRuntimeDelegation}=await import('@tinycloud/node-sdk/core')
  return activateValidatedRuntimeDelegation(node as Parameters<typeof activateValidatedRuntimeDelegation>[0],d,o as Parameters<typeof activateValidatedRuntimeDelegation>[2])
}

export function agentAccess(node:unknown,kv:unknown,account:string,spaceId:string,session:string,agent:string,host:string,key:unknown,fresh?:()=>Promise<unknown>):Access{
  return agentAccessWith(realActivate,node,kv,account,spaceId,session,agent,host,key,fresh)
}
