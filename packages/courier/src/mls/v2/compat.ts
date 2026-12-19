// What an invite link says about itself before its `#`: the link format, and the first Courier and CLI releases that
// read it. Nothing here is secret, so a website or an agent can check it without touching the part after the `#`.
//   https://courier.tinycloud.xyz/join?format=3&courier=0.15.0&cli=1.27.0#…
/** The link format this Courier writes and reads, and the releases it first shipped in (a test keeps them true). */
export const LINK_FORMAT={format:3,courier:'0.15.0',cli:'1.27.0'} as const
export interface LinkMarker{format:number;courier:string;cli:string}
const VERSION=/^(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})$/

export const OLD_LINK_MESSAGE='This link is from an older Courier version, please ask for a new invite.'
/** The command that joins `<link>` with a CLI that reads it. */
export const joinCommand=(cli:string)=>`npx -y -p @tinycloud/cli@${cli} tinycloud courier join "<link>" --consent`
export const newerLinkMessage=(m:LinkMarker)=>`This invite needs @tinycloud/cli ${m.cli} or newer (Courier ${m.courier}). Run: ${joinCommand(m.cli)}`

export const linkMarkerQuery=(m:LinkMarker=LINK_FORMAT)=>`format=${m.format}&courier=${m.courier}&cli=${m.cli}`
/** The marker of a link, or undefined when it has none (a link from an older Courier) or it is malformed. */
export function linkMarker(raw:string):LinkMarker|undefined{
  let q:URLSearchParams
  try{q=new URL(raw.trim()).searchParams}catch{return undefined}
  const format=q.get('format')??'',courier=q.get('courier')??'',cli=q.get('cli')??''
  return /^[1-9]\d{0,3}$/.test(format)&&VERSION.test(courier)&&VERSION.test(cli)?{format:Number(format),courier,cli}:undefined
}
export function compareVersions(a:string,b:string):number{
  const x=a.split('-',1)[0]!.split('.').map(Number),y=b.split('-',1)[0]!.split('.').map(Number)
  for(let i=0;i<3;i++)if((x[i]??0)!==(y[i]??0))return (x[i]??0)<(y[i]??0)?-1:1
  return 0
}
/**
 * Why this Courier cannot use a link, from its marker alone: nothing is fetched and the part after the `#` is not read.
 * `installed` is the running Courier version; code that reads a format counts as at least that format's first release.
 */
export function linkProblem(raw:string,installed:string=LINK_FORMAT.courier):string|undefined{
  const m=linkMarker(raw)
  if(!m||m.format<LINK_FORMAT.format)return OLD_LINK_MESSAGE
  const mine=compareVersions(installed,LINK_FORMAT.courier)<0?LINK_FORMAT.courier:installed
  return m.format>LINK_FORMAT.format||compareVersions(m.courier,mine)>0?newerLinkMessage(m):undefined
}
