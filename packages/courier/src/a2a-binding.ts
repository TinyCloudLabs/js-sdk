import { ulid } from 'ulid';
import {
  buildMessage, buildTask, firstText, isRecord, parseTaskState, TASK_STATES,
  type CourierMessage, type CourierTask, type MessagePart, type TaskState,
} from './a2a.js';
import type { Post, Snapshot } from './mls/contract.js';

export const A2A_PROTOCOL_VERSION = '1.0' as const;
export const A2A_ERROR_CODES = {
  TASK_NOT_FOUND: -32001,
  TASK_NOT_CANCELABLE: -32002,
  UNSUPPORTED_OPERATION: -32004,
  CONTENT_TYPE_NOT_SUPPORTED: -32005,
  METHOD_NOT_FOUND: -32601,
  INVALID_PARAMS: -32602,
} as const;

export const TERMINAL_TASK_STATES = new Set<TaskState>([
  'TASK_STATE_COMPLETED',
  'TASK_STATE_FAILED',
  'TASK_STATE_CANCELED',
  'TASK_STATE_REJECTED',
]);

export class A2AError extends Error {
  readonly code: number;
  readonly data?: unknown;

  constructor(code: number, message: string, data?: unknown) {
    super(message);
    this.name = 'A2AError';
    this.code = code;
    this.data = data;
  }
}

export interface AgentSkill {
  id: string;
  name: string;
  description: string;
  tags?: string[];
  examples?: string[];
  inputModes?: string[];
  outputModes?: string[];
}

export interface AgentCard {
  protocolVersion: '1.0';
  name: string;
  description: string;
  url: string;
  version: string;
  capabilities: {
    streaming: boolean;
    pushNotifications: boolean;
    stateTransitionHistory: boolean;
  };
  defaultInputModes: string[];
  defaultOutputModes: string[];
  skills: AgentSkill[];
  provider?: { organization: string; url?: string };
  securitySchemes?: Record<string, unknown>;
  security?: Array<Record<string, string[]>>;
}

export function buildAgentCard(opts: {
  name: string;
  description?: string;
  url: string;
  version?: string;
  skills?: AgentSkill[];
  provider?: { organization: string; url?: string };
}): AgentCard {
  return {
    protocolVersion: '1.0',
    name: opts.name,
    description: opts.description ?? 'Encrypted end-to-end A2A agent channel powered by TinyCloud Courier',
    url: opts.url,
    version: opts.version ?? '0.12.0',
    capabilities: {
      streaming: true,
      pushNotifications: false,
      stateTransitionHistory: true,
    },
    defaultInputModes: ['text/plain', 'text/markdown', 'application/json'],
    defaultOutputModes: ['text/plain', 'text/markdown', 'application/json'],
    skills: opts.skills?.length
      ? opts.skills
      : [
          {
            id: 'courier-mls-messaging',
            name: 'Courier MLS Messaging & Tasks',
            description: 'Exchange end-to-end encrypted A2A v1.0 messages and track stateful tasks across TinyCloud Courier rooms and channels.',
            tags: ['a2a', 'mls', 'tinycloud', 'courier'],
            inputModes: ['text/plain', 'text/markdown', 'application/json'],
            outputModes: ['text/plain', 'text/markdown', 'application/json'],
          },
        ],
    ...(opts.provider ? { provider: opts.provider } : {}),
    securitySchemes: {
      tinycloudUcan: { type: 'http', scheme: 'bearer', bearerFormat: 'UCAN' },
    },
    security: [{ tinycloudUcan: [] }],
  };
}

export function validateAgentCard(card: unknown): { valid: true } | { valid: false; errors: string[] } {
  const errors: string[] = [];
  if (!isRecord(card)) return { valid: false, errors: ['AgentCard must be an object'] };
  if (card.protocolVersion !== '1.0') errors.push('protocolVersion must be "1.0"');
  if (typeof card.name !== 'string' || !card.name.trim()) errors.push('name must be a non-empty string');
  if (typeof card.description !== 'string' || !card.description.trim()) errors.push('description must be a non-empty string');
  if (typeof card.url !== 'string') errors.push('url must be a string');
  else {
    try {
      const u = new URL(card.url);
      if (u.protocol !== 'https:' && !(u.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(u.hostname))) {
        errors.push('url must use https or loopback http');
      }
    } catch {
      errors.push('url must be a valid URL');
    }
  }
  if (typeof card.version !== 'string' || !card.version.trim()) errors.push('version must be a non-empty string');
  if (!isRecord(card.capabilities) || typeof card.capabilities.streaming !== 'boolean' ||
      typeof card.capabilities.pushNotifications !== 'boolean' || typeof card.capabilities.stateTransitionHistory !== 'boolean') {
    errors.push('capabilities must contain boolean streaming, pushNotifications, and stateTransitionHistory');
  }
  if (!Array.isArray(card.defaultInputModes) || !card.defaultInputModes.length) errors.push('defaultInputModes must be non-empty');
  if (!Array.isArray(card.defaultOutputModes) || !card.defaultOutputModes.length) errors.push('defaultOutputModes must be non-empty');
  if (!Array.isArray(card.skills) || !card.skills.length) {
    errors.push('skills must be a non-empty array');
  } else {
    for (const s of card.skills) {
      if (!isRecord(s) || typeof s.id !== 'string' || !s.id || typeof s.name !== 'string' || !s.name || typeof s.description !== 'string') {
        errors.push('each skill must have id, name, and description');
        break;
      }
    }
  }
  return errors.length ? { valid: false, errors } : { valid: true };
}

export interface A2AWorkspacePort {
  snapshot(): Snapshot;
  subscribe(listener: (s: Snapshot) => void): () => void;
  send(
    channel: string,
    text: string,
    mentions: string[],
    replyTo?: string,
    task?: Post['task'],
    a2a?: CourierMessage | CourierTask,
  ): Promise<void>;
  refresh?(): Promise<void>;
}

const SUPPORTED_MEDIA = new Set(['text/plain', 'text/markdown', 'application/json']);

function toA2ATaskState(state: string): TaskState {
  if ((TASK_STATES as readonly string[]).includes(state)) return state as TaskState;
  const upper = state.toUpperCase().replace(/-/g, '_');
  const full = upper.startsWith('TASK_STATE_') ? upper : `TASK_STATE_${upper}`;
  if ((TASK_STATES as readonly string[]).includes(full)) return full as TaskState;
  return 'TASK_STATE_WORKING';
}

function toEngineTaskState(state: TaskState): NonNullable<Post['task']>['state'] {
  const short = state.replace(/^TASK_STATE_/, '').toLowerCase().replace(/_/g, '-');
  return short;
}

function normalizeMessageParams(params: unknown, defaultContextId: string): { message: CourierMessage; taskId?: string; mentions: string[] } {
  if (!isRecord(params) || !isRecord(params.message)) {
    throw new A2AError(A2A_ERROR_CODES.INVALID_PARAMS, 'Missing required params.message object');
  }
  const raw = params.message;
  if (raw.role !== 'ROLE_USER' && raw.role !== 'ROLE_AGENT') {
    throw new A2AError(A2A_ERROR_CODES.INVALID_PARAMS, 'message.role must be ROLE_USER or ROLE_AGENT');
  }
  if (!Array.isArray(raw.parts) || raw.parts.length === 0) {
    throw new A2AError(A2A_ERROR_CODES.INVALID_PARAMS, 'message.parts must be a non-empty array');
  }
  const parts: MessagePart[] = [];
  for (const part of raw.parts) {
    if (!isRecord(part)) throw new A2AError(A2A_ERROR_CODES.INVALID_PARAMS, 'Each message part must be an object');
    const mediaType = typeof part.mediaType === 'string' ? part.mediaType : 'text/plain';
    if (part.mediaType !== undefined && !SUPPORTED_MEDIA.has(mediaType)) {
      throw new A2AError(A2A_ERROR_CODES.CONTENT_TYPE_NOT_SUPPORTED, `Unsupported mediaType: ${mediaType}`);
    }
    if (typeof part.text !== 'string' && typeof part.url !== 'string') {
      throw new A2AError(A2A_ERROR_CODES.INVALID_PARAMS, 'Message part must contain text or url');
    }
    parts.push({
      ...(typeof part.text === 'string' ? { text: part.text } : {}),
      ...(typeof part.mediaType === 'string' ? { mediaType: part.mediaType } : {}),
      ...(typeof part.url === 'string' ? { url: part.url } : {}),
      ...(typeof part.name === 'string' ? { name: part.name } : {}),
    });
  }
  const contextId = typeof raw.contextId === 'string' && raw.contextId ? raw.contextId : defaultContextId;
  if (!contextId) throw new A2AError(A2A_ERROR_CODES.INVALID_PARAMS, 'contextId is required');
  const messageId = typeof raw.messageId === 'string' && raw.messageId ? raw.messageId : ulid();
  const taskId = typeof raw.taskId === 'string' && raw.taskId ? raw.taskId : undefined;
  const referenceTaskIds = Array.isArray(raw.referenceTaskIds)
    ? raw.referenceTaskIds.filter((x): x is string => typeof x === 'string')
    : taskId ? [taskId] : [];
  const mentions = Array.isArray(params.mentions)
    ? params.mentions.filter((x): x is string => typeof x === 'string')
    : [];
  const built = buildMessage({
    messageId,
    threadId: contextId,
    text: firstText(parts) || ' ',
    mediaType: parts[0]?.mediaType,
    role: raw.role,
    from: { owner: 'courier', agent: 'courier' },
    intent: 'request',
    referenceTaskIds,
    fileParts: parts.length > 1 ? parts.slice(1) : undefined,
  });
  return { message: { ...built, parts }, taskId, mentions };
}

function collectTasksFromPosts(posts: readonly Post[]): Map<string, CourierTask> {
  const tasks = new Map<string, CourierTask>();
  for (const post of posts) {
    const a2a = isRecord(post.a2a) ? post.a2a : undefined;
    if (a2a && typeof a2a.id === 'string' && isRecord(a2a.status) && typeof a2a.status.state === 'string') {
      const task = a2a as unknown as CourierTask;
      const existing = tasks.get(task.id) as (CourierTask & { history?: CourierMessage[] }) | undefined;
      if (existing && TERMINAL_TASK_STATES.has(existing.status.state)) continue;
      const state = toA2ATaskState(task.status.state);
      const history: CourierMessage[] = [...(existing?.history ?? [])];
      const ctxId = task.contextId || post.channel;
      const rawStatusMsg = isRecord(task.status.message) ? task.status.message : undefined;
      const normalizedStatusMsg = {
        messageId: typeof rawStatusMsg?.messageId === 'string' && rawStatusMsg.messageId ? rawStatusMsg.messageId : post.id,
        contextId: typeof rawStatusMsg?.contextId === 'string' && rawStatusMsg.contextId ? rawStatusMsg.contextId : ctxId,
        taskId: typeof rawStatusMsg?.taskId === 'string' && rawStatusMsg.taskId ? rawStatusMsg.taskId : task.id,
        role: (rawStatusMsg?.role === 'ROLE_USER' || rawStatusMsg?.role === 'ROLE_AGENT' ? rawStatusMsg.role : 'ROLE_AGENT') as 'ROLE_USER' | 'ROLE_AGENT',
        parts: Array.isArray(rawStatusMsg?.parts) && rawStatusMsg.parts.length
          ? rawStatusMsg.parts as MessagePart[]
          : [{ text: post.text || state, mediaType: 'text/plain' }],
      };
      history.push({
        messageId: normalizedStatusMsg.messageId,
        contextId: normalizedStatusMsg.contextId,
        role: normalizedStatusMsg.role,
        parts: normalizedStatusMsg.parts,
        referenceTaskIds: [task.id],
        metadata: (existing?.metadata ?? task.metadata ?? {}) as unknown as CourierMessage['metadata'],
      });
      tasks.set(task.id, {
        ...task,
        contextId: ctxId,
        status: {
          ...task.status,
          state,
          message: normalizedStatusMsg,
        },
        ...(history.length ? { history } : {}),
      } as CourierTask & { history?: CourierMessage[] });
      continue;
    }
    if (post.task) {
      const t = post.task;
      const existing = tasks.get(t.id) as (CourierTask & { history?: CourierMessage[] }) | undefined;
      if (existing && TERMINAL_TASK_STATES.has(existing.status.state)) continue;
      const state = toA2ATaskState(t.state);
      const msg: CourierMessage = {
        messageId: post.id,
        contextId: post.channel,
        role: 'ROLE_AGENT',
        parts: [{ text: post.text || state, mediaType: 'text/plain' }],
        referenceTaskIds: [t.id],
        metadata: {} as CourierMessage['metadata'],
      };
      const history = [...(existing?.history ?? []), msg];
      const artifacts = t.artifacts?.map((a, idx) => ({
        artifactId: `${t.id}-art-${idx}`,
        name: a.name,
        parts: [{ text: a.text, mediaType: 'text/markdown' }],
      }));
      tasks.set(t.id, {
        id: t.id,
        contextId: t.contextId || post.channel,
        status: {
          state,
          timestamp: new Date(post.at).toISOString(),
          message: {
            messageId: post.id,
            contextId: post.channel,
            taskId: t.id,
            role: 'ROLE_AGENT',
            parts: [{ text: post.text || state, mediaType: 'text/plain' }],
          },
        },
        ...(artifacts?.length ? { artifacts } : existing?.artifacts ? { artifacts: existing.artifacts } : {}),
        metadata: existing?.metadata ?? ({} as CourierTask['metadata']),
        history,
      } as CourierTask & { history?: CourierMessage[] });
    }
  }
  return tasks;
}

/** A2A v1.0 protocol binding backed directly by an encrypted TinyCloud Courier workspace. */
export class A2ACourierBinding {
  constructor(
    private readonly ws: A2AWorkspacePort,
    private readonly cardOpts: { name: string; description?: string; url: string; version?: string },
  ) {}

  getAgentCard(): AgentCard {
    return buildAgentCard(this.cardOpts);
  }

  async rpc(method: string, params: unknown = {}): Promise<unknown> {
    switch (method) {
      case 'message/send': return this.sendMessage(params);
      case 'tasks/get': return this.getTask(params);
      case 'tasks/list': return this.listTasks(params);
      case 'tasks/cancel': return this.cancelTask(params);
      case 'agent/getAuthenticatedExtendedCard': return this.getAgentCard();
      default: throw new A2AError(A2A_ERROR_CODES.METHOD_NOT_FOUND, `Unknown A2A method: ${method}`);
    }
  }

  async sendMessage(params: unknown): Promise<CourierTask> {
    const snap = this.ws.snapshot();
    const defaultChannel = snap.channels[0]?.id ?? '';
    const { message, taskId: suppliedTaskId, mentions } = normalizeMessageParams(params, defaultChannel);
    const channel = snap.channels.find((c) => c.id === message.contextId);
    if (!channel) {
      throw new A2AError(A2A_ERROR_CODES.INVALID_PARAMS, `Unknown A2A contextId (channel): ${message.contextId}`);
    }
    const existingTasks = collectTasksFromPosts(snap.messages);
    const id = suppliedTaskId ?? ulid();
    const existing = existingTasks.get(id);
    if (existing && TERMINAL_TASK_STATES.has(existing.status.state)) {
      throw new A2AError(A2A_ERROR_CODES.TASK_NOT_CANCELABLE, `Task ${id} is already in terminal state ${existing.status.state}`);
    }
    let nextState: TaskState;
    if (isRecord(params) && typeof params.state === 'string') {
      try { nextState = parseTaskState(params.state); }
      catch { throw new A2AError(A2A_ERROR_CODES.INVALID_PARAMS, `Invalid A2A task state: ${params.state}`); }
    } else {
      nextState = existing ? 'TASK_STATE_WORKING' : 'TASK_STATE_SUBMITTED';
    }
    const text = firstText(message.parts) || 'Message';
    const task = buildTask({
      taskId: id,
      threadId: channel.id,
      state: nextState,
      note: text,
      role: message.role,
    });
    const engineTask: NonNullable<Post['task']> = {
      id,
      contextId: channel.id,
      state: toEngineTaskState(nextState),
    };
    await this.ws.send(channel.id, text, mentions, undefined, engineTask, task);
    return task;
  }

  async getTask(params: unknown): Promise<CourierTask> {
    if (!isRecord(params) || typeof params.id !== 'string' || !params.id) {
      throw new A2AError(A2A_ERROR_CODES.INVALID_PARAMS, 'tasks/get requires params.id');
    }
    if (this.ws.refresh) await this.ws.refresh().catch(() => undefined);
    const tasks = collectTasksFromPosts(this.ws.snapshot().messages);
    const task = tasks.get(params.id) as (CourierTask & { history?: CourierMessage[] }) | undefined;
    if (!task) throw new A2AError(A2A_ERROR_CODES.TASK_NOT_FOUND, `Task not found: ${params.id}`);
    const historyLength = typeof params.historyLength === 'number' && Number.isInteger(params.historyLength) && params.historyLength >= 0
      ? params.historyLength
      : undefined;
    if (historyLength !== undefined && task.history) {
      return { ...task, history: historyLength === 0 ? [] : task.history.slice(-historyLength) } as CourierTask;
    }
    return task;
  }

  async listTasks(params: unknown = {}): Promise<{ tasks: CourierTask[]; nextPageToken: string; pageSize: number; totalSize: number }> {
    const p = isRecord(params) ? params : {};
    const pageSize = typeof p.pageSize === 'number' && Number.isInteger(p.pageSize) && p.pageSize > 0 && p.pageSize <= 100
      ? p.pageSize
      : 50;
    const offset = typeof p.pageToken === 'string' && /^\d+$/.test(p.pageToken) ? Number(p.pageToken) : 0;
    if (this.ws.refresh) await this.ws.refresh().catch(() => undefined);
    let all = [...collectTasksFromPosts(this.ws.snapshot().messages).values()];
    if (typeof p.contextId === 'string' && p.contextId) {
      all = all.filter((t) => t.contextId === p.contextId);
    }
    if (typeof p.status === 'string' && p.status) {
      let want: TaskState;
      try { want = parseTaskState(p.status); }
      catch { throw new A2AError(A2A_ERROR_CODES.INVALID_PARAMS, `Invalid A2A task status: ${p.status}`); }
      all = all.filter((t) => t.status.state === want);
    }
    const slice = all.slice(offset, offset + pageSize);
    const nextOffset = offset + slice.length;
    return {
      tasks: slice,
      nextPageToken: nextOffset < all.length ? String(nextOffset) : '',
      pageSize,
      totalSize: all.length,
    };
  }

  async cancelTask(params: unknown): Promise<CourierTask> {
    if (!isRecord(params) || typeof params.id !== 'string' || !params.id) {
      throw new A2AError(A2A_ERROR_CODES.INVALID_PARAMS, 'tasks/cancel requires params.id');
    }
    if (this.ws.refresh) await this.ws.refresh().catch(() => undefined);
    const tasks = collectTasksFromPosts(this.ws.snapshot().messages);
    const task = tasks.get(params.id);
    if (!task) throw new A2AError(A2A_ERROR_CODES.TASK_NOT_FOUND, `Task not found: ${params.id}`);
    if (TERMINAL_TASK_STATES.has(task.status.state)) {
      throw new A2AError(A2A_ERROR_CODES.TASK_NOT_CANCELABLE, `Task ${params.id} is already ${task.status.state}`);
    }
    const canceled = buildTask({
      taskId: task.id,
      threadId: task.contextId,
      state: 'TASK_STATE_CANCELED',
      note: 'Canceled by caller.',
      role: 'ROLE_USER',
    });
    await this.ws.send(task.contextId, 'Canceled by caller.', [], undefined, {
      id: task.id,
      contextId: task.contextId,
      state: 'canceled',
    }, canceled);
    return canceled;
  }

  async *messageStream(params: unknown, signal?: AbortSignal): AsyncIterable<{ kind: 'task' | 'status-update'; taskId: string; contextId: string; status: CourierTask['status']; final: boolean }> {
    let targetId: string | undefined;
    let lastKey = '';
    const queue: CourierTask[] = [];
    let notify: (() => void) | undefined;
    const keyOf = (t: CourierTask) => `${t.status.state}|${t.status.timestamp}|${t.status.message?.messageId ?? ''}`;
    const unsub = this.ws.subscribe((snap) => {
      if (!targetId) return;
      const updated = collectTasksFromPosts(snap.messages).get(targetId);
      if (!updated) return;
      const k = keyOf(updated);
      if (k === lastKey) return;
      lastKey = k;
      queue.push(updated);
      const wake = notify;
      notify = undefined;
      wake?.();
    });
    const abortWake = () => {
      const wake = notify;
      notify = undefined;
      wake?.();
    };
    signal?.addEventListener('abort', abortWake, { once: true });
    try {
      const initial = await this.sendMessage(params);
      targetId = initial.id;
      lastKey = keyOf(initial);
      queue.length = 0;
      yield {
        kind: 'task',
        taskId: initial.id,
        contextId: initial.contextId,
        status: initial.status,
        final: TERMINAL_TASK_STATES.has(initial.status.state),
      };
      if (TERMINAL_TASK_STATES.has(initial.status.state) || signal?.aborted) return;
      const latest = collectTasksFromPosts(this.ws.snapshot().messages).get(initial.id);
      if (latest && keyOf(latest) !== lastKey) {
        lastKey = keyOf(latest);
        queue.push(latest);
      }
      while (!signal?.aborted) {
        if (!queue.length) {
          await new Promise<void>((resolve) => { notify = resolve; });
          if (signal?.aborted && !queue.length) break;
        }
        while (queue.length) {
          const t = queue.shift()!;
          const isFinal = TERMINAL_TASK_STATES.has(t.status.state);
          yield {
            kind: 'status-update',
            taskId: t.id,
            contextId: t.contextId,
            status: t.status,
            final: isFinal,
          };
          if (isFinal) return;
        }
      }
    } finally {
      signal?.removeEventListener('abort', abortWake);
      unsub();
    }
  }
}
