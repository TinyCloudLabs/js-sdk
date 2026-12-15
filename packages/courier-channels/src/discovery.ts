import {ROOT} from './contract.js'
import {kvTransport} from './transport.js'
import {parseInvitation} from './engine.js'

export interface Candidate { id:string; invitation:string }

/** Owner-only. Show a device only after verifying its signature AND that
 * the invitation was published in that same device's approved queue. */
export async function pendingInvitations(service:unknown):Promise<Candidate[]>{
 const prefix=ROOT+'devices/'
 const kv=service as {list(opts:object):Promise<{ok:boolean;data:{keys:string[];truncated?:boolean;nextCursor?:string}}>}
 const transport=kvTransport(kv)
 const ids=new Set<string>()
 const cursors=new Set<string>()
 let cursor:string|undefined
 for(;;){
   const page=await kv.list({prefix,limit:1000,timeout:8000,...(cursor?{cursor}:{})})
   if(!page.ok)throw Error('Could not read agent invitations')
   for(const k of page.data.keys){
     if(!k.startsWith(prefix))continue
     const m=/^(did:key:z6Mk[1-9A-HJ-NP-Za-km-z]{44})\/out\/invite$/.exec(k.slice(prefix.length))
     if(m)ids.add(m[1])
   }
   if(!page.data.truncated)break
   cursor=page.data.nextCursor
   if(!cursor||cursors.has(cursor)||cursors.size>=100)throw Error('Incomplete agent listing')
   cursors.add(cursor)
 }
 const results:Candidate[]=[]
 for(const id of ids){
   if(await transport.read(prefix+id+'/in/000000000000')!==undefined)continue
   const raw=await transport.read(prefix+id+'/out/invite')
   if(!raw)continue
   try{
     if((await parseInvitation(raw)).id===id)results.push({id,invitation:raw})
   }catch{/* An invalid submission cannot prevent other devices appearing. */}
 }
 return results
}
