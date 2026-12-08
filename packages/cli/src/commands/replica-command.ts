import { Command } from "commander";
import { CLI_NAME } from "@tinycloud/operations/cli-name";

export function registerReplicaCommand(program: Command): void {
  const replica = program
    .command("replica")
    .description("Durable read-only local replicas of a KV prefix (sync online, read offline) [beta]")
    .addHelpText(
      "after",
      `
Local replicas are a beta feature: commands, output and on-disk format may change in a minor release.

A replica keeps the latest state of one KV prefix on this device. \`sync\` pulls
the tinycloud.kv/sync feed from the replica's pinned host under a device grant;
\`get\`, \`list\`, \`status\` and \`reset\` never touch the network.

Exit codes: 0 ok; 1 busy, runtime or storage error; 2 usage, NOT_COVERED,
SECRETS_OPT_IN_REQUIRED; 3 grant missing; 4 key absent, deleted, content missing
or coverage incomplete; 5 grant expired, revoked or not yet valid; 6 network;
7 node, protocol or integrity error; 10 storage full.`,
    );

  replica
    .command("report")
    .description("Read-only report of persisted replication events and identity partitions")
    .option("--since <duration>", "Include events from the last duration (default: 24h)", "24h")
    .option("--purge", "Refused: named replica reset --replica <name> --purge only; flag-owned purge unavailable (TC-1309)")
    .option("--clear-pending", "Refused: no equivalent pending-clear command yet (TC-1309)")
    .action(async (options, cmd: Command) => (await import("./replica.js")).runReplicaReport(options, cmd));

  replica
    .command("sync")
    .description("Create or update a replica from its source host")
    .option("--replica <name>", "Replica name (default: the profile's only replica, or one named after the prefix)")
    .option("--space <id|name>", "Space to replicate (first sync; default: the space of the sync grant)")
    .option("--prefix <prefix>", "KV prefix to replicate, e.g. notes/ (first sync)")
    .option("--retention-grant <cid>", "CID of a tinycloud.kv/retain grant: keep local reads after the sync grant expires")
    .option("--limit <n>", "Feed page size (1-1000)", (value) => Number.parseInt(value, 10))
    .option("--allow-secrets", "Opt in to copying ciphertext from a secrets space, vault prefix, or whole space")
    .action(async (options, cmd: Command) => (await import("./replica.js")).runReplicaSync(options, cmd));

  replica
    .command("get <key>")
    .description("Read a key from the local replica (never touches the network)")
    .option("--replica <name>", "Replica name")
    .option("--raw", "Write the value's bytes to stdout")
    .option("-o, --output <file>", "Write the value to a file (atomically, mode 0600)")
    .option("--no-verify", "Skip re-hashing the stored content")
    .action(async (key: string, options, cmd: Command) => (await import("./replica.js")).runReplicaGet(key, options, cmd));

  replica
    .command("list [prefix]")
    .description("List live keys in the local replica (never touches the network)")
    .option("--replica <name>", "Replica name")
    .option("--after <key>", "Start after this key")
    .option("--limit <n>", "Maximum keys", (value) => Number.parseInt(value, 10))
    .action(async (prefix: string | undefined, options, cmd: Command) =>
      (await import("./replica.js")).runReplicaList(prefix, options, cmd));

  replica
    .command("status")
    .description("Show one replica's sync state, authority and counts, or all of them")
    .option("--replica <name>", "Replica name")
    .action(async (options, cmd: Command) => (await import("./replica.js")).runReplicaStatus(options, cmd));

  replica
    .command("reset")
    .description("Clear a replica's entries, content and cursor (keeps its configuration and grant)")
    .option("--replica <name>", "Replica name")
    .option("--purge", "Remove the replica entirely")
    .action(async (options, cmd: Command) => (await import("./replica.js")).runReplicaReset(options, cmd));
}
