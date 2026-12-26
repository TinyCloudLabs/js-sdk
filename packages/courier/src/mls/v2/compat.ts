// What an invite link says about itself before its `#`: the link format, and the first Courier and CLI releases that
// read it. Nothing here is secret, so a website or an agent can check it without touching the part after the `#`.
//   https://courier.tinycloud.xyz/join?format=5&courier=0.18.0&cli=1.30.0#…
/** The link format this Courier writes and reads, and the releases it first shipped in (a test keeps them true). */
export const LINK_FORMAT={format:5,courier:'0.18.0',cli:'1.30.0'} as const
/**
 * The room format this Courier writes and reads, in a room's creation record and in every commit. Rooms of another format
 * are not opened: they stay where they are, and a new room takes their place.
 */
export const ROOM_FORMAT=3
export interface LinkMarker{format:number;courier:string;cli:string}
const VERSION=/^(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})$/

export const OLD_LINK_MESSAGE='This link is from an older Courier version. Ask for a new invite.'
/** The command that joins the link in `INVITATION_URL` with a CLI that reads it (`latest` when the link names no newer CLI). */
export const joinCommand=(cli:string)=>`npx --prefix "$HOME" -y -p @tinycloud/cli@${cli} tinycloud courier join "$INVITATION_URL" --consent`
const RUN='Set INVITATION_URL to the invite link, then run:'
/**
 * The line for a link this Courier cannot read. It names the link's CLI only when that CLI is newer than the one
 * running (or, without one, than the first CLI that reads this format), so it never sends anyone to an older release.
 */
export function newerLinkMessage(m:LinkMarker,installedCli?:string):string{
  const running=installedCli!==undefined&&VERSION.test(installedCli.split('-',1)[0]!)?installedCli.split('-',1)[0]!:undefined
  const floor=running&&compareVersions(running,LINK_FORMAT.cli)>0?running:LINK_FORMAT.cli
  if(compareVersions(m.cli,floor)>0)return `This invite needs @tinycloud/cli ${m.cli} or newer (Courier ${m.courier}). ${RUN} ${joinCommand(m.cli)}`
  return `This invite needs a newer Courier. ${RUN} ${joinCommand('latest')}`
}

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
 * `installed` is the running Courier version and `installedCli` the running @tinycloud/cli version, when there is one;
 * code that reads a format counts as at least that format's first release.
 */
export function linkProblem(raw:string,installed:string=LINK_FORMAT.courier,installedCli?:string):string|undefined{
  const m=linkMarker(raw)
  if(!m||m.format<LINK_FORMAT.format)return OLD_LINK_MESSAGE
  const atLeast=(v:string,first:string)=>compareVersions(v,first)<0?first:v
  if(m.format>LINK_FORMAT.format||compareVersions(m.courier,atLeast(installed,LINK_FORMAT.courier))>0)return newerLinkMessage(m,installedCli)
  if(installedCli!==undefined&&VERSION.test(installedCli.split('-',1)[0]!)&&compareVersions(m.cli,atLeast(installedCli,LINK_FORMAT.cli))>0)return newerLinkMessage(m,installedCli)
  return undefined
}
