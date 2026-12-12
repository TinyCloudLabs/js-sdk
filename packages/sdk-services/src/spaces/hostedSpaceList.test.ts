import { describe, expect, test } from "bun:test";
import { listAllHostedSpaces, listHostedSpacesPage } from "./hostedSpaceList";

describe("POST /space/list typed client", () => {
  const ownerDid = "did:pkh:eip155:1:0x1111111111111111111111111111111111111111";

  test("paginates hosted spaces and sends Idempotency-Key + Bearer authorization", async () => {
    const calls: Array<{ url: string; body: unknown; auth: string | null; key: string | null }> = [];
    const fetchFn: typeof fetch = async (input, init) => {
      const url = typeof input === "string" ? input : input.toString();
      const headers = new Headers(init?.headers);
      const body = init?.body ? JSON.parse(String(init.body)) : null;
      calls.push({ url, body, auth: headers.get("authorization"), key: headers.get("idempotency-key") });
      if (!body.cursor) {
        return Response.json({
          version: 1,
          hostId: "host-a",
          ownerDid,
          spaces: [`tinycloud:pkh:eip155:1:0x1111111111111111111111111111111111111111:default`],
          nextCursor: "cursor-1",
          lastPage: false,
        });
      }
      return Response.json({
        version: 1,
        hostId: "host-a",
        ownerDid,
        spaces: [`tinycloud:pkh:eip155:1:0x1111111111111111111111111111111111111111:secrets`],
        nextCursor: null,
        lastPage: true,
      });
    };

    const result = await listAllHostedSpaces({
      host: "https://node.tinycloud.xyz/",
      ownerDid,
      authorize: ({ idempotencyKey }) => `jwt-${idempotencyKey}`,
      fetch: fetchFn,
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data).toEqual({
      supported: true,
      hostId: "host-a",
      spaces: [
        `tinycloud:pkh:eip155:1:0x1111111111111111111111111111111111111111:default`,
        `tinycloud:pkh:eip155:1:0x1111111111111111111111111111111111111111:secrets`,
      ],
    });
    expect(calls).toHaveLength(2);
    expect(calls[0]!.url).toBe("https://node.tinycloud.xyz/space/list");
    expect(calls[0]!.auth).toBe(`Bearer jwt-${calls[0]!.key}`);
  });

  test("handles 404 (unsupported route or zero spaces) gracefully without failing", async () => {
    const plain404 = await listHostedSpacesPage({
      host: "https://legacy-node.example",
      ownerDid,
      authorize: () => "tok",
      fetch: async () => new Response("Not Found", { status: 404 }),
    });
    expect(plain404).toEqual({
      ok: true,
      data: { supported: false, ownerDid, spaces: [], nextCursor: null, lastPage: true },
    });

    const structured404 = await listHostedSpacesPage({
      host: "https://node.tinycloud.xyz",
      ownerDid,
      authorize: () => "tok",
      fetch: async () =>
        Response.json({ error: { code: "not_found" }, hostId: "hosted-prod" }, { status: 404 }),
    });
    expect(structured404).toEqual({
      ok: true,
      data: {
        supported: true,
        hostId: "hosted-prod",
        ownerDid,
        spaces: [],
        nextCursor: null,
        lastPage: true,
      },
    });
  });

  test("surfaces 401 unauthorized cleanly", async () => {
    const unauthorized = await listHostedSpacesPage({
      host: "https://node.tinycloud.xyz",
      ownerDid,
      authorize: () => "bad-tok",
      fetch: async () => new Response("unauthorized", { status: 401 }),
    });
    expect(unauthorized.ok).toBe(false);
    if (!unauthorized.ok) {
      expect(unauthorized.error.code).toBe("AUTH_UNAUTHORIZED");
    }
  });
});
