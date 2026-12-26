---
"@tinycloud/sdk-services": minor
"@tinycloud/node-sdk": minor
"@tinycloud/web-sdk": minor
"@tinycloud/cli": minor
---

`kv.put` saves an object, array, number, boolean or `null` as `application/json`, so `kv.get` and `kv.batchGet` return the value you saved instead of its JSON text. `batchPut` already saved it that way. Strings and bytes are saved as before. An object saved with its own `contentType` now keeps that type; for a type such as `application/vnd.example+json`, `get` returns the object and `batchGet` of several keys returns its JSON text.

In the CLI, `data` in `tinycloud kv get <key> --json` is now a JSON value, not a string, for JSON saved with `tinycloud kv put <key> '<json>'` from this version on. `--raw` is unchanged.

If you use `@tinycloud/vfs`, upgrade it together with the SDK, to 0.2.22 or later. Earlier versions, including every 0.2.22 beta, fail to read a value saved as `application/json`, and one such value makes listing its whole folder fail with `unsupported file payload`. Old mounts already fail on objects saved from Bun; with the new SDK, they also fail on objects saved from Node. The new `@tinycloud/vfs` also reads values saved before, so you can upgrade the mounts first. Where you can't upgrade a mount, save the values it must read as text: `kv.put(key, JSON.stringify(value), { contentType: "text/plain" })`.

Upgrading:

- If your app parses the result itself, read the stored text and parse that: `const r = await kv.get(key, { raw: true })`, then `JSON.parse(r.data.data)`. `raw: true` works for `batchGet` too. Both return the same text for values saved before and after this release. A bare `JSON.parse(data)` now throws on newly saved objects.
- Don't decide by checking whether the result is a string. A saved `Date` or `URL` now comes back as a plain string, such as `2026-01-02T03:04:05.000Z`, and `JSON.parse` throws on it.
- Objects saved before this release read as they did until they are saved again. Saved from Node or a browser, they are text in `get` and `batchGet`. Saved from Bun, `get` returns the object and `batchGet` of several keys returns text.
- The type is stored with the value. Once a writer upgrades, readers on older SDK versions get objects for its new values too.
- Saving the same value again changes its type but not its ETag, so a reader that calls `get` with `ifNoneMatch` gets "not modified" and keeps the old string.
- If your tests use a fake `fetch`, the body of a `put` of an object is now a `Blob`, not a string. Read it with `await body.text()`.

Details: TC-1001
