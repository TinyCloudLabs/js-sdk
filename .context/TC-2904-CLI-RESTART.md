# TC-2904 CLI/MCP lease adoption: restart checkpoint (20:3xZ, 2026-11-13)

Owner: Paseo 543d9608. Reports to Naomi 752f0c85, cc driver 50134019. Review: Bobbie 19c3df87. Strings: Monica f22afb57 (PASS at 267f28fa; the later change is test-only).

- #941 MERGED at 66d84d96 → master 56c55873 (00:35Z 2026-11-14). bb249b66 stays out until emission GO; when it goes in, cherry-pick bb249b66 alone, never its parent 4ce122fd3.
- #976 is ready, base master, head 5b4b9cf7 (a normal merge of master 56c55873, no conflicts; diff against master is #976's 22 files, no dist). Courier 1682/0, operations PASS, CLI renewal files PASS. Needs Bobbie's carry, CI and Naomi's GO on 5b4b9cf7. Tests not run, per TC-3005: approval-request.test.ts, approval-request.refused.test.ts, scoped-login-key-row. 17c81170 stays dropped. Never `git add -A packages` after a CLI build.
- Filed TC-3011, TC-3012 and TC-3013: the deferred producer-side flows, parent TC-2872, Backlog.
- Loopback CLI smoke PASS at c7d2c971: evidence at scratch/research/renewals/tc2904-cli-native-c7d2c971-evidence.json (sha 6d851ccb…), harness alongside (sha 7b98fe80…). Smoke heartbeat deleted. CI green on both PRs (#941 18/5, #976 19/5). Bobbie PASS on both.
- Heartbeat 8325fd61 deleted (#941 merged). Remaining waits: #976 carry, CI, GO and merge; #970 (rerun the Courier lease tests when it lands); emission GO.
- Rules: full Courier suite only on bases that include 81262b08 (#973); never point TC_LINKS_API_ORIGIN at production; avoid `bun -e` children until TC-3005. After #970 merges, rerun the Courier lease tests. Use a private HOME/TC_HOME for test runs; gh, git push and linear need HOME=/home/tinycloud. Never print the environment or use `export -n`.
- No merge, publish, deploy or emission. No running builds, tests or watchers of mine straddle the restart; the bg CI watch is disposable.
- Hold conditions added by Naomi (TC-3076, a P1 on the same node renewal path, PR #547): lease renewal (Courier #941, CLI/MCP leases) must not go live against any node below 1.26.7, nor with an SDK below the 3.12.0 stable cut (which carries js-sdk #993's whole-second child expiry). Renewal test plan gains the exact-ms parent/child case: a renewed lease's child at its parent's exact expiry is accepted, +1 ms is refused (aa33b25c's repro, in tinycloud-node #609's tests).
- State at 2026-11-16: #941 merged. #976 is ready at 5b4b9cf7, CI green; it still needs Bobbie's carry and Naomi's GO, then Amos merges. OpenKey #501/#506 merge-up is held for #508 (heartbeat ad8d2a40, hourly).
