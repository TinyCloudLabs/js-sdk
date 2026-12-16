import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import {
  authRequiredTask, buildMessage, buildTask, taskView,
  buildAgentCard, validateAgentCard, A2AError, A2A_ERROR_CODES, A2ACourierBinding,
  createA2AHttpHandler,
} from '../dist/index.js';
import { setup } from './node-fixture.mjs';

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

test('A2A v1.0.0 PascalCase RPC + StreamResponse + multi-part preservation over encrypted MLS workspace', async (t) => {
  const { owner, agents: [{ a }], general, cleanup } = await setup(1);
  t.after(cleanup);
  await owner.addAgent('Worker', a.invitation());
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

  // 2. SendStreamingMessage + multi-part + original messageId preservation across MLS
  const ac = new AbortController();
  const stream = ownerBinding.sendStreamingMessage({
    message: {
      messageId: 'orig-msg-001',
      role: 'ROLE_USER',
      contextId: general,
      taskId: 'a2a_task_01',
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
  assert.equal(first.value.task.id, 'a2a_task_01');
  assert.equal(first.value.task.status.state, 'TASK_STATE_SUBMITTED');
  assert.equal(first.value.task.status.message.messageId, 'orig-msg-001');
  assert.equal(first.value.task.status.message.parts.length, 3);

  await a.refresh();
  const gotByAgent = await agentBinding.rpc('GetTask', { id: 'a2a_task_01' });
  assert.equal(gotByAgent.status.state, 'TASK_STATE_SUBMITTED');
  assert.equal(gotByAgent.status.message.messageId, 'orig-msg-001');
  assert.equal(gotByAgent.status.message.parts[1].data.pr, 1364);
  assert.equal(gotByAgent.status.message.parts[2].url, 'https://github.com/TinyCloudLabs/js-sdk/pull/1364');
  assert.equal(gotByAgent.history.length, 1);

  const compactTask = await agentBinding.rpc('GetTask', { id: 'a2a_task_01', historyLength: 0 });
  assert.equal(compactTask.history, undefined);

  // SubscribeToTask concurrently from agent while working -> completed
  const subStream = agentBinding.subscribeToTask({ id: 'a2a_task_01' }, ac.signal);
  const subIter = subStream[Symbol.asyncIterator]();
  const subInit = await subIter.next();
  assert.equal(subInit.value.task.id, 'a2a_task_01');

  const workingRes = await agentBinding.rpc('SendMessage', {
    state: 'TASK_STATE_WORKING',
    message: { messageId: 'agent-msg-002', role: 'ROLE_AGENT', contextId: general, taskId: 'a2a_task_01', parts: [{ text: 'Checking tests', mediaType: 'text/markdown' }] },
  });
  assert.equal(workingRes.task.status.state, 'TASK_STATE_WORKING');
  await owner.refresh();
  const workingEv = await iter.next();
  assert.ok(workingEv.value.statusUpdate);
  assert.equal(workingEv.value.statusUpdate.status.state, 'TASK_STATE_WORKING');

  await agentBinding.rpc('SendMessage', {
    state: 'TASK_STATE_COMPLETED',
    message: { messageId: 'agent-msg-003', role: 'ROLE_AGENT', contextId: general, taskId: 'a2a_task_01', parts: [{ text: 'All checks passed', mediaType: 'text/markdown' }] },
  });
  await owner.refresh();
  const completedEv = await iter.next();
  assert.equal(completedEv.value.statusUpdate.status.state, 'TASK_STATE_COMPLETED');
  assert.equal((await iter.next()).done, true);
  await subIter.return?.();

  // 3. Cannot cancel, subscribe to, or send to a terminal task
  await assert.rejects(
    () => ownerBinding.rpc('CancelTask', { id: 'a2a_task_01' }),
    (e) => e instanceof A2AError && e.code === A2A_ERROR_CODES.TASK_NOT_CANCELABLE,
  );
  await assert.rejects(
    () => ownerBinding.rpc('SendMessage', { message: { role: 'ROLE_USER', contextId: general, taskId: 'a2a_task_01', parts: [{ text: 'retry' }] } }),
    (e) => e instanceof A2AError && e.code === A2A_ERROR_CODES.UNSUPPORTED_OPERATION,
  );
  await assert.rejects(
    async () => { for await (const _e of ownerBinding.subscribeToTask({ id: 'a2a_task_01' })) {} },
    (e) => e instanceof A2AError && e.code === A2A_ERROR_CODES.UNSUPPORTED_OPERATION,
  );

  // 4. CancelTask preserves prior history; ListTasks paginates; plain MLS send() always attaches A2A
  await ownerBinding.rpc('SendMessage', {
    message: { messageId: 'cancel-seed-msg', role: 'ROLE_USER', contextId: general, taskId: 'a2a_task_02', parts: [{ text: 'Run build' }] },
  });
  const canceled = await ownerBinding.rpc('CancelTask', { id: 'a2a_task_02' });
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

test('Independent zero-Courier HTTP client interoperates over createA2AHttpHandler (card, JSON-RPC 2.0, SSE)', async (t) => {
  const { owner, agents: [{ a }], general, cleanup } = await setup(1);
  t.after(cleanup);
  await owner.addAgent('Worker', a.invitation());
  await a.refresh();
  await owner.refresh();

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

  // 2. Unsupported A2A-Version returns -32009
  const badVer = await rpcPost('ListTasks', {}, '2.0');
  assert.equal(badVer.error.code, -32009);

  // 3. SendMessage via pure JSON-RPC -> decrypted by MLS agent
  const sent = await rpcPost('SendMessage', {
    message: {
      messageId: 'http-msg-42',
      role: 'ROLE_USER',
      contextId: general,
      taskId: 'http-task-42',
      parts: [
        { text: 'Analyze logs', mediaType: 'text/plain' },
        { data: { count: 3 }, mediaType: 'application/json' },
      ],
    },
  });
  assert.equal(sent.result.task.id, 'http-task-42');
  assert.equal(sent.result.task.status.message.messageId, 'http-msg-42');
  assert.equal(sent.result.task.status.message.parts[1].data.count, 3);

  await a.refresh();
  const decrypted = a.snapshot().messages.find((m) => m.task?.id === 'http-task-42');
  assert.ok(decrypted);
  assert.equal(decrypted.a2a.status.message.messageId, 'http-msg-42');
  assert.equal(decrypted.a2a.status.message.parts[1].data.count, 3);

  // 4. SendStreamingMessage over HTTP text/event-stream receives live agent COMPLETED transition
  const streamRes = await fetch(card.supportedInterfaces[0].url, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'A2A-Version': '1.0' },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 9,
      method: 'SendStreamingMessage',
      params: {
        message: { messageId: 'http-stream-1', role: 'ROLE_USER', contextId: general, taskId: 'http-stream-task', parts: [{ text: 'Stream me' }] },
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
  assert.equal(sseEvents[0].result.task.id, 'http-stream-task');

  await a.refresh();
  const agentBinding = new A2ACourierBinding(a, { name: 'Worker', url: rpcUrl });
  await agentBinding.rpc('SendMessage', {
    state: 'TASK_STATE_COMPLETED',
    message: { messageId: 'http-stream-done', role: 'ROLE_AGENT', contextId: general, taskId: 'http-stream-task', parts: [{ text: 'Done via MLS' }] },
  });
  await owner.refresh();
  sseEvents.push(await nextSse());
  assert.equal(sseEvents[1].result.statusUpdate.status.state, 'TASK_STATE_COMPLETED');
  await reader.cancel().catch(() => undefined);
});
