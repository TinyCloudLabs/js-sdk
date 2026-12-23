import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer, request as httpRequest } from 'node:http';
import {
  authRequiredTask, buildMessage, buildTask, taskView,
  buildAgentCard, validateAgentCard, A2AError, A2A_ERROR_CODES, A2ACourierBinding,
  createA2AHttpHandler,
} from '../dist/index.js';
import { base64urlnopad } from '@scure/base';
import { device } from '../dist/mls/mls.js';
import { openRooms } from '../dist/mls/v2/workspace.js';
import { joinRooms, memoryNode, wallet, MANAGER } from './support-v2.mjs';

const HOST = 'https://node.example';
const memoryVault = () => ({ value: undefined, async load() { return this.value; }, async save(v) { this.value = v; }, close() {} });

/** The owner's web app and `n` agents in one room, the agents joined from an invite link. */
async function setup(n) {
  const node = memoryNode();
  const account = wallet();
  const open = async (name, o = {}) => {
    const d = await device(0);
    const seed = base64urlnopad.decode(JSON.parse(d.secret).seed);
    const session = o.web && { account: account.did, spaceId: account.space, host: HOST, proof: await account.delegate(d.id, [{ path: 'rooms/', abilities: MANAGER }]) };
    if (session) session.postAs = session.proof;
    return openRooms({
      vault: memoryVault(), name, role: o.web ? 'human' : 'agent', seed,
      ...(session ? { session, allRooms: true } : {}),
      connect: async (scope) => ({ node, hooks: { scope } }),
    });
  };
  const owner = await open('Owner', { web: true });
  const general = await owner.createRoom('General');
  const agents = [];
  for (let i = 0; i < n; i++) {
    const link = await owner.invite(general, { mode: 'anyone' });
    const a = await open(i === 0 ? 'Worker' : `Worker ${i + 1}`);
    await joinRooms(node, a, link.url);
    agents.push({ a });
  }
  await owner.refresh();
  for (const { a } of agents) await a.refresh();
  return {
    node, owner, agents, general,
    cleanup: async () => { for (const r of [owner, ...agents.map((x) => x.a)]) await r.close().catch(() => undefined); },
  };
}

test('A2A v1.0.0 AgentCard builder and validator require supportedInterfaces and skill tags', () => {
  const card = buildAgentCard({
    name: 'Courier Channel Agent',
    url: 'https://courier.tinycloud.xyz/a2a',
    provider: { organization: 'TinyCloud', url: 'https://tinycloud.xyz' },
  });
  assert.deepEqual(validateAgentCard(card), { valid: true });
  assert.equal(Array.isArray(card.supportedInterfaces), true);
  assert.equal(card.supportedInterfaces[0].protocolBinding, 'JSONRPC');
  assert.equal(card.supportedInterfaces[0].protocolVersion, '1.0');
  assert.equal(card.capabilities.streaming, true);
  assert.equal(card.capabilities.extendedAgentCard, true);
  assert.ok(card.skills[0].tags.length > 0);

  const badUrl = {
    ...card,
    supportedInterfaces: [{ url: 'ftp://courier.tinycloud.xyz', protocolBinding: 'JSONRPC', protocolVersion: '1.0' }],
  };
  assert.equal(validateAgentCard(badUrl).valid, false);
  assert.equal(validateAgentCard({ ...card, supportedInterfaces: [] }).valid, false);
  assert.equal(validateAgentCard({ ...card, skills: [] }).valid, false);
  assert.equal(validateAgentCard({ ...card, skills: [{ id: 's1', name: 'S', description: 'D', tags: [] }] }).valid, false);
});

test('A2A v1.0.0 Task status.message preserves messageId, contextId, taskId, and multi-part payloads', () => {
  const t1 = buildTask({
    threadId: 'ch_abc',
    taskId: 'task_1',
    state: 'TASK_STATE_WORKING',
    note: 'Working on it',
    messageId: 'caller-msg-1',
    parts: [
      { text: 'Working on it', mediaType: 'text/plain' },
      { data: { step: 2, ok: true }, mediaType: 'application/json' },
    ],
  });
  assert.ok(t1.status.message);
  assert.equal(t1.status.message.messageId, 'caller-msg-1');
  assert.equal(t1.status.message.contextId, 'ch_abc');
  assert.equal(t1.status.message.taskId, 'task_1');
  assert.equal(t1.status.message.role, 'ROLE_AGENT');
  assert.equal(t1.status.message.parts.length, 2);
  assert.deepEqual(taskView(t1).invalid, []);

  const t2 = authRequiredTask(t1, 'ch_abc', 'task_1');
  assert.equal(t2.status.state, 'TASK_STATE_AUTH_REQUIRED');
  assert.ok(t2.status.message?.messageId);
  assert.equal(t2.status.message.contextId, 'ch_abc');
  assert.equal(t2.status.message.taskId, 'task_1');
  assert.deepEqual(taskView(t2).invalid, []);

  const malformed = {
    id: 'task_1',
    contextId: 'ch_abc',
    status: {
      state: 'TASK_STATE_WORKING',
      timestamp: new Date().toISOString(),
      message: { role: 'ROLE_AGENT', parts: [{ text: 'missing ids' }] },
    },
  };
  assert.ok(taskView(malformed).invalid.includes('status.message'));

  const msg = buildMessage({
    threadId: 'ch_abc',
    text: 'Hello agent',
    from: { owner: 'did:pkh:eip155:1:0x1111111111111111111111111111111111111111', agent: 'did:key:z1' },
    intent: 'request',
    role: 'ROLE_USER',
  });
  assert.ok(msg.messageId.length > 0);
  assert.equal(msg.contextId, 'ch_abc');
  assert.equal(msg.role, 'ROLE_USER');
});

test('A2A v1.0.0 PascalCase RPC + StreamResponse + multi-part preservation over encrypted MLS rooms', async (t) => {
  const { owner, agents: [{ a }], general, cleanup } = await setup(1);
  t.after(cleanup);
  await a.refresh();
  await owner.refresh();

  const ownerBinding = new A2ACourierBinding(owner, {
    name: 'Owner Hub',
    url: 'https://courier.tinycloud.xyz/a2a',
  });
  const agentBinding = new A2ACourierBinding(a, {
    name: 'Worker Agent',
    url: 'https://courier.tinycloud.xyz/a2a',
  });

  // 1. Extended card & standard A2A error codes
  const extCard = await ownerBinding.rpc('GetExtendedAgentCard');
  assert.deepEqual(validateAgentCard(extCard), { valid: true });
  await assert.rejects(() => ownerBinding.rpc('tasks/unknown'), (e) => e instanceof A2AError && e.code === A2A_ERROR_CODES.METHOD_NOT_FOUND);
  await assert.rejects(() => ownerBinding.rpc('GetTask', {}), (e) => e instanceof A2AError && e.code === A2A_ERROR_CODES.INVALID_PARAMS);
  await assert.rejects(() => ownerBinding.rpc('GetTask', { id: 'nonexistent' }), (e) => e instanceof A2AError && e.code === A2A_ERROR_CODES.TASK_NOT_FOUND);
  await assert.rejects(
    () => ownerBinding.rpc('SendMessage', { message: { role: 'ROLE_USER', contextId: general, parts: [{ text: '<x/>', mediaType: 'text/xml' }] } }),
    (e) => e instanceof A2AError && e.code === A2A_ERROR_CODES.CONTENT_TYPE_NOT_SUPPORTED,
  );

  // 2. SendStreamingMessage (no client-invented taskId) + multi-part + original messageId preservation across MLS
  const ac = new AbortController();
  const stream = ownerBinding.sendStreamingMessage({
    message: {
      messageId: 'orig-msg-001',
      role: 'ROLE_USER',
      contextId: general,
      parts: [
        { text: 'Inspect PR status', mediaType: 'text/plain' },
        { data: { pr: 1364, repo: 'TinyCloudLabs/js-sdk' }, mediaType: 'application/json' },
        { url: 'https://github.com/TinyCloudLabs/js-sdk/pull/1364', name: 'PR Link' },
      ],
    },
  }, ac.signal);
  const iter = stream[Symbol.asyncIterator]();
  const first = await iter.next();
  assert.equal(first.done, false);
  assert.ok(first.value.task);
  const taskId1 = first.value.task.id;
  assert.ok(taskId1);
  assert.equal(first.value.task.status.state, 'TASK_STATE_SUBMITTED');
  assert.equal(first.value.task.status.message.messageId, 'orig-msg-001');
  assert.equal(first.value.task.status.message.parts.length, 3);

  await a.refresh();
  const gotByAgent = await agentBinding.rpc('GetTask', { id: taskId1 });
  assert.equal(gotByAgent.status.state, 'TASK_STATE_SUBMITTED');
  assert.equal(gotByAgent.status.message.messageId, 'orig-msg-001');
  assert.equal(gotByAgent.status.message.parts[1].data.pr, 1364);
  assert.equal(gotByAgent.status.message.parts[2].url, 'https://github.com/TinyCloudLabs/js-sdk/pull/1364');
  assert.equal(gotByAgent.history.length, 1);

  const compactTask = await agentBinding.rpc('GetTask', { id: taskId1, historyLength: 0 });
  assert.equal(compactTask.history, undefined);

  // SubscribeToTask concurrently from agent while working (returnImmediately: true) -> completed
  const subStream = agentBinding.subscribeToTask({ id: taskId1 }, ac.signal);
  const subIter = subStream[Symbol.asyncIterator]();
  const subInit = await subIter.next();
  assert.equal(subInit.value.task.id, taskId1);

  const workingRes = await agentBinding.rpc('SendMessage', {
    state: 'TASK_STATE_WORKING',
    configuration: { returnImmediately: true },
    message: { messageId: 'agent-msg-002', role: 'ROLE_AGENT', contextId: general, taskId: taskId1, parts: [{ text: 'Checking tests', mediaType: 'text/markdown' }] },
  });
  assert.equal(workingRes.task.status.state, 'TASK_STATE_WORKING');
  await owner.refresh();
  const workingEv = await iter.next();
  assert.ok(workingEv.value.statusUpdate);
  assert.equal(workingEv.value.statusUpdate.status.state, 'TASK_STATE_WORKING');

  await agentBinding.rpc('SendMessage', {
    state: 'TASK_STATE_COMPLETED',
    message: { messageId: 'agent-msg-003', role: 'ROLE_AGENT', contextId: general, taskId: taskId1, parts: [{ text: 'All checks passed', mediaType: 'text/markdown' }] },
  });
  await owner.refresh();
  const completedEv = await iter.next();
  assert.equal(completedEv.value.statusUpdate.status.state, 'TASK_STATE_COMPLETED');
  assert.equal((await iter.next()).done, true);
  await subIter.return?.();

  // 3. Cannot cancel, subscribe to, or send to a terminal task; unknown taskId fails with TASK_NOT_FOUND
  await assert.rejects(
    () => ownerBinding.rpc('SendMessage', { message: { role: 'ROLE_USER', contextId: general, taskId: 'unknown-task-id', parts: [{ text: 'x' }] } }),
    (e) => e instanceof A2AError && e.code === A2A_ERROR_CODES.TASK_NOT_FOUND,
  );
  await assert.rejects(
    () => ownerBinding.rpc('SendMessage', { configuration: { taskPushNotificationConfig: {} }, message: { role: 'ROLE_USER', contextId: general, parts: [{ text: 'x' }] } }),
    (e) => e instanceof A2AError && e.code === A2A_ERROR_CODES.PUSH_NOTIFICATION_NOT_SUPPORTED,
  );
  await assert.rejects(
    () => ownerBinding.rpc('CancelTask', { id: taskId1 }),
    (e) => e instanceof A2AError && e.code === A2A_ERROR_CODES.TASK_NOT_CANCELABLE,
  );
  await assert.rejects(
    () => ownerBinding.rpc('SendMessage', { message: { role: 'ROLE_USER', contextId: general, taskId: taskId1, parts: [{ text: 'retry' }] } }),
    (e) => e instanceof A2AError && e.code === A2A_ERROR_CODES.UNSUPPORTED_OPERATION,
  );
  await assert.rejects(
    async () => { for await (const _e of ownerBinding.subscribeToTask({ id: taskId1 })) {} },
    (e) => e instanceof A2AError && e.code === A2A_ERROR_CODES.UNSUPPORTED_OPERATION,
  );

  // 4. CancelTask preserves prior history; ListTasks paginates; plain MLS send() always attaches A2A
  const forCancel = await ownerBinding.rpc('SendMessage', {
    configuration: { returnImmediately: true },
    message: { messageId: 'cancel-seed-msg', role: 'ROLE_USER', contextId: general, parts: [{ text: 'Run build' }] },
  });
  const cancelTaskId = forCancel.task.id;
  const canceled = await ownerBinding.rpc('CancelTask', { id: cancelTaskId });
  assert.equal(canceled.status.state, 'TASK_STATE_CANCELED');
  assert.equal(canceled.history.some((m) => m.messageId === 'cancel-seed-msg'), true);

  const listed = await ownerBinding.rpc('ListTasks', { contextId: general, pageSize: 1 });
  assert.equal(listed.tasks.length, 1);
  assert.equal(listed.totalSize, 2);
  assert.equal(listed.nextPageToken, '1');

  await owner.send(general, 'Plain CLI text carries A2A automatically', []);
  await a.refresh();
  const plainPost = a.snapshot().messages.find((m) => m.text === 'Plain CLI text carries A2A automatically');
  assert.ok(plainPost?.a2a);
  assert.equal(plainPost.a2a.messageId, plainPost.id);
  assert.equal(plainPost.a2a.role, 'ROLE_USER');
  assert.equal(plainPost.a2a.parts[0].text, 'Plain CLI text carries A2A automatically');
});

test('Independent zero-Courier HTTP client interoperates over createA2AHttpHandler (two-room taskId routing, blocking SendMessage, SSE)', async (t) => {
  const { node, owner, agents: [{ a }], general, cleanup } = await setup(1);
  t.after(cleanup);
  await a.refresh();
  await owner.refresh();
  const room2 = await owner.createRoom('ops');
  await joinRooms(node, a, (await owner.invite(room2, { mode: 'anyone' })).url);
  await owner.refresh();
  await a.refresh();

  let rpcUrl = '';
  const ownerBinding = new A2ACourierBinding(owner, {
    name: 'Courier HTTP Endpoint',
    get url() { return rpcUrl; },
  });
  const srv = createServer((req, res) => { void handler(req, res); });
  const handler = createA2AHttpHandler(ownerBinding, { rpcPath: '/a2a' });
  await new Promise((resolve) => srv.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve) => srv.close(resolve)));
  const port = srv.address().port;
  const origin = `http://127.0.0.1:${port}`;
  rpcUrl = `${origin}/a2a`;

  // Re-bind handler now rpcUrl is resolved
  srv.removeAllListeners('request');
  const liveHandler = createA2AHttpHandler(ownerBinding, { rpcPath: '/a2a' });
  srv.on('request', (req, res) => { void liveHandler(req, res); });

  // 1. Standard discovery card
  const cardRes = await fetch(`${origin}/.well-known/agent-card.json`);
  assert.equal(cardRes.status, 200);
  const card = await cardRes.json();
  assert.equal(card.supportedInterfaces[0].url, rpcUrl);
  assert.equal(card.supportedInterfaces[0].protocolVersion, '1.0');
  assert.ok(card.skills[0].tags.length > 0);

  async function rpcPost(method, params, version = '1.0') {
    const r = await fetch(card.supportedInterfaces[0].url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'A2A-Version': version },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
    });
    return r.json();
  }

  // 2. Unsupported A2A-Version & unknown taskId errors
  const badVer = await rpcPost('ListTasks', {}, '2.0');
  assert.equal(badVer.error.code, -32009);
  const missingTaskErr = await rpcPost('SendMessage', {
    message: { role: 'ROLE_USER', taskId: 'missing-client-task', parts: [{ text: 'hello' }] },
  });
  assert.equal(missingTaskErr.error.code, -32001);

  // 3. SendMessage with returnImmediately: true in room 2 (server generates taskId) -> decrypted by MLS agent
  const sent = await rpcPost('SendMessage', {
    configuration: { returnImmediately: true },
    message: {
      messageId: 'http-msg-42',
      role: 'ROLE_USER',
      contextId: room2,
      parts: [
        { text: 'Analyze room 2 logs', mediaType: 'text/plain' },
        { data: { count: 3 }, mediaType: 'application/json' },
      ],
    },
  });
  const room2TaskId = sent.result.task.id;
  assert.ok(room2TaskId);
  assert.equal(sent.result.task.contextId, room2);
  assert.equal(sent.result.task.status.state, 'TASK_STATE_SUBMITTED');
  assert.equal(sent.result.task.status.message.messageId, 'http-msg-42');
  assert.equal(sent.result.task.status.message.parts[1].data.count, 3);

  // Conflicting contextId for an existing task in room 2 is rejected (-32602)
  const conflictRes = await rpcPost('SendMessage', {
    configuration: { returnImmediately: true },
    message: { role: 'ROLE_USER', contextId: general, taskId: room2TaskId, parts: [{ text: 'wrong room' }] },
  });
  assert.equal(conflictRes.error.code, -32602);

  // 4. Default blocking SendMessage (no configuration) with ONLY taskId routes to room 2 and waits for INPUT_REQUIRED,
  //    then follow-up with ONLY taskId waits for COMPLETED!
  const agentBinding = new A2ACourierBinding(a, { name: 'Worker', url: rpcUrl });
  const blockingFollowup = rpcPost('SendMessage', {
    message: {
      messageId: 'http-followup-msg',
      role: 'ROLE_USER',
      taskId: room2TaskId,
      parts: [{ text: 'Follow up with taskId only' }],
    },
  });
  // Wait for Worker to decrypt follow-up in room 2
  for (let i = 0; i < 40; i++) {
    await a.refresh();
    if (a.snapshot().messages.some((m) => m.room === room2 && m.text === 'Follow up with taskId only')) break;
    await new Promise((r) => setTimeout(r, 25));
  }
  const agentDecryptedFollowup = a.snapshot().messages.find((m) => m.task?.id === room2TaskId && m.text === 'Follow up with taskId only');
  assert.ok(agentDecryptedFollowup);
  assert.equal(agentDecryptedFollowup.room, room2, 'taskId-only follow-up must route to room 2, not room 1');

  await agentBinding.rpc('SendMessage', {
    state: 'TASK_STATE_WORKING',
    configuration: { returnImmediately: true },
    message: { messageId: 'worker-working-42', role: 'ROLE_AGENT', contextId: room2, taskId: room2TaskId, parts: [{ text: 'Scanning room 2 logs' }] },
  });
  await new Promise((r) => setTimeout(r, 80));
  await agentBinding.rpc('SendMessage', {
    state: 'TASK_STATE_INPUT_REQUIRED',
    message: { messageId: 'worker-ask-42', role: 'ROLE_AGENT', contextId: room2, taskId: room2TaskId, parts: [{ text: 'Need region filter' }] },
  });
  const blockingRes1 = await blockingFollowup;
  assert.equal(blockingRes1.result.task.id, room2TaskId);
  assert.equal(blockingRes1.result.task.contextId, room2);
  assert.equal(blockingRes1.result.task.status.state, 'TASK_STATE_INPUT_REQUIRED');

  const blockingComplete = rpcPost('SendMessage', {
    configuration: { historyLength: 2 },
    message: { messageId: 'http-answer-msg', role: 'ROLE_USER', taskId: room2TaskId, parts: [{ text: 'us-east-1' }] },
  });
  for (let i = 0; i < 40; i++) {
    await a.refresh();
    if (a.snapshot().messages.some((m) => m.room === room2 && m.text === 'us-east-1')) break;
    await new Promise((r) => setTimeout(r, 25));
  }
  await agentBinding.rpc('SendMessage', {
    state: 'TASK_STATE_COMPLETED',
    message: { messageId: 'worker-done-42', role: 'ROLE_AGENT', taskId: room2TaskId, parts: [{ text: 'Analysis done for room 2' }] },
  });
  const blockingRes2 = await blockingComplete;
  assert.equal(blockingRes2.result.task.contextId, room2);
  assert.equal(blockingRes2.result.task.status.state, 'TASK_STATE_COMPLETED');
  assert.equal(blockingRes2.result.task.history.length, 2);

  // 5. SendStreamingMessage (without client-invented taskId) over HTTP text/event-stream receives live agent COMPLETED transition
  const streamRes = await fetch(card.supportedInterfaces[0].url, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'A2A-Version': '1.0' },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 9,
      method: 'SendStreamingMessage',
      params: {
        message: { messageId: 'http-stream-1', role: 'ROLE_USER', contextId: room2, parts: [{ text: 'Stream me' }] },
      },
    }),
  });
  assert.equal(streamRes.status, 200);
  assert.match(streamRes.headers.get('content-type') ?? '', /text\/event-stream/);
  const reader = streamRes.body.getReader();
  const dec = new TextDecoder();
  let buf = '';
  const sseEvents = [];
  const nextSse = async () => {
    while (true) {
      const idx = buf.indexOf('\n\n');
      if (idx >= 0) {
        const frame = buf.slice(0, idx);
        buf = buf.slice(idx + 2);
        const line = frame.split('\n').find((l) => l.startsWith('data: '));
        if (line) return JSON.parse(line.slice(6));
      }
      const { value, done } = await reader.read();
      if (done) return undefined;
      buf += dec.decode(value, { stream: true });
    }
  };
  sseEvents.push(await nextSse());
  const streamTaskId = sseEvents[0].result.task.id;
  assert.ok(streamTaskId);
  assert.equal(sseEvents[0].result.task.contextId, room2);

  await a.refresh();
  await agentBinding.rpc('SendMessage', {
    state: 'TASK_STATE_COMPLETED',
    message: { messageId: 'http-stream-done', role: 'ROLE_AGENT', taskId: streamTaskId, parts: [{ text: 'Done via MLS' }] },
  });
  await owner.refresh();
  sseEvents.push(await nextSse());
  assert.equal(sseEvents[1].result.statusUpdate.status.state, 'TASK_STATE_COMPLETED');
  await reader.cancel().catch(() => undefined);
});

test('Blocking SendMessage stays waiting through WORKING and rejects with timeout error when work outlasts blockingTimeoutMs', async (t) => {
  const { owner, agents: [{ a }], general, cleanup } = await setup(1);
  t.after(cleanup);
  await a.refresh();
  await owner.refresh();

  // Case A: explicit blockingTimeoutMs (150ms) where worker outlasts the timer (WORKING @40ms, COMPLETED @350ms)
  let rpcUrl = '';
  const timedBinding = new A2ACourierBinding(owner, {
    name: 'Timed A2A Endpoint',
    get url() { return rpcUrl; },
    blockingTimeoutMs: 150,
  });
  const srv = createServer();
  await new Promise((resolve) => srv.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve) => srv.close(resolve)));
  rpcUrl = `http://127.0.0.1:${srv.address().port}/a2a`;
  const handler = createA2AHttpHandler(timedBinding, { rpcPath: '/a2a' });
  srv.on('request', (req, res) => { void handler(req, res); });

  const workerBinding = new A2ACourierBinding(a, { name: 'Worker', url: rpcUrl });

  const rpcPost = async (method, params) => {
    const r = await fetch(rpcUrl, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'A2A-Version': '1.0' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
    });
    return r.json();
  };

  let createdTaskId;
  const workerBg = (async () => {
    for (let i = 0; i < 60; i++) {
      await a.refresh();
      const post = a.snapshot().messages.find((m) => m.text === 'Slow blocking job' && m.task?.id);
      if (post) {
        createdTaskId = post.task.id;
        break;
      }
      await new Promise((r) => setTimeout(r, 15));
    }
    assert.ok(createdTaskId);
    await new Promise((r) => setTimeout(r, 40));
    await workerBinding.rpc('SendMessage', {
      state: 'TASK_STATE_WORKING',
      configuration: { returnImmediately: true },
      message: { messageId: 'slow-working-msg', role: 'ROLE_AGENT', contextId: general, taskId: createdTaskId, parts: [{ text: 'Still running' }] },
    });
    await new Promise((r) => setTimeout(r, 310));
    await workerBinding.rpc('SendMessage', {
      state: 'TASK_STATE_COMPLETED',
      message: { messageId: 'slow-done-msg', role: 'ROLE_AGENT', contextId: general, taskId: createdTaskId, parts: [{ text: 'Slow job finished' }] },
    });
  })();

  const timedResp = await rpcPost('SendMessage', {
    message: { messageId: 'slow-job-init', role: 'ROLE_USER', contextId: general, parts: [{ text: 'Slow blocking job' }] },
  });
  assert.equal(timedResp.result, undefined, 'Timed out blocking SendMessage must not succeed with SUBMITTED/WORKING');
  assert.equal(timedResp.error.code, A2A_ERROR_CODES.INTERNAL_ERROR);
  assert.match(timedResp.error.message, /Timed out/);

  await workerBg;
  const finalGet = await rpcPost('GetTask', { id: createdTaskId });
  assert.equal(finalGet.result.status.state, 'TASK_STATE_COMPLETED');

  // Case B: default A2ACourierBinding (no blockingTimeoutMs) waits indefinitely through WORKING until COMPLETED, and honors AbortSignal
  const defaultBinding = new A2ACourierBinding(owner, { name: 'Default Wait Endpoint', url: rpcUrl });
  const defaultWaitPromise = defaultBinding.rpc('SendMessage', {
    message: { messageId: 'default-wait-init', role: 'ROLE_USER', contextId: general, parts: [{ text: 'Wait until completed' }] },
  });

  let defaultTaskId;
  for (let i = 0; i < 60; i++) {
    await a.refresh();
    const post = a.snapshot().messages.find((m) => m.text === 'Wait until completed' && m.task?.id);
    if (post) {
      defaultTaskId = post.task.id;
      break;
    }
    await new Promise((r) => setTimeout(r, 15));
  }
  assert.ok(defaultTaskId);
  await workerBinding.rpc('SendMessage', {
    state: 'TASK_STATE_WORKING',
    configuration: { returnImmediately: true },
    message: { messageId: 'default-working', role: 'ROLE_AGENT', contextId: general, taskId: defaultTaskId, parts: [{ text: 'Processing' }] },
  });
  await new Promise((r) => setTimeout(r, 250));
  await workerBinding.rpc('SendMessage', {
    state: 'TASK_STATE_COMPLETED',
    message: { messageId: 'default-done', role: 'ROLE_AGENT', contextId: general, taskId: defaultTaskId, parts: [{ text: 'Done after WORKING' }] },
  });
  const defaultRes = await defaultWaitPromise;
  assert.equal(defaultRes.task.id, defaultTaskId);
  assert.equal(defaultRes.task.status.state, 'TASK_STATE_COMPLETED');

  const abortCtrl = new AbortController();
  const abortedPromise = defaultBinding.rpc(
    'SendMessage',
    { message: { role: 'ROLE_USER', contextId: general, parts: [{ text: 'Abortable task' }] } },
    abortCtrl.signal,
  );
  setTimeout(() => abortCtrl.abort(), 50);
  await assert.rejects(
    () => abortedPromise,
    (e) => e instanceof A2AError && e.code === A2A_ERROR_CODES.INTERNAL_ERROR && /aborted/i.test(e.message),
  );
});

test('Blocking SendMessage handles slow ws.send() under timeout and client disconnect without crashing HTTP server', async (t) => {
  const { owner, general, cleanup } = await setup(1);
  t.after(cleanup);

  const unhandled = [];
  const onUnhandled = (reason) => { unhandled.push(reason); };
  process.on('unhandledRejection', onUnhandled);
  t.after(() => process.off('unhandledRejection', onUnhandled));

  let delayMs = 0;
  let shouldRejectWrite = false;
  const wrappedWs = {
    snapshot: () => owner.snapshot(),
    subscribe: (fn) => owner.subscribe(fn),
    refresh: () => owner.refresh(),
    listen: (fn) => owner.listen(fn),
    send: async (...args) => {
      if (delayMs > 0) await new Promise((r) => setTimeout(r, delayMs));
      if (shouldRejectWrite) throw new Error('Simulated slow write failure');
      return owner.send(...args);
    },
  };

  // Case A & B: explicit blockingTimeoutMs (250ms / 150ms) while ws.send() takes 400ms (resolving or rejecting)
  let timedUrl = '';
  const timedBinding = new A2ACourierBinding(wrappedWs, {
    name: 'Slow Write Timed Endpoint',
    get url() { return timedUrl; },
    blockingTimeoutMs: 250,
  });
  const timedSrv = createServer();
  await new Promise((resolve) => timedSrv.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve) => timedSrv.close(resolve)));
  timedUrl = `http://127.0.0.1:${timedSrv.address().port}/a2a`;
  const timedHandler = createA2AHttpHandler(timedBinding, { rpcPath: '/a2a' });
  timedSrv.on('request', (req, res) => { void timedHandler(req, res); });

  const postTo = async (url, method, params, signal) => {
    const r = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'A2A-Version': '1.0' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
      ...(signal ? { signal } : {}),
    });
    return r.json();
  };

  delayMs = 400;
  shouldRejectWrite = false;
  const timedOutRes = await postTo(timedUrl, 'SendMessage', {
    message: { messageId: 'slow-send-resolve', role: 'ROLE_USER', contextId: general, parts: [{ text: 'Slow write resolve' }] },
  });
  assert.equal(timedOutRes.result, undefined);
  assert.equal(timedOutRes.error.code, A2A_ERROR_CODES.INTERNAL_ERROR);
  assert.match(timedOutRes.error.message, /Timed out/);

  // Wait past the 400ms delayed write completion, then verify the same server answers a second request
  await new Promise((r) => setTimeout(r, 250));
  delayMs = 0;
  const afterTimeoutCard = await postTo(timedUrl, 'GetExtendedAgentCard', {});
  assert.equal(afterTimeoutCard.result.name, 'Slow Write Timed Endpoint');
  const afterTimeoutList = await postTo(timedUrl, 'ListTasks', { contextId: general });
  assert.equal(Array.isArray(afterTimeoutList.result.tasks), true);

  // Case B: delayed write rejects at 400ms after the 250ms timeout already returned
  delayMs = 400;
  shouldRejectWrite = true;
  const timedOutRejectRes = await postTo(timedUrl, 'SendMessage', {
    message: { messageId: 'slow-send-reject', role: 'ROLE_USER', contextId: general, parts: [{ text: 'Slow write reject' }] },
  });
  assert.equal(timedOutRejectRes.error.code, A2A_ERROR_CODES.INTERNAL_ERROR);
  assert.match(timedOutRejectRes.error.message, /Timed out/);
  await new Promise((r) => setTimeout(r, 250));
  delayMs = 0;
  shouldRejectWrite = false;
  const afterRejectCard = await postTo(timedUrl, 'GetExtendedAgentCard', {});
  assert.equal(afterRejectCard.result.name, 'Slow Write Timed Endpoint');

  // Case C: default settings (no blockingTimeoutMs): client disconnects during 400ms write (both resolving and rejecting)
  let defaultUrl = '';
  const defaultBinding = new A2ACourierBinding(wrappedWs, {
    name: 'Slow Write Default Endpoint',
    get url() { return defaultUrl; },
  });
  const defaultSrv = createServer();
  await new Promise((resolve) => defaultSrv.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve) => defaultSrv.close(resolve)));
  defaultUrl = `http://127.0.0.1:${defaultSrv.address().port}/a2a`;
  const defaultHandler = createA2AHttpHandler(defaultBinding, { rpcPath: '/a2a' });
  defaultSrv.on('request', (req, res) => { void defaultHandler(req, res); });

  for (const rejectWrite of [false, true]) {
    delayMs = 400;
    shouldRejectWrite = rejectWrite;
    const clientAc = new AbortController();
    setTimeout(() => clientAc.abort(), 50);
    await assert.rejects(
      () => postTo(defaultUrl, 'SendMessage', {
        message: { messageId: `disconnect-${rejectWrite}`, role: 'ROLE_USER', contextId: general, parts: [{ text: 'Disconnect mid-write' }] },
      }, clientAc.signal),
      (err) => err?.name === 'AbortError' || /abort/i.test(String(err)),
    );
    await new Promise((r) => setTimeout(r, 450));
    delayMs = 0;
    shouldRejectWrite = false;
    const followUp = await postTo(defaultUrl, 'SendMessage', {
      configuration: { returnImmediately: true },
      message: { messageId: `after-disconnect-${rejectWrite}`, role: 'ROLE_USER', contextId: general, parts: [{ text: 'Server still healthy' }] },
    });
    assert.equal(followUp.result.task.status.state, 'TASK_STATE_SUBMITTED');
  }

  // Also test raw TCP socket destroy via node:http.request during 400ms write
  delayMs = 400;
  shouldRejectWrite = false;
  await new Promise((resolve) => {
    const req = httpRequest(defaultUrl, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'A2A-Version': '1.0' },
    });
    req.on('error', () => resolve());
    req.on('close', () => resolve());
    req.end(JSON.stringify({
      jsonrpc: '2.0',
      id: 99,
      method: 'SendMessage',
      params: { message: { messageId: 'raw-destroy-mid-write', role: 'ROLE_USER', contextId: general, parts: [{ text: 'Raw socket drop' }] } },
    }));
    setTimeout(() => req.destroy(), 50);
  });
  await new Promise((r) => setTimeout(r, 450));
  delayMs = 0;
  const afterRawDrop = await postTo(defaultUrl, 'GetExtendedAgentCard', {});
  assert.equal(afterRawDrop.result.name, 'Slow Write Default Endpoint');

  assert.equal(unhandled.length, 0, `Unexpected unhandled rejections: ${unhandled.map(String).join('; ')}`);
});
