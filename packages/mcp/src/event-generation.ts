import { randomUUID } from "node:crypto";
import type { ConnectedMcpApp } from "./remote-store.js";

export interface HostedEventGeneration {
  readonly principal: string;
  readonly app: ConnectedMcpApp;
  readonly root: string;
  readonly consent?: string;
  readonly sessionId?: string;
  readonly signal: AbortSignal;
  token: string;
  tokenExpiresAt?: number;
}

interface SessionGeneration extends HostedEventGeneration {
  readonly key: string;
  readonly controller: AbortController;
}

/** SDK principals are opaque and never reused, including when a tenant directory or consent is reused. */
export class HostedEventGenerations {
  readonly #roots = new Map<string, { consent?: string; sessions: Map<string, SessionGeneration> }>();
  readonly #principals = new Map<string, SessionGeneration>();

  admit(root: string, app: ConnectedMcpApp, consent: string | undefined, sessionId: string | undefined, token: string, tokenExpiresAt?: number): HostedEventGeneration {
    let group = this.#roots.get(root);
    if (group !== undefined && group.consent !== consent) {
      this.end(root);
      group = undefined;
    }
    // A refresh can inherit listeners only when the token names the same signed session.
    const key = sessionId === undefined ? `token:${token}` : `sid:${sessionId}`;
    const current = group?.sessions.get(key);
    if (current !== undefined) {
      current.token = token;
      current.tokenExpiresAt = tokenExpiresAt;
      this.#principals.delete(current.principal);
      this.#principals.set(current.principal, current);
      return current;
    }
    if (this.#principals.size >= 10_000) this.endSession(this.#principals.keys().next().value!);
    const controller = new AbortController();
    const generation = { principal: randomUUID(), root, app, key, consent, sessionId, controller, signal: controller.signal, token, tokenExpiresAt };
    this.#principals.set(generation.principal, generation);
    group ??= { consent, sessions: new Map() };
    group.sessions.set(key, generation);
    this.#roots.set(root, group);
    return generation;
  }

  get(principal: string): HostedEventGeneration | undefined {
    return this.#principals.get(principal);
  }

  endSession(principal: string): void {
    const generation = this.#principals.get(principal);
    if (generation === undefined) return;
    this.#principals.delete(principal);
    const sessions = this.#roots.get(generation.root)!.sessions;
    sessions.delete(generation.key);
    if (sessions.size === 0) this.#roots.delete(generation.root);
    generation.controller.abort();
  }

  end(root: string): void {
    const group = this.#roots.get(root);
    if (group === undefined) return;
    for (const generation of group.sessions.values()) this.endSession(generation.principal);
  }

  close(): void {
    for (const root of this.#roots.keys()) this.end(root);
  }
}
