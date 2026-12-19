import {agentAccessWith,openClaimAccessWith,openInviteExternalAccessWith,type Activate,type NodeAccessHooksFactory} from './access.js'
import type {Access,HooksLike,Ticket} from './ports.js'
import type {PortableDelegation,TinyCloudSession} from '@tinycloud/node-sdk/core'

const realActivate:Activate=async(node,d,o)=>{
  const {activateValidatedRuntimeDelegation}=await import('@tinycloud/node-sdk/core')
  return activateValidatedRuntimeDelegation(node as Parameters<typeof activateValidatedRuntimeDelegation>[0],d,o as Parameters<typeof activateValidatedRuntimeDelegation>[2])
}

/** Creates an isolated DelegatedAccess HooksService using the agent's session key and channel/admitter delegation. */
export async function nodeDelegatedHooksFactory(key:{jwk:Record<string,unknown>},sessionDid:string):Promise<NodeAccessHooksFactory>{
  const {DelegatedAccess,NodeWasmBindings}=await import('@tinycloud/node-sdk')
  const wasm=new NodeWasmBindings()
  return {
    channelHooks(d:PortableDelegation,host:string):HooksLike{
      const session:TinyCloudSession={
        address:d.ownerAddress,
        chainId:d.chainId,
        sessionKey:JSON.stringify(key.jwk),
        spaceId:d.spaceId,
        delegationCid:d.cid,
        delegationHeader:d.delegationHeader,
        verificationMethod:sessionDid,
        jwk:key.jwk as never,
        siwe:'',
        signature:'',
      }
      return new DelegatedAccess(session,d,host,wasm.invoke,wasm.invokeAny).hooks as HooksLike
    },
  }
}

/** Lazy browser-safe wrapper so agentAccess() provides DelegatedAccess SSE hooks synchronously. */
export function defaultNodeHooksFactory(key:unknown,session:string):NodeAccessHooksFactory{
  let cached:Promise<NodeAccessHooksFactory>|undefined
  const load=()=>{
    const j=(key as {kty?:string;crv?:string;x?:string;d?:string}|undefined)
    if(!j||j.kty!=='OKP')return undefined
    return {
      channelHooks(d:PortableDelegation,h:string):HooksLike{
        return {
          async *subscribe(subscriptions,options){
            cached??=nodeDelegatedHooksFactory({jwk:j as Record<string,unknown>},`${session}#${session.slice(8)}`)
            const factory=await cached
            const inner=factory.channelHooks?.(d,h)
            if(!inner)return
            for await (const ev of inner.subscribe(subscriptions,options)) yield ev
          },
        }
      },
    }
  }
  return load()??{}
}

export function agentAccess(node:unknown,kv:unknown,account:string,spaceId:string,session:string,agent:string,host:string,key:unknown,fresh?:()=>Promise<unknown>,hooksFactory?:NodeAccessHooksFactory):Access{
  return agentAccessWith(realActivate,node,kv,account,spaceId,session,agent,host,key,fresh,hooksFactory??defaultNodeHooksFactory(key,session))
}

export async function claimAccess(
  node:unknown,
  ticket:Ticket,
  key:{jwk:Record<string,unknown>;did:string},
  o:{inviteId:string;account:string;spaceId:string;host:string},
){
  const hooks=await nodeDelegatedHooksFactory(key,`${key.did}#${key.did.slice(8)}`)
  return openClaimAccessWith(realActivate,node as Parameters<typeof openClaimAccessWith>[1],ticket,{
    inviteId:o.inviteId,
    claimDid:key.did,
    account:o.account,
    spaceId:o.spaceId,
    host:o.host,
    channelHooks:hooks.channelHooks,
  })
}

export async function inviteExternalAccess(
  node:unknown,
  ticket:Ticket,
  key:{jwk:Record<string,unknown>;did:string},
  o:{inviteId:string;channel:string;account:string;spaceId:string;host:string},
){
  const hooks=await nodeDelegatedHooksFactory(key,`${key.did}#${key.did.slice(8)}`)
  return openInviteExternalAccessWith(realActivate,node as Parameters<typeof openInviteExternalAccessWith>[1],ticket,{
    inviteId:o.inviteId,
    channel:o.channel,
    inviteDid:key.did,
    account:o.account,
    spaceId:o.spaceId,
    host:o.host,
    channelHooks:hooks.channelHooks,
  })
}
