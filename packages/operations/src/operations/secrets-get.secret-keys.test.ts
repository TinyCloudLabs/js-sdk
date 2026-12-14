import { describe, expect, test } from "bun:test";
import { MAX_SECRET_NAME_LENGTH, MAX_SECRET_SCOPE_LENGTH } from "@tinycloud/sdk-services";

import { evaluateOperationAuthority } from "../authority.js";
import type { CapabilityRequirement, OperationContext, RuntimeOperationContext } from "../contract.js";
import { redactOperationError } from "../redaction.js";
import { secretsGetOperationDefinition } from "./secrets-get.js";

// A secret read plans decrypt on the secret's own key, so the first approval already names it and the read needs no
// second one. A session that already reads with the network decrypt keeps its plan. A secret still in the older format
// reports SECRET_LEGACY_ENVELOPE with the network decrypt to approve.
const OWNER = "did:pkh:eip155:1:0xd559CCd9EB87c530A9a349262669386dE93cf412";
const NETWORK = `urn:tinycloud:encryption:${OWNER}:default`;
const KEY = `${NETWORK}/secrets/api_key`;
const decrypt = (path: string): CapabilityRequirement => ({
  service: "tinycloud.encryption",
  path,
  actions: ["tinycloud.encryption/decrypt"],
});

function context(granted: CapabilityRequirement[], readSecret: () => Promise<unknown> = async () => ({ status: "not_found" })): OperationContext {
  return {
    summary: { profile: "owner", host: "https://node.tinycloud.test", posture: "owner-openkey", sessionDid: "did:key:session" },
    runtime: { node: { getEncryptionNetworkIdForSpace: () => NETWORK, readSecret }, granted },
  };
}

const parse = (input: { name: string; scope?: string }) => secretsGetOperationDefinition.input.parse(input);
const hints = (input: { name: string; scope?: string }) =>
  secretsGetOperationDefinition.runtimeHints!(context([]) as RuntimeOperationContext, parse(input));

describe("tinycloud.secrets.get per-secret keys", () => {
  test("the plan is the kv read and decrypt on the secret's own key, which is also the runtime hint", async () => {
    const ctx = context([]) as RuntimeOperationContext;
    expect(await secretsGetOperationDefinition.authority(ctx, parse({ name: "API_KEY" }))).toEqual([
      { service: "tinycloud.kv", space: "secrets", path: "vault/secrets/API_KEY", actions: ["tinycloud.kv/get"] },
      decrypt(KEY),
    ]);
    expect(await hints({ name: "API_KEY" })).toEqual([decrypt(KEY)]);
  });

  test("a scoped secret plans its own scoped key, never the network or a prefix", async () => {
    const plan = await secretsGetOperationDefinition.authority(context([]) as RuntimeOperationContext, parse({ name: "API_KEY", scope: "my-app" }));
    expect(plan[1]).toEqual(decrypt(`${NETWORK}/secrets/scoped/my-app/api_key`));
  });

  test("one approval of the plan covers the read: nothing is left missing and the read asks for nothing more", async () => {
    const plan = await secretsGetOperationDefinition.authority(context([]) as RuntimeOperationContext, parse({ name: "API_KEY" }));
    const first = evaluateOperationAuthority([], plan as never);
    expect(first.missing.filter((entry) => entry.service === "tinycloud.encryption").map((entry) => entry.path)).toEqual([KEY]);

    // The owner approves exactly what was missing; the plan for the approved session is unchanged and satisfied.
    const approved = first.missing as unknown as CapabilityRequirement[];
    const approvedCtx = context(approved, async () => ({ status: "ok", value: "v" })) as RuntimeOperationContext;
    const replanned = await secretsGetOperationDefinition.authority(approvedCtx, parse({ name: "API_KEY" }));
    expect(replanned).toEqual(plan);
    expect(evaluateOperationAuthority(approved as never, replanned as never)).toEqual({ satisfied: true, missing: [] });
    expect(await secretsGetOperationDefinition.execute(approvedCtx, parse({ name: "API_KEY" })))
      .toEqual({ status: "ok", output: { value: "v" } });
  });

  test("a session holding the network decrypt and not the key keeps the network plan; one holding both plans the key", async () => {
    const network = context([decrypt(NETWORK)]) as RuntimeOperationContext;
    expect((await secretsGetOperationDefinition.authority(network, parse({ name: "API_KEY" })))[1]).toEqual(decrypt(NETWORK));
    const both = context([decrypt(NETWORK), decrypt(KEY)]) as RuntimeOperationContext;
    expect((await secretsGetOperationDefinition.authority(both, parse({ name: "API_KEY" })))[1]).toEqual(decrypt(KEY));
  });

  test("another secret's key or a secrets/ prefix does not satisfy the plan", async () => {
    const plan = await secretsGetOperationDefinition.authority(context([]) as RuntimeOperationContext, parse({ name: "API_KEY" }));
    const encryptionMissing = (granted: CapabilityRequirement[]) =>
      evaluateOperationAuthority(granted as never, plan as never).missing.filter((entry) => entry.service === "tinycloud.encryption");
    expect(encryptionMissing([decrypt(`${NETWORK}/secrets/other_key`)])).toHaveLength(1);
    expect(encryptionMissing([decrypt(`${NETWORK}/secrets/`)])).toHaveLength(1);
    expect(encryptionMissing([decrypt(KEY)])).toEqual([]);
  });

  test("a non-default network has no per-secret keys, so the plan is that network and nothing names a key on it", async () => {
    const work = `urn:tinycloud:encryption:${OWNER}:work`;
    for (const input of [{ name: "API_KEY" }, { name: "API_KEY", scope: "my-app" }]) {
      const ctx = {
        ...context([]),
        runtime: { node: { getEncryptionNetworkIdForSpace: () => work }, granted: [] },
      } as unknown as RuntimeOperationContext;
      expect((await secretsGetOperationDefinition.authority(ctx, parse(input)))[1]).toEqual(decrypt(work));
      expect(await secretsGetOperationDefinition.runtimeHints!(ctx, parse(input))).toEqual([]);
      expect(await secretsGetOperationDefinition.authorityAlternatives!(ctx, parse(input))).toEqual([]);
    }
  });

  test("on the default network the alternative to the network decrypt is the secret's own key", async () => {
    const ctx = context([]) as RuntimeOperationContext;
    expect(await secretsGetOperationDefinition.authorityAlternatives!(ctx, parse({ name: "API_KEY" }))).toEqual([
      { replaces: decrypt(NETWORK), satisfiedBy: decrypt(KEY) },
    ]);
  });

  test("a name or scope of 64 characters has a key", async () => {
    const longest = `A${"B".repeat(MAX_SECRET_NAME_LENGTH - 1)}`;
    const scope = "s".repeat(MAX_SECRET_SCOPE_LENGTH);
    expect(await hints({ name: longest })).toEqual([decrypt(`${NETWORK}/secrets/${longest.toLowerCase()}`)]);
    expect(await hints({ name: "API_KEY", scope })).toEqual([decrypt(`${NETWORK}/secrets/scoped/${scope}/api_key`)]);
  });

  test("a secret still in the older format reports SECRET_LEGACY_ENVELOPE with the network decrypt to approve", async () => {
    const outcome = await secretsGetOperationDefinition.execute(
      context([decrypt(KEY)], async () => ({ status: "legacy_envelope" })),
      parse({ name: "API_KEY" }),
    );
    expect(outcome).toMatchObject({
      status: "error",
      error: { code: "SECRET_LEGACY_ENVELOPE", details: { names: ["API_KEY"], decrypt: NETWORK } },
    });
  });

  test("the decrypt to approve crosses the result boundary; anything else in details does not", () => {
    const error = { code: "SECRET_LEGACY_ENVELOPE" as const, message: "m", retryable: false, details: { names: ["API_KEY"], scope: "my-app", decrypt: NETWORK, value: "leak" } };
    expect(redactOperationError(secretsGetOperationDefinition, error).details).toEqual({ names: ["API_KEY"], scope: "my-app", decrypt: NETWORK });
    const odd = { ...error, details: { names: ["API_KEY"], decrypt: "https://example.test/steal" } };
    expect(redactOperationError(secretsGetOperationDefinition, odd).details).toEqual({ names: ["API_KEY"] });
  });
});
