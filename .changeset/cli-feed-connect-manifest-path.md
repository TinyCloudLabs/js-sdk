---
"@tinycloud/cli": patch
---

`tinycloud feed connect` works again. A sign-in manifest path like `feed/` is now prefixed with the app id as `xyz.tinycloud.tinychat/feed/` (the SDK's rule, `<app id>/<path>`). 1.12.0 put the app id after the path's first segment (`feed/xyz.tinycloud.tinychat/`), so the owner's grant didn't cover the databases `feed connect` writes and it failed with `PERMISSION_DENIED` (HTTP 401, `tinycloud.sql/schema`). The same rule applies to every other path in an app manifest that doesn't set `skipPrefix`, and `tinycloud manifest resolve` prints those same paths. Its SQL database list now names each `tinycloud.sql` path that ends without a slash. An empty `app_id` is refused.

Upgrading: a manifest that spelled a nested path as `service-folder/path` and relied on the app id landing after the first segment must now write the full path with `skipPrefix: true`. A path of `feed/` or `home_feed` needs no change.

Details: TC-4514
