---
"@tinycloud/courier": patch
---

`courier task --artifact` no longer publishes binary files as corrupted text. Each artifact must be UTF-8 text without NUL bytes and at most 4 MiB, and the task must stay within the 8 MiB task limit; otherwise the command fails before writing anything and points to `tinycloud share`. Artifact media types now follow the file extension (`.json` is `application/json`, unknown extensions are `text/plain`) instead of always `text/markdown`. A directory or a missing `--artifact` value is a usage error.

Details: TC-4595
