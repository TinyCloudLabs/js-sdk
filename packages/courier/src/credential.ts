import { createPrivateKey, sign as cryptoSign, type JsonWebKey, type KeyObject } from 'node:crypto';
import { createInterface } from 'node:readline';
import {
  completeEmailProof,
  createEd25519HolderSigner,
  EmailProofError,
  emailProofRequirement,
  requestEmailProofCode,
  type EmailProofPending,
  type EmailProofResult,
  type HolderSigner,
} from '@tinycloud/node-sdk/credentials';
import { createFileEmailProofPendingStore, PendingStoreError, type FileEmailProofPendingStore } from '@tinycloud/node-sdk/credential-pending-store';
import { credentialRequirementDigest } from '@tinycloud/sdk-core';
import { CourierError } from './errors.js';
import { oneOf, requireFlag, type ParsedArgs } from './args.js';
import { cmd, shellArg } from './program.js';
import { loadKey, profileDir, type AgentKey } from './profile.js';
import { StoredCredentialSource, StoredXCredentials, type StoredVerifier } from './credential-source.js';
import type { CredentialVerifier } from './mls/v2/proof.js';
import { canonicalXAccountId } from './mls/v2/recipient.js';
import { completeXProof, composeLink, postLink, requestXProof, X_HANDLE, XProofError, type XProofResult } from './x-proof.js';

export type Step = 'request' | 'code' | 'credential' | 'session';

/** Code window: 5 minutes (lifecycle ruling). The witness returns no code expiry, so it is computed from the pending record's creation time. */
const CODE_WINDOW_MS = 5 * 60_000;

export interface CredentialDeps {
  home?: string;
  /** The profile to name in the commands that are printed. */
  profile?: string;
  now?: () => Date;
  fetch?: typeof fetch;
  loadKey?: (home: string) => AgentKey;
  requestCode?: typeof requestEmailProofCode;
  completeProof?: typeof completeEmailProof;
  /** Test seam for the offline re-verify on store and find. Defaults to verifyStoredEmailProof. */
  verifyStored?: StoredVerifier;
  /** The same for a stored X credential. Defaults to the check a room makes. */
  verifyX?: CredentialVerifier;
  /** Reads the first line of stdin for `--code-stdin`. */
  readStdinLine?: () => Promise<string>;
  out?: (text: string) => void;
  err?: (text: string) => void;
}

interface Resolved {
  home: string;
  /** A command as the person should type it, for this profile. */
  cmd: (rest: string) => string;
  now: () => Date;
  fetch: typeof fetch | undefined;
  loadKey: (home: string) => AgentKey;
  requestCode: typeof requestEmailProofCode;
  completeProof: typeof completeEmailProof;
  verifyStored: StoredVerifier | undefined;
  verifyX: CredentialVerifier | undefined;
  readStdinLine: () => Promise<string>;
  out: (text: string) => void;
  err: (text: string) => void;
}

const emailUsage = () => cmd('credential acquire --email <addr> [--code-stdin]');
const xUsage = () => cmd('credential acquire --x @<handle> [--post-url <link>]');
const acquireUsage = () => `Usage: ${emailUsage()}\n       ${xUsage()}`;
const showUsage = () => `Usage: ${cmd('credential show [--email <addr> | --x @<handle>]')}`;
const credentialUsage = () => `${acquireUsage()}\n${showUsage()}`;

/**
 * Holder over Courier's did:key Ed25519 agent key. The private key stays inside
 * Node's KeyObject; only signature bytes leave this function.
 */
export function holderFor(key: AgentKey): HolderSigner {
  let privateKey: KeyObject;
  try {
    privateKey = createPrivateKey({ key: key.jwk as JsonWebKey, format: 'jwk' });
  } catch {
    throw new CourierError('credential.request.HOLDER_INVALID', 'Agent signing key is unusable.');
  }
  try {
    return createEd25519HolderSigner(key.did, async (bytes: Uint8Array) => new Uint8Array(cryptoSign(null, bytes, privateKey)));
  } catch (error) {
    throw mapEmailProofError(error, 'request');
  }
}

/**
 * node-sdk bundles `EmailProofError` once per entrypoint (`credentials`, `share-receive`), so an error thrown through
 * one entrypoint is not `instanceof` the class another one exports. Accept the class, or an error with its exact shape.
 */
function isEmailProofError(error: unknown): error is EmailProofError {
  if (error instanceof EmailProofError) return true;
  return error instanceof Error && error.name === 'EmailProofError'
    && 'step' in error && typeof error.step === 'string'
    && 'code' in error && typeof error.code === 'string'
    && 'recoverable' in error && typeof error.recoverable === 'boolean';
}

/**
 * Maps a witness-flow failure to a stable `credential.<step>.<CODE>` code. The
 * message never contains the verification code, the pending verifier, or key material.
 */
export function mapEmailProofError(error: unknown, fallbackStep: Step): CourierError {
  if (isEmailProofError(error)) return new CourierError(`credential.${error.step}.${error.code}`, error.message);
  return new CourierError(`credential.${fallbackStep}.FAILED`, 'Email verification failed.');
}

/** The witness marks which failures leave the pending request usable for another code. */
export function keepsPendingAfterFailure(error: unknown): boolean {
  return isEmailProofError(error) && error.recoverable;
}

/** Pending-store failures keep their store codes (`credential-permissions`, `credential-store-invalid`). */
export async function withStoreErrors<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (error) {
    if (error instanceof PendingStoreError) throw new CourierError(error.code, error.message);
    throw error;
  }
}

async function readStdinFirstLine(): Promise<string> {
  const rl = createInterface({ input: process.stdin, crlfDelay: Infinity });
  for await (const line of rl) {
    rl.close();
    return line;
  }
  return '';
}

/** `@handle`, or `x:<id>` where an ID is allowed. */
function xOf(args: ParsedArgs, usage: string): { handle: string } | { xAccountId: string } {
  const typed = requireFlag(args, 'x', usage).trim();
  const id = /^x:([0-9]+)$/.exec(typed)?.[1];
  if (id && canonicalXAccountId(id)) return { xAccountId: id };
  const handle = typed.replace(/^@/, '');
  if (!X_HANDLE.test(handle)) throw new CourierError('usage', `That is not an X handle: ${JSON.stringify(typed)}. Type it as @handle. ${usage}`);
  return { handle };
}

/** Step 1 prints the text to post. Step 2, with the link of that post, gets the credential and saves it. */
async function acquireX(args: ParsedArgs, deps: Resolved): Promise<void> {
  const who = xOf(args, `Usage: ${xUsage()}`);
  if (!('handle' in who)) throw new CourierError('usage', `Type the X account as @handle. Usage: ${xUsage()}`);
  const { handle } = who;
  const method = args.get('method') ?? 'public_post';
  if (method === 'oauth2') {
    throw new CourierError('credential.request.METHOD_NEEDS_BROWSER', `Signing in with X takes place in a browser: open the invite link there. To prove @${handle} from this terminal, run \`${deps.cmd(`credential acquire --x @${handle}`)}\` and publish one post.`);
  }
  if (method !== 'public_post') throw new CourierError('usage', `--method is public_post or oauth2. Usage: ${xUsage()}`);
  const holder = holderFor(deps.loadKey(deps.home));
  const store = new StoredXCredentials(deps.home, deps.verifyX);
  const acquireAgain = `credential acquire --x @${handle}`;
  const again = deps.cmd(acquireAgain);

  if (!args.has('post-url')) {
    // A request that still waits is shown again, so a text that was already posted stays good.
    let pending = store.pending(handle, deps.now());
    if (pending?.holderDid !== holder.did) {
      pending = await requestXProof({ handle, holderDid: holder.did, fetch: deps.fetch, now: deps.now });
      store.putPending(pending);
    }
    const next = deps.cmd(`${acquireAgain} --post-url <link-to-your-post>`);
    deps.out(JSON.stringify({ ok: true, status: 'post-needed', handle: pending.handle, text: pending.statement, composeUrl: composeLink(pending.statement), expiresAt: pending.expiresAt, next }, null, 2) + '\n');
    deps.err(`Post exactly this text as @${pending.handle} before ${pending.expiresAt}:\n\n${pending.statement}\n\nThis link opens X with the text filled in:\n${composeLink(pending.statement)}\n\nThen run \`${next}\`. The post can be deleted after that.\n`);
    return;
  }

  const url = postLink(requireFlag(args, 'post-url', `Usage: ${xUsage()}`), handle);
  if (!url) throw new CourierError('credential.post.MALFORMED_POST_URL', `--post-url is the link of your post, like https://x.com/${handle}/status/1234567890.`);
  const pending = store.pending(handle, deps.now());
  if (!pending) throw new CourierError('credential-request-missing', `No pending verification for @${handle}. Run \`${again}\` first.`);
  if (pending.holderDid !== holder.did) {
    store.removePending(handle);
    throw new CourierError('credential.session.SESSION_INVALID', `Pending verification belongs to a different agent key. Run \`${again}\` to get a new text.`);
  }
  let result: XProofResult;
  try {
    result = await completeXProof({ pending, postUrl: url, holder, fetch: deps.fetch });
  } catch (error) {
    if (!(error instanceof XProofError && error.retry)) store.removePending(handle);
    throw error;
  }
  const saved = store.store({ result, holderDid: holder.did });
  store.removePending(handle);
  deps.out(JSON.stringify({ ok: true, status: 'acquired', handle: saved.handle, xAccountId: saved.xAccountId, issuedAt: saved.issuedAt, expiresAt: saved.expiresAt, next: deps.cmd('join <invite-link> --consent') }, null, 2) + '\n');
  deps.err(`X credential stored for @${saved.handle} (x:${saved.xAccountId}). Valid until ${saved.expiresAt}. To use it, run your join again: \`${deps.cmd('join <invite-link> --consent')}\`.\n`);
}

async function acquire(args: ParsedArgs, deps: Resolved): Promise<void> {
  if (oneOf(args, ['email', 'x']) === 'x') return acquireX(args, deps);
  const address = requireFlag(args, 'email', acquireUsage()).trim();
  if (args.has('code')) throw new CourierError('usage', `--code is refused: it puts the code on argv. Enter the code with --code-stdin. ${acquireUsage()}`);
  const key = deps.loadKey(deps.home);
  const holder = holderFor(key);
  const store: FileEmailProofPendingStore = createFileEmailProofPendingStore({ home: deps.home });

  if (!args.has('code-stdin')) {
    // Step 1: the witness emails an 8-digit code. Pending state persists until the owner supplies it.
    // The older live request for this address is deleted only after the new one is stored, so a
    // failed request never destroys a still-valid pending record.
    const older = await withStoreErrors(() => store.findLive(address, deps.now()));
    let pending: EmailProofPending;
    try {
      pending = await deps.requestCode({ address, holder, fetch: deps.fetch, now: deps.now });
    } catch (error) {
      throw mapEmailProofError(error, 'request');
    }
    await withStoreErrors(async () => {
      await store.put(pending);
      if (older && older.requestId !== pending.requestId) await store.delete(older.requestId);
    });
    const codeExpiresAt = new Date(Math.min(Date.parse(pending.expiresAt), Date.parse(pending.createdAt) + CODE_WINDOW_MS)).toISOString();
    deps.out(JSON.stringify({ ok: true, status: 'code-sent', address, codeExpiresAt }, null, 2) + '\n');
    deps.err(`Verification code sent to ${address}. Run \`${deps.cmd(`credential acquire --email ${shellArg(address)} --code-stdin`)}\` and enter the code within 5 minutes (before ${codeExpiresAt}).\n`);
    return;
  }

  // Step 2: the code is validated before any store or network access, then used once and never written.
  const code = (await deps.readStdinLine()).trim();
  if (!/^\d{8}$/.test(code)) throw new CourierError('credential.code.CODE_INVALID', 'Verification code must be 8 digits.');

  const pending = await withStoreErrors(() => store.findLive(address, deps.now()));
  if (!pending) {
    throw new CourierError('credential-request-missing', `No pending verification for ${address}. Run \`${deps.cmd(`credential acquire --email ${shellArg(address)}`)}\` first.`);
  }
  if (pending.holderDid !== holder.did) {
    await withStoreErrors(() => store.delete(pending.requestId));
    throw new CourierError('credential.session.SESSION_INVALID', 'Pending verification belongs to a different agent key. Request a new code.');
  }

  let result: EmailProofResult;
  try {
    result = await deps.completeProof({ pending, code, holder, fetch: deps.fetch, now: deps.now });
  } catch (error) {
    if (keepsPendingAfterFailure(error)) {
      // Retryable: the same pending request stays until its expiry.
      const mapped = mapEmailProofError(error, 'credential');
      throw new CourierError(mapped.code, `${mapped.message} Retry with --code-stdin before ${pending.expiresAt}.`);
    }
    // Terminal: attempts exhausted, session/signature/credential failure, or unknown. A new request is needed.
    await withStoreErrors(() => store.delete(pending.requestId));
    throw mapEmailProofError(error, 'credential');
  }

  const requirement = emailProofRequirement(address);
  const requirementDigest = await credentialRequirementDigest(requirement);
  try {
    await new StoredCredentialSource(deps.home, deps.verifyStored).store({
      result,
      requirement,
      requirementDigest,
      holderDid: holder.did,
      now: deps.now(),
    });
  } finally {
    // The code was consumed by the witness; the pending request is spent whether or not the record was stored.
    await withStoreErrors(() => store.delete(pending.requestId));
  }
  deps.out(JSON.stringify({ ok: true, status: 'acquired', address, issuedAt: result.issuedAt, expiresAt: result.expiresAt }, null, 2) + '\n');
  deps.err(`Email credential stored for ${address}. Valid until ${result.expiresAt}.\n`);
}

async function show(args: ParsedArgs, deps: Resolved): Promise<void> {
  const only = oneOf(args, ['email', 'x']);
  if (only === 'email') return showEmail(args, deps);
  const holder = holderFor(deps.loadKey(deps.home));
  const xs = new StoredXCredentials(deps.home, deps.verifyX).list({ holderDid: holder.did, now: deps.now() });
  // The bearer `credential` (SD-JWT) is never printed.
  const shown = xs.map(({ handle, xAccountId, credentialId, issuedAt, expiresAt }) => ({ handle, xAccountId, credentialId, issuedAt, expiresAt }));
  if (only === 'x') {
    const who = xOf(args, showUsage());
    const found = shown.find((x) => 'handle' in who ? x.handle.toLowerCase() === who.handle.toLowerCase() : x.xAccountId === who.xAccountId);
    if (!found) {
      const name = 'handle' in who ? `@${who.handle}` : `x:${who.xAccountId}`;
      throw new CourierError('credential.show.NOT_FOUND', `No valid stored X credential for ${name}. Run \`${deps.cmd(`credential acquire --x ${'handle' in who ? name : '@<handle>'}`)}\`.`);
    }
    deps.out(JSON.stringify({ ok: true, ...found }, null, 2) + '\n');
    return;
  }
  const emails = await new StoredCredentialSource(deps.home, deps.verifyStored).list({ holderDid: holder.did, now: deps.now() });
  deps.out(JSON.stringify({ ok: true, credentials: [
    ...emails.map(({ address, record }) => ({ kind: 'email', address, credentialId: record.credentialId, issuedAt: record.issuedAt, expiresAt: record.expiresAt })),
    ...shown.map((x) => ({ kind: 'x', ...x })),
  ] }, null, 2) + '\n');
}

async function showEmail(args: ParsedArgs, deps: Resolved): Promise<void> {
  const address = requireFlag(args, 'email', showUsage()).trim();
  const holder = holderFor(deps.loadKey(deps.home));
  const requirement = emailProofRequirement(address);
  const requirementDigest = await credentialRequirementDigest(requirement);
  const record = await new StoredCredentialSource(deps.home, deps.verifyStored).find({
    requirement,
    requirementDigest,
    holderDid: holder.did,
    now: deps.now(),
  });
  if (!record) {
    throw new CourierError('credential.show.NOT_FOUND', `No valid stored email credential for ${address}. Run \`${deps.cmd(`credential acquire --email ${shellArg(address)}`)}\`.`);
  }
  // The bearer `credential` (SD-JWT) is never printed.
  deps.out(JSON.stringify({ ok: true, address, credentialId: record.credentialId, issuedAt: record.issuedAt, expiresAt: record.expiresAt, status: record.status.method }, null, 2) + '\n');
}

export async function cmdCredential(args: ParsedArgs, deps: CredentialDeps = {}): Promise<void> {
  const resolved: Resolved = {
    home: deps.home ?? profileDir(),
    cmd: (rest: string) => cmd(rest) + (deps.profile ? ` --profile ${deps.profile}` : ''),
    now: deps.now ?? (() => new Date()),
    fetch: deps.fetch,
    loadKey: deps.loadKey ?? ((home: string) => loadKey(home)),
    requestCode: deps.requestCode ?? requestEmailProofCode,
    completeProof: deps.completeProof ?? completeEmailProof,
    verifyStored: deps.verifyStored,
    verifyX: deps.verifyX,
    readStdinLine: deps.readStdinLine ?? readStdinFirstLine,
    out: deps.out ?? ((text: string) => { process.stdout.write(text); }),
    err: deps.err ?? ((text: string) => { process.stderr.write(text); }),
  };
  switch (args.positional[0]) {
    case 'acquire': return acquire(args, resolved);
    case 'show': return show(args, resolved);
    default: throw new CourierError('usage', credentialUsage());
  }
}
