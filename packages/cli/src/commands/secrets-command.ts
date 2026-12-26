import { Command } from "commander";
import { CLI_NAME } from "@tinycloud/operations/cli-name";
import type { OpenKeyAcquisition } from "./auth.js";

const SECRET_TYPES = ["secret", "totp", "username", "password"] as const;
const DEFAULT_WAIT_TIMEOUT = "5m";

export function registerSecretsCommand(
  program: Command,
  openKeyAcquisition?: OpenKeyAcquisition,
): void {
  const secrets = program.command("secrets").description("Encrypted secrets management")
    .addHelpText("after", `
Examples:
  ${CLI_NAME} secrets request API_KEY --owner "$OWNER"  Print an add link (OWNER is the owner's did:pkh:…)
  ${CLI_NAME} secrets wait API_KEY --timeout 0 --json   Check once whether the secret is ready`);

  const network = secrets
    .command("network")
    .description("Manage the default secrets encryption network");

  network
    .command("show [nameOrNetworkId]")
    .description("Show a secrets encryption network")
    .option("--private-key <hex>", "Ethereum private key override (or set TC_PRIVATE_KEY)")
    .action(async (nameOrNetworkId: string | undefined, options, cmd) =>
      (await import("./secrets.js")).runSecretsNetworkShow(nameOrNetworkId, options, cmd));

  network
    .command("init [name]")
    .description("Create a secrets encryption network if needed")
    .option("--private-key <hex>", "Ethereum private key override (or set TC_PRIVATE_KEY)")
    .action(async (name: string | undefined, options, cmd) =>
      (await import("./secrets.js")).runSecretsNetworkInit(name, options, cmd));

  secrets
    .command("doctor [name]")
    .description("Check secrets setup and optional secret access")
    .option("--scope <scope>", "Logical secret scope")
    .option("--space <name|uri>", "Target a non-default secrets space (short name or full URI)")
    .option("--network <name>", "Encryption network name", "default")
    .option("--private-key <hex>", "Ethereum private key (or set TC_PRIVATE_KEY)")
    .action(async (name: string | undefined, options, cmd) =>
      (await import("./secrets.js")).runSecretsDoctor(name, options, cmd, openKeyAcquisition));

  // tc secrets list
  secrets
    .command("list")
    .description("List secrets")
    .option("--scope <scope>", "Logical secret scope")
    .option("--space <name|uri>", "Target a non-default secrets space (short name or full URI)")
    .option("--private-key <hex>", "Ethereum private key (or set TC_PRIVATE_KEY)")
    .action(async (options, cmd) =>
      (await import("./secrets.js")).runSecretsList(options, cmd, openKeyAcquisition));

  // tc secrets get <name>
  secrets
    .command("get <name>")
    .description("Get a secret value")
    .option("--scope <scope>", "Logical secret scope")
    .option("--space <name|uri>", "Target a non-default secrets space (short name or full URI)")
    .option("--raw", "Output raw value (no JSON wrapping)")
    .option("--value-only", "Output only the secret value (alias for --raw)")
    .option("-o, --output <file>", "Write value to file")
    .option("--delegation <source>", "Delegation file path or imported profile name")
    .option("--private-key <hex>", "Ethereum private key (or set TC_PRIVATE_KEY)")
    .action(async (name: string, options, cmd) =>
      (await import("./secrets.js")).runSecretsGet(name, options, cmd, openKeyAcquisition));

  // tc secrets run [names...] -- <command> [args...]
  secrets
    .command("run [names...]")
    .description("Run a command with secrets in its environment")
    .usage("[options] [names...] -- <command> [args...]")
    .option(
      "--map <NAME=ENV_VAR>",
      "Give secret NAME to the command as environment variable ENV_VAR (repeatable)",
      (value: string, previous: string[] | undefined) => [...(previous ?? []), value],
    )
    .option("--scope <scope>", "Logical secret scope")
    .option("--space <name|uri>", "Target a non-default secrets space (short name or full URI)")
    .option("--delegation <source>", "Delegation file path or imported profile name")
    .option("--private-key <hex>", "Ethereum private key (or set TC_PRIVATE_KEY)")
    .action(async (operands: string[], options, cmd: Command) =>
      (await import("./secrets.js")).runSecretsRun(operands, options, cmd, openKeyAcquisition));

  // tc secrets put <name> [value]
  secrets
    .command("put <name> [value]")
    .description("Store a secret")
    .option("--scope <scope>", "Logical secret scope")
    .option("--space <name|uri>", "Target a non-default secrets space (short name or full URI)")
    .option("--file <path>", "Read value from file")
    .option("--stdin", "Read value from stdin")
    .option("--type <type>", `What the secret is: ${SECRET_TYPES.join(", ")} (default: secret). A totp secret must be a base32 seed or an otpauth:// link.`)
    .option("--private-key <hex>", "Ethereum private key (or set TC_PRIVATE_KEY)")
    .action(async (name: string, value: string | undefined, options, cmd) =>
      (await import("./secrets.js")).runSecretsPut(name, value, options, cmd, openKeyAcquisition));

  // tc secrets delete <name>
  secrets
    .command("delete <name>")
    .description("Delete a secret")
    .option("--scope <scope>", "Logical secret scope")
    .option("--space <name|uri>", "Target a non-default secrets space (short name or full URI)")
    .option("--private-key <hex>", "Ethereum private key (or set TC_PRIVATE_KEY)")
    .action(async (name: string, options, cmd) =>
      (await import("./secrets.js")).runSecretsDelete(name, options, cmd, openKeyAcquisition));

  network
    .command("grant")
    .argument("<recipientDid>")
    .argument("[name]", "network name (default: default)")
    .description("Let someone read every secret in an encryption network")
    .option("--expiry <duration>", "How long the grant lasts, for example 30m, 1h or 2d. Default 1h, at most 7d; longer values are cut to 7d.")
    .option("--private-key <hex>", "Ethereum private key override (or set TC_PRIVATE_KEY)")
    .action(async (recipientDid: string, name: string | undefined, options, cmd) =>
      (await import("./secrets.js")).runSecretsNetworkGrant(recipientDid, name, options, cmd));

  // tc secrets migrate [names...]
  secrets
    .command("migrate [names...]")
    .description("Move secrets in the older format onto each secret's own key (counts only, never values)")
    .option("--scope <scope>", "Only secrets in this logical scope")
    .option("--space <name|uri>", "Target a non-default secrets space (short name or full URI)")
    .option("--dry-run", "Count what would move without changing anything")
    .option("--private-key <hex>", "Ethereum private key (or set TC_PRIVATE_KEY)")
    .action(async (names: string[], options, cmd) =>
      (await import("./secrets.js")).runSecretsMigrate(names, options, cmd));

  // tc secrets request <names...>
  secrets
    .command("request <name...>")
    .description("Ask the owner to add secrets; use --with-access to request read access as well")
    .option("--with-access", "Request read access to one unscoped secret on the same link when Secret Manager supports it")
    .option("--timeout <duration>", "With --with-access: resume the same approval for up to Ns or Nm (default: 30s)")
    .option("--scope <scope>", "Logical secret scope")
    .option("--app <id>", "Derive the scope from an app id (instead of --scope)")
    .option("--owner <did>", "Owner did:pkh when the profile does not record one")
    .option("--requester <label>", "Who is asking, shown to the owner (default: user@host)")
    .option("--open", "Also open the link in a browser")
    .option("--private-key <hex>", "Ethereum private key (or set TC_PRIVATE_KEY); a local key cannot request")
    .action(async (names: string[], options, cmd) =>
      (await import("./secrets.js")).runSecretsRequest(names, options, cmd));

  // tc secrets manage [names...]
  secrets
    .command("manage [name...]")
    .description("Open the TinyCloud Secrets Manager, optionally at the named secrets")
    .option("--scope <scope>", "Logical secret scope")
    .option("--app <id>", "Derive the scope from an app id (instead of --scope)")
    .option("--no-open", "Print the URL without opening a browser")
    .action(async (names: string[], options) =>
      (await import("./secrets.js")).runSecretsManage(names, options));

  // tc secrets wait <name...>: the parent holds no TinyCloud state and
  // resolves no owner; each attempt is a `secrets probe` child (plan §2.4).
  secrets
    .command("wait <name...>")
    .description("Wait until named secrets exist. Never signs in: needs a stored session, not TC_PRIVATE_KEY")
    .option("--scope <scope>", "Logical secret scope")
    .option("--app <id>", "Derive the scope from an app id (instead of --scope)")
    .option("--owner <did>", "Expected owner did:pkh, checked against the profile's live identity")
    .option("--timeout <duration>", "0 (one attempt), Ns or Nm; at most 9m", DEFAULT_WAIT_TIMEOUT)
    .action(async (names: string[], options, cmd) =>
      (await import("./secrets.js")).runSecretsWaitCommand(names, options, cmd));

  // Internal: one `tinycloud.secrets.status` attempt for `secrets wait`. It
  // prints the canonical envelope as one JSON line and writes no profile state.
  secrets
    .command("probe <name...>", { hidden: true })
    .option("--scope <scope>", "Logical secret scope")
    .option("--owner <did>", "Requested owner did:pkh")
    .action(async (names: string[], options, cmd) =>
      (await import("./secrets.js")).runSecretsProbe(names, options, cmd));
}
