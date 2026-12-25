---
"@tinycloud/sdk-services": minor
"@tinycloud/sdk-core": minor
"@tinycloud/node-sdk": minor
"@tinycloud/web-sdk": minor
---

On a view made with `kv.withPrefix(...)`, `list({ path })` returns names that the same view can open. `kv.withPrefix("notes").list({ path: "sub" })` now returns `sub/k`; it used to return `k`, and `get("k")` found nothing.

Two cases still list names that don't open the listed value, as before: a view with an empty prefix (`""` or `"/"`), and a key that is exactly the view's prefix.

Upgrading: if your app adds the subfolder back to the listed names (`` `sub/${name}` ``), remove that step, or the subfolder appears twice. If your app shows names without the subfolder, cut it off for display. Listing a view without `path`, listing with `removePrefix: false`, and `kv.list({ path, removePrefix: true })` on a service that isn't a view are unchanged.

`listMatching` from `@tinycloud/sdk-core/kv-list-matching` returns the same keys as before, but only together with the SDK it was released with. If your app depends on `@tinycloud/sdk-core` directly, update both at once. Mixed versions return missing or wrong names on a view:

- An older `listMatching` on a view from this version misses keys, or repeats the subfolder: `sub/sub/k` instead of `sub/k`.
- This version's `listMatching` on an older view loses a repeated subfolder: `qa/x` instead of `qa/qa/x`.

Details: TC-2562
