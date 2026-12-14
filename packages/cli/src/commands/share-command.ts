import { Command, Option } from "commander";

const SHARE_ORIGIN = "https://share.tinycloud.xyz";

export function registerShareCommand(program: Command): void {
  const share = program.command("share").description("Publish and consume TinyCloud Share links");

  share.command("publish <files...>")
    .description("Publish one or more bounded files as a Share, or a folder with an index.html as one self-contained page (anyone links only)")
    .option("--name <filename>", "Filename for stdin input, or the published .html name of a folder")
    .option("--to <target>", "Share target: anyone, a did:, an email, domain:<name>, or x:<account id|@handle>", "anyone")
    .option("--credential-descriptor <path>", "Email credential flow descriptor JSON")
    .option("--issuer-did <did>", "Trusted email credential issuer DID")
    .option("--issuer-kid <kid>", "Trusted email credential issuer key ID")
    .option("--notify", "Email an exact-email recipient, or a domain mailbox on node 1.17.3+")
    .option("--notify-to <address>", "Mailbox to invite for --to domain:<name> --notify (node 1.17.3+)")
    .option("--expires <duration>", "Share lifetime (default 7d)")
    .option("--renew <duration>", "Opt in to renewal: for this long after publishing (at most 30d), `share renew <id>` issues a fresh link (anyone links only; off by default)")
    .option("--max-bytes <bytes>", "Bound input bytes")
    .option("--media-type <type>", "Media type for a single input")
    .option("--action <actions...>", "Addressed permission: read, list, or edit")
    .option("--prefix", "Publish multiple inputs beneath one addressed prefix")
    .option("--binary", "Allow non-UTF-8 bearer content")
    .option("--artifact <id>", "Publish as the next write-once version of an artifact (\"new\" starts one); the share is pinned to that version")
    // Hidden: accepted only so it fails with a clear message instead of "unknown option" (see ONGOING_UNAVAILABLE).
    .addOption(new Option("--ongoing").hideHelp())
    .option("--note <text>", "Note stored with the artifact version")
    .option("--json", "Print versioned redacted JSON")
    .option("--full-link", "Print the full self-contained link instead of a short link (addressed shares)")
    .option("--viewer-origin <origin>", "Canonical HTTPS viewer origin", SHARE_ORIGIN)
    .action(async (files: string[], options, command: Command) =>
      (await import("./share.js")).runSharePublish(files, options, command));

  share.command("inspect [url]")
    .description("Verify a share link and print safe metadata")
    .option("--stdin", "Read the complete URL from stdin")
    .option("--json", "Print versioned redacted JSON")
    .option("--viewer-origin <origin>", "Require this canonical Share origin", SHARE_ORIGIN)
    .action(async (url: string | undefined, options, command: Command) =>
      (await import("./share.js")).runShareInspect(url, options, command));

  share.command("versions <artifact-id>")
    .description("List the write-once versions of an artifact, and the shares pinned to each")
    .option("--json", "Print versioned JSON")
    .action(async (artifactId: string, options, command: Command) =>
      (await import("./share.js")).runShareVersions(artifactId, options, command));

  share.command("receive [url]")
    .description("Verify and receive a share link")
    .option("--stdin", "Read the complete URL from stdin")
    .option("--output <directory>", "Create the file in this directory")
    .option("--stdout", "Write verified plaintext bytes to stdout")
    .option("--force", "Allow replacing an existing non-symlink output")
    .option("--max-bytes <bytes>", "Bound received content bytes")
    .option("--json", "Print versioned redacted JSON")
    .option("--viewer-origin <origin>", "Require this canonical Share origin", SHARE_ORIGIN)
    .action(async (url: string | undefined, options, command: Command) =>
      (await import("./share.js")).runShareReceive(url, options, command));

  share.command("renew <id>")
    .description("Issue a fresh link for a share published with --renew; only its sharer can, and the old link still ends at its own expiry")
    .option("--expires <duration>", "How long the new link lasts (default: the share's first lifetime, within its renewal window)")
    .option("--json", "Print versioned redacted JSON")
    .action(async (id: string, options, command: Command) =>
      (await import("./share.js")).runShareRenew(id, options, command));

  share.command("list")
    .description("List encrypted sender history without complete bearer URLs")
    .option("--json", "Print versioned redacted JSON")
    .action(async (options, command: Command) =>
      (await import("./share.js")).runShareList(options, command));

  share.command("show <id>")
    .description("Show one redacted sender-history record")
    .option("--reveal-link", "Explicitly include the complete link")
    .option("--json", "Print versioned redacted JSON")
    .action(async (id: string, options, command: Command) =>
      (await import("./share.js")).runShareShow(id, options, command));

  share.command("notify <id>")
    .description("Retry idempotent delivery within 5 minutes of publication; after that publish a new share")
    .requiredOption("--to <address>", "Recipient email")
    .option("--json", "Print versioned JSON")
    .action(async (id: string, options, command: Command) =>
      (await import("./share.js")).runShareNotify(id, options, command));

  share.command("revoke <id>")
    .description("Revoke a bearer or addressed share this profile created")
    .option("--ancestor", "Bearer shares: revoke the owner delegation ancestry (addressed shares always revoke every root)")
    .option("--json", "Print versioned JSON")
    .action(async (id: string, options, command: Command) =>
      (await import("./share.js")).runShareRevoke(id, options, command));

  share.command("unlink <id>")
    .description("Delete a share's short link now; the share itself is not revoked")
    .option("--json", "Print versioned JSON")
    .action(async (id: string, options, command: Command) =>
      (await import("./share.js")).runShareUnlink(id, options, command));

  const history = share.command("history").description("Inspect and repair the local sender-share history");
  history.command("recover")
    .description("Move an unreadable sender-share history file aside under a timestamped name. Nothing is deleted or overwritten, so a new history can start.")
    .option("--json", "Print versioned JSON")
    .action(async (options, command: Command) =>
      (await import("./share.js")).runShareHistoryRecover(options, command));
}
