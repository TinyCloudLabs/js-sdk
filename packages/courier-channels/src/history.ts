import type {Post,Workspace} from './contract.js'
import type {Access} from './ports.js'

/** History is opt-in. The authenticated transport must bind the receiving
 * device to this account and protect the transfer end-to-end before use.
 * Its only input is a page of selected, display-only posts. No live MLS
 * state, tickets, credentials, signing keys or vault bytes leave the device.
 * Storage/recovery implementations are injected by trusted application code.
 */
export interface HistoryTransfer {
 readonly kind:'device-transfer'
 readonly account:string
 readonly recipient:string
 sendEncrypted(page:Readonly<{channel:string;posts:readonly Post[]}>):Promise<void>
}
export async function transferHistory(source:Pick<Workspace,'snapshot'>,access:Pick<Access,'authority'|'account'|'session'>,
  channel:string,ids:readonly string[],transport:HistoryTransfer):Promise<void>{
 if(access.session||transport.kind!=='device-transfer'||transport.account!==access.account||
  !/^did:key:z6Mk[1-9A-HJ-NP-Za-km-z]{44}$/.test(transport.recipient))throw Error('History transfer requires an authorized device')
 if(!ids.length||ids.length>100||new Set(ids).size!==ids.length)throw Error('Invalid history selection')
 const owner=await access.authority(),s=source.snapshot()
 if(owner!==s.me||!s.connected||!s.channels.some(c=>c.id===channel&&c.members.includes(s.me))||
   !s.members.some(m=>m.id===owner&&m.role==='human')||owner===transport.recipient)throw Error('Owner device required')
 const chosen=new Set(ids)
 const posts=s.messages.filter(m=>m.channel===channel&&chosen.has(m.id)).map(
  ({id,channel,sender,text,at,mentions,replyTo,task})=>({id,channel,sender,text,at,mentions,
   ...(replyTo&&chosen.has(replyTo)?{replyTo}:{}),
   ...(task?{task:{id:task.id,state:task.state,contextId:task.contextId,
    artifacts:task.artifacts?.map(({name,text})=>({name,text}))}}:{})}))
 if(posts.length!==ids.length)throw Error('History selection unavailable')
 await transport.sendEncrypted({channel,posts:structuredClone(posts)})
}
