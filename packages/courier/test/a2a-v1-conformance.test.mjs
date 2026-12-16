import test from 'node:test';
import assert from 'node:assert/strict';
import {
  authRequiredTask, buildMessage, buildTask, taskView,
  buildAgentCard, validateAgentCard, A2AError, A2A_ERROR_CODES, A2ACourierBinding,
} from '../dist/index.js';
import { setup } from './node-fixture.mjs';

test('A2A v1.0 AgentCard builder and validator accept valid cards and reject invalid ones', () => {
  const card = buildAgentCard({
    name: 'Courier Channel Agent',
    url: 'https://courier.tinycloud.xyz/a2a',
    provider: { organization: 'TinyCloud', url: 'https://tinycloud.xyz' },
  });
  assert.deepEqual(validateAgentCard(card), { valid: true });
  assert.equal(card.protocolVersion, '1.0');
  assert.equal(card.capabilities.streaming, true);

  const badUrl = { ...card, url: 'ftp://courier.tinycloud.xyz' };
  const badUrlRes = validateAgentCard(badUrl);
  assert.equal(badUrlRes.valid, false);

  const emptySkills = { ...card, skills: [] };
  assert.equal(validateAgentCard(emptySkills).valid, false);
});

test('A2A v1.0 Task status.message always carries messageId, contextId, and taskId', () => {
  const t1 = buildTask({ threadId: 'ch_abc', taskId: 'task_1', state: 'TASK_STATE_WORKING', note: 'Working on it' });
  assert.ok(t1.status.message);
  assert.equal(typeof t1.status.message.messageId, 'string');
  assert.ok(t1.status.message.messageId.length > 0);
  assert.equal(t1.status.message.contextId, 'ch_abc');
  assert.equal(t1.status.message.taskId, 'task_1');
  assert.equal(t1.status.message.role, 'ROLE_AGENT');
  assert.deepEqual(taskView(t1).invalid, []);

  const t2 = authRequiredTask(t1, 'ch_abc', 'task_1');
  assert.equal(t2.status.state, 'TASK_STATE_AUTH_REQUIRED');
  assert.ok(t2.status.message);
  assert.ok(t2.status.message.messageId.length > 0);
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

test('A2A v1.0 RPC binding operates end-to-end over encrypted MLS workspace (send, get, list, stream, cancel, error codes)', async (t) => {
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

  // 1. Extended card & unknown method & invalid params & unsupported mediaType
  const extCard = await ownerBinding.rpc('agent/getAuthenticatedExtendedCard');
  assert.deepEqual(validateAgentCard(extCard), { valid: true });
  await assert.rejects(() => ownerBinding.rpc('tasks/unknown'), (e) => e instanceof A2AError && e.code === A2A_ERROR_CODES.METHOD_NOT_FOUND);
  await assert.rejects(() => ownerBinding.rpc('tasks/get', {}), (e) => e instanceof A2AError && e.code === A2A_ERROR_CODES.INVALID_PARAMS);
  await assert.rejects(() => ownerBinding.rpc('tasks/get', { id: 'nonexistent' }), (e) => e instanceof A2AError && e.code === A2A_ERROR_CODES.TASK_NOT_FOUND);
  await assert.rejects(
    () => ownerBinding.rpc('message/send', { message: { role: 'ROLE_USER', contextId: general, parts: [{ text: '<x/>', mediaType: 'text/xml' }] } }),
    (e) => e instanceof A2AError && e.code === A2A_ERROR_CODES.CONTENT_TYPE_NOT_SUPPORTED,
  );

  // 2. message/send + streaming updates across MLS encryption
  const events = [];
  const ac = new AbortController();
  const stream = ownerBinding.messageStream({
    message: {
      role: 'ROLE_USER',
      contextId: general,
      taskId: 'a2a_task_01',
      parts: [{ text: 'Inspect PR status', mediaType: 'text/plain' }],
    },
  }, ac.signal);
  const iter = stream[Symbol.asyncIterator]();
  const first = await iter.next();
  assert.equal(first.done, false);
  events.push(first.value);
  assert.equal(first.value.taskId, 'a2a_task_01');
  assert.equal(first.value.status.state, 'TASK_STATE_SUBMITTED');

  // Agent receives decrypted task over MLS and posts working -> completed transitions
  await a.refresh();
  const gotByAgent = await agentBinding.rpc('tasks/get', { id: 'a2a_task_01' });
  assert.equal(gotByAgent.status.state, 'TASK_STATE_SUBMITTED');
  assert.equal(gotByAgent.status.message.taskId, 'a2a_task_01');
  assert.ok(gotByAgent.status.message.messageId);

  await agentBinding.rpc('message/send', {
    state: 'TASK_STATE_WORKING',
    message: { role: 'ROLE_AGENT', contextId: general, taskId: 'a2a_task_01', parts: [{ text: 'Checking tests', mediaType: 'text/markdown' }] },
  });
  await owner.refresh();
  const workingEv = await iter.next();
  assert.equal(workingEv.value.status.state, 'TASK_STATE_WORKING');
  assert.equal(workingEv.value.final, false);

  await agentBinding.rpc('message/send', {
    state: 'TASK_STATE_COMPLETED',
    message: { role: 'ROLE_AGENT', contextId: general, taskId: 'a2a_task_01', parts: [{ text: 'All checks passed', mediaType: 'text/markdown' }] },
  });
  await owner.refresh();
  const completedEv = await iter.next();
  assert.equal(completedEv.value.status.state, 'TASK_STATE_COMPLETED');
  assert.equal(completedEv.value.final, true);
  assert.equal((await iter.next()).done, true);

  // 3. Cannot cancel or re-send to terminal task (-32002)
  await assert.rejects(
    () => ownerBinding.rpc('tasks/cancel', { id: 'a2a_task_01' }),
    (e) => e instanceof A2AError && e.code === A2A_ERROR_CODES.TASK_NOT_CANCELABLE,
  );
  await assert.rejects(
    () => ownerBinding.rpc('message/send', { message: { role: 'ROLE_USER', contextId: general, taskId: 'a2a_task_01', parts: [{ text: 'retry' }] } }),
    (e) => e instanceof A2AError && e.code === A2A_ERROR_CODES.TASK_NOT_CANCELABLE,
  );

  // 4. tasks/cancel works on active task & tasks/list paginates/filters
  await ownerBinding.rpc('message/send', {
    message: { role: 'ROLE_USER', contextId: general, taskId: 'a2a_task_02', parts: [{ text: 'Run build' }] },
  });
  const canceled = await ownerBinding.rpc('tasks/cancel', { id: 'a2a_task_02' });
  assert.equal(canceled.status.state, 'TASK_STATE_CANCELED');

  const listed = await ownerBinding.rpc('tasks/list', { contextId: general, pageSize: 1 });
  assert.equal(listed.tasks.length, 1);
  assert.equal(listed.totalSize, 2);
  assert.equal(listed.nextPageToken, '1');
});
