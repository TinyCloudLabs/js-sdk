import { expect, test } from "bun:test";
import { DelegationFallback } from "./delegation-fallback";

const rejection = (cid: string) => Response.json({ code: "delegation_revoked", error: `delegation-revoked: ${cid}` }, { status: 401 });

for (const endpoint of ["/invoke", "/hooks/tickets"]) {
  test(`${endpoint} retries a confirmed revocation once without changing the operation`, async () => {
    const forgot: string[] = [];
    const selector = new DelegationFallback(cid => forgot.push(cid));
    const first = selector.track({ Authorization: "first-token" }, "first-proof", () => ({ Authorization: "second-token" }));
    const seen: [string | null, string | undefined][] = [];
    const request = selector.wrap(async (_, init) => {
      seen.push([new Headers(init?.headers).get("authorization"), String(init?.body)]);
      return rejection(seen.length === 1 ? "first-proof" : "second-proof");
    });
    const response = await request(`https://node.example${endpoint}`, { method: "POST", headers: first, body: '{"operation":"fixture"}' });
    expect(await response.json()).toMatchObject({ error: "delegation-revoked: second-proof" });
    expect(forgot).toEqual(["first-proof"]);
    expect(seen).toEqual([["first-token", '{"operation":"fixture"}'], ["second-token", '{"operation":"fixture"}']]);
  });
}

test("a retry that cannot be signed preserves the node's refusal", async () => {
  const selector = new DelegationFallback(() => {});
  const headers = selector.track({ Authorization: "first-token" }, "first-proof", () => { throw new Error("Cannot sign with the next grant"); });
  const refusal = rejection("first-proof");
  const response = await selector.wrap(async () => refusal)("https://node.example/invoke", { method: "POST", headers, body: "{}" });
  expect(await response.json()).toMatchObject({ code: "delegation_revoked", error: "delegation-revoked: first-proof" });
});

test("an ambiguous failure or a refusal of a different proof does not replay a write", async () => {
  for (const response of [new Response("permission denied", { status: 401 }), rejection("other-proof"), new Response("unknown outcome", { status: 502 })]) {
    const selector = new DelegationFallback(() => { throw new Error("must not forget a proof"); });
    const headers = selector.track({ Authorization: "first-token" }, "first-proof", () => { throw new Error("must not replay the write"); });
    const result = await selector.wrap(async () => response)("https://node.example/invoke", { method: "POST", headers, body: "{}" });
    expect(result).toBe(response);
  }
});
