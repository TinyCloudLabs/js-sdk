---
"@tinycloud/replica": patch
---

In multi-host mode, skip unstamped changes that lose to stamped entries instead of stopping the sync. A sync page that sends a change without an HLC stamp for a key that holds a stamped entry (stored, or earlier in the same page) now skips that change, applies the rest of the page and advances the cursor, so a host that does not stamp yet no longer stops sync from that host. The stamped entry wins in both the SQLite and IndexedDB stores. `SyncReport.skippedUnstamped` counts the skipped changes, and the new `onSkippedUnstamped` option is called at most once per page with the skipped keys. Single-host mode is unchanged: unstamped changes follow feed order.

Details: TC-503
