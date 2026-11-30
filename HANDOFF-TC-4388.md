# HANDOFF TC-4388 (builder e1b4bad6 -> js-sdk lead 28bf5121)

Status: STOPPED by Naomi's 19:32Z ruling. No SDK origin change now, no 3.16.1. TC-4388 is P2, end state (A): tinychat #794 reaches a store build, then the SDK trusts exactly that pair. Never trust localhost origins.
Worktree /var/tmp/tc4388, branch lead/tc-4388-one-app-origins, base master fe781c28aca8. NOTHING edited, committed or pushed. No OpenKey change, no OpenKey worktree made. This file is untracked.

## 1. Evidence (checked 2026-11-25)

### Shipped phone apps run on localhost origins
- tinychat #794 (TC-3045, "Phone apps serve from their own WebView origin (app.tinycloud.one)"): OPEN, isDraft true, mergedAt null, head 483d839fabb5, updatedAt 2026-11-21T18:22Z. `git merge-base --is-ancestor 483d839fa origin/main` = not in main.
- tinychat origin/main (b56f410da) `mobile/capacitor.config.ts`: `server` exists only inside `...(devServerUrl && {...})` (line ~47). No hostname, androidScheme, iosScheme.
- origin/main `mobile/README.md` lines 191-194, 216, 495: release builds use Capacitor's fixed origins `https://localhost` (Android) and `capacitor://localhost` (iOS).
- Release workflows: `.github/workflows/ios-testflight.yml` and `mobile-release-android.yml` are workflow_dispatch from main only (environment `ios-release` allows main only). Last ios-testflight dispatches all on `main` (2026-11-20 .. 2026-11-24). [INFERENCE: Android Play dispatch runs not seen in the last 5 listed; config read at main, not a decompiled binary. TinyChat lead 787c921c was asked to confirm what was uploaded.]
- Backend (tinychat #890, merged 2026-11-21, backend/src/cors-origins.ts): accepts BOTH `https://app.tinycloud.one` / `tinycloudone://app.tinycloud.one` and legacy `https://localhost` / `capacitor://localhost` (EXO_LEGACY_*).

### Origins under #794 (draft; not shipped)
- iOS: `tinycloudone://app.tinycloud.one`. tinychat run 43571365620 (workflow "Mobile (Exo)", PR #794 head 3dde7930c, success, 2026-11-14), job "iOS (simulator build and smoke test)": `- [x] WebKit reports window.location.origin as tinycloudone://app.tinycloud.one` and `- [x] bundled web app loaded from tinycloudone://app.tinycloud.one`. Simulator Debug probe (ExoBridgeViewController), not a shipped build. WKWebView does NOT return "null" for this scheme.
- Android: `https://app.tinycloud.one`, derived from Capacitor config (androidScheme https + hostname) and asserted by `mobile/webview-origin.test.ts` against Capacitor 8 CapConfig.java logic (skipped on the Android CI job, runs on the iOS job). No emulator `location.origin` log found; no TC-3046 / Clarissa Play-internal origin check found. NOT device-verified.
- Tauri desktop: macOS `tauri://localhost`, Windows `http://tauri.localhost` (backend cors-origins.ts:2,5; auth-sdk-audience tests; both already in FIRST_PARTY_ORIGINS).
- Capacitor defaults (what shipped apps are): `https://localhost`, `capacitor://localhost`. Not captured from a device; follows from config + README.

### Why #1165 dropped the pair
- a7b59fa11 (TC-3030) added them as "SDK-only: never on OpenKey's server list" and listed them in `SDK_ONLY_ORIGINS` as "permanent SDK-only entries". #1165 (644ee1f5c, TC-4082) removed them; its changeset says "Breaking for TinyChat's native webview origins". Reason (lead's notes): no shipped build used them (only draft #794). Consistent with section above.
- Safety basis (Bobbie, TC-3045): nothing may ever be served at `app.tinycloud.one`; no `*.tinycloud.one` wildcard. #794 merge gate 2 records the reservation.

### DNS (public, from this host, 2026-11-25)
- `app.tinycloud.one` A/AAAA/CNAME: none, status NXDOMAIN.
- random label `tc4388-zz9q-probe.tinycloud.one`: NXDOMAIN (no wildcard).
- apex `tinycloud.one` resolves (Cloudflare 172.67.208.119, 104.21.23.30).
- Not checked: Pages/Workers custom-domain bindings. Re-run before the end-state (A) change lands.

### OpenKey paths (no change recommended; Naomi decides whether lists change at all)
- `apps/api/src/services/first-party-origins.ts` does NOT exist on OpenKey main (817e14e4); it existed at c4bceb3e, which the bootstrap header still cites (stale reference, see open items).
- Lists: `REGISTRY_RECORD_SIGN_ORIGINS` (packages/capability-review/src/registry-record.ts:8-13: home.tinycloud.xyz, secrets.tinycloud.xyz, share.tinycloud.xyz, tinycloud.one) and `FIRST_PARTY_PROVISION_ORIGINS` (apps/api/src/services/provision-authority.ts:14 = those + https://tinycloud.chat). Adding to the first adds to the second.
- Web path only uses them: `registryRecordSignRefusal(message, body.requestOrigin)` at apps/api/src/routes/keys.ts:314-316 (`/sign`, `requestOrigin` is a request-body field), apps/web/src/routes/widget/sign/+page.svelte:1296, widget/embed/sign/+page.svelte:1448; `kind: 'origin'` authority at provision-authority.ts:89.
- Native app path: native delegation (OAuth PAR + PKCE in system browser). tinychat frontend/src/lib/openkeyNative.ts:423 `NATIVE_REDIRECT_URI = "xyz.tinycloud.exo://openkey/callback"`, :459-468 `nativeClientOptions` (clientId from VITE_OPENKEY_NATIVE_CLIENT_ID); restore with read-only provider at :802-810. OpenKey decides native first-party by exact (clientId `ok_e1d13d0b220379f37a553aa0391d28a4`, redirectUri) in `FIRST_PARTY_PROVISION_NATIVE_CLIENTS` (provision-authority.ts:20, compare :97; authority kind 'native-client' :62,:82). No WebView Origin involved; native app never calls `/sign`. Recommendation: no OpenKey change for the app origins (a non-browser client can forge Origin).
- OpenKey `apps/api/src/services/siwe-origin.ts` `canonicalOrigin` accepts only http/https; `tauri://localhost` is a byte-exact special case (APP_SHELL_ORIGINS), so `tinycloudone://` would be refused there if it ever arrived as a SIWE origin.
- OpenKey PR #720 (skgbafa/tc-3893-registry-change-origin-rule, unpushed) touches the registry-record origin area; no collision since nothing was changed. OpenKey driver 664ddfba knows no OpenKey change is planned; its process rules (separate worktree, hold push until it says 'push', Opus review, no existing-test edits without Naomi's ruling) apply if that is ever reopened.

### Trace: new owner on mobile and desktop (TinyChat origin/main b56f410da, pin web-sdk 3.14.0-beta.20)
- Mobile new owner gets AccountSetupRequiredError on BOTH 3.14.0-beta.20 and 3.16.0, on the first node request, not at OpenKey consent. It is NOT a 3.16.0 regression for the shipped (localhost) apps.
  - tinychat frontend/src/lib/accountSetup.ts:1-5 documents it ("The phone's WebView origin is not on the web SDK's first-party list ... the refusal comes back from the first call as a Result error, `code: NETWORK_ERROR`, `cause.code: ACCOUNT_SETUP_REQUIRED`"); added 2026-11-23 by 4066d1f34. `checkAccountSetup` :53-60 (a `tcw.kv.get`), wired as `checkAccount` at openkeyNative.ts:516, called at :691; copy :289 and accountSetup.ts:13-14.
  - Native TinyCloudWeb is the same class built by `restoreSession` (openkeyNative.ts:802-810: autoCreateSpace false, includeAccountRegistryPermissions false, read-only provider), so `bootstrapSignInPolicy()` applies: web-sdk tcw.ts beta.20 :563-569, 3.16.0 :573-579: `firstParty = isFirstPartyOrigin(window.location.origin)`, `requireExistingAccount: !firstParty`.
  - beta.20 list (tag `@tinycloud/web-sdk@3.14.0-beta.20`, bootstrap first-party-origins.ts:8-20) has the app.tinycloud.one pair but NOT `https://localhost` / `capacitor://localhost` -> firstParty false on localhost origins in both versions.
  - Throw sites with requireExistingAccount + `unregistered` verdict: beta.20 NodeUserAuthorization.ts:851-852, :885; 3.16.0 (master) NodeUserAuthorization.ts:1025-1027, :1060-1066, TinyCloudNode.ts:1987.
- 3.16.0 difference only: hosted-owner proof. `allowHostedOwnerProof` (tcw.ts:650 = requireExistingAccount) lets a hosted-but-record-less owner through after one /delegate + a strict read (NodeUserAuthorization.ts:936-977; restore needs a held uncaveated kv/list or space/info). [INFERENCE: whether the native restored session holds one is not traced.] A brand-new owner with no hosted space is refused in both.
- Unexamined: whether OpenKey's native-client provisioning creates a registry record at consent (would make the verdict `registered`). TinyChat's own 2026-11-23 note says the refusal occurs, suggesting it does not.
- Tauri desktop (`tauri://localhost`, `http://tauri.localhost`): no AccountSetupRequiredError on either version. Desktop uses the web OpenKey widget path, not native delegation (openkeyNative gated on Capacitor: tinychat frontend/src/lib/platform.ts:11). Both Tauri origins are in FIRST_PARTY_ORIGINS (first-party-origins.ts:12-13) -> `requireExistingAccount=false`, `allowHostedOwnerProof=false`; `NodeUserAuthorization.allowsAutomaticSetup` returns `!requireExistingAccount` for unregistered (master :1110). Desktop does NOT publish a registry record: REGISTRY_PUBLISH_ORIGINS has no Tauri origin and tinychat's `isFirstPartyPublishOrigin` (registryConsent/intent.ts:63-70) mirrors it; TinyChat signs in with `autoBootstrapAccount:false` (intent.ts:58).

## 2. Ready-to-apply SDK diff (end state A; apply only after #794 is in a store build)

packages/bootstrap/src/first-party-origins.ts, restore a7b59fa11's lines after `"https://explorer.tinycloud.xyz",` in the `FIRST_PARTY_ORIGINS` set:
```
  // Native webview origins of TinyChat's apps (Android, iOS). SDK-only: never on OpenKey's server list.
  "https://app.tinycloud.one",
  "tinycloudone://app.tinycloud.one",
```
packages/web-sdk/src/registry-publish.ts:35-38 (only if the apps should publish; otherwise leave untouched):
```
 export const REGISTRY_PUBLISH_ORIGINS: readonly string[] = [
   "https://tinycloud.one",
   "https://home.tinycloud.xyz",
+  "https://app.tinycloud.one",
+  "tinycloudone://app.tinycloud.one",
 ];
```
Also update the doc comment above it (:29-34, "TinyCloud One and Home") if this lands. The native app signs in through OpenKey native delegation with a read-only provider (no `/sign`), so publishing from the app WebView would hit OpenKey's `registryRecordSignOriginAllowed` Origin check, which does not list these origins; decide with OpenKey before adding to the publish list.
New tests to add (no ruling needed): per-origin first-party true for each of the pair; per-origin registry publish (if added); negatives `"null"`, `http://app.tinycloud.one`, `https://app.tinycloud.one.evil.com`, `tinycloudone://evil`.

## 3. Existing-test old -> new edits needing Naomi's ruling (exact lines at master fe781c28)

packages/bootstrap/src/first-party-origins.test.ts
- line 11: `//   The TinyChat native webview origins (app.tinycloud.one, tinycloudone://app.tinycloud.one) were removed in TC-4082.`
  -> `// - https://app.tinycloud.one (Android) and tinycloudone://app.tinycloud.one (iOS): native webview origins\n//   of TinyChat's apps; permanent SDK-only entries, never on OpenKey's server list.` (restores a7b59fa11's wording).
- line 13: `const SDK_ONLY_ORIGINS = ["https://tinycloud.one", "https://explorer.tinycloud.xyz"];`
  -> `const SDK_ONLY_ORIGINS = ["https://tinycloud.one", "https://explorer.tinycloud.xyz", "https://app.tinycloud.one", "tinycloudone://app.tinycloud.one"];`
- line 39 (negative list): checked every entry containing `app.tinycloud.one`/`tinycloudone`: it holds only lookalikes (`.evil.example`, `http://`, `:8443`, trailing slash, `www.`, `tinycloudone://evil`, `tinycloudone://app.tinycloud.one/`, `.evil.example`, `www.`, `tinycloudone://tinycloud.one`, `tinycloudone:app.tinycloud.one`), and NOT the exact pair. No edit. Line 43 (casing negatives `https://APP.tinycloud.one`, `TINYCLOUDONE://...`, `tinycloudone://APP...`): no edit.
packages/bootstrap/src/first-party-origins.tc4082.test.ts
- lines 12-17: the test `"the TinyChat native webview origins are not first-party: native sign-in no longer provisions for them"` asserts `isFirstPartyOrigin(origin)` false and `FIRST_PARTY_ORIGINS.has(origin)` false for the pair. It would fail. Ruling needed: delete the test, or flip it (`toBe(true)` and rename). Lines 19-23 (no localhost/capacitor first-party) stay as is.
packages/web-sdk/tests/registry-publish.test.ts
- line 67 (only if the pair joins REGISTRY_PUBLISH_ORIGINS): `expect([...REGISTRY_PUBLISH_ORIGINS].sort()).toEqual(["https://home.tinycloud.xyz", "https://tinycloud.one"]);` -> sorted list adds `"https://app.tinycloud.one"` (first) and `"tinycloudone://app.tinycloud.one"` (last).
- CI guards/size ledger: web-sdk root bundle gains two list entries; TC-858 ledger row may move. No edit without a ruling; report numbers.
- `.changeset/tc-4082-hosted-owner-signin.md` text ("Breaking for TinyChat's native webview origins ...") is a released changeset; leave as is.

## 4. Package cascade (from package.json at master fe781c28)
- `@tinycloud/bootstrap` patch (the list).
- `@tinycloud/web-sdk` patch (publish list, and it bundles bootstrap from workspace source).
- `@tinycloud/sdk-core` (pins `@tinycloud/bootstrap` "2.10.0" exactly, package.json:98) and `@tinycloud/sdk-services` (pins "2.10.0", :215): patch bumps for the pin. `@tinycloud/node-sdk` pins `sdk-services` "3.15.0" and `sdk-core` "3.15.0" (:145-146), `web-sdk` pins `sdk-core` "3.15.0" (:73), so they follow the pin closure. Confirm with the `.github/scripts` internal dependency pins check (check-npm-release-provenance.mjs / release-cutover.test.mjs) before staging; I did not run it.
- Each changeset: patch only, `Details: TC-4388` line, user-facing copy to Monica (f22afb57) for CARRY; banned words now/still/no longer/again/already/instead of/today/original/later.

## 5. Open items
- Tauri in REGISTRY_PUBLISH_ORIGINS: undecided. Desktop does not publish today (no Tauri origin in the list, mirrored by tinychat's `isFirstPartyPublishOrigin`). OpenKey's registry-record allowlist also has no Tauri origin, so desktop publish would need an OpenKey change too.
- Stale OpenKey reference in the bootstrap header: packages/bootstrap/src/first-party-origins.ts:2-3 cites `TinyCloudLabs/openkey@c4bceb3e5eaf65704f384ff0d0dfade0b75b97b4, apps/api/src/services/first-party-origins.ts`, which does not exist on OpenKey main; the live lists are in section 1. The fixture packages/bootstrap/test-fixtures/openkey-first-party-origins.json is a frozen snapshot, not the live list.
- Whether OpenKey's lists change at all: Naomi's call; recommendation is no.
- End state (A) prerequisites: #794 merged and in a store build, Android origin confirmed on a device (TC-3046), DNS recheck (incl. Pages/Workers bindings), tinychat lead confirmation of what the shipped binaries use.
- TinyChat's current behavior for new mobile owners (refusal screen to tinycloud.one) is the same on 3.14.0-beta.20 and 3.16.0, so the 3.16.0 repin does not change it for the shipped apps.

## 6. Native restore trace: SHOWN by test (added 19:4xZ at Naomi's request)

Test file (scratch, untracked, NOT committed): `/var/tmp/tc4388/packages/web-sdk/tests/tc4388-native-restore-origin.test.ts`, same file copied to `/var/tmp/tc4388-beta20/packages/web-sdk/tests/` (second scratch worktree at tag `@tinycloud/web-sdk@3.14.0-beta.20`, commit a0b24da8f; node_modules installed, deps built with `bunx turbo run build --filter='@tinycloud/node-sdk^...'`).
Commands (HOME=/home/tinycloud; unset TC_HOME TMPDIR):
- master (3.16.0 source, fe781c28): `cd /var/tmp/tc4388 && bash .github/scripts/run-private-tests.sh bun test packages/web-sdk/tests/tc4388-native-restore-origin.test.ts` -> 8 pass, 0 fail. Full output: /var/tmp/tc4388-master-run.log
- beta.20: `cd /var/tmp/tc4388-beta20 && bash .github/scripts/run-private-tests.sh bun test packages/web-sdk/tests/tc4388-native-restore-origin.test.ts` -> 8 pass, 0 fail. Full output: /var/tmp/tc4388-beta20-run.log
The tests only assert `restore.status === "restored"`; the outcomes are printed per case (`### origin=...`).

What it drives: real `TinyCloudWeb` (web-sdk `src/modules/tcw`) built as tinychat `packages/client/src/tinycloud.ts` `restoreTinyCloudWebSession` builds it (`newUserHost: null`, `autoCreateSpace:false`, `autoBootstrapAccount:false`, `includeAccountRegistryPermissions:false`, custom `sessionStorage` holding a stored delegation record, read-only EIP-1193 provider), `tcw.restoreSession(address)`, then tinychat's `checkAccountSetup` logic (accountSetup.ts:34-60 copied: `tcw.kv.get` + `isAccountSetupRequired`), then one `tcw.kv.put`. `window.location.origin` = `https://localhost` and `capacitor://localhost`. Registry stub: `registry.../v2/locations/*` and `/v1/locations/*` both 404 with `REGISTRY_NOT_FOUND_BODY` (an authoritative "unregistered"). Stub node answers `/info`, `/delegate`, and `/invoke` by decoding the UCAN's ability. Real wasm signs a real session; session recap = kv get/put(/list) on prefix `tinychat/`.

Results (identical for both origins):
| case | 3.14.0-beta.20 | 3.16.0 (master) |
|---|---|---|
| session has kv list+get+put; default node says space HOSTED (session host = node.tinycloud.xyz) | `checkAccountSetup` THROWS AccountSetupRequiredError (setup message). Calls: registry v2 404, v1 404, nothing to any node. kv.put: Result error `NETWORK_ERROR` / cause `ACCOUNT_SETUP_REQUIRED`. Stored session kept. | `checkAccountSetup` RESOLVES (Result error `KV_NOT_FOUND`, not a setup error). Calls: registry v2 404, v1 404, `POST node.tinycloud.xyz/invoke [kv/list] -> 200`, then `POST .../invoke [kv/get] -> 404`. kv.put: ok, `POST node.tinycloud.xyz/invoke [kv/put] -> 200`. No `/delegate` on restore. Stored session kept. |
| same, but node says space NOT hosted | same as above (THROWS, nothing to node, stored session kept) | `checkAccountSetup` THROWS AccountSetupRequiredError after `POST node.tinycloud.xyz/invoke [kv/list] -> 404`; kv.put: Result error ACCOUNT_SETUP_REQUIRED with no further call; **stored session record is DELETED** (`stored session kept: false`). |
| session recap has NO kv/list (get+put only) | THROWS; stored kept | THROWS AccountSetupRequiredError; zero node calls; stored session kept (the TC-4082 "no-read" outcome). |
| session record's host is `node.other.tc4388.test`, default node says hosted | THROWS; nothing to any node | RESOLVES; ALL node traffic (`kv/list`, `kv/get`, `kv/put`) goes to `node.tinycloud.xyz`, none to the session's `node.other...`. |

Why `checkAccountSetup` resolves on 3.16.0 (SHOWN by the call log, mechanism read in code): the hosted-owner RESTORE proof. For a restored session of an owner the registry says is unregistered, with `requireExistingAccount` true (origin not first-party) and `allowHostedOwnerProof` true (tcw.ts:650), the first node route runs `restoreHostedOwnerProof` (TinyCloudNode.ts:1926 candidate via NodeUserAuthorization.ts:933-945, read via `readHostedOwner` :1961-1992 -> `selectHostedOwnerRead` space-hosting.ts:204). It sends one `kv/list` (limit 1) to the PINNED `DEFAULT_TINYCLOUD_FALLBACK_HOST` = `https://node.tinycloud.xyz`, ignoring the session's recorded host. A 2xx makes the session "proven" (`adoptRestoredHostedOwnerProof`); `provenDestinations` (NodeUserAuthorization.ts:1002-1012) then routes read/write in that space to the pinned host. It is not an error-shape change: the `ACCOUNT_SETUP_REQUIRED` check in `checkAccountSetup` is correct, the SDK just no longer throws it for a hosted-but-record-less owner. On beta.20 there is no such proof (throw sites NodeUserAuthorization.ts:851-852, :885).

What a NEW owner on the shipped phone origin experiences on 3.16.0, given the above (SHOWN with the stub; whether production matches the stub is INFERRED):
1. Hosted at the default node (OpenKey's first-party native-client provisioning plus `activateSession` hosts the space; tinychat openkeyNative.ts treats `skipped` space as NativeSpaceUnavailableError): signs in, `checkAccountSetup` resolves, reads and writes work against `node.tinycloud.xyz`. No setup message, no registry record is ever published (native origin is not in REGISTRY_PUBLISH_ORIGINS). Beta.20: refused with the setup message.
2. Not hosted: refused with the setup message, AND the stored native session record is removed (beta.20 kept it).
3. Recap without kv/list: refused as before, record kept.
4. Wrong-host exposure: the proof always uses `https://node.tinycloud.xyz`, even if the delegation was issued for another node (e.g. the `tee.node.tinycloud.xyz` name tinychat's openkeyNative.ts mentions). If the default node answers the list with a 2xx for that space, traffic goes there instead of the session's host. Shown only with a stub that says the default node hosts the space; nothing worse happens in the trace (no /delegate, no account creation, no write unless the app writes).

Limits of the trace (INFERRED / not modelled):
- Primary space in the stored session is named `default` (the test helper), not `applications`; the proof candidate accepts any own primary space (`/^tinycloud:pkh:eip155:<chain>:<own address>:[^/]+$/`), so the same path applies.
- Recap abilities are my stand-in for tinychat's `nativePermissions` (openkeyNative.ts:168-180: manifest kv/sql/hooks entries plus capabilities read). Whether the real native recap holds an uncaveated `tinycloud.kv/list` is NOT checked; with no list the result is the "no-list" row (refused on both versions).
- `activateSession` (the `/delegate` tinychat sends BEFORE restore, openkeyNative.ts:~774) is outside the SDK; not modelled. The restore itself sends no `/delegate` (shown).
- `checkAccountSetup`'s 10 s abort timeout is `AbortSignal.timeout` here, not tinychat's `withAbortTimeout`.
- Stub node, not a real node; the real node's `kv/list` answer for an unhosted space is assumed 404 "Space not found" (the TC-4082 real-node proof in /var/tmp/tc4082-real-node-proof.md shows a real 2xx/non-2xx split for web sign-in, not for this restore).

### 6a. Answer from TinyChat lead 787c921c (19:39Z): the real native recap DOES hold kv/list
- `nativePermissions` (tinychat openkeyNative.ts:168-181) emits every applications-space `tinycloud.kv` entry of manifest.json as `tinycloud.kv/<action>`. Entries on main: `threads/` [get,put,del,list], `connectors/` [get,put,del,list], path `""` on space `applications` [get,put,del,list,metadata], `exo/v1/requests/` [get,list,del], `exo/v1/jobs/` [get,put,del]. Space is `applications` in the real native session (`nativePermissions` pins it). The pre-restore `/delegate` is `activateSessionWithHost` (openkeyNative.ts ~774), outside the SDK.
- Path matching: the SDK does not require a root-path list. `selectHostedOwnerRead` (node-sdk space-hosting.ts:204-218) takes the first held, uncaveated `tinycloud.kv/list` on the session's own space and probes at that path (`prefixOf(path)` for a prefix path). My test's session held list only under `tinychat/` and the proof still fired (list sent, 200 -> proven). So the real recap qualifies; the "no kv/list" row does not apply to the shipped native session. [INFERENCE: I did not run the real manifest's exact entries; the test used a single `tinychat/` entry.]
- So for the shipped native flow the hosted-owner restore proof applies as shown in section 6: hosted new owner proceeds on 3.16.0, unhosted is refused and loses the stored record.
