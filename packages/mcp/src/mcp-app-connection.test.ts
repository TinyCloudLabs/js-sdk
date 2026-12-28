import { expect, test } from "bun:test";

import { createMcpAppConnectionChecker, deriveMcpAppConnectionEndpoint } from "./mcp-app-connection.js";

const ENDPOINT = deriveMcpAppConnectionEndpoint("https://api.openkey.test/api/oauth/resource/introspect");

function checker(answer: (request: Request) => Response | Promise<Response>, authMethod: "basic" | "post" = "basic") {
  return createMcpAppConnectionChecker({
    endpoint: ENDPOINT, clientId: "server:1", clientSecret: "secret value+%", authMethod, timeoutMs: 50,
    fetch: Object.assign(async (input: string | URL | Request, init?: RequestInit) => answer(new Request(String(input), init)), {
      preconnect: fetch.preconnect,
    }),
  });
}

test("the question names person and MCP app exactly as given, encoded once", async () => {
  expect(ENDPOINT).toBe("https://api.openkey.test/api/oauth/resource/mcp-connection");
  const ids = [
    "plain", "a+b", "100%", "%2B", "a&b=c", "a/b", "a:b", "a b", " padded ", "ünïcode-雪",
    "https://client.example/oauth/client-metadata.json?v=1&x=%20#frag", "a\u200bb",
  ];
  for (const authMethod of ["basic", "post"] as const) {
    for (const id of ids) {
      let form: URLSearchParams | undefined;
      const asked = await checker(async (request) => {
        expect(request.method).toBe("POST");
        expect(request.headers.get("authorization") === null).toBe(authMethod === "post");
        form = new URLSearchParams(await request.text());
        return Response.json({ consent: "value", active: true });
      }, authMethod).ask(id, `client ${id}`);
      expect(asked).toEqual({ consent: "value", active: true });
      expect(form!.getAll("sub")).toEqual([id]);
      expect(form!.getAll("app_client_id")).toEqual([`client ${id}`]);
      expect(form!.get("client_id")).toBe(authMethod === "post" ? "server:1" : null);
      expect(form!.get("client_secret")).toBe(authMethod === "post" ? "secret value+%" : null);
    }
  }
});

test("only a complete 200 answer or a typed refusal counts; a missing route is unavailable", async () => {
  const json = (body: unknown, status = 200) => Response.json(body, { status });
  const text = (body: string, type: string, status = 200) => new Response(body, { status, headers: { "content-type": type } });
  const cases: Array<[() => Response | Promise<Response>, unknown]> = [
    [() => json({ consent: "value", active: false }), { consent: "value", active: false }],
    [() => json({ consent: null, active: false }), { consent: null, active: false }],
    [() => json({ error: "Not found" }, 404), "unavailable"],
    [() => json({ error: "invalid_request" }, 400), "refused"],
    [() => json({ consent: null, active: false }, 400), "refused"],
    [() => json({ error: "not_an_mcp_app" }, 422), "refused"],
    [() => json({ error: "access_denied" }, 403), "unavailable"],
    [() => json({ error: "invalid_client" }, 401), "unavailable"],
    [() => json({ consent: null, active: false }, 401), "unavailable"],
    [() => json({ error: "too_many_requests" }, 429), "unavailable"],
    [() => json({ consent: null, active: false }, 500), "unavailable"],
    [() => json({ consent: null, active: false }, 201), "unavailable"],
    [() => json({ error: "not_found" }, 404), "unavailable"],
    [() => json({ error: "Not found", consent: null, active: false }, 404), "unavailable"],
    [() => text('{"error":"Not found"}', "text/html", 404), "unavailable"],
    [() => text('{"consent":null,"active":false}', "text/html"), "unavailable"],
    [() => text("", "application/json"), "unavailable"],
    [() => text('{"consent":null,"active":fal', "application/json"), "unavailable"],
    [() => json(null), "unavailable"],
    [() => json([]), "unavailable"],
    [() => json({ active: false }), "unavailable"],
    [() => json({ consent: null }), "unavailable"],
    [() => json({ consent: "value" }), "unavailable"],
    [() => json({ consent: "value", active: null }), "unavailable"],
    [() => json({ consent: "value", active: "true" }), "unavailable"],
    [() => json({ consent: null, active: true }), "unavailable"],
    [() => json({ consent: "", active: true }), "unavailable"],
    [() => json({ consent: 1, active: true }), "unavailable"],
    [() => json({ consent: "x".repeat(257), active: true }), "unavailable"],
    [() => json({ consent: null, active: false, filler: "x".repeat(5_000) }), "unavailable"],
    [() => { throw new TypeError("fetch failed"); }, "unavailable"],
    [() => new Promise(() => undefined), "unavailable"],
  ];
  for (const [answer, expected] of cases) {
    // The endless answer ends with the request's own timeout, as `fetch` does.
    const ending = createMcpAppConnectionChecker({
      endpoint: ENDPOINT, clientId: "server", clientSecret: "secret", authMethod: "basic", timeoutMs: 50,
      fetch: Object.assign((_input: string | URL | Request, init?: RequestInit) => Promise.race([
        (async () => answer())(),
        new Promise<never>((_resolve, reject) => init!.signal!.addEventListener("abort", () => reject(init!.signal!.reason), { once: true })),
      ]), { preconnect: fetch.preconnect }),
    });
    expect(await ending.ask("person", "client"), answer.toString()).toEqual(expected as never);
  }
});
