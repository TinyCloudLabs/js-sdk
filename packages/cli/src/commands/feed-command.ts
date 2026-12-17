import { Command } from "commander";

const FEED_PREFIX = "xyz.tinycloud.tinychat/feed";

function agentOptions(command: Command): Command {
  return command
    .requiredOption("--agent <token>", "Stable owner-scoped agent token")
    .option("--space <name|uri>", "Owner space containing the feed resources", "applications");
}

export function registerFeedCommand(program: Command): void {
  const feed = program.command("feed").description("SQLite agent cards, owner responses and durable runtime handoff")
    .addHelpText("after", `
Owner connection provisions separate output and response databases and activates one
bundled delegation. Agent labels and tokens select resources, never confer authority.
TinyCloud One's owner grant uses ${FEED_PREFIX}/ (trailing slash namespace); agent grants
name exact output, response and response-hook resources. No agent schema or response write.

publish/respond/message/handling read JSON files carrying full card/revision/issuance
and response IDs. Retain the same response ID when retrying a saved answer or message.
Messages never answer cards; saving an answer is not acknowledgement or completion.
Owner comments must be answered inline via \`feed reply\` (or \`feed publish --in-reply-to\`
when revising the card).

watch requires Bun or Node.js 22.13+ (built-in SQLite). It subscribes to response hooks,
reconnects on its own, and keeps a durable per-recipient ledger, so a restart delivers only
responses that recipient has not had. Without --runner or --webhook it prints each response
header as one JSON line on stdout. --runner is a JSON argv array, never a shell command; the
runner receives allowlisted response-header JSON on stdin and must exit zero only after durable
acceptance. --webhook POSTs a signed JSON envelope to an HTTPS URL (or local loopback HTTP)
using the secret in --webhook-secret-file (--webhook-format standard|openbot, default standard);
redirects are rejected and only HTTP 2xx confirms delivery. --auto-ack records an idempotent
acknowledged handling receipt only after delivery confirms. --install-service, --uninstall-service,
and --service-status manage background systemd user or launchd supervision (--dry-run prints
the unit or plist without writing; stdout-only installs are refused). --once exits after the
first batch it hands off, to wake a runtime whose tools return when a command exits. Uncertain
delivery remains unconfirmed and is never automatically repeated. Renewal and periodic
reconciliation keep catching up after disconnects or stalls with bounded retry backoff; hook
notifications are wakeups, not replay or execution proof. stdout lines carry the owner's response
content, as sensitive as the runner's stdin: never pipe them into shared logs.
Direct messages also appear as a single \`kind: "direct_message"\` event keyed by \`messageId\`,
not by sequence. If the card copy is already stored, the event includes its exact identity.
Recheck for the copy by that ID before replying. Direct messages do not record auto-acks.
For background services, \`tinycloud watch --agent <token> --recipient <id> --install-service\`
is the recommended unified service (feed, Courier and credential expiry on one stream); it
imports this agent's feed-<agent>.sqlite deliveries once for the same recipient, so cutover
does not repeat them. Use the single-agent \`feed watch\` command for direct message events.
Private typed payloads are saved atomically with respond/message --payload-file and read
explicitly with feed payload. Default notifications include metadata, never payload data.

card-md prints the owner's card.md: {text, version, updatedAt}. When the owner hasn't set one it
prints the default instead, as {text, version, default: true}.
publish and watch print the text once on stderr when its version differs from the last
one this profile saw for the agent. publish also adds cardMd {version} to its JSON each time,
with default: true while it is the default.
An agent connected before card.md existed reads it with the same grant.

export captures an owner-only raw KV snapshot to an unused private file. Source space,
slash prefix and output are explicit; source get/sync grants are separate from feed SQL.
`);

  feed.command("export").description("Owner: export lossless raw source bytes without classification or restore")
    .requiredOption("--source-space <uri>", "Explicit full tinycloud:... source-space URI")
    .requiredOption("--prefix <prefix/>", "Explicit full space-relative source namespace ending in /")
    .requiredOption("--out <file>", "Unused owner-only raw snapshot output file; never stdout or an implicit overwrite")
    .option("--sidecars <file>", "Explicit JSON array of sourceKey/sourceArea/path sidecar records")
    .action(async (options, command) => (await import("./feed.js")).runFeedExport(options, command));

  feed.command("import").description("Owner: restore a prepared FORMAT1 bundle and retain its private source archive")
    .requiredOption("--space <uri>", "Explicit full tinycloud:... target-space URI; no primary-space inference")
    .requiredOption("--file <file>", "Owner-only prepared FORMAT1 JSON bundle")
    .action(async (options: { space: string; file: string }, command: Command) =>
      (await import("./feed.js")).runFeedImport(options, command));

  agentOptions(feed.command("connect").description("Owner: provision an agent feed and activate its exact bundled grant"))
    .requiredOption("--to <did>", "Authenticated agent DID receiving the grant")
    .requiredOption("--label <label>", "Owner registry display label")
    .option("--expiry <duration>", "Delegation expiry duration", "24h")
    .action(async (options, command) => (await import("./feed.js")).runFeedConnect(options, command));

  agentOptions(feed.command("disconnect").description("Owner: revoke an agent's feed grant and remove it from the registry"))
    .addHelpText("after", `
Reads the grant ID from the owner registry and revokes it with this profile's own key, so no OpenKey approval is
needed. Run it with the profile that ran feed connect: a profile can revoke only grants its own key issued. The registry
row is removed only after the revoke succeeds; the token stays reserved for the same agent DID.
`)
    .action(async (options, command) => (await import("./feed.js")).runFeedDisconnect(options, command));

  agentOptions(feed.command("publish").description("Agent: publish an immutable card issuance"))
    .requiredOption("--file <path>", "Card JSON file")
    .option("--supersedes <cardId>", "After publishing, withdraw this earlier card so a corrected re-post leaves no duplicate")
    .option("--in-reply-to <responseId>", "Tie this revision (> 1) to an owner comment, preserving prior replies and acknowledging it")
    .option("--reply <text>", "Inline reply text explaining what changed (requires --in-reply-to)")
    .option("--reply-file <path>", "UTF-8 file containing the inline reply text (requires --in-reply-to)")
    .addHelpText("after", `
publish checks the card's outer fields and refuses a card that fails, naming each failing field and why. A card that passes
is always published; the payload is then checked and anything Home will not draw as intended is reported as a warning on
stderr and in the JSON "warnings" list: a page without payload.page.image or payload.page.questions (Home shows a plain
card), a top-level field that was dropped, a payload.priority outside 0-5, an unknown payload.render, a decision with no
payload.brief, and any invalid payload.replies entries. --supersedes <cardId> then withdraws that earlier card (see feed withdraw);
it is checked before anything is published. --in-reply-to <responseId> requires revision > 1 and --reply <text> (or --reply-file,
or a new payload.replies entry referencing <responseId>); it preserves prior payload.replies, tags revisedCard: true, and
records an acknowledged handling receipt after publishing.
`)
    .action(async (options, command) => (await import("./feed.js")).runFeedPublish(options, command));

  agentOptions(feed.command("reply").description("Agent: reply inline to an owner comment without changing the card (or post a typed sitrep thread reply)"))
    .requiredOption("--card <cardId>", "Full card ID")
    .requiredOption("--to <responseId>", "Owner comment responseId (raw id, without 'me:')")
    .option("--text <text>", "Inline reply text (1-2500 characters; links allowed)")
    .option("--text-file <path>", "UTF-8 file containing the inline reply text")
    .option("--from <name>", "Display sender override for typed sitrep thread replies")
    .option("--no-ack", "Skip recording an automatic acknowledged handling receipt")
    .addHelpText("after", `
Publishes a reply-only revision on plain cards (preserving payload.render, prior payload.replies, and any existing owner
answer) or a sitrepThread wrapper card on typed sitrep cards, then records an idempotent acknowledged handling receipt
unless --no-ack is passed.
`)
    .action(async (options, command) => (await import("./feed.js")).runFeedReply(options, command));

  agentOptions(feed.command("withdraw").description("Agent: withdraw a published card, so Home moves it out of the live feed and stops asking for an answer"))
    .requiredOption("--card <cardId>", "ID of the card to withdraw")
    .addHelpText("after", `
The Feed is append-only: it keeps every revision and shows the newest per card ID, and nothing is deleted. withdraw publishes a new
revision of the same card with needsResponse false and payload.expiresAt a few minutes ago, so Home files it under Expired. Earlier
revisions stay readable, and a card that is already withdrawn is reported, not written again. To replace a card with a
corrected one under a new ID, use feed publish --supersedes <cardId>.
`)
    .action(async (options, command) => (await import("./feed.js")).runFeedWithdraw(options, command));

  agentOptions(feed.command("card-md").description("Agent: read the owner's card.md, the owner's instructions for the cards you post"))
    .action(async (options, command) => (await import("./feed.js")).runFeedCardMd(options, command));

  agentOptions(feed.command("respond").description("Owner: append a response bound to an exact card revision and issuance"))
    .requiredOption("--file <path>", "Response JSON file including its durable full responseId")
    .option("--payload-file <path>", "Private typed JSON payload envelope, stored separately from the response header")
    .action(async (options, command) => (await import("./feed.js")).runFeedRespond(options, command));

  agentOptions(feed.command("message").description("Owner: send a note without answering or superseding a card"))
    .requiredOption("--file <path>", "Message JSON with kind=message, text and full response/card/revision/issuance IDs")
    .option("--payload-file <path>", "Private typed JSON payload envelope, stored separately from the message header")
    .action(async (options, command) => (await import("./feed.js")).runFeedMessage(options, command));

  agentOptions(feed.command("handling").description("Agent: append response acknowledgement or outcome without changing owner responses"))
    .requiredOption("--file <path>", "Handling JSON including full response and card identities")
    .action(async (options, command) => (await import("./feed.js")).runFeedHandling(options, command));

  agentOptions(feed.command("list").description("List current card issuances"))
    .action(async (_options, command) => (await import("./feed.js")).runFeedList(command));

  agentOptions(feed.command("show <reference>").description("Read the current answer, acknowledgement and outcome separately; messages are excluded. A revision that only added replies keeps the earlier revision's answer (answeredAtRevision says which), as in Home"))
    .action(async (reference: string, _options, command) =>
      (await import("./feed.js")).runFeedShow(reference, command));

  agentOptions(feed.command("responses").description("Read a durable ordered response page"))
    .option("--after <sequence>", "Exclusive sequence cursor", "0")
    .option("--limit <count>", "Maximum rows (1-1000)", "100")
    .action(async (options, command) => (await import("./feed.js")).runFeedResponses(options, command));

  agentOptions(feed.command("payload").description("Explicitly read a private response payload using its full identity"))
    .requiredOption("--response <id>", "Full durable response ID")
    .requiredOption("--card <id>", "Full card ID")
    .requiredOption("--revision <number>", "Exact card revision")
    .requiredOption("--issuance <id>", "Exact card issuance ID")
    .action(async (options, command) => (await import("./feed.js")).runFeedPayload(options, command));

  agentOptions(feed.command("watch").description("Agent: deliver owner responses and direct messages as JSON lines, to an argv runner, or to a signed webhook"))
    .option("--recipient <id>", "Stable runtime recipient identity used by the handoff ledger")
    .option("--runner <json>", "JSON argv array run once per response, e.g. '[\"node\",\"agent-handler.js\"]' (default: print JSON lines)")
    .option("--webhook <url>", "HTTPS webhook URL (or local loopback HTTP) to POST signed response envelopes; mutually exclusive with --runner")
    .option("--webhook-secret-file <path>", "UTF-8 file containing the webhook HMAC signing secret (required with --webhook)")
    .option("--webhook-format <format>", "Webhook signing header format: standard or openbot (default: standard; requires --webhook)")
    .option("--auto-ack", "Record an idempotent acknowledged handling receipt after each response is durably delivered")
    .option("--once", "Exit after the first batch of new responses is handed off")
    .option("--handoff <path>", "Durable local SQLite watch ledger path (default: profile feed ledger)")
    .option("--install-service", "Install and start a background systemd user or launchd service (requires --runner or --webhook)")
    .option("--uninstall-service", "Stop and remove the background service unit/plist without deleting local state")
    .option("--service-status", "Report read-only background service status")
    .option("--dry-run", "Print the service unit/plist and commands without writing files or changing daemons")
    .option("--service-name <name>", "Custom service name (lowercase alphanumeric and hyphens, max 32 chars)")
    .action(async (options, command) => (await import("./feed.js")).runFeedWatch(options, command));
}
