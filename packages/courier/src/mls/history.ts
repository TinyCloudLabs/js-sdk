import type {Channel,Post,Workspace} from './contract.js'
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
export interface HistoryArchive {
 readonly v:1
 readonly kind:'courier-history-archive'
 readonly account:string
 readonly exportedAt:string
 readonly channels:Channel[]
 readonly messages:Post[]
}

const SECRET_KEYS=new Set(['secret','seed','jwk','privateKey','priv','delegation','delegationHeader','wire','claimKey','admitterTicket','claimTicket','client','requests','approvals','consumed','orders'])

function assertNoSecrets(value:unknown,depth=0):void{
 if(depth>32)throw Error('Archive nested too deeply')
 if(value===null||typeof value!=='object')return
 if(Array.isArray(value)){for(const item of value)assertNoSecrets(item,depth+1);return}
 for(const [k,v] of Object.entries(value as Record<string,unknown>)){
  if(SECRET_KEYS.has(k))throw Error(`Forbidden archive field: ${k}`)
  assertNoSecrets(v,depth+1)
 }
}

function projectDisplayPost(m:Post,validIds:Set<string>):Post{
 const a2a=m.a2a&&typeof m.a2a==='object'&&!Array.isArray(m.a2a)?(assertNoSecrets(m.a2a),structuredClone(m.a2a)):undefined
 return {
  id:m.id,channel:m.channel,sender:m.sender,text:m.text,at:m.at,mentions:[...m.mentions],
  ...(m.replyTo&&validIds.has(m.replyTo)?{replyTo:m.replyTo}:{}),
  ...(m.task?{task:{id:m.task.id,state:m.task.state,contextId:m.task.contextId,
   ...(m.task.artifacts?{artifacts:m.task.artifacts.map(({name,text})=>({name,text}))}:{})}}:{}),
  ...(a2a?{a2a}:{}),
 }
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
 const posts=s.messages.filter(m=>m.channel===channel&&chosen.has(m.id)).map(m=>projectDisplayPost(m,chosen))
 if(posts.length!==ids.length)throw Error('History selection unavailable')
 await transport.sendEncrypted({channel,posts:structuredClone(posts)})
}

/** Exports display-only channel metadata and posts for owner re-enrollment; zero keys, MLS state, tickets, or private me/ records. */
export async function exportHistoryArchive(
 source:Pick<Workspace,'snapshot'>,
 access:Pick<Access,'authority'|'account'|'session'>,
 opts:{channels?:readonly string[];limit?:number}={},
):Promise<HistoryArchive>{
 if(access.session)throw Error('Owner device required for history export')
 const owner=await access.authority(),s=source.snapshot()
 if(!owner||owner!==s.me)throw Error('Owner device required for history export')
 const limit=Math.min(Math.max(1,opts.limit??5000),5000)
 const filter=opts.channels?new Set(opts.channels):undefined
 const channels=s.channels.filter(c=>!filter||filter.has(c.id)).map(c=>({
  id:c.id,room:c.room,name:c.name,visibility:c.visibility,members:[...c.members],
 }))
 const chanIds=new Set(channels.map(c=>c.id))
 const rawMsgs=s.messages.filter(m=>chanIds.has(m.channel)).slice(-limit)
 const validIds=new Set(rawMsgs.map(m=>m.id))
 const messages=rawMsgs.map(m=>projectDisplayPost(m,validIds))
 return structuredClone({v:1,kind:'courier-history-archive',account:access.account,exportedAt:new Date().toISOString(),channels,messages})
}

/** Validates an imported display-only history archive against expected account, rejecting any secret/key material. */
export function importHistoryArchive(raw:unknown,expectedAccount:string):{channels:Channel[];messages:Post[]}{
 if(!raw||typeof raw!=='object'||Array.isArray(raw))throw Error('Invalid history archive')
 assertNoSecrets(raw)
 const r=raw as Partial<HistoryArchive>
 if(r.v!==1||r.kind!=='courier-history-archive'||typeof r.account!=='string'||r.account.toLowerCase()!==expectedAccount.toLowerCase()){
  throw Error('History archive account mismatch')
 }
 if(!Array.isArray(r.channels)||!Array.isArray(r.messages))throw Error('Malformed history archive')
 const channels:Channel[]=r.channels.map(c=>{
  if(!c||typeof c.id!=='string'||typeof c.room!=='string'||typeof c.name!=='string'||(c.visibility!=='room'&&c.visibility!=='private')||!Array.isArray(c.members)){
   throw Error('Malformed channel in history archive')
  }
  return {id:c.id,room:c.room,name:c.name,visibility:c.visibility,members:c.members.filter((m):m is string=>typeof m==='string')}
 })
 const messages:Post[]=r.messages.map(m=>{
  if(!m||typeof m.id!=='string'||typeof m.channel!=='string'||typeof m.sender!=='string'||typeof m.text!=='string'||!Number.isSafeInteger(m.at)||!Array.isArray(m.mentions)){
   throw Error('Malformed message in history archive')
  }
  return projectDisplayPost(m,new Set(r.messages!.map(x=>x?.id).filter((x):x is string=>typeof x==='string')))
 })
 return {channels,messages}
}
