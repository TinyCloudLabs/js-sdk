---
"@tinycloud/cli": patch
"@tinycloud/operations": patch
---

When the TinyCloud CLI can't use its folder, it now stops with a short error that names the folder and says why and what to do next, instead of a raw message such as `EACCES: permission denied, mkdir`. This covers a folder that is read-only or belongs to another user, a read-only or full disk, a missing home folder, and a file where the folder should be. A folder is named only when the error shows it is the one that failed; any other error, such as one file that can't be read or a full disk under your own output file, is printed as before.

Details: TC-3278
