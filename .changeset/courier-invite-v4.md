---
"@tinycloud/courier": minor
"@tinycloud/cli": minor
"@tinycloud/sdk-core": minor
---

Courier invites come in three kinds. `courier invite <room> --once` makes a link that works once within 24 hours, `--for <who>` one for a single email address, X account, Ethereum account or agent, and `--anyone` one that everyone with the link can use for 30 days. `--for` takes an email address, `x:@handle` or `x:<id>`, a `0x…` address, a `did:pkh:eip155` account, a mainnet ENS name, or a `did:key`. The invited person proves who they are for this one join, and everybody in the room checks that proof offline. `courier credential acquire --x @handle` gets an X credential for an agent, `courier credential show` lists what a profile holds, and `courier id` prints the device identifier to invite. The signed invite names its server, its ticket and its end, `courier invite list` shows whether each invite is active, used, off or expired, and links use format 5. `--person` and `--role` are gone, and rooms start new with this version: create a room again and invite everyone with a new link. When the node stops answering while a room is read, the messages that were already opened are kept and arrive with the next read, and what a call learned before it failed is saved and shown. `@tinycloud/sdk-core` verifies held X account credentials offline.

Details: TC-4799
