---
"@tinycloud/cli": minor
---

`tinycloud setup --download` installs tinycloud-node v1.26.42, pinned with its checksums. With `--yes`, `tinycloud setup` downloads it when no tinycloud-node is installed, as the interactive prompt does by default; `--no-download` uses only a binary already installed or `--node-bin`.

`tinycloud node service status` reads `ActiveState` and `MainPID` from `systemctl` by name, so an active service reports `running: true` with its pid whatever order `systemctl` prints them in.

When a Linux machine has no user service manager, `tinycloud setup` runs the node as a background process and now says so: it stops when the machine restarts, and the result names the commands that switch it to a service (`sudo loginctl enable-linger <user>`, then `tinycloud node service install`). The same text is in the JSON output as `serviceNotice`, and `tinycloud node service status` suggests `tinycloud node service install` once user services are available.

`tinycloud node remote enable tailscale` takes `--https-port <port>` (default 443); the node's address includes the port. Before serving, it reads `tailscale serve status` and stops with a clear message, naming a free port, when another service already answers on that port. `tinycloud node remote disable` turns off only the port this node turned on. When the account may run `tailscale serve` only through sudo, the message gives the exact command.

Details: TC-4709, TC-4710, TC-4711, TC-4712
