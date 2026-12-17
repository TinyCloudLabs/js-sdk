#!/usr/bin/env node
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from '../../dist/args.js';
import { assertKnownFlags } from '../../dist/flags.js';
import { pendingNextLine } from '../../dist/next-line.js';
import { CourierError, CourierPending, EXIT_PENDING, errInfo } from '../../dist/errors.js';
import {
  cmdInit, cmdManifest, cmdPair, cmdPeer, cmdRevoke, cmdSend, cmdInbox, cmdRead, cmdTask, cmdRequest, cmdOrders,
} from '../../dist/commands.js';
import { programName, setProgramName } from '../../dist/program.js';
import { cmdWatch } from '../../dist/watch-cmd.js';
import { cmdIntake } from '../../dist/intake/intake.js';
import { cmdOutbox } from '../../dist/outbox.js';
import { cmdApproval } from '../../dist/approval.js';
import { cmdPause, cmdResume } from '../../dist/pause.js';
import { cmdGuard } from '../../dist/guard/command.js';
import { cmdBroker, cmdRunApproved } from '../../dist/broker.js';
import { cmdCredential } from '../../dist/credential.js';
import { courierVersion } from '../../dist/version.js';
import { cmdStart } from '../../dist/guided.js';
import { cmdStatus } from '../../dist/status.js';
import { cmdInvite, cmdJoin } from '../../dist/invitation.js';

export async function legacyRun(argv) {
  const args = parseArgs(argv);
  const command = args.positional[0];
  if (!command && args.has('version')) {
    process.stdout.write(`${courierVersion()}\n`);
    return;
  }
  if (!command || args.has('help')) {
    process.stdout.write(`${programName()} — legacy mailbox CLI test harness\n`);
    return;
  }
  const sub = { ...args, positional: args.positional.slice(1) };
  assertKnownFlags(command, sub);
  switch (command) {
    case 'init': return cmdInit(sub);
    case 'start': return cmdStart(sub);
    case 'invite': return cmdInvite(sub);
    case 'join': return cmdJoin(sub);
    case 'manifest': return cmdManifest();
    case 'pair': return cmdPair(sub);
    case 'revoke': return cmdRevoke(sub);
    case 'send': return cmdSend(sub);
    case 'status': return cmdStatus(sub);
    case 'peer': return cmdPeer(sub);
    case 'inbox': return cmdInbox(sub);
    case 'read': return cmdRead(sub);
    case 'task': return cmdTask(sub);
    case 'request': return cmdRequest(sub);
    case 'orders': return cmdOrders(sub);
    case 'watch': return cmdWatch(sub);
    case 'intake': return cmdIntake(sub);
    case 'outbox': return cmdOutbox(sub);
    case 'approval': return cmdApproval(sub);
    case 'pause': return cmdPause(sub);
    case 'resume': return cmdResume(sub);
    case 'credential': return cmdCredential(sub);
    case 'guard': return cmdGuard(sub);
    case 'run-approved': return cmdRunApproved(sub);
    case 'broker': return cmdBroker(sub);
    default:
      throw new CourierError('usage', `Unknown command "${command}".`);
  }
}

export async function legacyMain(argv, opts = {}) {
  setProgramName(opts.prog ?? 'courier');
  const prevExitCode = process.exitCode;
  process.exitCode = undefined;
  try {
    await legacyRun(argv);
    const code = typeof process.exitCode === 'number' ? process.exitCode : 0;
    process.exitCode = prevExitCode;
    return code;
  } catch (e) {
    process.exitCode = prevExitCode;
    if (e instanceof CourierPending) {
      process.stdout.write(JSON.stringify({ pending: e.pending }, null, 2) + '\n');
      console.error(pendingNextLine(argv, e.created));
      return EXIT_PENDING;
    }
    const info = errInfo(e);
    if (e instanceof CourierError && e.code === 'usage') {
      console.error(info.message);
      return 2;
    }
    console.error(`${programName()}: ${info.code ? `[${info.code}] ` : ''}${info.message}`);
    return 1;
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const code = await legacyMain(process.argv.slice(2));
  if (code !== 0) process.exit(code);
}
