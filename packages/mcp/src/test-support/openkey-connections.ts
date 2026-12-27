/**
 * A stand-in for the routes OpenKey offers a resource server: token introspection, how a connection stands
 * (`mcp-connection`) and the grant approved on the sign-in page (`mcp-grant`).
 *
 * The rows it answers from are public and named as in OpenKey's database, so OpenKey's own route can serve them:
 * `TC_MCP_TEST_OPENKEY_ROUTES` names a module whose `serve(rows)` returns a request handler for those routes. The
 * tests then run unchanged against that code. A handler that returns undefined leaves the request to the stand-in.
 */
import { decodeJwt } from "jose";

export interface ConsentRow {
  readonly id: string;
  readonly userId: string;
  readonly clientId: string;
  scopes: string[];
  readonly createdAt: Date;
}

export interface ConnectionRow {
  readonly userId: string;
  readonly clientId: string;
  readonly sessionId: string;
  readonly expiresAt: Date;
}

export interface OpenKeyRows {
  readonly consents: ConsentRow[];
  readonly connections: ConnectionRow[];
  /** Grants by person, client and the session key they were signed for. */
  readonly grants: Array<{ userId: string; clientId: string; sessionDid: string; body: Record<string, unknown> }>;
}

type Handler = (request: Request) => Promise<Response | undefined>;

export const RESOURCE_SERVER = { clientId: "mcp-server", clientSecret: "mcp-server-secret", authMethod: "basic" as const };
const SCOPE = "tinycloud:mcp";
/** What the tests' tokens carry; a token is active only while the consent covers all of it. */
const SCOPES = ["openid", "offline_access", SCOPE];

export class FakeOpenKeyConnections {
  readonly rows: OpenKeyRows = { consents: [], connections: [], grants: [] };
  /** Path of every request, in order. */
  readonly calls: string[] = [];
  /** Override `mcp-connection`; `missing` simulates a status endpoint outage returning 404. */
  connectionAnswer: "route" | "missing" | (() => Response | Promise<Response>) = "route";
  /** Answers `introspect` instead of the route. */
  introspectAnswer: "route" | (() => Response) = "route";
  /** Fields put over `mcp-grant`'s answer on its way to the server, whoever gave it; an undefined one is left out. */
  grantChange: Record<string, unknown> = {};
  #serve: Handler | undefined;
  #nextId = 0;

  /** Load the routes under test, when a module for them is configured. */
  async load(): Promise<this> {
    const module = process.env.TC_MCP_TEST_OPENKEY_ROUTES;
    if (module !== undefined) this.#serve = (await import(module) as { serve(rows: OpenKeyRows): Handler }).serve(this.rows);
    return this;
  }

  /** The person approves the client. Approving it again without a disconnect keeps the consent row. Returns the `sid`. */
  connect(userId: string, clientId: string): string {
    if (this.#consent(userId, clientId) === undefined) {
      this.rows.consents.push({
        id: `consent-${++this.#nextId}`, userId, clientId, scopes: [...SCOPES],
        createdAt: new Date(Math.floor(Date.now() / 1000) * 1000),
      });
    }
    const sessionId = `session-${++this.#nextId}`;
    this.rows.connections.push({ userId, clientId, sessionId, expiresAt: new Date(Date.now() + 30 * 86_400_000) });
    return sessionId;
  }

  /** The person signs out everywhere, or 30 days pass: no connection stands, the consent does. */
  endConnections(userId: string, clientId?: string): void {
    this.#drop(this.rows.connections, userId, clientId);
  }

  disconnect(userId: string, clientId: string): void {
    this.#drop(this.rows.consents, userId, clientId);
    this.#drop(this.rows.connections, userId, clientId);
    this.#drop(this.rows.grants, userId, clientId);
  }

  count(path: string): number {
    return this.calls.filter((call) => call === path).length;
  }

  readonly fetch = Object.assign(async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const request = input instanceof Request ? new Request(input, init) : new Request(String(input), init);
    const path = new URL(request.url).pathname.replace("/api/oauth/resource/", "");
    this.calls.push(path);
    if (path === "mcp-connection" && this.connectionAnswer !== "route") {
      return this.connectionAnswer === "missing" ? notFound() : this.connectionAnswer();
    }
    if (path === "introspect" && this.introspectAnswer !== "route") return this.introspectAnswer();
    const answer = await this.#serve?.(request.clone() as Request) ?? await this.#answer(path, request);
    if (path !== "mcp-grant") return answer;
    return Response.json({ ...await answer.json() as Record<string, unknown>, ...this.grantChange }, { status: answer.status });
  }, { preconnect: globalThis.fetch.preconnect });

  async #answer(path: string, request: Request): Promise<Response> {
    const form = new URLSearchParams(await request.text());
    const basic = Buffer.from(`${RESOURCE_SERVER.clientId}:${RESOURCE_SERVER.clientSecret}`).toString("base64");
    if (request.headers.get("authorization") !== `Basic ${basic}`) return Response.json({ error: "invalid_client" }, { status: 401 });
    if (path === "mcp-connection") {
      const userId = form.get("sub");
      const clientId = form.get("app_client_id");
      if (!userId || !clientId) return Response.json({ error: "invalid_request" }, { status: 400 });
      const consent = this.#consent(userId, clientId);
      return Response.json({
        consent: consent === undefined ? null : `value-of-${consent.id}`,
        active: consent?.scopes.includes(SCOPE) === true && this.#connected(userId, clientId),
      });
    }
    const claims = decodeJwt(form.get("token") ?? "");
    const { sub, azp, sid } = claims as { sub: string; azp: string; sid: string };
    const consent = this.#consent(sub, azp);
    const active = consent !== undefined && consent.scopes.includes(SCOPE) && this.#connected(sub, azp, sid) &&
      claims.iat! >= consent.createdAt.getTime() / 1000;
    if (path === "introspect") {
      return Response.json(active ? { ...claims, active, client_id: azp } : { active: false });
    }
    if (path === "mcp-grant") {
      const sessionDid = form.get("session_did")?.split("#")[0];
      const grant = this.rows.grants.find((row) => row.userId === sub && row.clientId === azp && row.sessionDid.split("#")[0] === sessionDid);
      return Response.json(active && grant !== undefined
        ? { granted: true, sub, aud: claims.aud, client_id: azp, ...grant.body }
        : { granted: false });
    }
    return notFound();
  }

  #consent(userId: string, clientId: string): ConsentRow | undefined {
    return this.rows.consents.find((row) => row.userId === userId && row.clientId === clientId);
  }

  #connected(userId: string, clientId: string, sessionId?: string): boolean {
    return this.rows.connections.some((row) => row.userId === userId && row.clientId === clientId &&
      (sessionId === undefined || row.sessionId === sessionId) && row.expiresAt.getTime() > Date.now());
  }

  #drop(rows: Array<{ userId: string; clientId: string }>, userId: string, clientId?: string): void {
    for (let index = rows.length - 1; index >= 0; index--) {
      if (rows[index]!.userId === userId && (clientId === undefined || rows[index]!.clientId === clientId)) rows.splice(index, 1);
    }
  }
}

/** OpenKey's answer for a route it does not have (`app.notFound` in apps/api/src/index.ts). */
export function notFound(): Response {
  return Response.json({ error: "Not found" }, { status: 404 });
}
