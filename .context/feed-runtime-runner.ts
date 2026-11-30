import {mkdirSync,openSync,writeFileSync,fsyncSync,closeSync} from 'node:fs';
import {newFeedResponseSchema} from '../packages/sdk-services/src/feed';
const root='/tmp/tc2204-node-224dd.2tuglJ';
const raw:unknown=JSON.parse(await Bun.stdin.text());
const response=newFeedResponseSchema.parse(raw);
if(!/^[0-9a-f-]{36}$/.test(response.responseId)||response.cardId!=='76ad8e44-47c1-4cca-9708-4bcf04878c6f'||response.revision!==1||response.issuanceId!=='e09fcc2c-dbce-4ba4-9dce-506eec116567')throw new Error('Unexpected rehearsal response identity');
mkdirSync(`${root}/runtime-inbox`,{recursive:true,mode:0o700});
function durable(path:string,content:string){const fd=openSync(path,'w',0o600);try{writeFileSync(fd,content);fsyncSync(fd);}finally{closeSync(fd);}}
const requestPath=`${root}/runtime-inbox/${response.responseId}.json`;
durable(requestPath,JSON.stringify(raw));
const promptPath=`${root}/runtime-inbox/${response.responseId}.prompt`;
durable(promptPath,`ACTUAL FEED RUNTIME HANDOFF, not product source work. Parent224dd authorized this synthetic local-node reversible action. Read full durable response JSON from ${requestPath}; full card/revision/issuance must match ${response.cardId}/1/${response.issuanceId}. If choiceId=create, publish acknowledgement using actual built CLI, create/fsync ONE disposable filesystem marker ${root}/effects/${response.responseId} atomically with exclusive create; existing identical marker means deduplicate, never rewrite it. Then publish succeeded handling outcome with actual marker path. If choice=skip, acknowledge+publish succeeded with skipped result, no marker. Use handling IDs responseId+:ack and responseId+:outcome, full response/card/revision/issuance, current createdAt, phase acknowledged|succeeded|failed, detail object. Write these real JSON payloads locally and run: env TC_HOME=${root}/cli-home bun packages/cli/dist/index.js --profile feed-agent feed handling --agent fixture --file PATH, cwd /home/tinycloud/github/tinycloud-dev/worktrees/js-sdk/skgbafa/tc-2205-home-feed-loop. These are synthetic test grants already imported. No source edits, production data/grants/liveboard, service changes, new worker, or checks. This actual external agent MUST perform the effect, not merely describe it; report real response ID, marker existence and published handling receipts to parent. Crash/uncertain delivery is not exactly-once; do not invent receipt. Full request was persisted before this message. Use your actual tools now.`);
const child=Bun.spawn(['paseo','send','af0dc7d7-34f9-4e2f-add5-fb3d9089f8d3','--prompt-file',promptPath,'--no-wait','--json'],{stdout:'pipe',stderr:'pipe'});
const [stdout,stderr,status]=await Promise.all([new Response(child.stdout).text(),new Response(child.stderr).text(),child.exited]);
if(status!==0){console.error(stderr);process.exit(1);}
durable(`${root}/runtime-inbox/${response.responseId}.accepted.json`,JSON.stringify({responseId:response.responseId,runtime:'af0dc7d7-34f9-4e2f-add5-fb3d9089f8d3',stdout}));
const dir=openSync(`${root}/runtime-inbox`,'r');try{fsyncSync(dir);}finally{closeSync(dir);}
console.log(JSON.stringify({responseId:response.responseId,runtimeAccepted:true}));
