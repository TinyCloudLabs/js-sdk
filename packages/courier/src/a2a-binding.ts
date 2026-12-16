import { ulid } from 'ulid';
import {
  buildMessage, buildTask, isRecord, parseTaskState, TASK_STATES,
  type CourierMessage, type CourierStatusMessage, type CourierTask, type MessagePart, type TaskState,
} from './a2a.js';
import type { Post, Snapshot } from './mls/contract.js';

export const A2A_PROTOCOL_VERSION = '1.0' as const;
export const A2A_ERROR_CODES = {
  TASK_NOT_FOUND: -32001,
  TASK_NOT_CANCELABLE: -32002,
  PUSH_NOTIFICATION_NOT_SUPPORTED: -32003,
  UNSUPPORTED_OPERATION: -32004,
  CONTENT_TYPE_NOT_SUPPORTED: -32005,
  INVALID_AGENT_RESPONSE: -32006,
  EXTENDED_AGENT_CARD_NOT_CONFIGURED: -32007,
  EXTENSION_SUPPORT_REQUIRED: -32008,
  VERSION_NOT_SUPPORTED: -32009,
  PARSE_ERROR: -32700,
  INVALID_REQUEST: -32600,
  METHOD_NOT_FOUND: -32601,
  INVALID_PARAMS: -32602,
  INTERNAL_ERROR: -32603,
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

export function rpcErrorReason(code: number): string {
  for (const [k, v] of Object.entries(A2A_ERROR_CODES)) {
    if (v === code) return k;
  }
  return 'INTERNAL_ERROR';
}

export function toJsonRpcError(err: unknown): { code: number; message: string; data: unknown[] } {
  if (err instanceof A2AError) {
    const data = Array.isArray(err.data)
      ? err.data
      : [{ '@type': 'type.googleapis.com/google.rpc.ErrorInfo', reason: rpcErrorReason(err.code), domain: 'a2a-protocol.org' }];
    return { code: err.code, message: err.message, data };
  }
  const msg = err instanceof Error ? err.message : 'Internal error';
  const code = (err as { code?: unknown })?.code;
  if (code === 'not-found') {
    return { code: A2A_ERROR_CODES.TASK_NOT_FOUND, message: msg, data: [{ '@type': 'type.googleapis.com/google.rpc.ErrorInfo', reason: 'TASK_NOT_FOUND', domain: 'a2a-protocol.org' }] };
  }
  if (code === 'invalid-input') {
    return { code: A2A_ERROR_CODES.INVALID_PARAMS, message: msg, data: [{ '@type': 'type.googleapis.com/google.rpc.ErrorInfo', reason: 'INVALID_PARAMS', domain: 'a2a-protocol.org' }] };
  }
  return {
    code: A2A_ERROR_CODES.INTERNAL_ERROR,
    message: msg,
    data: [{ '@type': 'type.googleapis.com/google.rpc.ErrorInfo', reason: 'INTERNAL_ERROR', domain: 'a2a-protocol.org' }],
  };
}

export interface AgentInterface {
  url: string;
  protocolBinding: string;
  protocolVersion: string;
  tenant?: string;
}

export interface AgentSkill {
  id: string;
  name: string;
  description: string;
  tags: string[];
  examples?: string[];
  inputModes?: string[];
  outputModes?: string[];
}

export interface AgentCard {
  name: string;
  description: string;
  supportedInterfaces: AgentInterface[];
  version: string;
  capabilities: {
    streaming: boolean;
    pushNotifications: boolean;
    extendedAgentCard: boolean;
    extensions?: Array<{ uri: string; description?: string; required?: boolean; params?: Record<string, unknown> }>;
  };
  defaultInputModes: string[];
  defaultOutputModes: string[];
  skills: AgentSkill[];
  provider?: { organization: string; url?: string };
  documentationUrl?: string;
  securitySchemes?: Record<string, unknown>;
  securityRequirements?: Array<Record<string, string[]>>;
}

export interface StreamResponse {
  task?: CourierTask;
  message?: CourierMessage;
  statusUpdate?: {
    taskId: string;
    contextId: string;
    status: CourierTask['status'];
    metadata?: Record<string, unknown>;
  };
  artifactUpdate?: {
    taskId: string;
    contextId: string;
    artifact: NonNullable<CourierTask['artifacts']>[number];
    append?: boolean;
    lastChunk?: boolean;
    metadata?: Record<string, unknown>;
  };
}

export function buildAgentCard(opts: {
  name: string;
  description?: string;
  url: string;
  protocolBinding?: string;
  tenant?: string;
  extraInterfaces?: AgentInterface[];
  version?: string;
  skills?: AgentSkill[];
  provider?: { organization: string; url?: string };
  documentationUrl?: string;
}): AgentCard {
  return {
    name: opts.name,
    description: opts.description ?? 'Encrypted end-to-end A2A v1.0 agent channel powered by TinyCloud Courier',
    supportedInterfaces: [
      {
        url: opts.url,
        protocolBinding: opts.protocolBinding ?? 'JSONRPC',
        protocolVersion: '1.0',
        ...(opts.tenant ? { tenant: opts.tenant } : {}),
      },
      ...(opts.extraInterfaces ?? []),
    ],
    version: opts.version ?? '0.12.0',
    capabilities: {
      streaming: true,
      pushNotifications: false,
      extendedAgentCard: true,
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
    ...(opts.documentationUrl ? { documentationUrl: opts.documentationUrl } : {}),
    securitySchemes: {
      tinycloudUcan: {
        httpAuthSecurityScheme: { scheme: 'Bearer', bearerFormat: 'UCAN' },
      },
    },
    securityRequirements: [{ tinycloudUcan: [] }],
  };
}

function validEndpointUrl(raw: unknown): boolean {
  if (typeof raw !== 'string') return false;
  try {
    const u = new URL(raw);
    return u.protocol === 'https:' || (u.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(u.hostname));
  } catch {
    return false;
  }
}

export function validateAgentCard(card: unknown): { valid: true } | { valid: false; errors: string[] } {
  const errors: string[] = [];
  if (!isRecord(card)) return { valid: false, errors: ['AgentCard must be an object'] };
  if (typeof card.name !== 'string' || !card.name.trim()) errors.push('name must be a non-empty string');
  if (typeof card.description !== 'string' || !card.description.trim()) errors.push('description must be a non-empty string');
  if (!Array.isArray(card.supportedInterfaces) || !card.supportedInterfaces.length) {
    errors.push('supportedInterfaces must be a non-empty array');
  } else {
    for (const iface of card.supportedInterfaces) {
      if (!isRecord(iface) || !validEndpointUrl(iface.url)) {
        errors.push('each supportedInterface must declare a valid https or loopback http url');
        break;
      }
      if (typeof iface.protocolBinding !== 'string' || !iface.protocolBinding.trim()) {
        errors.push('each supportedInterface must declare a non-empty protocolBinding');
        break;
      }
      if (typeof iface.protocolVersion !== 'string' || iface.protocolVersion !== '1.0') {
        errors.push('each supportedInterface must declare protocolVersion "1.0"');
        break;
      }
    }
  }
  if (typeof card.version !== 'string' || !card.version.trim()) errors.push('version must be a non-empty string');
  if (!isRecord(card.capabilities) ||
      (card.capabilities.streaming !== undefined && typeof card.capabilities.streaming !== 'boolean') ||
      (card.capabilities.pushNotifications !== undefined && typeof card.capabilities.pushNotifications !== 'boolean') ||
      (card.capabilities.extendedAgentCard !== undefined && typeof card.capabilities.extendedAgentCard !== 'boolean')) {
    errors.push('capabilities must contain boolean fields');
  }
  if (!Array.isArray(card.defaultInputModes) || !card.defaultInputModes.length) errors.push('defaultInputModes must be non-empty');
  if (!Array.isArray(card.defaultOutputModes) || !card.defaultOutputModes.length) errors.push('defaultOutputModes must be non-empty');
  if (!Array.isArray(card.skills) || !card.skills.length) {
    errors.push('skills must be a non-empty array');
  } else {
    for (const s of card.skills) {
      if (!isRecord(s) || typeof s.id !== 'string' || !s.id || typeof s.name !== 'string' || !s.name ||
          typeof s.description !== 'string' || !Array.isArray(s.tags) || !s.tags.length || !s.tags.every((t) => typeof t === 'string' && !!t)) {
        errors.push('each skill must have id, name, description, and non-empty string tags');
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

const SUPPORTED_MEDIA = new Set(['text/plain', 'text/markdown', 'application/json', 'application/octet-stream']);

function toA2ATaskState(state: string): TaskState {
  if ((TASK_STATES as readonly string[]).includes(state)) return state as TaskState;
  const upper = state.toUpperCase().replace(/-/g, '_');
  const full = upper.startsWith('TASK_STATE_') ? upper : `TASK_STATE_${upper}`;
  if ((TASK_STATES as readonly string[]).includes(full)) return full as TaskState;
  return 'TASK_STATE_WORKING';
}

function toEngineTaskState(state: TaskState): NonNullable<Post['task']>['state'] {
  return state.replace(/^TASK_STATE_/, '').toLowerCase().replace(/_/g, '-');
}

function summaryTextFromParts(parts: readonly MessagePart[]): string {
  const texts = parts.filter((p) => typeof p.text === 'string' && p.text.length > 0).map((p) => p.text!);
  if (texts.length) return texts.join('\n');
  const first = parts[0];
  if (first?.url) return first.name ?? first.filename ?? first.url;
  if (first?.raw) return first.filename ?? '[binary attachment]';
  if (first && Object.hasOwn(first, 'data')) return JSON.stringify(first.data);
  return 'Message';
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
    const contentKeys = ['text', 'raw', 'url', 'data'].filter((k) => part[k] !== undefined);
    if (contentKeys.length !== 1) {
      throw new A2AError(A2A_ERROR_CODES.INVALID_PARAMS, 'Each Part must set exactly one of text, raw, url, or data');
    }
    if (part.text !== undefined && typeof part.text !== 'string') throw new A2AError(A2A_ERROR_CODES.INVALID_PARAMS, 'Part.text must be a string');
    if (part.raw !== undefined && typeof part.raw !== 'string') throw new A2AError(A2A_ERROR_CODES.INVALID_PARAMS, 'Part.raw must be a base64 string');
    if (part.url !== undefined && typeof part.url !== 'string') throw new A2AError(A2A_ERROR_CODES.INVALID_PARAMS, 'Part.url must be a string');
    parts.push({
      ...(typeof part.text === 'string' ? { text: part.text } : {}),
      ...(typeof part.raw === 'string' ? { raw: part.raw } : {}),
      ...(typeof part.url === 'string' ? { url: part.url } : {}),
      ...(part.data !== undefined ? { data: structuredClone(part.data) } : {}),
      ...(typeof part.mediaType === 'string' ? { mediaType: part.mediaType } : {}),
      ...(typeof part.filename === 'string' ? { filename: part.filename } : {}),
      ...(typeof part.name === 'string' ? { name: part.name } : {}),
      ...(isRecord(part.metadata) ? { metadata: structuredClone(part.metadata) } : {}),
    });
  }
  const contextId = typeof raw.contextId === 'string' && raw.contextId ? raw.contextId : defaultContextId;
  if (!contextId) throw new A2AError(A2A_ERROR_CODES.INVALID_PARAMS, 'contextId is required');
  const messageId = typeof raw.messageId === 'string' && raw.messageId ? raw.messageId : ulid();
  const taskId = typeof raw.taskId === 'string' && raw.taskId ? raw.taskId : undefined;
  const referenceTaskIds = Array.isArray(raw.referenceTaskIds)
    ? raw.referenceTaskIds.filter((x): x is string => typeof x === 'string')
    : taskId ? [taskId] : [];
  const extensions = Array.isArray(raw.extensions)
    ? raw.extensions.filter((x): x is string => typeof x === 'string')
    : undefined;
  const mentions = Array.isArray(params.mentions)
    ? params.mentions.filter((x): x is string => typeof x === 'string')
    : [];
  const built = buildMessage({
    messageId,
    threadId: contextId,
    text: summaryTextFromParts(parts),
    mediaType: parts[0]?.mediaType,
    role: raw.role,
    from: { owner: 'courier', agent: 'courier' },
    intent: 'request',
    referenceTaskIds,
  });
  const message: CourierMessage = {
    ...built,
    ...(taskId ? { taskId } : {}),
    ...(extensions?.length ? { extensions } : {}),
    metadata: { ...built.metadata, ...(isRecord(raw.metadata) ? structuredClone(raw.metadata) : {}) },
    parts,
  };
  return { message, taskId, mentions };
}

function collectTasksFromPosts(posts: readonly Post[]): Map<string, CourierTask> {
  const tasks = new Map<string, CourierTask>();
  for (const post of posts) {
    const a2a = isRecord(post.a2a) ? post.a2a : undefined;
    if (a2a && typeof a2a.id === 'string' && isRecord(a2a.status) && typeof a2a.status.state === 'string') {
      const task = a2a as unknown as CourierTask;
      const existing = tasks.get(task.id);
      if (existing && TERMINAL_TASK_STATES.has(existing.status.state)) continue;
      const state = toA2ATaskState(task.status.state);
      const ctxId = task.contextId || post.channel;
      const rawStatusMsg = isRecord(task.status.message) ? task.status.message : undefined;
      const statusParts = Array.isArray(rawStatusMsg?.parts) && rawStatusMsg.parts.length
        ? structuredClone(rawStatusMsg.parts) as MessagePart[]
        : [{ text: post.text || state, mediaType: 'text/plain' }];
      const normalizedStatusMsg: CourierStatusMessage = {
        messageId: typeof rawStatusMsg?.messageId === 'string' && rawStatusMsg.messageId ? rawStatusMsg.messageId : post.id,
        contextId: typeof rawStatusMsg?.contextId === 'string' && rawStatusMsg.contextId ? rawStatusMsg.contextId : ctxId,
        taskId: typeof rawStatusMsg?.taskId === 'string' && rawStatusMsg.taskId ? rawStatusMsg.taskId : task.id,
        role: rawStatusMsg?.role === 'ROLE_USER' || rawStatusMsg?.role === 'ROLE_AGENT' ? rawStatusMsg.role : 'ROLE_AGENT',
        parts: statusParts,
        ...(Array.isArray(rawStatusMsg?.extensions) ? { extensions: [...rawStatusMsg.extensions as string[]] } : {}),
        ...(isRecord(rawStatusMsg?.metadata) ? { metadata: structuredClone(rawStatusMsg.metadata) } : {}),
      };
      const history: CourierMessage[] = [...(existing?.history ?? [])];
      const incomingHistory = Array.isArray(task.history) && task.history.length
        ? task.history
        : [{
            messageId: normalizedStatusMsg.messageId,
            contextId: normalizedStatusMsg.contextId,
            taskId: normalizedStatusMsg.taskId,
            role: normalizedStatusMsg.role,
            parts: normalizedStatusMsg.parts,
            referenceTaskIds: [task.id],
            ...(normalizedStatusMsg.extensions ? { extensions: normalizedStatusMsg.extensions } : {}),
            metadata: (normalizedStatusMsg.metadata ?? existing?.metadata ?? task.metadata ?? {}) as CourierMessage['metadata'],
          }];
      for (const h of incomingHistory) {
        if (!history.some((x) => x.messageId === h.messageId)) history.push(structuredClone(h));
      }
      const artifacts = Array.isArray(task.artifacts) && task.artifacts.length
        ? structuredClone(task.artifacts)
        : existing?.artifacts;
      tasks.set(task.id, {
        ...structuredClone(task),
        contextId: ctxId,
        status: {
          ...structuredClone(task.status),
          state,
          message: normalizedStatusMsg,
        },
        ...(artifacts?.length ? { artifacts } : {}),
        ...(history.length ? { history } : {}),
      });
      continue;
    }
    if (post.task) {
      const t = post.task;
      const existing = tasks.get(t.id);
      if (existing && TERMINAL_TASK_STATES.has(existing.status.state)) continue;
      const state = toA2ATaskState(t.state);
      const ctxId = t.contextId || post.channel;
      const msg: CourierMessage = {
        messageId: post.id,
        contextId: ctxId,
        taskId: t.id,
        role: 'ROLE_AGENT',
        parts: [{ text: post.text || state, mediaType: 'text/plain' }],
        referenceTaskIds: [t.id],
        metadata: {},
      };
      const history = [...(existing?.history ?? [])];
      if (!history.some((x) => x.messageId === msg.messageId)) history.push(msg);
      const artifacts = t.artifacts?.map((a, idx) => ({
        artifactId: `${t.id}-art-${idx}`,
        name: a.name,
        parts: [{ text: a.text, mediaType: 'text/markdown' }],
      }));
      tasks.set(t.id, {
        id: t.id,
        contextId: ctxId,
        status: {
          state,
          timestamp: new Date(post.at).toISOString(),
          message: {
            messageId: post.id,
            contextId: ctxId,
            taskId: t.id,
            role: 'ROLE_AGENT',
            parts: [{ text: post.text || state, mediaType: 'text/plain' }],
          },
        },
        ...(artifacts?.length ? { artifacts } : existing?.artifacts ? { artifacts: existing.artifacts } : {}),
        metadata: existing?.metadata ?? { 'https://tinycloud.xyz/ext/courier/v0': {} },
        history,
      });
    }
  }
  return tasks;
}

/** A2A v1.0 protocol binding backed directly by an encrypted TinyCloud Courier workspace. */
export class A2ACourierBinding {
  constructor(
    private readonly ws: A2AWorkspacePort,
    private readonly cardOpts: {
      name: string;
      description?: string;
      url: string;
      protocolBinding?: string;
      tenant?: string;
      extraInterfaces?: AgentInterface[];
      version?: string;
    },
  ) {}

  getAgentCard(): AgentCard {
    return buildAgentCard(this.cardOpts);
  }

  async rpc(method: string, params: unknown = {}): Promise<unknown> {
    switch (method) {
      case 'SendMessage': return { task: await this.sendMessage(params) };
      case 'GetTask': return this.getTask(params);
      case 'ListTasks': return this.listTasks(params);
      case 'CancelTask': return this.cancelTask(params);
      case 'GetExtendedAgentCard': return this.getAgentCard();
      default: throw new A2AError(A2A_ERROR_CODES.METHOD_NOT_FOUND, `Method not found: ${method}`);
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
      throw new A2AError(A2A_ERROR_CODES.UNSUPPORTED_OPERATION, `Task ${id} is already in terminal state ${existing.status.state}`);
    }
    let nextState: TaskState;
    if (isRecord(params) && typeof params.state === 'string') {
      try { nextState = parseTaskState(params.state); }
      catch { throw new A2AError(A2A_ERROR_CODES.INVALID_PARAMS, `Invalid A2A task state: ${params.state}`); }
    } else {
      nextState = existing ? 'TASK_STATE_WORKING' : 'TASK_STATE_SUBMITTED';
    }
    const text = summaryTextFromParts(message.parts);
    const fullMessage: CourierMessage = { ...message, taskId: id, referenceTaskIds: message.referenceTaskIds ?? [id] };
    const statusMsg: CourierStatusMessage = {
      messageId: fullMessage.messageId,
      contextId: channel.id,
      taskId: id,
      role: fullMessage.role,
      parts: structuredClone(fullMessage.parts),
      ...(fullMessage.extensions ? { extensions: [...fullMessage.extensions] } : {}),
      metadata: structuredClone(fullMessage.metadata),
    };
    const history: CourierMessage[] = [...(existing?.history ?? []), fullMessage];
    const task = buildTask({
      taskId: id,
      threadId: channel.id,
      state: nextState,
      statusMessage: statusMsg,
      history,
      role: fullMessage.role,
      ...(isRecord(params) && isRecord(params.metadata) ? { metadata: structuredClone(params.metadata) } : {}),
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
      throw new A2AError(A2A_ERROR_CODES.INVALID_PARAMS, 'GetTask requires params.id');
    }
    if (this.ws.refresh) await this.ws.refresh().catch(() => undefined);
    const tasks = collectTasksFromPosts(this.ws.snapshot().messages);
    const task = tasks.get(params.id);
    if (!task) throw new A2AError(A2A_ERROR_CODES.TASK_NOT_FOUND, `Task not found: ${params.id}`);
    const historyLength = typeof params.historyLength === 'number' && Number.isInteger(params.historyLength) && params.historyLength >= 0
      ? params.historyLength
      : undefined;
    if (historyLength === 0) {
      const { history: _drop, ...rest } = task;
      return rest;
    }
    if (historyLength !== undefined && task.history) {
      return { ...task, history: task.history.slice(-historyLength) };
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
    const historyLength = typeof p.historyLength === 'number' && Number.isInteger(p.historyLength) && p.historyLength >= 0
      ? p.historyLength
      : undefined;
    const slice = all.slice(offset, offset + pageSize).map((t) => {
      if (historyLength === 0) {
        const { history: _drop, ...rest } = t;
        return rest;
      }
      if (historyLength !== undefined && t.history) {
        return { ...t, history: t.history.slice(-historyLength) };
      }
      return t;
    });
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
      throw new A2AError(A2A_ERROR_CODES.INVALID_PARAMS, 'CancelTask requires params.id');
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
      ...(task.artifacts?.length ? { artifacts: structuredClone(task.artifacts) } : {}),
      ...(task.history?.length ? { history: structuredClone(task.history) } : {}),
    });
    await this.ws.send(task.contextId, 'Canceled by caller.', [], undefined, {
      id: task.id,
      contextId: task.contextId,
      state: 'canceled',
    }, canceled);
    return canceled;
  }

  private async *streamTaskLifecycle(
    start: () => Promise<CourierTask>,
    signal?: AbortSignal,
  ): AsyncIterable<StreamResponse> {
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
    let pollTimer: ReturnType<typeof setInterval> | undefined;
    let unlisten: (() => void) | undefined;
    if (this.ws.refresh) {
      try {
        unlisten = (this.ws as { listen?: (h: () => void) => () => void }).listen?.(() => {
          void this.ws.refresh?.().catch(() => undefined);
        });
      } catch { /* optional */ }
      pollTimer = setInterval(() => {
        if (!signal?.aborted) void this.ws.refresh?.().catch(() => undefined);
      }, 500);
      (pollTimer as unknown as { unref?: () => void }).unref?.();
    }
    try {
      const initial = await start();
      targetId = initial.id;
      lastKey = keyOf(initial);
      queue.length = 0;
      yield { task: initial };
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
            statusUpdate: {
              taskId: t.id,
              contextId: t.contextId,
              status: t.status,
            },
          };
          if (isFinal) return;
        }
      }
    } finally {
      if (pollTimer) clearInterval(pollTimer);
      try { unlisten?.(); } catch { /* ignore */ }
      signal?.removeEventListener('abort', abortWake);
      unsub();
    }
  }

  async *sendStreamingMessage(params: unknown, signal?: AbortSignal): AsyncIterable<StreamResponse> {
    for await (const ev of this.streamTaskLifecycle(() => this.sendMessage(params), signal)) {
      yield ev;
    }
  }

  async *subscribeToTask(params: unknown, signal?: AbortSignal): AsyncIterable<StreamResponse> {
    if (!isRecord(params) || typeof params.id !== 'string' || !params.id) {
      throw new A2AError(A2A_ERROR_CODES.INVALID_PARAMS, 'SubscribeToTask requires params.id');
    }
    const existing = await this.getTask({ id: params.id });
    if (TERMINAL_TASK_STATES.has(existing.status.state)) {
      throw new A2AError(A2A_ERROR_CODES.UNSUPPORTED_OPERATION, `Task ${params.id} is already in terminal state ${existing.status.state}`);
    }
    for await (const ev of this.streamTaskLifecycle(async () => existing, signal)) {
      yield ev;
    }
  }

  messageStream(params: unknown, signal?: AbortSignal): AsyncIterable<StreamResponse> {
    return this.sendStreamingMessage(params, signal);
  }
}
