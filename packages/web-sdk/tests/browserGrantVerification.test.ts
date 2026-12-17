import { expect, test } from "bun:test";
import { BOT_HISTORY_KEY_PATH } from "@tinycloud/sdk-services";
import { createHermeticEncryptedNode } from "../../node-sdk/src/test-support/hermetic-encrypted-node";
import { BrowserWasmBindings } from "../src/adapters/BrowserWasmBindings";

// A real signature exercises both browser bindings. A stub node can silently
// pass this test when the web build omits the dedicated grant verifier.
test("a signed history-key grant restores in the browser without conferring a sign-in", async () => {
  const wasm = new BrowserWasmBindings();
  await wasm.ensureInitialized();
  const fixture = await createHermeticEncryptedNode();
  try {
    const path = `urn:tinycloud:encryption:${fixture.ownerDid}:default/${BOT_HISTORY_KEY_PATH}`;
    const [grant] = await fixture.owner.grantRuntimePermissions([{
      service: "tinycloud.encryption",
      path,
      skipPrefix: true,
      actions: ["key.create", "decrypt"],
    }]);
    const proof = {
      delegationHeader: grant!.delegationHeader,
      delegationCid: grant!.cid,
      spaceId: grant!.spaceId,
      jwk: fixture.ownerRestorableSession.jwk,
      address: grant!.ownerAddress,
      chainId: grant!.chainId,
      siwe: grant!.siweProof!.siwe,
      signature: grant!.siweProof!.signature,
    };
    const key = { space: "encryption", service: "encryption", path, caveats: [] };
    expect(wasm.validateSessionGrant(proof).verifiedRecap).toEqual([
      { ...key, actions: ["tinycloud.encryption/decrypt"] },
      { ...key, actions: ["tinycloud.encryption/key.create"] },
    ]);
    expect(() => wasm.validatePersistedSession(proof)).toThrow(/does not authorize every restored space/);
    expect(() => wasm.validateSessionGrant({ ...proof, chainId: 2 })).toThrow();
    expect(() => wasm.validateSessionGrant({ ...proof, delegationCid: proof.delegationCid + "x" })).toThrow();
  } finally {
    fixture.stop();
  }
});
