import { homedir } from "node:os";
import { statSync } from "node:fs";
import { join } from "node:path";
// tsup bundles this table; Bun reads it directly. TypeScript's Node16 mode predates import attributes.
// @ts-expect-error TS2823
import table from "./clients.json" with { type: "json" };

export const CLIENT_NAMES = Object.keys(table.clients);

type ClientName = keyof typeof table.clients;

interface SkillClient {
  label: string;
  roots: string[];
  instructions?: string;
}

/** `~/…` is user scope; `{ENV|fallback}` is the table's environment override syntax. */
function expand(path: string, home: string, env: NodeJS.ProcessEnv): string {
  const fromEnv = path.replace(/\{(\w+)\|([^}]*)\}/g, (_, name: string, fallback: string) => env[name]?.trim() || fallback);
  return fromEnv.startsWith("~/") ? join(home, fromEnv.slice(2)) : fromEnv;
}

function instructionsPath(client: ClientName, home: string, env: NodeJS.ProcessEnv): string | undefined {
  switch (client) {
    case "claude-code": return expand("{CLAUDE_CONFIG_DIR|~/.claude}/CLAUDE.md", home, env);
    case "codex": {
      const dir = expand("{CODEX_HOME|~/.codex}", home, env);
      const override = join(dir, "AGENTS.override.md");
      return statSync(override, { throwIfNoEntry: false })?.isFile() ? override : join(dir, "AGENTS.md");
    }
    case "opencode": {
      const agents = join(home, ".config/opencode/AGENTS.md");
      const claude = join(home, ".claude/CLAUDE.md");
      // Creating AGENTS.md would hide the Claude fallback OpenCode is already reading.
      return !statSync(agents, { throwIfNoEntry: false })?.isFile() &&
        statSync(claude, { throwIfNoEntry: false })?.isFile() ? claude : agents;
    }
    // Per-user files documented by the clients, not workspace instructions or settings UIs.
    case "amp": return join(home, ".config/amp/AGENTS.md");
    case "copilot": return expand("{COPILOT_HOME|~/.copilot}/copilot-instructions.md", home, env);
    case "gemini": return join(home, ".gemini/GEMINI.md");
    case "omp": return expand("{PI_CODING_AGENT_DIR|~/.omp/agent}/AGENTS.md", home, env);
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
    if (present && statSync(expand(present, home, env), { throwIfNoEntry: false })?.isDirectory()) selected.add(name);
  }
  if (!selected.size) selected.add("agents");
  return Array.from(selected, name => {
    const { label, folders } = table.clients[name];
    return {
      label,
      roots: folders.map(folder => expand(table.folders[folder as keyof typeof table.folders].user, home, env)),
      instructions: instructionsPath(name, home, env),
    };
  });
}
