---
"@tinycloud/cli": minor
---

When `tinycloud feed watch --once` ends with exit 0, a last line on stderr now says how many replies it handed over, that it has stopped and is no longer watching, and that the watch has to be started again for further replies. A reply counts when stdout, the `--runner` or the `--webhook` accepted it; the owner's direct messages count too. When the watch stopped early because a request to the node failed, the line says so. stdout and exit codes are unchanged.

Details: TC-4523
