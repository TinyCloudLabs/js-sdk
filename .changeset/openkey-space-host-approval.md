---
"@tinycloud/cli": minor
"@tinycloud/share-envelope": minor
---

`tinycloud space host <name>` (alias `space create`) now works for accounts that sign in with OpenKey. The CLI asks the storage server for its key for the space, then asks the owner to approve hosting through an OpenKey approval link. Once the owner approves, the CLI hands the signed delegation to the server and prints `{"spaceId","name","hosted":true,"server"}`. New options: `--server <url>` picks the storage server (default: the profile's server), and `--timeout <duration>` makes the command exit 8 with the pending link so an agent can send it to the owner and run the same command again to finish. A declined request exits 5 (`APPROVAL_REQUEST_DECLINED`). If the server's answer is lost, running the same command again sends the same approval; if that still does not show whether the server hosts the space, the command exits with `SPACE_HOST_UNCONFIRMED`, and the next run makes a new approval link that gives a definite answer. Local-key profiles host as before. The hint shown when an OpenKey owner's space is not hosted yet now points at this command.

`@tinycloud/share-envelope` adds the typed `space-host` approval request the CLI uses: `buildSpaceHostApprovalSpec` builds it from the space, the server address and the server's key, and `checkSpaceHostResultBinding` checks the answer. It needs an OpenKey that supports `space-host` requests.

Details: TC-4651
