import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { canonicalize, fromBase64Url, toBase64Url } from "@tinycloud/share-envelope";
import type { LinkRecord } from "@tinycloud/share-envelope/links";
import workerd from "workerd";
import { fetchWithoutRedirect } from "../src/no-redirect.js";
import { LINK_ID, NETWORK, sendShareRequests } from "./support/redirect-requests.js";

describe("fetchWithoutRedirect", () => {
  const send = (response: Response) => fetchWithoutRedirect(async () => response, "https://node.example/");

  it("refuses every redirect status with a TypeError and releases its body", async () => {
    for (const status of [301, 302, 303, 307, 308]) {
      let cancelled = false;
      const body = new ReadableStream({ cancel() { cancelled = true; } });
      await expect(send(new Response(body, { status, headers: { location: "https://elsewhere.example/" } }))).rejects.toBeInstanceOf(TypeError);
      expect(cancelled).toBe(true);
    }
  });

  it("refuses the opaque redirect a browser answers with", async () => {
    const opaque = Object.defineProperties(new Response(null), { type: { value: "opaqueredirect" }, status: { value: 0 }, ok: { value: false } });
    await expect(send(opaque)).rejects.toBeInstanceOf(TypeError);
  });

  it("returns every other answer, and sends the caller's request", async () => {
    for (const status of [200, 204, 300, 304, 404, 500]) expect((await send(new Response(null, { status }))).status).toBe(status);
    let sent: RequestInit | undefined;
    await fetchWithoutRedirect(async (_input: string, init) => { sent = init; return new Response(); }, "https://node.example/", { method: "POST", body: "x", headers: { a: "b" } });
    expect(sent).toEqual({ method: "POST", body: "x", headers: { a: "b" }, redirect: "manual" });
  });
});

/** Run `sendShareRequests` in workerd, the Cloudflare Workers runtime, with its own network fetch. */
async function sendFromWorker(base: string, worker: string): Promise<Record<string, string>> {
  const dir = await mkdtemp(join(tmpdir(), "share-sdk-workerd-"));
  try {
    await writeFile(join(dir, "worker.js"), worker);
    // 2024-11-11 is the first compatibility date whose fetch accepts the `cache` the links client sends.
    await writeFile(join(dir, "config.capnp"), `using Workerd = import "/workerd/workerd.capnp";
const config :Workerd.Config = (services = [
  (name = "main", worker = (modules = [(name = "worker.js", esModule = embed "worker.js")], compatibilityDate = "2024-11-11", bindings = [(name = "BASE", text = "${base}")])),
  (name = "internet", network = (allow = ["private"])),
]);`);
    const child = Bun.spawn([workerd, "test", join(dir, "config.capnp")], { stdout: "pipe", stderr: "pipe" });
    const [stdout, stderr, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
    const result = /^RESULT (.*)$/m.exec(stdout)?.[1];
    if (code !== 0 || result === undefined) throw new Error(`workerd exited ${code}: ${stdout}${stderr}`);
    return JSON.parse(result) as Record<string, string>;
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

describe("share requests over HTTP", () => {
  const seen: string[] = [];
  let record: LinkRecord | undefined;
  let service: Bun.Server<undefined>;
  let redirector: Bun.Server<undefined>;
  let worker: string;

  beforeAll(async () => {
    const built = await Bun.build({ entrypoints: [join(import.meta.dir, "support/redirect-worker.ts")], target: "browser", format: "esm" });
    if (!built.success) throw new AggregateError(built.logs, "worker build failed");
    worker = await built.outputs[0]!.text();
    service = Bun.serve({
      port: 0,
      hostname: "127.0.0.1",
      async fetch(request) {
        const route = `${request.method} ${decodeURIComponent(new URL(request.url).pathname)}`;
        seen.push(route);
        if (route === `GET /encryption/networks/${NETWORK}`) return Response.json({ networkId: NETWORK, state: "active" });
        if (route === "POST /v1/credential-invitations") return Response.json({ status: "accepted" }, { status: 202 });
        if (route === "POST /v1/links") {
          record = await request.json() as LinkRecord;
          return Response.json({ id: LINK_ID, expiresAt: record.header.expiresAt }, { status: 201 });
        }
        if (route !== `GET /v1/links/${LINK_ID}` || record === undefined) return Response.json({ error: "not_found" }, { status: 404 });
        const { body, ...stored } = record;
        return new Response(fromBase64Url(body), { headers: { "content-type": "application/octet-stream", "x-link-record": toBase64Url(new TextEncoder().encode(canonicalize(stored))) } });
      },
    });
    // Sends every request on to the working service, method and body included: a followed redirect would succeed.
    redirector = Bun.serve({
      port: 0,
      hostname: "127.0.0.1",
      fetch: (request) => new Response("moved", { status: 307, headers: { location: request.url.replace(redirector.url.origin, service.url.origin) } }),
    });
  }, 60_000);
  afterAll(async () => {
    await Promise.all([service?.stop(true), redirector?.stop(true)]);
  });

  for (const [runtime, run] of [["Bun", sendShareRequests], ["workerd", (base: string) => sendFromWorker(base, worker)]] as const) {
    it(`work in ${runtime}`, async () => {
      seen.length = 0;
      expect(await run(service.url.origin)).toEqual({
        network: "active", invitation: "accepted", publish: "published", open: "recording", inspect: "ShareReceiveError: envelope-invalid",
      });
      expect(seen).toEqual([`GET /encryption/networks/${NETWORK}`, "POST /v1/credential-invitations", "POST /v1/links", `GET /v1/links/${LINK_ID}`, `GET /v1/links/${LINK_ID}`]);
    }, 60_000);

    it(`refuse a redirect in ${runtime}, and its target gets no request`, async () => {
      seen.length = 0;
      expect(await run(redirector.url.origin)).toEqual({
        network: "TypeError", invitation: "CredentialInvitationError: transport", publish: "NativeShareLinkError: unavailable", open: "NativeShareLinkError: unavailable", inspect: "ShareReceiveError: fetch-failed",
      });
      expect(seen).toEqual([]);
    }, 60_000);
  }
});
