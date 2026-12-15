/**
 * Published as `@tinycloud/sdk-services/secrets/migrate` and deliberately not exported from the package root, so the
 * root and web bundles do not carry a CLI migration (the same way as `secrets/totp`).
 */

import { ErrorCodes, err, type Result } from "../types";
import type { VaultResealResult } from "../vault/types";
import type { ISecretsService, SecretsError } from "./ISecretsService";
import { BOT_HISTORY_KEY_PATH, canonicalizeSecretScope, resolveSecretPath, SECRET_NAME_RE, type ResolvedSecretPath } from "./paths";

export type SecretMigrateSkipReason = Extract<VaultResealResult, { status: "skipped" }>["reason"];

/** A secret left unchanged during migration: name and optional scope only, never a value. */
export interface SecretMigrateSkippedKey {
  name: string;
  scope?: string;
}

export interface SecretMigrateOptions {
  /** Only these names (in every scope, or in `scope` when given). Omitted: every secret. */
  names?: readonly string[];
  scope?: string;
  /** Count what would move without encrypting or writing anything. */
  dryRun?: boolean;
  /**
   * Called once, before anything moves and never on a dry run, with the exact key path of every selected secret that
   * still has to move, so a caller can get decrypt and key creation on exactly those keys. A throw stops the migration.
   * When it is given, each secret is first classified with a dry-run reseal (a read, no decrypt or key call), so a
   * secret already on its own key or one that cannot be read is never in the request, and a rerun after a stop asks
   * only for the rest.
   */
  authorizeKeys?: (keyPaths: readonly string[]) => Promise<void>;
  /** Called once on a dry run with the key paths `authorizeKeys` would get (never with none), so a caller can plan the approvals. */
  previewKeys?: (keyPaths: readonly string[]) => Promise<void>;
  /**
   * How many secrets are read or resealed at the same time (TC-4255). Default {@link DEFAULT_MIGRATE_CONCURRENCY};
   * clamped to 1..{@link MAX_MIGRATE_CONCURRENCY}. Counts do not depend on it: each secret is still its own reseal.
   */
  concurrency?: number;
  /**
   * Include `skippedKeys` (name and optional scope grouped by skip reason; never values) in the returned report.
   * Omitted or `false` keeps the report counts-only.
   */
  includeSkippedKeys?: boolean;
}

/** Secrets read or resealed at the same time when `concurrency` is not given. */
export const DEFAULT_MIGRATE_CONCURRENCY = 6;
/** Upper bound for `concurrency`, so one move cannot flood the node. */
export const MAX_MIGRATE_CONCURRENCY = 16;

/** Migration report: counts by outcome and, when requested, skipped key names (never secret values). */
export interface SecretMigrateReport {
  dryRun: boolean;
  /** Secrets examined. */
  total: number;
  /** Moved to their own key; on a dry run, the ones that would move. */
  moved: number;
  /** Already on their own key. */
  already: number;
  /** A name or scope over 64 bytes has no key of its own and stays on the network key. */
  staysOnNetwork: number;
  /** Left as they were, by reason; the old copy is kept. */
  skipped: Partial<Record<SecretMigrateSkipReason, number>>;
  /** Present when `includeSkippedKeys` is `true`: skipped secrets (name and optional scope, never values) by reason. */
  skippedKeys?: Partial<Record<SecretMigrateSkipReason, SecretMigrateSkippedKey[]>>;
}

/**
 * Move secrets sealed to the network key onto each secret's own key (TC-3284). A secret moves only once its new
 * copy decrypts to the same bytes and only if nothing wrote it since it was read; any failure leaves the old copy and
 * goes on to the next secret. Running it again moves nothing already moved.
 */
export async function migrateSecrets(
  secrets: ISecretsService,
  options: SecretMigrateOptions = {},
): Promise<Result<SecretMigrateReport, SecretsError>> {
  let scope: string | undefined;
  try {
    scope = canonicalizeSecretScope(options.scope);
  } catch (error) {
    return invalid(error instanceof Error ? error.message : String(error));
  }
  const names = options.names === undefined ? undefined : new Set(options.names.map((name) => name.trim()));
  for (const name of names ?? []) {
    if (!SECRET_NAME_RE.test(name)) return invalid(`Invalid secret name ${JSON.stringify(name)}.`);
  }

  // `resealToKey` is optional on the interface: a vault built outside the SDK may not have it. Refuse before reading
  // the catalog (`listAll` can prompt) or asking for any key, so a vault that cannot move secrets never prompts.
  const vault = secrets.vault;
  const reseal = vault.resealToKey?.bind(vault);
  if (reseal === undefined) return invalid("This vault cannot move secrets onto their own keys.");

  const catalog = await secrets.listAll();
  if (!catalog.ok) return catalog;
  // TinyChat's bot-history key and its data live under a reserved scope: migrate neither counts nor touches them.
  const selected = catalog.data.filter((entry) =>
    !isBotHistoryEntry(entry) && (names === undefined || names.has(entry.name)) && (scope === undefined || entry.scope === scope));

  const dryRun = options.dryRun === true;
  const includeSkippedKeys = options.includeSkippedKeys === true;
  const report: SecretMigrateReport = {
    dryRun,
    total: selected.length,
    moved: 0,
    already: 0,
    staysOnNetwork: 0,
    skipped: {},
    ...(includeSkippedKeys ? { skippedKeys: {} } : {}),
  };
  const recordSkipped = (reason: SecretMigrateSkipReason, key: SecretMigrateSkippedKey): void => {
    report.skipped[reason] = (report.skipped[reason] ?? 0) + 1;
    if (report.skippedKeys !== undefined) {
      const entries = report.skippedKeys[reason] ?? (report.skippedKeys[reason] = []);
      entries.push(key.scope === undefined ? { name: key.name } : { name: key.name, scope: key.scope });
    }
  };
  // A named secret that is not stored anywhere selected counts as not found.
  const unmatched = [...names ?? []].filter((name) => !selected.some((entry) => entry.name === name));
  if (unmatched.length > 0) {
    report.total += unmatched.length;
    for (const name of unmatched) {
      recordSkipped("not_found", scope === undefined ? { name } : { name, scope });
    }
  }
  const moves: { name: string; scope?: string; vaultKey: string; keyPath: string }[] = [];
  for (const entry of selected) {
    // A name or scope over 64 bytes has no key of its own, and one such secret must not stop the others moving.
    let resolved: ResolvedSecretPath | undefined;
    try {
      resolved = resolveSecretPath(entry.name, entry.scope === undefined ? {} : { scope: entry.scope });
    } catch {
      resolved = undefined;
    }
    if (resolved === undefined || resolved.keyPath === undefined) {
      report.staysOnNetwork += 1;
    } else {
      moves.push({
        name: entry.name,
        ...(entry.scope === undefined ? {} : { scope: entry.scope }),
        vaultKey: resolved.vaultKey,
        keyPath: resolved.keyPath,
      });
    }
  }
  if (moves.length === 0) return { ok: true, data: report };
  const count = (result: VaultResealResult, move: SecretMigrateSkippedKey): void => {
    if (result.status === "skipped") {
      recordSkipped(result.reason, move);
    } else if (result.status === "already") {
      report.already += 1;
    } else {
      report.moved += 1;
    }
  };
  const concurrency = migrateConcurrency(options.concurrency);
  let toMove = moves;
  if (dryRun || options.authorizeKeys !== undefined) {
    // Classify with a dry-run reseal; on a real run, `already` and `skipped` are final here and only `pending` moves.
    const pending: typeof moves = [];
    const classified = await mapBounded(moves, concurrency, (move) => reseal(move.vaultKey, move.keyPath, { dryRun: true }));
    for (const [index, move] of moves.entries()) {
      const result = classified[index]!;
      if (result.status === "pending") {
        pending.push(move);
        if (!dryRun) continue;
      }
      count(result, move);
    }
    if (dryRun) {
      if (pending.length > 0) await options.previewKeys?.(pending.map((move) => move.keyPath));
      return { ok: true, data: report };
    }
    if (pending.length === 0) return { ok: true, data: report };
    await options.authorizeKeys!(pending.map((move) => move.keyPath));
    toMove = pending;
  }
  // Each reseal is independent (its own record, its own key, its own `ifMatch` write) and reports its outcome instead of
  // throwing, so running several at once gives the same counts as one at a time. A routing failure still throws: no
  // new reseal starts, the ones in flight finish (so a few secrets after the failing one may already have moved, and a
  // rerun counts them as `already`), then the first error is rethrown. A rerun picks up exactly the rest.
  const results = await mapBounded(toMove, concurrency, ({ vaultKey, keyPath }) => reseal(vaultKey, keyPath, { dryRun: false }));
  for (const [index, result] of results.entries()) count(result, toMove[index]!);
  return { ok: true, data: report };
}

function migrateConcurrency(requested: number | undefined): number {
  if (requested === undefined || Number.isNaN(requested)) return DEFAULT_MIGRATE_CONCURRENCY;
  return Math.min(MAX_MIGRATE_CONCURRENCY, Math.max(1, Math.floor(requested)));
}

/**
 * `fn` over `items` with at most `limit` calls in flight, results in item order. Calls start in item order. After the
 * first throw no new call starts; the calls in flight settle, then that first error is rethrown.
 */
async function mapBounded<T, R>(items: readonly T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let next = 0;
  let failed = false;
  let failure: unknown;
  const worker = async (): Promise<void> => {
    while (!failed && next < items.length) {
      const index = next++;
      try {
        results[index] = await fn(items[index]!);
      } catch (error) {
        if (!failed) {
          failed = true;
          failure = error;
        }
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  if (failed) throw failure;
  return results;
}

function invalid(message: string): Result<never, SecretsError> {
  return err({ code: ErrorCodes.INVALID_INPUT, service: "secrets", message });
}

/** An entry under the scope of the reserved bot-history key (derived from the key's own path, never a copied string). */
function isBotHistoryEntry(entry: { scope?: string }): boolean {
  return entry.scope !== undefined && BOT_HISTORY_KEY_PATH.startsWith(`secrets/scoped/${entry.scope}/`);
}
