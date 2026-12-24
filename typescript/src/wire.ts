import { MEMBER_KEY_SHAPES_SOURCE, rangeSpans, regexStage, screenText, screened, type Screen, type ScreenedHide, type Stage } from './credentialscrub.ts';
import { type ChatModelConflict, type ClientName, type LiveOptions, type LiveReader, hideErrorCredentials, hideEventFailure, hideLogParts, hideRefusalText, logCredentialRanges, hideTeamCredentials, isNoCapacity, rememberInProgress, responseTraceId, safeJsonError, tracedFetch } from './stream.ts';
import { LASTING_503 } from './rules.ts';
import type { BossFeedback, Conversation, FeedbackInput, FeedbackReason, Message, WebhookEvent, LogLine } from './types.ts';

/** Reports a refused request with its HTTP status and service code, with tickets redacted. */
export class AgentHostError extends Error {
  declare chatConflict?: ChatModelConflict;
  readonly status: number;
  readonly code: string;
  readonly mtime?: number | null;
  readonly retryAfter: number | null;
  readonly traceId?: string;
  timedOut?: boolean;
  constructor(status: number, code: string, message: string, mtime?: number | null, retryAfter: number | null = null, traceId?: string, key = '') {
    const hide = (text: string) => hideRefusalText(text, key);
    super(hide(message));
    this.name = 'AgentHostError';
    this.status = status;
    this.code = hide(code);
    rememberInProgress(this, status, code);
    if (mtime !== undefined) this.mtime = mtime;
    this.retryAfter = retryAfter;
    this.traceId = traceId;
  }
}

export const FILE_UPLOAD_MAX_BYTES = 100 * 1024 * 1024;
export const FILE_UPLOAD_TOO_BIG = 'an upload here is at most 100 MB';
export const FILE_UPLOAD_PATH = /^\/v1\/(?:agents\/[^/?]+\/files|workflows\/[^/?]+\/(?:files|samples))(?:\?|$)/;

/** Throws AgentHostError if the file exceeds the upload limit. */
export function checkFileUploadSize(size: number): void {
  if (size > FILE_UPLOAD_MAX_BYTES) throw new AgentHostError(413, 'upload_too_big', FILE_UPLOAD_TOO_BIG);
}


export function changed(answer: { conversation: Conversation; messages: Message[] }, conversationId: string, pinned?: boolean, done?: boolean) {
  const c = answer?.conversation;
  const ok = !!c && c.id === conversationId && typeof c.title === 'string' && c.title !== '' && Array.isArray(answer?.messages) && (pinned === undefined || c.pinned === pinned) && (done === undefined || c.done === done);
  if (!ok) throw new AgentHostError(502, 'bad_answer', 'the answer did not show the conversation as changed');
  return answer;
}

/** A file or folder read of the wrong kind. The host response itself succeeded with status 200. */
export class FileKindError extends AgentHostError {
  readonly path: string;
  constructor(code: 'is_a_file' | 'is_a_folder', path: string) {
    super(200, code, code === 'is_a_file' ? `${path} is a file, not a folder` : `${path} is a folder, not a file`);
    this.name = 'FileKindError';
    this.path = path;
  }
}

export const isListing = (res: Response) =>
  res.headers.get('content-type')?.split(';')[0].trim().toLowerCase() === 'application/json' &&
  !/^\s*attachment\b/i.test(res.headers.get('content-disposition') ?? '');

/** Reads the time and waits. Every wait and time reading in the SDK goes through one of these. */
export interface Clock {
  /** Milliseconds since the Unix epoch. */
  now(): number;
  /**
   * Resolves after ms. Rejects with the signal's reason when it aborts first, and at once if it already has.
   * With unref, the real clock's wait does not keep the process alive.
   */
  sleep(ms: number, signal?: AbortSignal, opts?: { unref?: boolean }): Promise<void>;
}

/** The default clock: Date.now and setTimeout. */
export const realClock: Clock = {
  now: () => Date.now(),
  sleep: (ms, signal, opts) =>
    new Promise<void>((resolve, reject) => {
      if (signal?.aborted) return reject(signal.reason);
      const done = () => {
        clearTimeout(timer);
        signal?.removeEventListener('abort', stop);
        resolve();
      };
      const stop = () => {
        clearTimeout(timer);
        reject(signal!.reason);
      };
      const timer = setTimeout(done, ms);
      if (opts?.unref) (timer as { unref?: () => void }).unref?.();
      signal?.addEventListener('abort', stop, { once: true });
    }),
};

export const CHECK_MS = 2000;
export const waitMs = (ms: number | undefined, fallback: number) => (ms === undefined ? fallback : Number.isNaN(ms) || ms < 0 ? 0 : ms);
export const pollEvery = (ms: number | undefined) => (ms !== undefined && Number.isFinite(ms) && ms >= 0 ? ms : CHECK_MS);
export const backoff = (attempt: number, res?: Response) => {
  const asked = Number(res?.headers.get('retry-after'));
  const ms = 500 * 2 ** attempt * (1 + Math.random() / 4);
  return Number.isFinite(asked) && asked > 0 ? Math.max(ms, Math.min(asked, 60) * 1000) : ms;
};
export const lasting = async (res: Response) => {
  if (res.status === 501) return true;
  if (res.status !== 503) return false;
  if (await isNoCapacity(res)) return true;
  const body = (await res.clone().json().catch(() => null)) as { error?: { code?: string } } | null;
  return LASTING_503.includes(body?.error?.code ?? '');
};
export const plainRefusal = (status: number) => `The server refused the request (status ${status}).`;
export const q = (params: Record<string, string | number | undefined>) => {
  const s = new URLSearchParams(Object.entries(params).filter(([, v]) => v !== undefined) as [string, string][]).toString();
  return s ? `?${s}` : '';
};
export const seg = encodeURIComponent;
export { hideTeamCredentials };
export { rangeSpans, regexStage, screenText, screened };
export type { Screen, ScreenedHide, Stage };

export const memberKeyStage = regexStage(new RegExp(MEMBER_KEY_SHAPES_SOURCE, 'g'));

/** Hides member keys, agent tokens, sk- keys, GitHub tokens, JWTs and other providers' keys in text with [hidden]. */
export const hideMemberKeys: (text: string) => string = screened(() => ({ stages: [memberKeyStage], extra: [] }));

export type ReadField = true | ReadFields | readonly [ReadField];
export type ReadFields = { readonly [field: string]: ReadField };

/** Copies only the documented fields and optionally scrubs their string values. */
export function selectReadFields(fields: ReadFields, input: unknown, hide = (text: string) => text): Record<string, unknown> {
  if (input === null || typeof input !== 'object' || Array.isArray(input)) return {};
  const value = input as Record<string, unknown>;
  return Object.fromEntries(Object.entries(fields).flatMap(([key, field]) => {
    const selected = Object.hasOwn(value, key) ? selectReadField(field, value[key], hide) : undefined;
    return selected === undefined ? [] : [[key, selected]];
  }));
}

function selectReadField(field: ReadField, value: unknown, hide: (text: string) => string): unknown {
  if (field === true) {
    if (typeof value === 'string') return hide(value);
    return value === null || typeof value === 'number' || typeof value === 'boolean' ? value : undefined;
  }
  if (Array.isArray(field)) {
    return Array.isArray(value) ? value.map(item => selectReadField(field[0], item, hide)).filter(item => item !== undefined) : undefined;
  }
  if (value === null) return null;
  return typeof value === 'object' && !Array.isArray(value) ? selectReadFields(field as ReadFields, value, hide) : undefined;
}

const appFields = { slug: true, name: true, logo: true, description: true } as const;
const catalogueAppFields = { ...appFields, connect: true } as const;
const appToolFields = { name: true, description: true, label: true } as const;
export const appAccountFields = {
  appAccountId: true, name: true, app: appFields, healthy: true, status: true, createdAt: true,
  agents: [true], allowChanges: true, removalRequested: true, repositories: [true],
} as const;
export const appConnectFields = { url: true, expiresAt: true, appAccountId: true, account: appAccountFields } as const;
const githubInstallationFields = {
  installationId: true, githubAccount: { login: true, id: true, type: true }, githubUser: { login: true, id: true },
  boundBy: true, boundAt: true, installed: true, suspended: true, repositorySelection: true, repositories: [true], repositoriesMore: true,
} as const;
const slackInstallationFields = {
  teamId: true, enterpriseId: true, name: true, handle: true, installedBy: true, since: true, revision: true,
} as const;
const channelReplyFields = {
  kind: true, name: true, connected: true, enabled: true, available: true, address: true,
  allowed: [true], lastError: true, setupUrl: true, link: { label: true, url: true },
} as const;
const smsSenderMessageFields = { message: true } as const;
export const connectorResponseFields = {
  listChannelKinds: { channels: [{ kind: true, name: true }] },
  listAgentChannels: { channels: [channelReplyFields] },
  getAgentChannel: channelReplyFields,
  connectChannel: channelReplyFields,
  disconnectChannel: channelReplyFields,
  setAgentChannelEnabled: { enabled: true },
  makeEmailAddress: { address: true },
  searchApps: { apps: [catalogueAppFields], total: true, next: true, readAt: true, stale: true },
  getApp: { ...catalogueAppFields, tools: [appToolFields], stale: true },
  listAgentApps: { accounts: [appAccountFields] },
  listAppAccountTools: { tools: [appToolFields] },
  createAppConnectLink: appConnectFields,
  createAgentAppConnectLink: appConnectFields,
  grantAppAccount: appAccountFields,
  listGitHubInstallations: { installations: [githubInstallationFields], disconnected: true },
  confirmGitHubInstallation: { installation: githubInstallationFields },
  removeGitHubInstallation: { removed: true, uninstallUrl: true },
  listSlackInstallations: { installations: [slackInstallationFields] },
  confirmSlackInstallation: { installation: slackInstallationFields },
  removeSlackInstallation: { removed: true },
  confirmSlackLink: { teamId: true, teamName: true, slackUser: true, slackName: true },
  startSmsSender: { number: true, expiresAt: true },
  verifySmsSender: smsSenderMessageFields,
  revokeSmsSender: smsSenderMessageFields,
  revokeAppAccount: {},
  deleteWebhook: {},
  testWebhook: { eventId: true },
} as const satisfies Record<string, ReadFields>;

/** Selects member-facing fields from a connector API reply, if the operation is listed here. */
export function connectorResponseValue(operation: string, value: unknown): Record<string, unknown> | undefined {
  if (value === null || !Object.hasOwn(connectorResponseFields, operation)) return undefined;
  return selectReadFields(connectorResponseFields[operation as keyof typeof connectorResponseFields], value);
}

export function teamOutput(text: string): string {
  // Keep internal terminal names out of the published source as well as the output.
  return text.replace(/(?<![A-Za-z])\x68erdr(?:-core)?|(?<![A-Za-z])\x68c(?![A-Za-z])/gi, 'hoppy-terminal');
}

export const newChatRunId = (): string => crypto.randomUUID();

const CHAT_INSTANCE = /^[1-9]\d{0,18}$/;
const CHAT_INSTANCE_MAX = '9223372036854775807';
export const PICTURE_MAX_BYTES = 262_144;

type ChatOptions = { runId?: string; conversationId?: string; source?: string; model?: string; files?: { name: string; data: Uint8Array }[]; expectedChatInstance?: string; retryOf?: unknown };

/**
 * The JSON body of a chat send. With expectedChatInstance it is the guarded picture form: pictureMessage replaces message,
 * and the instance stays the exact decimal string. Throws TypeError for a form the Brain would refuse, and for an
 * expectedChatInstance key with no value. Without the key it is the old unguarded form: Hoppy always passes the instance.
 */
export const chatBody = (message: string, opts: ChatOptions) => {
  const files = opts.files?.length ? { files: opts.files.map((f) => ({ name: f.name, data: base64(f.data) })) } : {};
  const model = opts.model ? { model: opts.model } : {};
  const instance = opts.expectedChatInstance;
  if (instance === undefined && 'expectedChatInstance' in opts) throw new TypeError('expectedChatInstance is set but has no value');
  if (instance === undefined) {
    return {
      message,
      runId: opts.runId ?? (opts.source === 'dashboard' ? newChatRunId() : undefined),
      ...model,
      ...(opts.conversationId ? { conversationId: opts.conversationId } : {}),
      ...(opts.source ? { source: opts.source } : {}),
      ...files,
    };
  }
  if (typeof instance !== 'string' || !CHAT_INSTANCE.test(instance) || (instance.length === 19 && instance > CHAT_INSTANCE_MAX))
    throw new TypeError('expectedChatInstance must be the chat instance as a decimal string, from 1 to 9223372036854775807');
  if (!opts.conversationId) throw new TypeError('a picture message needs conversationId');
  if (opts.retryOf !== undefined) throw new TypeError('a picture message cannot be a retry');
  if (opts.source !== undefined && opts.source !== 'dashboard') throw new TypeError('a picture message has the source dashboard');
  return {
    pictureMessage: message,
    expectedChatInstance: instance,
    conversationId: opts.conversationId,
    runId: opts.runId ?? newChatRunId(),
    ...model,
    ...(opts.source ? { source: opts.source } : {}),
    ...files,
  };
};

const badPicture = (why: string) => new AgentHostError(502, 'bad_answer', why);

/**
 * Reads a picture answer: status 200, at most 262,144 bytes counted as they stream, and a JPEG start.
 * The content type and content length are not trusted. A read past the limit or an abort cancels the body.
 */
export async function readPicture(response: Response, signal?: AbortSignal): Promise<Uint8Array> {
  const reader = response.body?.getReader();
  const stop = (error: Error) => {
    void reader?.cancel(error).catch(() => {});
    return error;
  };
  if (response.status !== 200) throw stop(badPicture('the answer was not a picture'));
  const declared = Number(response.headers.get('content-length'));
  if (declared > PICTURE_MAX_BYTES) throw stop(badPicture('the picture is over 262,144 bytes'));
  if (!reader) throw badPicture('the picture answer had no body');
  const onAbort = () => void reader.cancel(signal?.reason).catch(() => {});
  if (signal?.aborted) onAbort();
  else signal?.addEventListener('abort', onAbort, { once: true });
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (signal?.aborted) throw signal.reason;
      if (done) break;
      size += value.byteLength;
      if (size > PICTURE_MAX_BYTES) throw stop(badPicture('the picture is over 262,144 bytes'));
      chunks.push(value);
    }
  } catch (error) {
    if (signal?.aborted) throw signal.reason;
    throw error;
  } finally {
    signal?.removeEventListener('abort', onAbort);
  }
  const bytes = new Uint8Array(size);
  let at = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, at);
    at += chunk.byteLength;
  }
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8 || bytes[2] !== 0xff) throw badPicture('the answer was not a JPEG');
  return bytes;
}

export const base64 = (bytes: Uint8Array) => {
  let s = '';
  // In chunks, since spreading millions of bytes into one call overflows the stack.
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
};

/** Reads a dev fixture trace with an operator's scoped lookup grant. */
export async function readHoppyTrace(
  link: string, grant: string, { fetch: request = globalThis.fetch, signal }: { fetch?: typeof fetch; signal?: AbortSignal } = {},
  client: ClientName = 'sdk-ts',
): Promise<Record<string, unknown>> {
  const url = 'https://agents-brain-dev.hopscotchlabs.ai/v1/debug/hoppy-trace?' + new URLSearchParams({ link });
  const deadline = AbortSignal.timeout(20_000);
  const response = await tracedFetch(request, client, url, {
    headers: { Authorization: 'Bearer ' + grant }, redirect: 'error', cache: 'no-store',
    signal: signal ? AbortSignal.any([deadline, signal]) : deadline,
  });
  if (!response.ok) throw new AgentHostError(response.status, 'trace_lookup_refused', 'The dev trace lookup refused the request.', undefined, null, responseTraceId(response));
  return await response.json() as Record<string, unknown>;
}

export const MESSAGE_RECORD_PATH = /^\/v1\/(?:agents\/[^/?]+\/(?:chat|messages)|workflows\/[^/?]+\/builder\/messages)(?:\/[^/?]+(?:\/resume)?)?(?:\?|$)/;

export function parseApiJson<T>(text: string, key: string): T {
  try {
    return JSON.parse(text) as T;
  } catch (error) {
    throw safeJsonError(error, key);
  }
}

export const FEEDBACK_REASONS = Object.freeze([
  'wrong_answer', 'incomplete', 'off_topic', 'ignored_instructions', 'unsafe', 'hard_to_read', 'too_slow', 'other',
] as const satisfies readonly FeedbackReason[]);
const FEEDBACK_REASONS_MAX = 3;

function parseFeedback(input: unknown): FeedbackInput | string {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return 'feedback takes a value and optional reasons';
  if (Reflect.ownKeys(input).some((key) => key !== 'value' && key !== 'reasons')) return 'feedback takes only value and reasons';
  const { value, reasons } = input as Record<string, unknown>;
  if (value !== 1 && value !== -1) return 'value must be 1 (thumbs up) or -1 (thumbs down)';
  if (reasons === undefined) return { value };
  if (!Array.isArray(reasons)) return 'reasons must be a list';
  const { length } = reasons;
  if (length > FEEDBACK_REASONS_MAX) return `give at most ${FEEDBACK_REASONS_MAX} reasons`;
  if (value === 1 && length > 0) return 'a thumbs up takes no reasons';
  if (Reflect.ownKeys(reasons).length !== length + 1) return 'reasons must be a list of reason IDs';
  const list = Array.from({ length }, (_, index): unknown => reasons[index]);
  if (!list.every((reason): reason is FeedbackReason => (FEEDBACK_REASONS as readonly unknown[]).includes(reason)))
    return `use reasons from: ${FEEDBACK_REASONS.join(', ')}`;
  if (new Set(list).size !== list.length) return 'each reason may be given once';
  return list.length ? { value, reasons: list } : { value };
}

/** Returns a validation message for a bad feedback request, or null when it is valid. */
export function feedbackProblem(input: unknown): string | null {
  const result = parseFeedback(input);
  return typeof result === 'string' ? result : null;
}

export function feedbackBody(input: FeedbackInput): FeedbackInput {
  const result = parseFeedback(input);
  if (typeof result === 'string') throw new TypeError(result);
  return result;
}

export function guardBossFeedback({ feedback }: { ask: unknown; feedback?: {
  get: (generation: number, requestId: string) => Promise<BossFeedback>;
  put: (generation: number, requestId: string, input: FeedbackInput) => Promise<BossFeedback>;
  delete: (generation: number, requestId: string) => Promise<null>;
} }): void {
  if (!feedback) return;
  const guard = <Args extends unknown[], Result>(send: (generation: number, ...args: Args) => Promise<Result>) =>
    async (generation: number, ...args: Args): Promise<Result> => {
      if (!Number.isSafeInteger(generation) || generation < 0) {
        throw new TypeError('generation must be a non-negative safe integer');
      }
      return send(generation, ...args);
    };
  feedback.get = guard(feedback.get);
  feedback.put = guard(feedback.put);
  feedback.delete = guard(feedback.delete);
}

export async function readBytes(response: Promise<Response>): Promise<Uint8Array> {
  return new Uint8Array(await (await response).arrayBuffer());
}

export function followBody<T>(res: Response, parse: (lines: AsyncIterable<string>, key: string) => AsyncIterable<T>, key: string, opts: { includeTail?: boolean; ends?: (item: T) => boolean; signal?: AbortSignal }): AsyncIterable<T> {
  const reader = res.body?.getReader();
  let state: 'open' | 'terminal' | 'closed' = 'open';
  const transition = (next: 'terminal' | 'closed') => {
    if (state === 'closed') return false;
    state = next;
    return true;
  };
  const close = async () => {
    if (transition('closed')) await reader?.cancel().catch(() => {});
  };
  async function* read() {
    try {
      if (!reader) return;
      for await (const item of parse(followLines(reader, key, opts), key)) {
        if (opts.ends?.(item)) transition('terminal');
        yield item;
        if (state === 'terminal') return;
      }
    } finally {
      await close();
    }
  }
  const iterator = read();
  const finish = iterator.return.bind(iterator);
  const fail = iterator.throw.bind(iterator);
  iterator.return = (value) => finish(value).finally(close);
  iterator.throw = (error) => fail(error).finally(close);
  return iterator;
}

async function* followLines(reader: ReadableStreamDefaultReader<Uint8Array>, key: string, { includeTail, signal }: { includeTail?: boolean; signal?: AbortSignal }) {
  const decoder = new TextDecoder();
  let rest = '';
  for (;;) {
    const { value, done } = await reader.read().catch(error => {
      throw signal?.aborted && Object.is(signal.reason, error) ? error : hideErrorCredentials(error, key);
    });
    if (done) break;
    const lines = (rest + decoder.decode(value, { stream: true })).split('\n');
    rest = lines.pop() ?? '';
    yield* lines;
  }
  if (includeTail) yield rest + decoder.decode();
}

export async function* ndjson<T>(lines: AsyncIterable<string>, key: string): AsyncIterable<T> {
  for await (const line of lines) if (line.trim()) yield parseApiJson<T>(line, key);
}

// The worker cuts a log line at this many bytes.
const LOG_CUT_BYTES = 16 * 1024;
const JOIN_LIMIT = 256 * 1024;
const LONG_LINE_NOTE = ' [the rest of this long line is not shown]';
// Longer than a credential: a line shown without its end can stop inside one, where the filter does not match it.
const CUT_END = 4 * 1024;
const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8', { fatal: false, ignoreBOM: true });

function cappedText(text: string, unfinished = false): string {
  const bytes = encoder.encode(text);
  if (!unfinished && bytes.length <= JOIN_LIMIT) return text;
  let end = Math.min(JOIN_LIMIT, Math.max(0, bytes.length - (unfinished ? CUT_END : 0)));
  while (end > 0 && (bytes[end] & 0xc0) === 0x80) end--;
  return decoder.decode(bytes.subarray(0, end)) + LONG_LINE_NOTE;
}

function endsHidden(line: string): boolean {
  let end = 0;
  for (const mark of line.matchAll(/\[[^[\]\n]{0,80}hidden\]/g)) end = mark.index + mark[0].length;
  return end > 0 && !/[\s"',;`]/.test(line.slice(end));
}

const ROW_TIME = /^\d{4}-\d\d-\d\dT[\d:.]+Z /;

/** The parts of a cut line, with the rest of a value that was hidden before a cut hidden too. */
function cutLines(rows: LogLine[]): string[] {
  let open = false;
  return rows.map((r) => {
    // The brain screens each row alone, so no rule matches the rest of a key it hid the start of.
    const line = open ? r.line.replace(/^[^\s"',;`]+/, '[hidden]') : r.line;
    open = endsHidden(line);
    return line;
  });
}

/** Joins marked rows per stream. The host can supply its output filter to keep safe rows separate. */
export function joinCutLines(key: string, outputFilter?: (text: string) => string) {
  const held = new Map<string, { rows: LogLine[]; size: number; dropping: boolean }>();
  const one = (rows: LogLine[], line: string): LogLine => ({ at: rows[0].at, stream: rows[0].stream, line });
  const finish = (rows: LogLine[]): LogLine[] => {
    const lines = cutLines(rows);
    const safe = hideLogParts(lines, key);
    if (outputFilter && encoder.encode(safe).length <= JOIN_LIMIT && lines.every((l, i) => l === rows[i].line)) {
      const apart = lines.map(outputFilter).join('');
      if (apart === outputFilter(safe) && apart === outputFilter(lines.join(''))) return rows;
    }
    return [one(rows, cappedText(safe))];
  };
  const unended = (rows: LogLine[]) => one(rows, cappedText(hideLogParts(cutLines(rows), key), true));
  return {
    push(row: LogLine): LogLine[] {
      if (typeof row?.line !== 'string') return [row];
      if (!row.continued && !held.has(row.stream)) {
        const line = cappedText(hideTeamCredentials(row.line, key, undefined, false));
        return [line === row.line ? row : { ...row, line }];
      }
      const mine = held.get(row.stream) ?? { rows: [], size: 0, dropping: false };
      if (mine.dropping) {
        if (!row.continued) held.delete(row.stream);
        return [];
      }
      mine.rows.push(row);
      mine.size += Math.max(1, encoder.encode(row.line).length);
      if (!row.continued) {
        held.delete(row.stream);
        return finish(mine.rows);
      }
      held.set(row.stream, mine);
      if (mine.size <= JOIN_LIMIT) return [];
      mine.dropping = true;
      return [unended(mine.rows)];
    },
    flush(): LogLine[] {
      const rows = [...held.values()].filter((h) => !h.dropping).map((h) => unended(h.rows));
      held.clear();
      return rows;
    },
  };
}

/** Reads followed log rows, with each cut line joined into one row before credentials are hidden in it. */
export async function* logRows(lines: AsyncIterable<string>, key: string): AsyncIterable<LogLine> {
  const joined = joinCutLines(key);
  for await (const row of ndjson<LogLine>(lines, key)) yield* joined.push(row);
  yield* joined.flush();
}

/** Checks possible cuts in saved logs. Keeps separate timestamps unless a credential crosses the cut. */
export function joinLogPage<T extends { stdout: string; stderr: string }>(page: T, key: string): T {
  const join = (text: string, stream: LogLine['stream']) => {
    if (typeof text !== 'string') return text;
    const rows = text.split('\n');
    const end = rows.length > 1 && rows.at(-1) === '' ? (rows.pop(), '\n') : '';
    const parts = rows.map((raw) => {
      const at = ROW_TIME.exec(raw)?.[0] ?? '';
      return { at, stream, line: raw.slice(at.length) };
    });
    const joined = joinCutLines(key);
    const shown = parts.flatMap((part, i) => {
      const next = parts[i + 1];
      const boundary = part.line.length;
      const cut = encoder.encode(part.line).length >= LOG_CUT_BYTES - CUT_END;
      const alone = () => new Set(logCredentialRanges(next.line, key).map(([start, end]) => `${start + boundary}:${end + boundary}`));
      const needsJoin = () => {
        const own = alone();
        return logCredentialRanges(part.line + next.line, key).some(([start, end]) => end > boundary && !own.has(`${start}:${end}`));
      };
      const continued = cut && (!next || endsHidden(part.line) || needsJoin());
      return joined.push(continued ? { ...part, continued: true } : part);
    });
    return [...shown, ...joined.flush()].map((r) => r.at + r.line).join('\n') + end;
  };
  return { ...page, stdout: join(page.stdout, 'stdout'), stderr: join(page.stderr, 'stderr') };
}

type RawEvent = { id: string; name?: unknown; kind?: unknown; status?: unknown };

const ends = (e: RawEvent) =>
  e.name === 'done' || e.name === 'failed' || e.kind === 'response.completed' || e.kind === 'response.failed' || (e.kind === 'agent.snapshot' && (e.status === 'done' || e.status === 'failed'));

export function serverEvents<T>(res: Response, key: string, signal?: AbortSignal): AsyncIterable<T> {
  return followBody(res, readEvents, key, { ends, signal }) as AsyncIterable<T>;
}

async function* readEvents(lines: AsyncIterable<string>, key: string): AsyncIterable<RawEvent> {
  let id = '';
  let data: string[] = [];
  const event = () => hideEventFailure({ id, ...parseApiJson<object>(data.join('\n'), key) }, key);
  for await (const raw of lines) {
    const line = raw.replace(/\r$/, '');
    if (line === '') {
      if (data.length) yield event();
      data = [];
    } else if (line.startsWith('id:')) id = line.slice(3).trim();
    else if (line.startsWith('data:')) data.push(line.slice(5).trimStart());
  }
  if (data.length) yield event();
  throw new AgentHostError(0, 'stream_cut', `the events stream closed before the message ended; follow it again${id ? ` with lastEventId ${id}` : ''} to resume`, undefined, null, undefined, key);
}

/** Verifies the signature and age of a delivery. Pass the original headers and body. Throws on a mismatch. */
export async function verifyWebhook(
  secret: string,
  headers: Headers | Record<string, string | string[] | undefined>,
  body: string,
  toleranceSeconds = 300
): Promise<WebhookEvent> {
  const get = (name: string) => {
    if (typeof (headers as Headers).get === 'function') return (headers as Headers).get(name) ?? '';
    const v = (headers as Record<string, string | string[] | undefined>)[name] ?? (headers as Record<string, string | string[] | undefined>)[name.toLowerCase()];
    return Array.isArray(v) ? v[0] : (v ?? '');
  };
  const id = get('webhook-id');
  const ts = get('webhook-timestamp');
  const sigs = get('webhook-signature');
  if (!id || !ts || !sigs) throw new Error('not a signed webhook delivery: a webhook header is missing');
  if (!Number.isFinite(Number(ts))) throw new Error('not a signed webhook delivery: the webhook timestamp is not a number');
  if (Math.abs(Date.now() / 1000 - Number(ts)) > toleranceSeconds) throw new Error('the webhook delivery is too old or from the future');
  const raw = Uint8Array.from(atob(secret.replace(/^whsec_/, '')), (c) => c.charCodeAt(0));
  const key = await crypto.subtle.importKey('raw', raw, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(`${id}.${ts}.${body}`)));
  const expected = btoa(String.fromCharCode(...mac));
  // The header may carry several signatures while a secret is being rotated; any one matching is enough.
  const given = sigs.split(' ').map((s) => s.replace(/^v1,/, ''));
  const same = (a: string, b: string) => a.length === b.length && [...a].reduce((d, c, i) => d | (c.charCodeAt(0) ^ b.charCodeAt(i)), 0) === 0;
  if (!given.some((g) => same(g, expected))) throw new Error('the webhook signature does not match');
  return JSON.parse(body) as WebhookEvent;
}

export type Inner = {
  key: () => string;
  timeout: () => number;
  clock: () => Clock;
  connectorReply: <T>(fields: ReadFields, response: Promise<T>) => Promise<T>;
  workflowLive: (id: string, opts: Pick<LiveOptions, 'messageId' | 'send' | 'signal'>) => LiveReader;
};
