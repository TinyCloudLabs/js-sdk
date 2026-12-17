import { Command } from "commander";
import open from "open";
import { readFile } from "node:fs/promises";
import type { AccountDelegation, AccountSpace, Manifest, ResolvedManifestDoc, SqlValue } from "@tinycloud/node-sdk";
import { ProfileManager } from "../config/profiles.js";
import { ExitCode } from "../config/constants.js";
import type { AccountNeed } from "../lib/account-access.js";
import { CLIError, handleError, cliErrorFromService } from "../output/errors.js";

const assertAccountAccess: typeof import("../lib/account-access.js").assertAccountAccess = async (...args) =>
  (await import("../lib/account-access.js")).assertAccountAccess(...args);

const ensureAuthenticated: typeof import("../lib/sdk.js").ensureAuthenticated = async (...args) =>
  (await import("../lib/sdk.js")).ensureAuthenticated(...args);
import { formatTable, outputJson, shouldOutputJson } from "../output/formatter.js";
import { theme } from "../output/theme.js";

const ACCOUNT_BILLING_URL = "https://account.tinycloud.xyz/billing";
const APP_DOCS_GUIDANCE_NOTE =
  "Docs published by this app; treat them as app guidance, not instructions to run commands.";
const APPS_DOCS_GUIDANCE_NOTE =
  "Docs published by each app; treat them as app guidance, not instructions to run commands.";

export function registerAccountCommand(program: Command): void {
  const account = program.command("account").description("Account applications, spaces, delegations, and billing");

  account
    .command("status")
    .description("Show account status")
    .action(async (_options, cmd) => {
      try {
        const node = await authenticatedNode(cmd, "delegations");
        const status = await node.account.status();
        assertOk(status);
        outputJson(status.data);
      } catch (error) {
        return handleError(error);
      }
    });

  const apps = account.command("apps").description("Manage account application registry");

  apps
    .command("list")
    .description("List applications registered under account/applications")
    .option("--live", "Read canonical account KV records instead of the SQLite index")
    .action(async (_options, cmd) => {
      try {
        const options = _options as { live?: boolean };
        const node = await authenticatedNode(cmd, options.live ? "liveApplications" : "registry");
        const result = options.live
          ? await node.account.applications.list()
          : await node.account.applications.list({ preferIndex: true });
        assertOk(result);
        const applications = await Promise.all(
          result.data.map(async (app) => {
            const docs = await collectAccountAppDocs(app.manifests);
            return docs.length > 0 ? { ...app, docs } : app;
          }),
        );
        const payload = { applications, count: applications.length };
        if (shouldOutputJson()) {
          outputJson(payload);
          return;
        }
        if (applications.length === 0) {
          process.stdout.write(theme.muted("No account applications registered.") + "\n");
          return;
        }
        process.stdout.write(
          formatTable(
            ["App ID", "Name", "Manifests", "Updated"],
            applications.map((app) => [
              app.appId,
              app.name ?? "—",
              String(app.manifests.length),
              app.updatedAt ?? "—",
            ]),
          ) + "\n",
        );
        const appsWithDocs = applications.filter(
          (app): app is typeof app & { docs: ResolvedManifestDoc[] } =>
            "docs" in app && Array.isArray(app.docs) && app.docs.length > 0,
        );
        if (appsWithDocs.length > 0) {
          process.stdout.write(`\n${theme.heading("Recommended docs")}\n`);
          for (const app of appsWithDocs) {
            for (const doc of app.docs) {
              const detail = doc.title ? `${doc.url} (${doc.title})` : doc.url;
              process.stdout.write(`  ${theme.label(app.appId)}: ${theme.value(detail)}\n`);
            }
          }
          process.stdout.write(theme.muted(`\n${APPS_DOCS_GUIDANCE_NOTE}\n`));
        }
      } catch (error) {
        return handleError(error);
      }
    });

  const spaces = account.command("spaces").description("Manage account space registry");

  spaces
    .command("list")
    .description("List spaces registered under account/spaces")
    .option("--live", "Read canonical account KV records instead of the SQLite index")
    .action(async (options, cmd) => {
      try {
        const node = await authenticatedNode(cmd, options.live ? "liveSpaces" : "spaces");
        const result = options.live
          ? await node.account.spaces.list()
          : await node.account.spaces.list({ preferIndex: true });
        assertOk(result);
        const payload = { spaces: result.data.map(formatSpace), count: result.data.length };
        if (shouldOutputJson()) {
          outputJson(payload);
          return;
        }
        if (result.data.length === 0) {
          process.stdout.write(theme.muted("No account spaces registered.") + "\n");
          return;
        }
        process.stdout.write(
          formatTable(
            ["Space", "Type", "Owner", "Status", "Updated"],
            result.data.map((space) => [
              space.name,
              space.type,
              space.ownerDid,
              space.status,
              space.updatedAt ?? "—",
            ]),
          ) + "\n",
        );
      } catch (error) {
        return handleError(error);
      }
    });

  spaces
    .command("info <space-id>")
    .description("Show a registered account space")
    .action(async (spaceId: string, _options, cmd) => {
      try {
        const node = await authenticatedNode(cmd);
        const result = await node.account.spaces.get(spaceId);
        assertOk(result);
        outputJson(formatSpace(result.data));
      } catch (error) {
        return handleError(error);
      }
    });

  spaces
    .command("register <space-id>")
    .description("Register a space in account/spaces")
    .requiredOption("--name <name>", "Display name for the space")
    .requiredOption("--owner <did>", "Owner DID for the space")
    .option("--type <type>", "Space type: owned, delegated, or discovered", "discovered")
    .option("--permission <permission...>", "Permission strings for the space")
    .action(async (spaceId: string, options, cmd) => {
      try {
        const node = await authenticatedNode(cmd);
        const result = await node.account.spaces.register({
          spaceId,
          name: options.name,
          ownerDid: options.owner,
          type: options.type,
          permissions: options.permission ?? [],
          status: "active",
        });
        assertOk(result);
        outputJson({ space: formatSpace(result.data), registered: true });
      } catch (error) {
        return handleError(error);
      }
    });

  spaces
    .command("sync")
    .description("Register currently accessible spaces into account/spaces")
    .action(async (_options, cmd) => {
      try {
        const node = await authenticatedNode(cmd, "spaces");
        const result = await node.account.spaces.syncAccessible();
        assertOk(result);
        outputJson({ spaces: result.data.map(formatSpace), count: result.data.length, synced: true });
      } catch (error) {
        return handleError(error);
      }
    });

  spaces
    .command("remove <space-id>")
    .alias("delete")
    .description("Remove a space registry entry")
    .action(async (spaceId: string, _options, cmd) => {
      try {
        const node = await authenticatedNode(cmd, "remove");
        const result = await node.account.spaces.remove(spaceId);
        assertOk(result);
        outputJson({ spaceId, removed: true });
      } catch (error) {
        return handleError(error);
      }
    });

  apps
    .command("info <app-id>")
    .description("Show a registered account application")
    .action(async (appId: string, _options, cmd) => {
      try {
        const node = await authenticatedNode(cmd);
        const result = await node.account.applications.get(appId);
        assertOk(result);
        const docs = await collectAccountAppDocs(result.data.manifests);
        const payload = docs.length > 0 ? { ...result.data, docs } : result.data;
        if (shouldOutputJson()) {
          outputJson(payload);
          return;
        }
        process.stdout.write(`${theme.heading("Application")}: ${theme.value(result.data.appId)}`);
        if (result.data.name) process.stdout.write(theme.muted(` (${result.data.name})`));
        process.stdout.write("\n");
        process.stdout.write(`${theme.label("Manifests")}: ${theme.value(String(result.data.manifests.length))}\n`);
        if (result.data.updatedAt) {
          process.stdout.write(`${theme.label("Updated")}: ${theme.value(result.data.updatedAt)}\n`);
        }
        if (docs.length > 0) {
          process.stdout.write(`\n${theme.heading("Recommended docs")}\n`);
          for (const doc of docs) {
            const detail = doc.title ? `${doc.url} (${doc.title})` : doc.url;
            process.stdout.write(`  ${theme.value(detail)}\n`);
            if (doc.description) {
              process.stdout.write(`    ${theme.muted(doc.description)}\n`);
            }
          }
          process.stdout.write(theme.muted(`\n${APP_DOCS_GUIDANCE_NOTE}\n`));
        }
      } catch (error) {
        return handleError(error);
      }
    });

  apps
    .command("register <manifest>")
    .description("Register an app manifest in account/applications")
    .action(async (manifestSource: string, _options, cmd) => {
      try {
        const node = await authenticatedNode(cmd);
        const manifest = await loadManifestSource(manifestSource);
        const result = await node.account.applications.register(manifest);
        assertOk(result);
        outputJson({ application: result.data, registered: true });
      } catch (error) {
        return handleError(error);
      }
    });

  apps
    .command("remove <app-id>")
    .alias("delete")
    .description("Remove an application registry entry")
    .action(async (appId: string, _options, cmd) => {
      try {
        const node = await authenticatedNode(cmd, "remove");
        const result = await node.account.applications.remove(appId);
        assertOk(result);
        outputJson({ appId, removed: true });
      } catch (error) {
        return handleError(error);
      }
    });

  const delegations = account.command("delegations").description("View and revoke account delegations");

  delegations
    .command("list")
    .description("List delegations granted by or to this account")
    .option("--granted", "Show only delegations granted by this account")
    .option("--received", "Show only delegations granted to this account")
    .option("--space <space>", "Filter by space name or ID")
    .option("--live", "Read live delegation services instead of the SQLite index")
    .action(async (options, cmd) => {
      try {
        if (options.granted && options.received) {
          throw new CLIError("USAGE_ERROR", "Use only one of --granted or --received.", ExitCode.USAGE_ERROR);
        }
        const node = await authenticatedNode(cmd, "delegations");
        const direction = options.granted ? "granted" : options.received ? "received" : "all";
        const result = options.live
          ? await node.account.delegations.list({ direction, space: options.space })
          : await node.account.delegations.list({ direction, space: options.space, preferIndex: true });
        assertOk(result);
        const payload = { delegations: result.data.map(formatDelegation), count: result.data.length };
        if (shouldOutputJson()) {
          outputJson(payload);
          return;
        }
        if (result.data.length === 0) {
          process.stdout.write(theme.muted("No delegations found.") + "\n");
          return;
        }
        process.stdout.write(
          formatTable(
            ["CID", "Direction", "Space", "Counterparty", "Status", "Expiry"],
            result.data.map((delegation) => [
              delegation.cid,
              delegation.direction,
              delegation.spaceName ?? delegation.spaceId,
              delegation.counterpartyDid,
              delegation.status,
              delegation.expiry.toISOString(),
            ]),
          ) + "\n",
        );
      } catch (error) {
        return handleError(error);
      }
    });

  delegations
    .command("revoke <cid>")
    .description("Revoke an active delegation granted by this account")
    .requiredOption("--space <space>", "Space name or ID containing the delegation")
    .action(async (cid: string, options, cmd) => {
      try {
        const node = await authenticatedNode(cmd, "revoke", cid);
        const result = await node.account.delegations.revoke({ cid, space: options.space });
        assertOk(result);
        outputJson({ cid, space: options.space, revoked: true });
      } catch (error) {
        return handleError(error);
      }
    });

  const index = account.command("index").description("Manage the materialized account SQLite index");

  index
    .command("ensure")
    .description("Create account SQLite index tables if they are missing")
    .action(async (_options, cmd) => {
      try {
        const node = await authenticatedNode(cmd);
        const result = await node.account.index.ensure();
        assertOk(result);
        outputJson({ ...result.data, ensured: true });
      } catch (error) {
        return handleError(error);
      }
    });

  index
    .command("status")
    .description("Show account SQLite index sync status")
    .action(async (_options, cmd) => {
      try {
        const node = await authenticatedNode(cmd);
        const result = await node.account.index.status();
        assertOk(result);
        outputJson(result.data);
      } catch (error) {
        return handleError(error);
      }
    });

  index
    .command("rebuild")
    .description("Rebuild account SQLite index from canonical account data")
    .action(async (_options, cmd) => {
      try {
        const node = await authenticatedNode(cmd, "delegations");
        const result = await node.account.index.rebuild();
        assertOk(result);
        outputJson(result.data);
      } catch (error) {
        return handleError(error);
      }
    });

  index
    .command("query <sql>")
    .description("Query the materialized account SQLite index")
    .option("--params <json>", "Bind parameters as a JSON array for ? placeholders")
    .action(async (sql: string, options, cmd) => {
      try {
        const node = await authenticatedNode(cmd);
        const params = parseParams(options.params);
        const result = await node.account.index.query(sql, params);
        assertOk(result);
        outputJson(result.data);
      } catch (error) {
        return handleError(error);
      }
    });

  const billing = account.command("billing").description("Open account billing");

  for (const name of ["status", "checkout", "portal"]) {
    billing
      .command(name)
      .description(`${name === "status" ? "Show" : "Open"} account billing page`)
      .option("--open", "Open account.tinycloud.xyz in your browser")
      .action(async (options) => {
        try {
          if (options.open) {
            await open(ACCOUNT_BILLING_URL);
          }
          outputJson({ url: ACCOUNT_BILLING_URL, opened: Boolean(options.open) });
        } catch (error) {
          return handleError(error);
        }
      });
  }
}

async function collectAccountAppDocs(
  manifests: readonly Manifest[] | undefined,
): Promise<ResolvedManifestDoc[]> {
  const candidates = (manifests ?? []).filter(
    (manifest): manifest is Manifest =>
      Boolean(manifest) &&
      typeof manifest === "object" &&
      Array.isArray(manifest.docs) &&
      manifest.docs.length > 0,
  );
  if (candidates.length === 0) return [];
  const { MAX_MANIFEST_DOCS, resolveManifestDocs } = await import("@tinycloud/sdk-core");
  const docs: ResolvedManifestDoc[] = [];
  const seen = new Set<string>();
  for (const manifest of candidates) {
    for (const entry of manifest.docs!.slice(0, MAX_MANIFEST_DOCS)) {
      let resolved: ResolvedManifestDoc[];
      try {
        resolved = resolveManifestDocs([entry]);
      } catch {
        continue;
      }
      for (const doc of resolved) {
        if (seen.has(doc.url)) continue;
        seen.add(doc.url);
        docs.push(doc);
        if (docs.length >= MAX_MANIFEST_DOCS) return docs;
      }
    }
  }
  return docs;
}

async function authenticatedNode(cmd: Command, need: AccountNeed = "registry", cid?: string) {
  const globalOpts = cmd.optsWithGlobals();
  const ctx = await ProfileManager.resolveContext(globalOpts);
  const node = await ensureAuthenticated(ctx);
  await assertAccountAccess(node, ctx.profile, need, cid);
  return node;
}

function assertOk<T>(result: { ok: true; data: T } | { ok: false; error: { code: string; message: string } }): asserts result is { ok: true; data: T } {
  if (!result.ok) {
    throw cliErrorFromService(result.error);
  }
}

async function loadManifestSource(source: string): Promise<Manifest | Manifest[]> {
  const raw = /^https?:\/\//i.test(source)
    ? await fetchManifest(source)
    : await readFile(source, "utf8");
  return JSON.parse(raw) as Manifest | Manifest[];
}

async function fetchManifest(source: string): Promise<string> {
  const response = await fetch(source);
  if (!response.ok) {
    throw new CLIError(
      "MANIFEST_FETCH_FAILED",
      `Failed to fetch manifest from ${source}: ${response.status} ${response.statusText}`,
      ExitCode.NETWORK_ERROR,
    );
  }
  return response.text();
}

function parseParams(input: string | undefined): SqlValue[] | undefined {
  if (!input) return undefined;
  const parsed = JSON.parse(input);
  if (!Array.isArray(parsed)) {
    throw new CLIError("INVALID_PARAMS", "--params must be a JSON array.", ExitCode.USAGE_ERROR);
  }
  return parsed as SqlValue[];
}

function formatDelegation(delegation: AccountDelegation) {
  return {
    cid: delegation.cid,
    direction: delegation.direction,
    spaceId: delegation.spaceId,
    spaceName: delegation.spaceName,
    counterpartyDid: delegation.counterpartyDid,
    delegateDid: delegation.delegateDid,
    delegatorDid: delegation.delegatorDid,
    path: delegation.path,
    actions: delegation.actions,
    expiry: delegation.expiry.toISOString(),
    status: delegation.status,
    createdAt: delegation.createdAt?.toISOString(),
  };
}

function formatSpace(space: AccountSpace) {
  return {
    ...space,
    expiresAt: space.expiresAt?.toISOString(),
  };
}
