import { invitationSyncer } from './invitation.js';
import { createRuntimeNode, maintainPeerSet, recordAuthorityRefusal, watchOwnerPreflight, watchPeerEligible } from './interim-runtime.js';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { cmd, programName } from './program.js';
import { CourierError } from './errors.js';
import { loadProfile, profileDir, profileExists, writeSecure, type StoredPeer } from './profile.js';
import { peerHooks, peerKv } from './node.js';
import type { ParsedArgs } from './args.js';
import { WATCH_DEFAULTS, Watcher, type WatchOptions } from './watch.js';
import { fileWatchCache } from './watch-cache.js';
import { UNGUARDED_REFUSAL, agentCliRefusal, createWaker, jsonLineLog, killAllRunners, noWaker, spawnRunner, type SessionStore, type WakeConfig } from './wake.js';
import { agentCliStarted, startsAgentCli } from './guard/policy.js';
import { homeFileRefusal } from './guard/cleanhome.js';
import { guardArgv } from './guard/command.js';
import { writeGuardSettings } from './guard/install.js';
import { createNotifier, type Notice, type NotifyConfig } from './notify.js';
import { postPausedInform } from './pause.js';
import {
  applyPlan, launchdPlan, renderPlan, serviceName, systemdPlan, type ServiceSpec,
} from './service.js';

const ADAPTERS = ['none', 'paseo', 'claude', 'exec'] as const;
/** Flags that configure the service install, not the watcher it runs. */
const INSTALL_FLAGS = new Set(['install-launchd', 'install-systemd', 'dry-run', 'name']);

function seconds(args: ParsedArgs, name: string, fallbackMs: number, min: number, max: number): number {
  if (!args.has(name)) return fallbackMs;
  const raw = args.get(name)!;
  const value = Number(raw);
  if (!Number.isFinite(value) || value < min || value > max) {
    throw new CourierError('usage', `--${name} must be ${min} to ${max} seconds (got "${raw}").`);
  }
  return value * 1000;
}

function value(args: ParsedArgs, name: string): string | undefined {
  if (!args.has(name)) return undefined;
  const v = args.get(name)!;
  if (v === 'true' || v === '') throw new CourierError('usage', `--${name} needs a value.`);
  return v;
}

function wakeBudget(args: ParsedArgs): number {
  if (!args.has('wake-budget')) return WATCH_DEFAULTS.wakeBudget;
  const raw = args.get('wake-budget')!;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < 1 || value > 1000) throw new CourierError('usage', `--wake-budget must be a whole number from 1 to 1000 (got "${raw}").`);
  return value;
}

export function watchOptions(args: ParsedArgs): WatchOptions {
  return {
    wakeBudget: wakeBudget(args),
    debounceMs: seconds(args, 'debounce', WATCH_DEFAULTS.debounceMs, 0, 600),
    pollMs: seconds(args, 'poll', WATCH_DEFAULTS.pollMs, 10, 3600),
    ticketSeconds: seconds(args, 'ticket', WATCH_DEFAULTS.ticketSeconds * 1000, 5, 300) / 1000,
  };
}

export const watchUsage = () =>
  `Usage: ${cmd('watch [--wake none|paseo|claude|exec] [--exec <cmd> --unguarded [--agent-cli]] [--env-pass NAME]… [--home-file REL]… [--cwd dir] [--debounce 30] [--poll 60] [--ticket 25] [--wake-budget 12] [--notify osascript|exec|none] [--once]')}\n` +
  `       ${cmd('watch … (--install-launchd | --install-systemd) [--dry-run] [--name n]')}`;

/** Where a bare `claude`/`paseo` resolves now, so a service with a minimal PATH still finds it. */
function resolveBin(name: string, searchPath = process.env.PATH ?? ''): string {
  if (name.includes('/')) return path.resolve(name);
  for (const dir of searchPath.split(path.delimiter)) {
    if (!dir) continue;
    const candidate = path.join(dir, name);
    try {
      fs.accessSync(candidate, fs.constants.X_OK);
      if (fs.statSync(candidate).isFile()) return candidate;
    } catch { /* keep looking */ }
  }
  return name;
}

export function wakeConfig(args: ParsedArgs, owner: string | undefined): WakeConfig {
  const exec = value(args, 'exec');
  const adapter = (value(args, 'wake') ?? (exec ? 'exec' : 'none')) as WakeConfig['adapter'];
  if (!ADAPTERS.includes(adapter)) throw new CourierError('usage', `Unknown --wake adapter "${adapter}". ${watchUsage()}`);
  if (adapter === 'exec' && !exec) throw new CourierError('usage', `--wake exec needs --exec <cmd>. ${watchUsage()}`);
  if (exec && adapter !== 'exec') throw new CourierError('usage', '--exec only applies with --wake exec.');
  const unguarded = args.has('unguarded');
  if (unguarded && adapter !== 'exec') throw new CourierError('usage', '--unguarded only applies with --wake exec; the claude and paseo adapters are always guarded.');
  if (adapter === 'exec' && !unguarded) throw new CourierError('usage', `${UNGUARDED_REFUSAL}\n${watchUsage()}`);
  const agentCli = args.has('agent-cli');
  if (agentCli && adapter !== 'exec') throw new CourierError('usage', '--agent-cli only applies with --wake exec --unguarded.');
  const refusal = adapter === 'exec' ? agentCliRefusal(exec, agentCli) : undefined;
  if (refusal) throw new CourierError('usage', refusal);
  const allow = args.all('claude-allow');
  const envPass = args.all('env-pass');
  for (const name of envPass) {
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(name)) throw new CourierError('usage', `--env-pass needs a variable name (got "${name}").`);
  }
  const homeFiles = args.all('home-file');
  if (homeFiles.length && adapter !== 'exec' && adapter !== 'claude') throw new CourierError('usage', '--home-file only applies with --wake exec or --wake claude.');
  for (const rel of homeFiles) {
    if (rel === 'true' || rel === '') throw new CourierError('usage', '--home-file needs a value.');
    const refused = homeFileRefusal(rel, { adapter, agentCli: adapter === 'exec' && exec ? agentCliStarted(exec) : undefined });
    if (refused) throw new CourierError('usage', `${refused}.`);
  }
  return {
    adapter,
    cwd: path.resolve(value(args, 'cwd') ?? process.cwd()),
    owner: owner ?? 'your owner',
    home: profileDir(),
    exec,
    unguarded,
    agentCli,
    envPass,
    homeFiles,
    paseo: { bin: value(args, 'paseo-bin') ?? 'paseo', provider: value(args, 'paseo-provider') ?? 'claude', mode: value(args, 'paseo-mode') },
    // A woken claude may run only Courier commands unless the owner widens it with --claude-settings/--claude-allow.
    claude: { bin: value(args, 'claude-bin') ?? 'claude', settings: value(args, 'claude-settings'), allow: allow.length ? allow : [`Bash(${programName()}:*)`] },
    // Capped at 30 min: a crashed watcher's wake claim is taken over after 35 min (Watcher.claimWake).
    timeoutMs: seconds(args, 'wake-timeout', 15 * 60_000, 10, 30 * 60),
  };
}

const NOTIFIERS = ['none', 'osascript', 'exec'] as const;

/** macOS defaults to desktop notification; other hosts always have the local notifications log. */
export function notifyConfig(args: ParsedArgs, wake: WakeConfig, platform: string = process.platform): NotifyConfig {
  const exec = value(args, 'notify-exec');
  const adapter = (value(args, 'notify') ?? (exec ? 'exec' : platform === 'darwin' ? 'osascript' : 'none')) as NotifyConfig['adapter'];
  if (!NOTIFIERS.includes(adapter)) throw new CourierError('usage', `Unknown --notify "${adapter}". Use none, osascript or exec. Notifications never start or message an agent.`);
  if (adapter === 'exec' && !exec) throw new CourierError('usage', '--notify exec needs --notify-exec <cmd>.');
  if (exec && startsAgentCli(exec)) throw new CourierError('usage', 'notifications cannot start an agent CLI');
  return { adapter, owner: wake.owner, exec, wake };
}

/**
 * Stable per profile and machine (`<COURIER_HOME>/watcher-id`, created once, create-only): a restarted watcher is
 * recognised as the same watcher by its wake claims; another profile or machine gets a different id, so never copy or
 * sync a COURIER_HOME between machines.
 */
export function watcherProfileId(): string {
  const file = path.join(profileDir(), 'watcher-id');
  const read = (): string | undefined => {
    try {
      const existing = JSON.parse(fs.readFileSync(file, 'utf8')) as { id?: unknown };
      return typeof existing.id === 'string' && /^[0-9a-f]{32}$/.test(existing.id) ? existing.id : undefined;
    } catch {
      return undefined;
    }
  };
  const existing = read();
  if (existing) return existing;
  const id = randomBytes(16).toString('hex');
  try {
    // Create-only: of two watchers starting for the first time, one id wins and both use it.
    fs.writeFileSync(file, `${JSON.stringify({ v: 1, id })}\n`, { mode: 0o600, flag: 'wx' });
    return id;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
    for (let i = 0; i < 20; i++) {
      const winner = read();
      if (winner) return winner;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 25); // the other writer may not have finished writing yet
    }
    throw new CourierError('bad-profile', `${file} exists but is not a valid watcher id; delete it and start the watcher again.`);
  }
}

/** Claude session ids per thread, local to this machine (a session id means nothing on another one). */
function fileSessions(): SessionStore {
  const file = path.join(profileDir(), 'sessions.json');
  const read = (): Record<string, string> => {
    try { return JSON.parse(fs.readFileSync(file, 'utf8')).threads ?? {}; } catch { return {}; }
  };
  return {
    get: (key) => read()[key],
    set: (key, sessionId) => writeSecure(file, { v: 1, threads: { ...read(), [key]: sessionId } }),
  };
}

/** The command a service manager should run: this node, this entry point, any `tc` prefix, `watch` and its flags. */
export function serviceArgv(args: ParsedArgs, config: WakeConfig, invocation: string[] = process.argv): string[] {
  const rest = invocation.slice(2);
  const prefix = rest.slice(0, Math.max(0, rest.indexOf('watch')));
  const flags: string[] = [];
  for (const [name, values] of args.flags) {
    if (INSTALL_FLAGS.has(name)) continue;
    for (const v of values) flags.push(`--${name}`, ...(v === 'true' ? [] : [v]));
  }
  const pin = (name: string, bin: string) => {
    const i = flags.indexOf(`--${name}`);
    if (i !== -1) flags[i + 1] = resolveBin(bin);
    else flags.push(`--${name}`, resolveBin(bin));
  };
  if (config.adapter === 'claude') pin('claude-bin', config.claude.bin);
  if (config.adapter === 'paseo') pin('paseo-bin', config.paseo.bin);
  // The service's WorkingDirectory is the resolved cwd; `--cwd` must be that same absolute path, not a relative
  // one that would resolve a second time against it.
  const cwdAt = flags.indexOf('--cwd');
  if (cwdAt === -1) flags.push('--cwd', config.cwd);
  else flags[cwdAt + 1] = config.cwd;
  return [process.execPath, invocation[1], ...prefix, 'watch', ...flags];
}

async function installService(args: ParsedArgs, config: WakeConfig): Promise<void> {
  const launchd = args.has('install-launchd');
  if (launchd === args.has('install-systemd')) throw new CourierError('usage', 'Pass exactly one of --install-launchd or --install-systemd.');
  const dry = args.has('dry-run');
  if (!dry && launchd && process.platform !== 'darwin') {
    throw new CourierError('usage', '--install-launchd installs on macOS only; use --dry-run to print the plist and commands here.');
  }
  if (!dry && !launchd && process.platform !== 'linux') {
    throw new CourierError('usage', '--install-systemd installs on Linux only; use --dry-run to print the unit and commands here.');
  }
  loadProfile(); // refuse to install a watcher for a profile that was never initialised
  const name = serviceName(value(args, 'name'));
  const env: Record<string, string> = { COURIER_HOME: profileDir(), PATH: process.env.PATH ?? '/usr/bin:/bin' };
  if (process.env.COURIER_HOST) env.COURIER_HOST = process.env.COURIER_HOST;
  const spec: ServiceSpec = {
    argv: serviceArgv(args, config), cwd: config.cwd, env, logFile: path.join(profileDir(), `watch${name ? `-${name}` : ''}.log`), name,
  };
  const plan = launchd ? launchdPlan(spec, os.homedir(), process.getuid?.() ?? 0) : systemdPlan(spec, os.homedir());
  if (dry) {
    process.stdout.write(renderPlan(plan));
    return;
  }
  applyPlan(plan, (argv) => {
    const r = spawnSync(argv[0], argv.slice(1), { encoding: 'utf8' });
    return { status: r.status, stderr: r.stderr ?? '' };
  });
  console.log(`Installed ${plan.file}. Logs: ${spec.logFile}`);
  if (!launchd) console.log('For the watcher to run while logged out: loginctl enable-linger $USER');
}

export async function cmdWatch(args: ParsedArgs): Promise<void> {
  const opts = watchOptions(args);
  const installing = args.has('install-launchd') || args.has('install-systemd');
  const profile = installing ? undefined : loadProfile();
  const config = wakeConfig(args, profile?.selfHandle);
  if (!profile) return installService(args, config);
  if (config.adapter === 'claude' || config.adapter === 'paseo') config.guard = { argv: guardArgv(), entry: process.argv[1] ?? '' };
  if (config.adapter === 'claude') {
    // The owner's own --claude-settings is merged under the guard, never used instead of it.
    config.claude.settings = writeGuardSettings({
      ...config.guard!, home: config.home, ...(config.claude.settings ? { userSettings: config.claude.settings } : {}),
    });
  }

  const log = jsonLineLog();
  let node = await createRuntimeNode();
  const onRenewed = (peer: StoredPeer): void => watcher.inboundRenewed(peer);
  const watcher = new Watcher({
    beforePoll: async () => { node = await watchOwnerPreflight(node); },
    // One peer, before acting for it: a strict verdict (inbound grant probed too; anything but positive throws, so the
    // action fails closed). Every peer: the 300 s housekeeping.
    checkAuthority: (handle) => handle === undefined ? maintainPeerSet(node) : maintainPeerSet(node, handle, true, true, onRenewed),
    // Checked against the current node: only a revocation it confirms is recorded.
    onAuthorityRefusal: (source, cid, error) => recordAuthorityRefusal(source, cid, error, node),
    syncInvitations: invitationSyncer(() => node, log),
    notificationHome: config.home,
    notifyOnly: config.adapter === 'none',
    get selfKv() { return node.kv; },
    // The DID the restored node session signs as: captured after the reload, so a key rotated meanwhile cannot split
    // this watcher from the identity its node acts as.
    agent: node.credentialHolderDid,
    spaceId: profile.spaceId!,
    get selfHooks() { return node.hooks; },
    peerHooks: (peer) => peerHooks(node, loadProfile(), peer, onRenewed),
    loadPeers: () => Object.values(loadProfile().peers).filter(peer => watchPeerEligible(peer)),
    peerHandles: () => Object.keys(loadProfile().peers),
    kvFor: (peer, renew) => peerKv(node, loadProfile(), peer, { renew, onRenewed }),
    wake: createWaker(config, { run: spawnRunner, sessions: fileSessions() }),
    postInform: async (peer, threadId, text, pauseId) => { await postPausedInform(node.kv, loadProfile(), peer, threadId, text, pauseId); },
    notify: createNotifier(notifyConfig(args, config), { run: spawnRunner }),
    holder: { profileId: watcherProfileId() },
    // Only eligible peers' facts are kept: a refused, latched or removed peer's facts go with the next save.
    localCache: fileWatchCache(node.credentialHolderDid, profile.spaceId!, () => Object.values(loadProfile().peers).filter(peer => watchPeerEligible(peer))),
    log,
  }, opts);

  const stop = new AbortController();
  for (const signal of ['SIGINT', 'SIGTERM'] as const) {
    process.once(signal, () => {
      stop.abort();
      // Do not wait for a wake in flight (it may run for the whole --wake-timeout): its agents go down now, the wake
      // fails, releases its claim, and run() returns. A second signal then hits Node's default handler.
      killAllRunners();
    });
  }
  try {
    await watcher.run(stop.signal, { once: args.has('once') });
  } finally {
    killAllRunners(); // stopping (SIGTERM, state-conflict): wakes still running go down with the watcher
  }
}

export type CourierWatchEventType = 'courier.message' | 'courier.approval' | 'courier.notice';

/** Strict allowlisted metadata event emitted by programmatic Courier watching (never message bodies or delegations). */
export interface CourierWatchEvent {
  readonly type: CourierWatchEventType;
  readonly kind: Notice['kind'];
  readonly peer: string;
  readonly thread: string;
  readonly count: number;
  readonly eventId: string;
}

/** Project a Courier Notice into strict metadata-only fields for external watchers. */
export function projectCourierNotice(notice: Notice): CourierWatchEvent {
  const type: CourierWatchEventType = notice.kind === 'new-message'
    ? 'courier.message'
    : notice.kind === 'new-approval'
      ? 'courier.approval'
      : 'courier.notice';
  const rawCount = notice.kind === 'new-message' || notice.kind === 'new-approval'
    ? notice.count
    : notice.repeats;
  const parsedCount = /^[0-9]{1,6}$/.test(rawCount ?? '') ? Number(rawCount) : 1;
  const count = Number.isFinite(parsedCount) && parsedCount >= 1 ? parsedCount : 1;
  const eventId = typeof notice.eventId === 'string' && notice.eventId.trim() !== ''
    ? notice.eventId.trim()
    : `${notice.kind}:${notice.threadId}:${count}`;
  return {
    type,
    kind: notice.kind,
    peer: notice.peer,
    thread: notice.threadId,
    count,
    eventId,
  };
}

/** Resolve whether a Courier home directory has an initialized profile.json without mutating disk state. */
export function isCourierHomeConfigured(courierHome?: string): boolean {
  const previous = process.env.COURIER_HOME;
  if (courierHome !== undefined) process.env.COURIER_HOME = courierHome;
  try {
    return profileExists();
  } catch {
    return false;
  } finally {
    if (courierHome !== undefined) {
      if (previous === undefined) delete process.env.COURIER_HOME;
      else process.env.COURIER_HOME = previous;
    }
  }
}

export interface WatchCourierEventsOptions {
  readonly courierHome?: string;
  readonly once?: boolean;
  readonly signal: AbortSignal;
  readonly onEvent: (event: CourierWatchEvent) => Promise<void>;
  readonly onWarning?: (line: string) => void;
  readonly watchOptions?: Partial<WatchOptions>;
}

/**
 * Run Courier's Watcher in programmatic metadata-only event-emitter mode.
 * Suppresses all agent wake adapters (`notifyOnly: true`, `wake: noWaker`) and
 * keeps Courier's `$COURIER_HOME` credentials isolated from `$TC_HOME`.
 */
export async function watchCourierEvents(options: WatchCourierEventsOptions): Promise<void> {
  if (options.courierHome !== undefined) {
    process.env.COURIER_HOME = path.resolve(options.courierHome);
  }
  const profile = loadProfile();
  if (!profile.spaceId) {
    throw new CourierError('bad-profile', 'Courier profile is not ready (missing spaceId).');
  }
  let node = await createRuntimeNode();
  const onRenewed = (peer: StoredPeer): void => watcher.inboundRenewed(peer);
  const watcher = new Watcher({
    beforePoll: async () => { node = await watchOwnerPreflight(node); },
    checkAuthority: (handle) => handle === undefined ? maintainPeerSet(node) : maintainPeerSet(node, handle, true, true, onRenewed),
    // Checked against the current node: only a revocation it confirms is recorded.
    onAuthorityRefusal: (source, cid, error) => recordAuthorityRefusal(source, cid, error, node),
    syncInvitations: invitationSyncer(() => node),
    notificationHome: profileDir(),
    notifyOnly: true,
    get selfKv() { return node.kv; },
    agent: node.credentialHolderDid,
    spaceId: profile.spaceId,
    get selfHooks() { return node.hooks; },
    peerHooks: (peer) => peerHooks(node, loadProfile(), peer, onRenewed),
    loadPeers: () => Object.values(loadProfile().peers).filter(peer => watchPeerEligible(peer)),
    peerHandles: () => Object.keys(loadProfile().peers),
    kvFor: (peer, renew) => peerKv(node, loadProfile(), peer, { renew, onRenewed }),
    wake: noWaker,
    postInform: async (peer, threadId, text, pauseId) => { await postPausedInform(node.kv, loadProfile(), peer, threadId, text, pauseId); },
    notify: async (notice) => {
      await options.onEvent(projectCourierNotice(notice));
    },
    holder: { profileId: watcherProfileId() },
    localCache: fileWatchCache(node.credentialHolderDid, profile.spaceId, () => Object.values(loadProfile().peers).filter(peer => watchPeerEligible(peer))),
    log: (event, fields) => {
      if (event === 'error' || event === 'authority-refused' || event === 'state-conflict') {
        const rawPeer = typeof fields?.peer === 'string'
          ? fields.peer.replace(/[\u0000-\u001f\u007f-\u009f\u061c\u200b-\u200f\u2028\u2029\u202a-\u202e\u2066-\u2069\ufeff]/g, (ch) => `\\u{${ch.codePointAt(0)!.toString(16)}}`)
          : '';
        const peer = rawPeer ? ` (${rawPeer})` : '';
        options.onWarning?.(`watch [courier]: ${event}${peer}`);
      }
    },
  }, { ...WATCH_DEFAULTS, ...options.watchOptions });

  await watcher.run(options.signal, { once: options.once === true });
}
