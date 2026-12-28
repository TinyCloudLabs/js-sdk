import type { ConnectedMcpApp } from "../remote-store.js";

/** A person's connection of the client the hosted tests sign tokens for (`azp`). */
export function appOf(subject: string, clientId = "claude-test"): ConnectedMcpApp {
  return { subject, clientId };
}
