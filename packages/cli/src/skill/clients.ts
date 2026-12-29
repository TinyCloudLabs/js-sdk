import { homedir } from "node:os";
import { statSync } from "node:fs";
import { join } from "node:path";
// tsup bundles this table; Bun reads it directly. TypeScript's Node16 mode predates import attributes.
// @ts-expect-error TS2823
import table from "./clients.json" with { type: "json" };

export const CLIENT_NAMES = Object.keys(table.clients);

type ClientName = keyof typeof table.clients;

export interface ScopedPath {
  path: string;
  allowedRoot: string;
}

interface SkillClient {
  label: string;
  roots: ScopedPath[];
  instructions?: ScopedPath;
}

function resolveTilde(path: string, home: string): string {
  return path === "~" ? home : path.startsWith("~/") ? join(home, path.slice(2)) : path;
}

/** `~/…` is user scope; `{ENV|fallback}` is the table's environment override syntax. */
function expandPath(template: string, home: string, env: NodeJS.ProcessEnv): ScopedPath {
  let allowedRoot = home;
  const fromEnv = template.replace(/\{(\w+)\|([^}]*)\}/g, (_, name: string, fallback: string) => {
    const value = env[name]?.trim();
    if (value) {
      allowedRoot = value;
      return value;
    }
    return fallback;
  });
  return {
    path: resolveTilde(fromEnv, home),
    allowedRoot: resolveTilde(allowedRoot, home),
  };
}

function instructionsPath(client: ClientName, home: string, env: NodeJS.ProcessEnv): ScopedPath | undefined {
  switch (client) {
    case "claude-code": return expandPath("{CLAUDE_CONFIG_DIR|~/.claude}/CLAUDE.md", home, env);
    case "codex": {
      const { path: dir, allowedRoot } = expandPath("{CODEX_HOME|~/.codex}", home, env);
      const override = join(dir, "AGENTS.override.md");
      return {
        path: statSync(override, { throwIfNoEntry: false })?.isFile() ? override : join(dir, "AGENTS.md"),
        allowedRoot,
      };
    }
    case "opencode": {
      const agents = join(home, ".config/opencode/AGENTS.md");
      const claude = join(home, ".claude/CLAUDE.md");
      // Creating AGENTS.md would hide the Claude fallback OpenCode is already reading.
      return {
        path: !statSync(agents, { throwIfNoEntry: false })?.isFile() &&
          statSync(claude, { throwIfNoEntry: false })?.isFile() ? claude : agents,
        allowedRoot: home,
      };
    }
    // Per-user files documented by the clients, not workspace instructions or settings UIs.
    case "amp": return { path: join(home, ".config/amp/AGENTS.md"), allowedRoot: home };
    case "copilot": return expandPath("{COPILOT_HOME|~/.copilot}/copilot-instructions.md", home, env);
    case "gemini": return { path: join(home, ".gemini/GEMINI.md"), allowedRoot: home };
    case "omp": return expandPath("{PI_CODING_AGENT_DIR|~/.omp/agent}/AGENTS.md", home, env);
    default: return undefined;
  }
}

/** Include the running client, even before its user config folder exists. */
export function skillClients(agent?: string): SkillClient[] {
  if (agent !== undefined && !Object.hasOwn(table.clients, agent)) {
    throw new Error(`Unknown agent. Choose ${CLIENT_NAMES.join(", ")}.`);
  }
  const home = homedir();
  const env = process.env;
  const running = agent as ClientName | undefined ??
    (env.CODEX_THREAD_ID ? "codex" : env.CLAUDECODE === "1" ? "claude-code" : env.GEMINI_CLI === "1" ? "gemini" : undefined);
  const selected = new Set<ClientName>();
  if (running) selected.add(running);
  for (const name of CLIENT_NAMES as ClientName[]) {
    const present = name === "codex" ? "{CODEX_HOME|~/.codex}"
      : name === "copilot" ? "{COPILOT_HOME|~/.copilot}" : table.clients[name].present;
    if (present && statSync(expandPath(present, home, env).path, { throwIfNoEntry: false })?.isDirectory()) selected.add(name);
  }
  if (!selected.size) selected.add("agents");
  return Array.from(selected, name => {
    const { label, folders } = table.clients[name];
    return {
      label,
      roots: folders.map(folder => expandPath(table.folders[folder as keyof typeof table.folders].user, home, env)),
      instructions: instructionsPath(name, home, env),
    };
  });
}
