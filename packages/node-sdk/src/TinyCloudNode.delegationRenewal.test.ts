import "../../operations/test-support/test-bootstrap.mjs";
import { describe, expect, test } from "bun:test";

import { TinyCloudNode } from "./TinyCloudNode";
import { NodeWasmBindings } from "./NodeWasmBindings";
import { DelegationRenewalError } from "./delegation-renewal";

function unsignedNode(): TinyCloudNode {
  return new TinyCloudNode({ host: "https://node.invalid", autoCreateSpace: false, wasmBindings: new NodeWasmBindings() });
}

describe("TinyCloudNode.delegations renewal", () => {
  test("the received-delegations view is unchanged beside the renewal calls", () => {
    const node = unsignedNode();
    expect(node.delegations.list()).toEqual([]);
    expect(node.delegations.get("bafy-none")).toBeUndefined();
    expect(typeof node.delegations.renew).toBe("function");
    expect(typeof node.delegations.renewAll).toBe("function");
    expect(typeof node.delegations.scheduleRenewal).toBe("function");
  });

  test("without a signed-in session every renewal call says so, in a stable code", async () => {
    const node = unsignedNode();

    const renew = await node.delegations.renew("bafy-grant").catch((error: unknown) => error);
    expect(renew).toBeInstanceOf(DelegationRenewalError);
    expect((renew as DelegationRenewalError).code).toBe("signer-required");
    expect((renew as DelegationRenewalError).nextStep).toContain("Sign in");

    const all = await node.delegations.renewAll().catch((error: unknown) => error);
    expect((all as DelegationRenewalError).code).toBe("signer-required");
  });

  test("a schedule reports the missing session through onFailure and stops when the node signs out", async () => {
    const node = unsignedNode();
    const codes: string[] = [];
    const schedule = await node.delegations.scheduleRenewal({ onFailure: ({ error }) => { codes.push(error.code); } });

    const report = await schedule.runOnce();
    expect(report.failed).toHaveLength(1);
    expect(codes).toEqual(["signer-required"]);
    expect(schedule.status().running).toBe(true);

    await node.signOut();
    expect(schedule.status().running).toBe(false);
    await schedule.stop();
  });
});
