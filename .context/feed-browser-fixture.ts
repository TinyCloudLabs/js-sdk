import { ProfileManager } from '../packages/cli/src/config/profiles';
import { readFileSync, writeFileSync } from 'node:fs';
const profile=await ProfileManager.getProfile('feed-wallet-owner');
if(profile.authMethod!=='local'||!profile.privateKey) throw new Error('Expected isolated synthetic local owner');
const manifest=JSON.parse(readFileSync('/tmp/tc2204-node-224dd.2tuglJ/owner-manifest.json','utf8'));
const fixture={synthetic:true,host:profile.host,privateKey:profile.privateKey,manifest};
writeFileSync('/home/tinycloud/github/tinycloud-dev/worktrees/tinychat/skgbafa/tc-2206-home-feed-loop/frontend/.context/feed-fixture.json',JSON.stringify(fixture),{mode:0o600});
console.log(JSON.stringify({synthetic:true,result:'browser fixture prepared',host:profile.host}));
