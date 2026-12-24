import { secretsRefusalWords } from './secretsrefusal.ts';
import { untilAbort } from './abort.ts';
import type { BoardStatus, BoardTask, CreateBoardTask, UpdateBoardTask } from './types.ts';
import type { BossMemory, BossTopic, BossHistory, BossProgress, BossCardReceipt, BossCardRead } from './types.ts';
import { type ChatEvent, type ClientName, EventsNotServed, type LiveOptions, LiveReader, MemberAddressError, type MessageRecord, RequestTrace, StreamError, VERSION, errorWords, hideErrorCredentials, hideRecordFailure, inProgress, isConnectorRequest, memberFetch, rememberTrace, requestLabel, responseTraceId, retryAfterOf, sentTraceId, traceHeaders, withChatModelConflict, withTrace } from './stream.ts';
import { TEAM_REFUSAL_CODES, isActiveSavedStatus } from './rules.ts';
import type { AccountFile, Activity, Agent, AgentStats, AgentTelemetry, AgentTelemetryHistory, AgentUsage, ApprovalMode, ApprovalPolicy, ApprovalRule, BatchResult, BossFeedback, BossLine, BossReply, BrowserStatus, Caller, ChatPicture, ChatReply, ChatRetry, ComputerUse, Conversation, CreateAgent, ExecResult, HoppyLook, Feedback, FeedbackInput, FileEntry, FileView, LogLine, MemberStatus, Message, MessageStatus, ProducedFile, Resized, ScreenHold, SearchHit, Share, Step, StreamTicket, TeamList, TeamMemberMessage, TeamMessages, TeamScreen, TeamSession, TeamStart, TeamThread, TeamThreadStarted, Usage, WaitingQuestions, FailedMessages, WakeStarted } from './types.ts';
import { type Clock, realClock, AgentHostError, CHECK_MS, FILE_UPLOAD_PATH, FILE_UPLOAD_TOO_BIG, FileKindError, type Inner, MESSAGE_RECORD_PATH, type ReadFields, backoff, changed, chatBody, checkFileUploadSize, feedbackBody, followBody, guardBossFeedback, hideTeamCredentials, isListing, joinLogPage, lasting, logRows, parseApiJson, plainRefusal, q, readPicture, seg, selectReadFields, serverEvents, teamOutput } from './wire.ts';
import { workApi } from './workapi.ts';
import { accountApi } from './accountapi.ts';
export { creditPurchaseAmount, creditPurchaseId } from './creditpurchase.ts';
export type { CreditPurchaseAnswer, CreditPurchaseFigures, CreditPurchaseInput, CreditPurchaseStatusAnswer, CreditTermsAnswer } from './creditpurchase.ts';
export type { AddGroupMember, CreateGroup, Group, GroupDetail, GroupMember, GroupMessage, GroupTurn } from './groupchat.ts';
export * from './workflows.ts';
export { LASTING_503 } from './rules.ts';
export { CALL_TRIES, DIALS_BEFORE_READ, EVENTS_NEVER_SERVED, EventsNotServed, fold, HEARTBEAT_DEAD_MS, isRestarted, LiveReader, MAX_RETRY_AFTER, newTurn, noCapacity, REDIAL_MS, sendBody, StreamError } from './stream.ts';
export type { AgentEvent, AnsweredQuestion, ChatEvent, ChatModelConflict, LiveOptions, MessageRecord, ReplyLayout, RestartedEvent, TextPart, ToolStep, Turn, TurnItem } from './stream.ts';
export { AGENT_MESSAGE_WAIT_DEFAULT, AGENT_MESSAGE_WAIT_MAX, AgentMessages, AgentMessagesError } from './messages.ts';
export type { AgentMessageOutcome, AgentMessagesOptions, AgentMessagesWhy, Peer } from './messages.ts';

export * from './types.ts';
export { AgentHostError, FEEDBACK_REASONS, FILE_UPLOAD_MAX_BYTES, FileKindError, checkFileUploadSize, connectorResponseValue, feedbackProblem, hideMemberKeys, hideTeamCredentials, selectReadFields, teamOutput, verifyWebhook } from './wire.ts';
export type { ReadField } from './wire.ts';
export { newChatRunId, readHoppyTrace } from './wire.ts';
export { VERSION };
export { notServed, ifServed } from './notserved.ts';
export { Hoppy as AgentHost };

const boardFields = {
  id: true, title: true, status: true, owner: { agentId: true, name: true, helper: true },
  resultUrl: true, conversationId: true, conversationNumber: true, createdBy: { kind: true, agentId: true },
  createdAt: true, updatedAt: true, version: true,
} as const;

export type { Clock } from './wire.ts';

/**
 * Options for AgentHost. clock replaces the SDK's own reading of the time and its waits (retry
 * backoff, polling, the request timeout, stream redials, the heartbeat deadline); it defaults to
 * Date.now and setTimeout. Tests hand in a clock they advance by hand.
 */
export type AgentHostOptions = {
  url?: string;
  apiKey?: string;
  fetch?: typeof fetch;
  timeout?: number;
  maxRetries?: number;
  clock?: Clock;
};

export type HoppyOptions = AgentHostOptions;

export const DEFAULT_API_URL = 'https://agents-brain-dev.hopscotchlabs.ai';

export const DEFAULT_TIMEOUT = 120;
export const DEFAULT_MAX_RETRIES = 3;
export const MAX_TIMER_MS = 2_147_483_647;

export class Hoppy {
  readonly url: string;
  readonly #key: string;
  private readonly doFetch: typeof fetch;
  private readonly timeout: number;
  private readonly maxRetries: number;
  private readonly clock: Clock;
  private readonly client: ClientName;
  readonly #inner: Inner = {
    key: () => this.#key,
    timeout: () => this.timeout,
    clock: () => this.clock,
    connectorReply: (fields, response) => this.filteredReply(fields, response),
    workflowLive: (id, opts) => this.workflowLive(id, opts),
  };
  readonly #work = workApi.call(this, this.#inner);
  readonly #account = accountApi.call(this, this.#inner);

  constructor(options: HoppyOptions = {}, client: ClientName = 'sdk-ts') {
    const key = options.apiKey ?? (globalThis as {
      process?: { env?: Record<string, string | undefined> };
    }).process?.env?.HOPPY_API_KEY;
    if (!key?.trim()) throw new Error('Set HOPPY_API_KEY or pass apiKey to Hoppy.');
    const url = options.url ?? DEFAULT_API_URL;
    if (!url.trim()) throw new Error('Pass a non-empty API address to Hoppy.');
    this.url = url === '/' ? '' : url.replace(/([^/])\/+$/, '$1');
    this.#key = key;
    this.doFetch = options.fetch ?? ((input, init) => globalThis.fetch(input, { ...init, redirect: 'manual' }));
    this.timeout = options.timeout ?? DEFAULT_TIMEOUT;
    this.maxRetries = options.maxRetries ?? DEFAULT_MAX_RETRIES;
    this.clock = options.clock ?? realClock;
    this.client = client;
    guardBossFeedback(this.boss);
  }

  private teamCredentials(text: unknown): string {
    return hideTeamCredentials(String(text), this.#key);
  }

  private async filteredReply<T>(fields: ReadFields, response: Promise<T>): Promise<T> {
    const value = await response;
    return value === null ? value : selectReadFields(fields, value, text => this.teamCredentials(text)) as T;
  }

  private cleanTeamText = <T extends { text: string }>(value: T): T =>
    ({ ...value, text: teamOutput(this.teamCredentials(value.text)) });

  private cleanTeamSession = (session: TeamSession): TeamSession => {
    const clean = { ...session };
    if (clean.lastMessage) clean.lastMessage = this.cleanTeamText(clean.lastMessage);
    return clean;
  };

  /**
   * Returns JSON or a raw response. One timeout or absolute deadline covers all attempts.
   * GET, HEAD and requests with an idempotency key retry by default. A timeout during
   * backoff marks the last error as timedOut.
   */
  async request<T = unknown>(
    method: string,
    path: string,
    body?: unknown,
    opts: { raw?: boolean; contentType?: string; signal?: AbortSignal; timeout?: number | null; deadline?: number; headers?: Record<string, string>; retry?: boolean; teamRefusal?: boolean } = {},
    trace?: RequestTrace,
  ): Promise<T> {
    const clock = this.clock;
    const parent = RequestTrace.parentOf(trace);
    const seconds = opts.timeout === undefined ? this.timeout : opts.timeout;
    const absoluteDeadline = opts.deadline;
    const now = clock.now();
    const value = absoluteDeadline === undefined ? seconds : absoluteDeadline;
    const max = absoluteDeadline === undefined ? MAX_TIMER_MS / 1000 : now + MAX_TIMER_MS;
    if ((absoluteDeadline !== undefined || seconds !== null) &&
        (typeof value !== 'number' || !Number.isFinite(value) || value <= 0 || value > max)) {
      throw new RangeError(absoluteDeadline === undefined
        ? `timeout must be a finite positive number of seconds up to ${max}`
        : `deadline must be a finite positive number in Unix milliseconds, at most ${MAX_TIMER_MS} ms in the future`);
    }
    const timeoutAt = absoluteDeadline ?? (seconds === null ? undefined : now + seconds * 1000);
    const isBytes = body instanceof Uint8Array || body instanceof ArrayBuffer || (typeof Blob !== 'undefined' && body instanceof Blob);
    const fileUpload = method === 'PUT' && FILE_UPLOAD_PATH.test(path);
    if (fileUpload && isBytes) checkFileUploadSize('byteLength' in body ? body.byteLength : body.size);
    const headers = { ...opts.headers };
    const keyed = Object.keys(headers).some((h) => h.toLowerCase() === 'idempotency-key');
    const retries = (opts.retry ?? (method === 'GET' || method === 'HEAD' || keyed)) ? this.maxRetries : 0;
    const deadline = timeoutAt === undefined ? undefined : new AbortController();
    const { path: shownPath } = requestLabel(path);
    const expire = () => deadline?.abort(new DOMException(
      `${this.teamCredentials(method + ' ' + shownPath)} ${absoluteDeadline === undefined ? `took longer than ${seconds} s` : 'reached its deadline'}`,
      'TimeoutError'
    ));
    const left = timeoutAt === undefined ? undefined : timeoutAt - clock.now();
    if (left !== undefined && left <= 0) expire();
    else if (left !== undefined) {
      clock.sleep(Math.min(left, MAX_TIMER_MS), undefined, { unref: true }).then(expire);
    }
    const signal = opts.signal && deadline ? AbortSignal.any([opts.signal, deadline.signal]) : (opts.signal ?? deadline?.signal);
    type RefusalBody = { code?: string; error?: { code?: string; message?: string; retryAfter?: unknown }; mtime?: unknown } | null;
    // Bound a failed attempt’s body read even when the caller set no timeout.
    const RETRIED_BODY_MS = 3000;
    const bodyWithin = async (res: Response, ms: number): Promise<RefusalBody> => {
      const reader = res.body?.getReader();
      if (!reader) return null;
      let cut = false;
      const timer = new AbortController();
      clock.sleep(ms, timer.signal).then(() => {
        cut = true;
        void reader.cancel().catch(() => {});
      }, () => {});
      const decoder = new TextDecoder();
      let text = '';
      try {
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          text += decoder.decode(value, { stream: true });
        }
      } catch {
        cut = true;
      } finally {
        timer.abort();
      }
      if (cut) return null;
      try {
        return JSON.parse(text + decoder.decode()) as RefusalBody;
      } catch {
        return null;
      }
    };
    const refused = async (res: Response, retried = false) => {
      const err = (retried ? await bodyWithin(res, RETRIED_BODY_MS) : await res.json().catch(() => null)) as RefusalBody;
      let message = err?.error?.message ?? plainRefusal(res.status);
      const team = opts.teamRefusal || /^\/v1\/agents\/[^/]+\/crew(?:\/|$)/.test(path);
      const connector = isConnectorRequest(path);
      let code = err?.error?.code;
      if (fileUpload && res.status === 413 && (typeof code !== 'string' || !code || code === 'http_413')) {
        code = 'upload_too_big';
        message = FILE_UPLOAD_TOO_BIG;
      }
      if (res.status === 404 && err?.code === 'turn_not_found') code = 'turn_not_found';
      if (team && code != null && !TEAM_REFUSAL_CODES.has(code)) code = 'team_unavailable';
      const fileChanged = !team && res.status === 409 && err?.error?.code === 'file_changed';
      return new AgentHostError(
        res.status,
        (code && connector ? this.teamCredentials(code) : code) ?? `http_${res.status}`,
        team ? teamOutput(this.teamCredentials(message)) : connector ? this.teamCredentials(message) : message,
        fileChanged ? (typeof err.mtime === 'number' ? err.mtime : null) : undefined,
        retryAfterOf(err?.error?.retryAfter, res.headers.get('retry-after')),
        responseTraceId(res),
        this.#key,
      );
    };
    let sent = false;
    let last: unknown;
    const stop = (e: unknown, traceId = sentTraceId(parent)): never => {
      if (!sent || opts.signal?.aborted) throw e;
      if (!deadline?.signal.aborted || !last || typeof last !== 'object') throw withTrace(e, traceId);
      (last as { timedOut?: boolean }).timedOut = true;
      throw last;
    };
    type AttemptResult = { response: Response } | { error: unknown };
    type RetryDecision =
      | { state: 'waitingToRetry'; failure: AttemptResult }
      | { state: 'accepted'; response: Response }
      | { state: 'refused'; response: Response }
      | { state: 'stopped'; error: unknown };
    const transition = async ({ attempt }: { attempt: number }, result: AttemptResult): Promise<RetryDecision> => {
      if ('error' in result) {
        if (result.error instanceof AgentHostError || signal?.aborted || attempt >= retries) {
          return { state: 'stopped', error: result.error };
        }
        return { state: 'waitingToRetry', failure: result };
      }
      const { response } = result;
      if (response.ok) return { state: 'accepted', response };
      if (response.status >= 500 && attempt < retries && !(await lasting(response))) {
        return { state: 'waitingToRetry', failure: result };
      }
      return { state: 'refused', response };
    };
    for (let current = { state: 'attempting', attempt: 0 }; ; current = { state: 'attempting', attempt: current.attempt + 1 }) {
      if (timeoutAt !== undefined && clock.now() >= timeoutAt) expire();
      if (signal?.aborted) stop(signal.reason);
      const request: RequestInit = {
        method,
        headers: traceHeaders({
          Authorization: `Bearer ${this.#key}`,
          'User-Agent': `agent-host-typescript/${VERSION}`,
          ...(body === undefined ? {} : { 'Content-Type': opts.contentType ?? (isBytes ? 'application/octet-stream' : 'application/json') }),
          ...headers,
        }, this.client, parent),
        body: body === undefined ? undefined : isBytes ? (body as BodyInit) : JSON.stringify(body),
        ...(signal ? { signal } : {}),
      };
      if (timeoutAt !== undefined && clock.now() >= timeoutAt) expire();
      if (signal?.aborted) stop(signal.reason);
      let result: AttemptResult;
      let jsonBody: string | undefined;
      let response: Response | undefined;
      try {
        sent = true;
        response = rememberTrace(await memberFetch((url, init) => this.doFetch(url, init), this.url, path, request), parent, this.#key);
        if (response.ok && !opts.raw && response.status !== 204) {
          jsonBody = await response.text();
        }
        result = { response };
      } catch (error) {
        const callerAbort = opts.signal?.aborted && Object.is(error, opts.signal.reason);
        if (error instanceof MemberAddressError && !callerAbort) throw hideErrorCredentials(error, this.#key, MemberAddressError);
        const safe = callerAbort ? error : hideErrorCredentials(error, this.#key, AgentHostError);
        result = { error: callerAbort || safe instanceof AgentHostError ? safe : withTrace(safe, responseTraceId(response) ?? sentTraceId(parent)) };
      }
      const next = await transition(current, result);
      if (next.state === 'stopped') throw next.error;
      if (next.state === 'refused') throw await refused(next.response);
      if (next.state === 'waitingToRetry') {
        const { failure } = next;
        const response = 'response' in failure ? failure.response : undefined;
        last = 'error' in failure ? failure.error : await refused(failure.response, true);
        await clock.sleep(backoff(current.attempt, response), signal).catch(stop);
        continue;
      }
      let value: unknown;
      try {
        value = jsonBody !== undefined ? parseApiJson(jsonBody, this.#key) : opts.raw ? next.response : null;
      } catch (error) {
        throw withTrace(error, responseTraceId(next.response));
      }
      if (timeoutAt !== undefined && clock.now() >= timeoutAt) expire();
      if (signal?.aborted) stop(signal.reason, responseTraceId(next.response));
      return (!opts.raw && MESSAGE_RECORD_PATH.test(path) ? hideRecordFailure(value, this.#key) : value) as T;
    }
  }

  private wakeAgent(id: string, opts: { wait: 0 }): Promise<WakeStarted>;
  private wakeAgent(id: string): Promise<Agent & { resumed?: boolean | null }>;
  private async wakeAgent(id: string, opts?: { wait: 0 }) {
    if (arguments.length === 1) return this.request('POST', `/v1/agents/${seg(id)}/wake`);
    if (opts?.wait !== 0) throw new AgentHostError(400, 'bad_request', 'Set wait to 0, or leave it out.');
    const reply = await this.request<{ stage?: unknown; resumed?: unknown } | null>('POST', `/v1/agents/${seg(id)}/wake`, { wait: 0 }, { retry: false });
    const stage = reply?.stage;
    if (stage === 'awake' && reply?.resumed === false) return reply;
    if ((stage === 'joined' || stage === 'resuming' || stage === 'starting') && reply?.resumed === null) return reply;
    throw new AgentHostError(502, 'immediate_wake_unsupported',
      'The server does not support an immediate wake. A normal wake may already have run and been billed.');
  }

  private async changeConversation(agentId: string, conversationId: string, edit: { title?: string; pinned?: boolean; done?: boolean }) {
    const response = await this.request<Response>('PATCH', `/v1/agents/${seg(agentId)}/conversations/${seg(conversationId)}`, edit, { raw: true });
    if (response.status === 204) return null;
    const detail = await response.json().catch(() => null) as { conversation: Conversation; messages: Message[] };
    return changed(detail, conversationId, edit.pinned, edit.done);
  }

  readonly agents = {
    list: async (opts?: { teamRefusal?: boolean }) =>
      (await this.request<{ agents: Agent[] }>('GET', '/v1/agents', undefined, { teamRefusal: opts?.teamRefusal })).agents,
    get: (id: string) => this.request<Agent>('GET', `/v1/agents/${seg(id)}`),
    telemetry: (id: string, hours?: number) => this.request<AgentTelemetryHistory>('GET', `/v1/agents/${seg(id)}/telemetry${q({ hours })}`),
    setTelemetry: (id: string, on: boolean | null) => this.request<AgentTelemetry>('PUT', `/v1/agents/${seg(id)}/telemetry`, { on }),
    listApprovalRules: (id: string) => this.request<{ rules: ApprovalRule[] }>('GET', `/v1/agents/${seg(id)}/approval-rules`),
    /** Removes the rule from a signed-in member session. Returns null even if the rule was already absent. */
    deleteApprovalRule: async (id: string, toolKey: string) => {
      if (typeof toolKey !== 'string' || !/^[A-Za-z][A-Za-z0-9_.-]{0,63}$/.test(toolKey))
        throw new AgentHostError(400, 'bad_request', 'Give a valid tool key.');
      return this.request<null>('DELETE', `/v1/agents/${seg(id)}/approval-rules/${seg(toolKey)}`);
    },
    getApprovalPolicy: (id: string) => this.request<ApprovalPolicy>('GET', `/v1/agents/${seg(id)}/approval-policy`),
    /** Changes the mode from a signed-in member session. Set confirmBypass only after the member reads the bypass warning. */
    setApprovalPolicy: (id: string, input: { mode: ApprovalMode; confirmBypass?: boolean }) =>
      this.request<ApprovalPolicy>('PUT', `/v1/agents/${seg(id)}/approval-policy`, input),
    /**
     * Creates one agent. Retries reuse the call's idempotency key: idempotencyKey when given, else a new one.
     * Within a day the same key and input return the first agent, and a different input is refused.
     */
    create: (input: CreateAgent, opts: { idempotencyKey?: string } = {}) =>
      this.request<Agent>('POST', '/v1/agents', input, { headers: { 'Idempotency-Key': opts.idempotencyKey ?? crypto.randomUUID() } }),
    /** Creates up to 50 agents in one call; one that is refused does not stop the others. */
    createMany: async (inputs: CreateAgent[]) => (await this.request<{ results: BatchResult[] }>('POST', '/v1/agents/batch', { agents: inputs })).results,
    /** Updates agent settings. Writing tokenCap resets usage. A model change restarts an awake, idle agent. */
    update: (id: string, input: { lightSleepSeconds?: number; deepSleepSeconds?: number; crewAwakeLimitSeconds?: number; model?: string; tokenCap?: number | null; look?: HoppyLook | null }) => this.request<Agent>('PATCH', `/v1/agents/${seg(id)}`, input),
    rename: (id: string, name: string) => this.request<Agent>('PATCH', `/v1/agents/${seg(id)}`, { name }),
    /**
     * Sets the look of a Hoppy, or clears it with null. The look replaces the whole stored look. Throws look_not_saved
     * when the answer does not carry the look that was sent, as an older Brain answers 200 and ignores it.
     */
    look: async (id: string, look: HoppyLook | null) => {
      const agent = await this.request<Agent>('PATCH', `/v1/agents/${seg(id)}`, { look });
      const sent = look && Object.keys(look).length ? look : null;
      const kept = agent.look ?? null;
      const same = sent === null ? kept === null : kept !== null && Object.keys(sent).length === Object.keys(kept).length &&
        (Object.keys(sent) as (keyof HoppyLook)[]).every((key) => kept[key] === sent[key]);
      if (!('look' in agent) || !same) throw new AgentHostError(502, 'look_not_saved', 'The service did not save the look. It may be an older version.');
      return agent;
    },
    delete: (id: string) => this.request<null>('DELETE', `/v1/agents/${seg(id)}`),
    /**
     * Wakes an agent. With { wait: 0 } the Brain answers at once: stage awake when the agent runs, else the stage of
     * the wake under way. Any other second argument is refused with bad_request before a request.
     * Use `wait: 0` only with a Brain that supports it because an older Brain runs a normal billed wake.
     */
    wake: this.wakeAgent.bind(this),
    sleep: (id: string, stage: 'light' | 'deep' = 'light') => this.request<Agent & { sleepFinished?: boolean }>('POST', `/v1/agents/${seg(id)}/sleep`, { stage }),
    restart: (id: string) => this.request<Agent>('POST', `/v1/agents/${seg(id)}/restart`),
    /** Renews a 30-second screen hold for a signed-in member. Returns 409 when the agent has no machine. */
    screenHold: (id: string, on: boolean, confirm = false) => this.request<ScreenHold>('POST', `/v1/agents/${seg(id)}/screen/hold`, { on, ...(on && confirm ? { confirm } : {}) }, { timeout: 10 }),
    /** Reads a signed-in member's browser control URL and refreshes its idle timer. Keep the URL in memory. */
    browserLive: (id: string, tracked = false) => this.request<unknown>('GET', `/v1/agents/${seg(id)}/browser/live`, undefined, { timeout: 10, retry: false, headers: tracked ? { Accept: 'application/json; view=tracked' } : undefined }),
    /** Changes machine size while preserving /data. Applies once idle or on the next wake. */
    resize: (id: string, size: { cpus?: number; memoryMb?: number; diskMb?: number }) => this.request<Resized>('POST', `/v1/agents/${seg(id)}/resize`, size),
    redeploy: (id: string, image?: string, ifIdle?: boolean) => this.request<Agent>('POST', `/v1/agents/${seg(id)}/redeploy`, { ...(image ? { image } : {}), ...(ifIdle === undefined ? {} : { ifIdle }) }),
    exec: (id: string, command: string) => this.request<ExecResult>('POST', `/v1/agents/${seg(id)}/exec`, { command }),
    computer: (id: string, enabled: boolean) => this.request<{ enabled: boolean }>('PUT', `/v1/agents/${seg(id)}/computer`, { enabled }),
    computerState: (id: string) => this.request<ComputerUse>('GET', `/v1/agents/${seg(id)}/computer`),
    /** Opens a desktop viewer as a signed-in member for 1 to 240 minutes (60 by default). Control is opt-in and the member waits for wake if needed. API keys receive 403 key_viewer_not_allowed. Keep the URL in memory. */
    screen: (id: string, opts: { minutes?: number; control?: boolean } = {}) =>
      this.request<{ url: string; control: boolean; minutes: number }>('POST', `/v1/agents/${seg(id)}/screen`, opts, { timeout: 180 }),
    /**
     * Gives a signed-in member a link that lets anyone holding it watch and control the desktop until expiry.
     * API keys receive 403 key_viewer_not_allowed. Keep the URL in memory.
     */
    takeover: (id: string, opts: { minutes?: number } = {}) => this.request<{ url: string; minutes: number }>('POST', `/v1/agents/${seg(id)}/takeover`, opts),
    browser: {
      status: (id: string) => this.request<BrowserStatus>('GET', `/v1/agents/${seg(id)}/browser/status`),
      /** Refresh the idle timer and read the live view address as a signed-in member. API keys get 403 session_required. */
      live: (id: string) => this.request<{ url: string }>('GET', `/v1/agents/${seg(id)}/browser/live`),
      /** Wake if needed, then start or reuse a paid browser session as a signed-in member. Keep the view URL in memory. */
      start: (id: string, signal?: AbortSignal, tracked = false) =>
        this.request<{ url: string; viewId?: string }>('POST', `/v1/agents/${seg(id)}/browser/live`, undefined, {
          timeout: 210, retry: false, signal, headers: tracked ? { Accept: 'application/json; view=tracked' } : undefined,
        }),
      close: (id: string, viewId: string) =>
        this.request<void>('DELETE', `/v1/agents/${seg(id)}/browser/live?viewId=${seg(viewId)}`),
    },
    team: {
      /** Passive roster read with read scope. Preview fields depend on access. */
      list: async (id: string): Promise<TeamList> => {
        const result = await this.request<TeamList>('GET', `/v1/agents/${seg(id)}/crew`);
        return { ...result, sessions: result.sessions.map(this.cleanTeamSession) };
      },
      /** Requires agents scope and secrets scope if the Hoppy holds secret settings. */
      start: (id: string, body: TeamStart) =>
        this.request<TeamSession>('POST', `/v1/agents/${seg(id)}/crew`, body).then(this.cleanTeamSession),
      /** Passive read with agents scope and secrets scope if the Hoppy holds secret settings. */
      messages: async (id: string, chatId: string, opts: { deadline?: number; signal?: AbortSignal; retry?: boolean } = {}): Promise<TeamMessages> => {
        const result = await this.request<TeamMessages>('GET', `/v1/agents/${seg(id)}/crew/${seg(chatId)}/messages`, undefined, opts);
        return { ...result, messages: result.messages.map(this.cleanTeamText) };
      },
      /** Requires agents scope and secrets scope if the Hoppy holds secret settings. */
      send: (id: string, chatId: string, text: string) =>
        this.request<TeamMemberMessage>('POST', `/v1/agents/${seg(id)}/crew/${seg(chatId)}/messages`, { text }).then(this.cleanTeamText),
      /** Passive read with agents scope and secrets scope if the Hoppy holds secret settings. */
      screen: async (id: string, chatId: string): Promise<TeamScreen> => {
        const result = await this.request<TeamScreen>('GET', `/v1/agents/${seg(id)}/crew/${seg(chatId)}/screen`);
        return 'text' in result ? this.cleanTeamText(result) : result;
      },
      /** Requires agents scope. Preview fields depend on access. */
      stop: (id: string, chatId: string) =>
        this.request<TeamSession>('POST', `/v1/agents/${seg(id)}/crew/${seg(chatId)}/stop`).then(this.cleanTeamSession),
    },
    /**
     * Sends a message and waits for a reply. Reuse messageId for safe retries.
     * Aborting leaves the message running. A failed reply throws message_failed.
     */
    chat: async (
      id: string,
      message: string,
      opts: { conversationId?: string; messageId?: string; source?: string; files?: { name: string; data: Uint8Array }[]; signal?: AbortSignal } = {}
    ): Promise<ChatReply> => {
      const messageId = opts.messageId || crypto.randomUUID();
      const body = chatBody(message, opts);
      let r: MessageRecord;
      try {
        r = await this.request<MessageRecord>('POST', `/v1/agents/${seg(id)}/chat`, { ...body, wait: 30, messageId }, { retry: true, signal: opts.signal });
      } catch (e) {
        if (!(e instanceof AgentHostError)) throw e;
        if (!inProgress(e)) throw withChatModelConflict(e, messageId, body.conversationId, this.#key);
        r = { messageId, status: 'running', response: null };
      }
      if (isActiveSavedStatus(r.status)) {
        try {
          r = await this.live(id, { messageId, signal: opts.signal }).final();
        } catch (e) {
          if (!(e instanceof EventsNotServed)) throw e instanceof StreamError ? new AgentHostError(e.status, e.code, errorWords(e), undefined, e.retryAfter, e.traceId) : e;
          for (;;) {
            r = await this.request<MessageRecord>('GET', `/v1/agents/${seg(id)}/chat/${seg(messageId)}`, undefined, { retry: true, signal: opts.signal });
            if (!isActiveSavedStatus(r.status)) break;
            await this.clock.sleep(CHECK_MS, opts.signal);
          }
        }
      }
      if (r.status === 'failed') throw new AgentHostError(200, 'message_failed', r.error ?? r.response ?? 'the agent failed to answer', undefined, null, undefined, this.#key);
      return { messageId: r.messageId, response: r.response ?? '', ...(r.layout === undefined ? {} : { layout: r.layout }), files: (r.files ?? []) as ProducedFile[], ...(r.filesUnavailable === true ? { filesUnavailable: true } : {}), ...(opts.conversationId ? { conversationId: opts.conversationId } : {}) };
    },
    /** Uploads one picture, at most 8,000,000 bytes, for a chat message. Name the returned id in the pictures option of send. Only a 201 answer counts. */
    uploadPicture: async (agentId: string, bytes: Uint8Array, opts: { signal?: AbortSignal } = {}) => {
      const response = await this.request<Response>('POST', `/v1/agents/${seg(agentId)}/pictures`, bytes, { contentType: 'application/octet-stream', raw: true, signal: opts.signal });
      if (response.status !== 201) {
        void response.body?.cancel().catch(() => {});
        throw new AgentHostError(502, 'bad_answer', 'the answer was not a saved picture', undefined, null, responseTraceId(response), this.#key);
      }
      return parseApiJson<ChatPicture>(await response.text(), this.#key);
    },
    /** The saved JPEG of a picture on a message the caller can read. At most 262,144 bytes, read as they stream. Only a 200 answer with JPEG bytes counts. */
    picture: async (agentId: string, pictureId: string, opts: { signal?: AbortSignal } = {}) =>
      readPicture(await this.request<Response>('GET', `/v1/agents/${seg(agentId)}/pictures/${seg(pictureId)}`, undefined, { raw: true, signal: opts.signal }), opts.signal),
    replyFileTicket: (agentId: string, messageId: string, fileId: string) =>
      this.request<StreamTicket>('POST', `/v1/agents/${seg(agentId)}/chat/${seg(messageId)}/files/ticket`, { fileId }, { timeout: 120 }),

    /** Returns a lazy live reader. Iterate updates or call final() for the saved reply. */
    stream: (
      id: string,
      message: string,
      opts: { conversationId?: string; messageId?: string; source?: string; files?: { name: string; data: Uint8Array }[]; signal?: AbortSignal } = {}
    ): LiveReader => this.live(id, { messageId: opts.messageId, signal: opts.signal, send: chatBody(message, opts) }),
    /** Follows an existing message from the start, after a <job>@<seq> cursor, or from a snapshot. */
    attach: (id: string, messageId: string, opts: Pick<LiveOptions, 'after' | 'snapshot' | 'signal' | 'onActive'> = {}): LiveReader =>
      this.live(id, { messageId, after: opts.after, snapshot: opts.snapshot, signal: opts.signal, onActive: opts.onActive }),
    /**
     * Waits up to wait seconds (0 by default). With expectedChatInstance (the instance of a direct chat detail, as the exact string)
     * it sends the guarded picture form, which needs conversationId and refuses retryOf. A key with the value undefined throws TypeError.
     * Pictures without the key are the old unguarded form. Hoppy always passes the instance. A changed chat answers 409 chat_changed.
     * On Brain, retryOf requires the latest failed reply and uses messageId as the idempotency key. */
    send: async (
      id: string,
      message: string,
      opts: { conversationId?: string; messageId?: string; source?: string; wait?: number; runId?: string; retryOf?: ChatRetry; model?: string; files?: { name: string; data: Uint8Array }[]; pictures?: string[]; expectedChatInstance?: string } = {}
    ): Promise<MessageStatus> => {
      const messageId = opts.messageId || crypto.randomUUID();
      const body = chatBody(message, opts);
      try {
        return await this.request<MessageStatus>(
          'POST',
          `/v1/agents/${seg(id)}/chat`,
          { ...body, wait: opts.wait ?? 0, messageId, ...(opts.retryOf ? { retryOf: opts.retryOf } : {}), ...(opts.pictures?.length ? { pictures: opts.pictures } : {}) },
          { retry: true, ...(opts.retryOf ? { headers: { 'Idempotency-Key': messageId } } : {}), ...(opts.wait ? { timeout: Math.max(this.timeout, opts.wait + 30) } : {}) }
        );
      } catch (e) {
        if (!(e instanceof AgentHostError)) throw e;
        if (!inProgress(e)) throw withChatModelConflict(e, messageId, body.conversationId, this.#key);
        return { messageId, status: 'running', response: null, error: null, reason: null, files: [] };
      }
    },
    /** Reads message status. A positive deadline in Unix milliseconds bounds all attempts and can be at most 2,147,483,647 ms away. */
    message: (id: string, messageId: string, opts: { timeout?: number; deadline?: number; signal?: AbortSignal } = {}) =>
      this.request<MessageStatus>('GET', `/v1/agents/${seg(id)}/chat/${seg(messageId)}`, undefined, opts),
    /** Follows message events until the outcome or an abort. Resume with lastEventId. There is no client timeout. */
    chatEvents: async (id: string, messageId: string, opts: { lastEventId?: string; signal?: AbortSignal } = {}): Promise<AsyncIterable<ChatEvent>> =>
      serverEvents(
        await this.request<Response>('GET', `/v1/agents/${seg(id)}/chat/${seg(messageId)}/events`, undefined, {
          raw: true,
          signal: opts.signal,
          timeout: null,
          headers: { Accept: 'text/event-stream', ...(opts.lastEventId ? { 'Last-Event-ID': opts.lastEventId } : {}) },
        }),
        this.#key, opts.signal,
      ),
    /** window: 'today' counts from the local midnight of the workspace's usage zone, which the brain picks; it cannot go with since. */
    usage: (id: string, opts: { days?: number; since?: string; window?: 'today' } = {}) =>
      this.request<AgentUsage>('GET', `/v1/agents/${seg(id)}/usage${q({ days: opts.days, since: opts.since, window: opts.window })}`),
    activity: async (id: string, limit?: number) => (await this.request<{ activity: Activity[] }>('GET', `/v1/agents/${seg(id)}/activity${q({ limit })}`)).activity,
    activityPage: (id: string, opts: { limit?: number; before?: string } = {}) =>
      this.request<{ activity: Activity[]; nextBefore: string | null }>('GET', `/v1/agents/${seg(id)}/activity${q({ limit: opts.limit, before: opts.before })}`),
    steps: async (id: string, messageId?: string, opts: { timeout?: number; signal?: AbortSignal } = {}) =>
      (await this.request<{ steps: Step[] }>('GET', `/v1/agents/${seg(id)}/steps${q({ message: messageId })}`, undefined, opts)).steps,
    /** The last lines of output. A line that the worker cut is joined, and credentials in it are hidden. */
    logs: async (id: string) => joinLogPage(await this.request<{ stdout: string; stderr: string }>('GET', `/v1/agents/${seg(id)}/logs`), this.#key),
    /**
     * Follows output until the host ends the stream or signal aborts. There is no client timeout.
     * A line that the worker cut comes as one row, with credentials in it hidden.
     */
    followLogs: async (id: string, opts: { signal?: AbortSignal } = {}): Promise<AsyncIterable<LogLine>> =>
      followBody<LogLine>(await this.request<Response>('GET', `/v1/agents/${seg(id)}/logs${q({ follow: '1' })}`, undefined, { raw: true, signal: opts.signal, timeout: null }), logRows, this.#key, { includeTail: true, signal: opts.signal }),
    stats: (id: string) => this.request<AgentStats>('GET', `/v1/agents/${seg(id)}/stats`),
    /**
     * Answers a live question with a member session. An expired question returns 409 question_not_pending.
     * Send choice for an Always allow option, using allow without input.
     */
    answer: async (id: string, messageId: string, questionId: string, decision: 'allow' | 'decline', input?: string, choice?: number) => {
      if (decision !== 'allow' && decision !== 'decline') throw new TypeError('decision must be allow or decline');
      if (input !== undefined && decision !== 'allow') throw new TypeError('input requires allow');
      if (input !== undefined) {
        if (choice !== undefined) throw new TypeError('A typed answer cannot include a choice.');
        return this.agents.answerInput(id, messageId, questionId, input);
      }
      return this.request<{ messageId: string; questionId: string }>('POST', `/v1/agents/${seg(id)}/chat/${seg(messageId)}/answer`, { questionId, decision, choice });
    },
    /** Sends text to a waiting input question. Returns only the IDs and hides server text on failure. */
    answerInput: async (id: string, messageId: string, questionId: string, input: string) => {
      if (typeof input !== 'string' || !input || input.length > 1024)
        throw new TypeError('Give a typed answer of 1 to 1024 characters.');
      try {
        const response = await this.request<Response>('POST', `/v1/agents/${seg(id)}/chat/${seg(messageId)}/answer`, { questionId, decision: 'allow', input }, { raw: true });
        const receipt = await response.json() as { messageId?: unknown; questionId?: unknown } | null;
        if (response.status !== 202 || receipt?.messageId !== messageId || receipt?.questionId !== questionId)
          throw new AgentHostError(502, 'bad_answer', 'Invalid answer receipt.');
        return { messageId, questionId };
      } catch (error) {
        const { status, code } = error instanceof AgentHostError ? error : { status: 0, code: undefined };
        if (status === 403) {
          if (code === 'session_required') throw new AgentHostError(status, code, 'Sign in to answer this question.');
          if (code === 'missing_scope') throw new AgentHostError(status, code, secretsRefusalWords('answer'));
          throw new AgentHostError(status, 'forbidden', 'Use a member session with permission to answer.');
        }
        if (status === 409 && code === 'question_not_pending') throw new AgentHostError(status, 'question_not_pending', 'Check the waiting question in Hoppy.');
        throw new AgentHostError(status, 'answer_failed', 'Could not confirm the answer. Check the message in Hoppy.');
      }
    },
    cancel: (id: string, messageId: string, runId?: string) =>
      this.request('POST', `/v1/agents/${seg(id)}/chat/${seg(messageId)}/cancel`, runId === undefined ? undefined : { runId }),
    /** Read, give or clear your own thumbs on a Hoppy reply. put refuses invalid feedback before sending it. */
    feedback: {
      get: (id: string, messageId: string) => this.request<Feedback>('GET', `/v1/agents/${seg(id)}/chat/${seg(messageId)}/feedback`),
      put: async (id: string, messageId: string, input: FeedbackInput) =>
        this.request<Feedback>('PUT', `/v1/agents/${seg(id)}/chat/${seg(messageId)}/feedback`, feedbackBody(input)),
      delete: (id: string, messageId: string) => this.request<null>('DELETE', `/v1/agents/${seg(id)}/chat/${seg(messageId)}/feedback`),
    },
    resume: (id: string, messageId: string, opts: { wait?: number } = {}) => this.request<MessageStatus & { queued?: true }>('POST', `/v1/agents/${seg(id)}/chat/${seg(messageId)}/resume${q({ wait: opts.wait ?? 0 })}`, undefined, { retry: true, ...(opts.wait ? { timeout: Math.max(this.timeout, opts.wait + 30) } : {}) }),
    env: {
      list: (id: string) => this.request<{ vars: { key: string; secret: boolean; value: string | null; updatedAt: string }[]; instructionsVersion?: string }>('GET', `/v1/agents/${seg(id)}/env`),
      /** Sets variables; apply restarts the agent so they take effect, once it is answering no message or at the latest at the answer's restartBy (its waitingForIdle says it waits). */
      set: (id: string, vars: Record<string, string>, { instructionsVersion, ...opts }: { secret?: boolean; apply?: boolean; instructionsVersion?: string } = {}) =>
        this.request('PUT', `/v1/agents/${seg(id)}/env${q({ instructionsVersion })}`, { vars, ...opts }),
      delete: (id: string, key: string, opts: { instructionsVersion?: string } = {}) =>
        this.request('DELETE', `/v1/agents/${seg(id)}/env/${seg(key)}${q({ instructionsVersion: opts.instructionsVersion })}`),
    },
  };

  readonly boss = {
    ask: (question: string, opts: { history?: BossLine[]; requestId?: string; generation?: number; plan?: true; timezone?: string; workflowsLocked?: boolean; workflowReviewId?: string; kind?: 'continue'; continuesRequestId?: string; language?: string } = {}, trace?: RequestTrace) => {
      const { history, requestId, generation, plan, timezone, workflowsLocked, workflowReviewId, kind, continuesRequestId, language } = opts;
      const headers = language ? { 'Accept-Language': language } : undefined;
      const send = () => this.request<BossReply>('POST', '/v1/guide', { messages: [...(history ?? []), { from: 'you', text: question }], requestId, generation, plan, timezone, workflowsLocked, workflowReviewId, kind, continuesRequestId }, { headers }, trace);
      return requestId !== undefined && (generation !== undefined || plan || workflowReviewId !== undefined || kind !== undefined || continuesRequestId !== undefined)
        ? this.bossPersonal(send) : send();
    },
    /** Reads a card without running it. Needs a signed-in member, or a terminal key that member allowed in the browser; other keys receive 403 session_required. */
    proposal: (id: string) => this.request<BossCardRead>('GET', `/v1/guide/proposals/${encodeURIComponent(id)}`),
    /**
     * This is the member's Allow: it runs the card as it was read (its revision and hash, and the typed name when the card asks for one).
     * For a member's own app: call it only for a choice that member made on this card, never for an agent's own request.
     * The brain takes it from a signed-in member's Hoppy pass, or a terminal key that member allowed in the browser; others receive 403 session_required.
     */
    allowProposal: (id: string, { revision, hash, typedName }: { revision: number; hash: string; typedName?: string }) =>
      this.request<{ id: string; receipts: BossCardReceipt[] }>('POST', `/v1/guide/proposals/${encodeURIComponent(id)}/run`, { revision, hash, typedName }),
    /** The member's Deny: the card is cancelled and nothing on it runs. */
    cancelProposal: (id: string) => this.request<null>('POST', `/v1/guide/proposals/${encodeURIComponent(id)}/cancel`),
    /** Personal history and notes require a verified member bearer in the client. */
    history: (opts: { cursor?: string; signal?: AbortSignal } = {}) =>
      this.bossPersonal(() => this.request<BossHistory>('GET', `/v1/guide/thread${q({ cursor: opts.cursor })}`, undefined, { signal: opts.signal })),
    /** Starts a new topic when the signed-in member chooses to leave a Billing topic. Keeps their saved chat. */
    switchTopic: (generation: number, topicVersion: number, opts: { signal?: AbortSignal } = {}) =>
      this.bossPersonal(() => this.request<{ generation: number; topic: BossTopic }>('POST', '/v1/guide/thread/switch-topic', { generation, topicVersion }, { signal: opts.signal })),
    /** Reads a turn's status and tool steps with the asking credential. Older Brains may return a history page. */
    progress: (requestId: string, opts: { signal?: AbortSignal } = {}) =>
      this.request<BossProgress | BossHistory>('GET', `/v1/guide/thread${q({ progress: requestId })}`, undefined, { signal: opts.signal }),
    /** Read, give or clear your own thumbs on a finished Boss answer. Requires a member session. */
    feedback: {
      get: (generation: number, requestId: string) =>
        this.bossPersonal(() => this.request<BossFeedback>('GET', `/v1/guide/turns/${seg(String(generation))}/${seg(requestId)}/feedback`)),
      put: (generation: number, requestId: string, input: FeedbackInput) =>
        this.bossPersonal(() => this.request<BossFeedback>('PUT', `/v1/guide/turns/${seg(String(generation))}/${seg(requestId)}/feedback`, feedbackBody(input))),
      delete: (generation: number, requestId: string) =>
        this.bossPersonal(() => this.request<null>('DELETE', `/v1/guide/turns/${seg(String(generation))}/${seg(requestId)}/feedback`)),
    },
    clearChat: () => this.bossPersonal(() => this.request<BossHistory>('DELETE', '/v1/guide/thread')),
    memory: () => this.bossPersonal(() => this.request<BossMemory>('GET', '/v1/guide/memory')),
    saveMemory: (note: string, revision: number, source?: { generation: number; requestId: string }) =>
      this.bossPersonal(() => this.request<BossMemory>('PUT', '/v1/guide/memory', { note, revision, ...source })),
    clearMemory: (revision: number) => this.bossPersonal(() => this.request<BossMemory>('DELETE', '/v1/guide/memory', { revision })),
  };

  private async bossPersonal<T>(request: () => Promise<T>): Promise<T> {
    if (!this.#key.startsWith('ses_') && !/^[\w-]+\.[\w-]+\.[\w-]*$/.test(this.#key))
      throw new AgentHostError(403, 'session_required', 'Open Boss with a verified member session.');
    return request();
  }

  readonly tickets = this.#work.tickets;
  readonly runs = this.#work.runs;
  readonly workflows = this.#work.workflows;
  readonly results = this.#work.results;
  readonly builds = this.#work.builds;
  readonly schedules = this.#work.schedules;
  readonly webhooks = this.#work.webhooks;
  readonly groups = this.#account.groups;
  readonly activity = this.#account.activity;
  readonly skills = this.#account.skills;
  readonly toolServers = this.#account.toolServers;
  readonly tools = this.#account.tools;
  readonly channels = this.#account.channels;
  readonly apps = this.#account.apps;
  readonly github = this.#account.github;
  readonly slack = this.#account.slack;
  readonly keys = this.#account.keys;
  readonly customers = this.#account.customers;
  readonly frontDoor = this.#account.frontDoor;
  readonly account = this.#account.account;

  readonly board = {
    list: (filters: { agentId?: string; status?: BoardStatus } = {}) =>
      this.filteredReply({ tasks: [boardFields] }, this.request<{ tasks: BoardTask[] }>('GET', `/v1/board/tasks${q(filters)}`)),
    create: (input: CreateBoardTask) =>
      this.filteredReply({ task: boardFields }, this.request<{ task: BoardTask }>('POST', '/v1/board/tasks', input)),
    update: (id: string, changes: UpdateBoardTask) =>
      this.filteredReply({ task: boardFields }, this.request<{ task: BoardTask }>('PATCH', `/v1/board/tasks/${seg(id)}`, changes)),
    delete: (id: string) => this.request<null>('DELETE', `/v1/board/tasks/${seg(id)}`),
  };

  readonly conversations = {
    /** The optional deadline uses Unix milliseconds and includes retries. */
    waitingQuestions: (opts: { limit?: number; cursor?: string; include?: 'replies'; agentId?: string; conversationId?: string } = {}, deadline?: number, signal?: AbortSignal) =>
      untilAbort(this.request<WaitingQuestions>('GET', `/v1/waiting-questions${q(opts)}`, undefined, { deadline, signal }), signal),
    /** The Hoppies where your own messages of the last 7 days failed or were stopped, newest first. */
    failedMessages: (opts: { limit?: number } = {}) => this.request<FailedMessages>('GET', `/v1/failed-messages${q(opts)}`),
    /** One page of what Hoppies said to each other, newest first; agentId keeps one Hoppy's messages. */
    teamThread: (opts: { agentId?: string; limit?: number; cursor?: string } = {}) =>
      this.request<TeamThread>('GET', `/v1/team-thread${q(opts)}`),
    /** Sends task to the lead Hoppy as the signed-in member's chat message, to work on with the other Hoppy. Needs a member session. */
    startTeamThread: (input: { leadAgentId: string; withAgentId: string; task: string }) =>
      this.request<TeamThreadStarted>('POST', '/v1/team-thread', input),
    search: async (query: string, opts: { limit?: number } = {}) =>
      (await this.request<{ hits: SearchHit[] }>('GET', `/v1/search${q({ q: query, limit: opts.limit })}`)).hits,
    list: async (agentId: string, limit?: number, order?: 'newest') =>
      (await this.request<{ conversations: Conversation[] }>('GET', `/v1/agents/${seg(agentId)}/conversations${q({ limit, order })}`)).conversations,
    get: (agentId: string, conversationId: string, limit?: number) =>
      this.request<{ conversation: Conversation; messages: Message[]; context?: unknown; outputs?: ProducedFile[] }>(
        'GET',
        `/v1/agents/${seg(agentId)}/conversations/${seg(conversationId)}${q({ limit })}`
      ),
    /** Sets a single-line name of 1 to 80 characters. Returns detail or null when only the edit is confirmed. */
    rename: (agentId: string, conversationId: string, title: string) =>
      this.changeConversation(agentId, conversationId, { title }),
    pin: (agentId: string, conversationId: string, pinned = true) =>
      this.changeConversation(agentId, conversationId, { pinned }),
    done: (agentId: string, conversationId: string, done = true) =>
      this.changeConversation(agentId, conversationId, { done }),
    markRead: async (agentId: string, conversationId: string): Promise<void> => {
      await this.request<void>('POST', `/v1/agents/${seg(agentId)}/conversations/${seg(conversationId)}/read`);
    },
    /**
     * Deletes the stored conversation and messages. Harness sessions and files remain on disk.
     * A running message causes a 409 conversation_busy refusal.
     */
    delete: (agentId: string, conversationId: string) =>
      this.request<null>('DELETE', `/v1/agents/${seg(agentId)}/conversations/${seg(conversationId)}`),
  };

  readonly files = {
    all: (opts: { limit?: number } = {}) => this.request<{ files: AccountFile[] }>('GET', `/v1/account/files${q(opts)}`),
    /** Opens one file or folder response. Use preview for bytes shown on the page. */
    open: async (agentId: string, path: string, { fileRef, preview }: { fileRef?: string; preview?: boolean } = {}) => {
      const at = fileRef === undefined ? { path } : { fileRef };
      const res = await this.request<Response>('GET', `/v1/agents/${seg(agentId)}/files${q({ ...at, preview: preview ? 1 : undefined })}`, undefined, { raw: true });
      if (preview && !isListing(res)) {
        const checked = res.headers.get('X-File-Preview');
        if (checked !== 'clean' && checked !== 'redacted') {
          await res.body?.cancel().catch(() => {});
          throw new AgentHostError(503, 'file_preview_unavailable', 'This file could not be checked for hidden secrets.');
        }
      }
      return res;
    },
    /** A folder's entries; throws FileKindError (is_a_file) for a file, without reading its bytes. */
    list: async (agentId: string, path = '/data') => {
      const res = await this.files.open(agentId, path);
      if (isListing(res)) return ((await res.json()) as { entries: FileEntry[] }).entries;
      await res.body?.cancel().catch(() => {});
      throw new FileKindError('is_a_file', path);
    },
    /** A file's bytes; throws FileKindError (is_a_folder) for a folder. */
    read: async (agentId: string, path: string, opts: { fileRef?: string; preview?: boolean } = {}) => {
      const res = await this.files.open(agentId, path, opts);
      if (!isListing(res)) return new Uint8Array(await res.arrayBuffer());
      await res.body?.cancel().catch(() => {});
      throw new FileKindError('is_a_folder', path);
    },
    get: async (agentId: string, path: string, opts: { fileRef?: string; preview?: boolean } = {}): Promise<FileView> => {
      const res = await this.files.open(agentId, path, opts);
      if (isListing(res)) return { kind: 'folder', path, entries: ((await res.json()) as { entries: FileEntry[] }).entries };
      const contentType = res.headers.get('content-type') ?? 'application/octet-stream';
      return { kind: 'file', path, bytes: new Uint8Array(await res.arrayBuffer()), contentType };
    },
    /** Writes up to 100 MB (104,857,600 bytes). A size refusal leaves the existing file unchanged. Use ifMtime for a conditional write, or 0 to create only. A stale revision returns 409 file_changed. */
    write: (agentId: string, path: string, data: Uint8Array | string, opts: { ifMtime?: number; editor?: boolean; revision?: string } = {}) =>
      this.request<{ path: string; size: number; mtime?: number; revision?: string }>(
        'PUT',
        `/v1/agents/${seg(agentId)}/files${q({ path, ifMtime: opts.ifMtime, editor: opts.editor ? 1 : undefined, revision: opts.revision })}`,
        typeof data === 'string' ? new TextEncoder().encode(data) : data
      ),
    delete: (agentId: string, path: string) => this.request<null>('DELETE', `/v1/agents/${seg(agentId)}/files${q({ path })}`),
    mkdir: (agentId: string, path: string) => this.request<{ path: string }>('POST', `/v1/agents/${seg(agentId)}/files/mkdir`, { path }),
    move: (agentId: string, from: string, to: string) => this.request<{ from: string; to: string }>('POST', `/v1/agents/${seg(agentId)}/files/move`, { from, to }),
    /** Makes a public link for the current version of an existing file. */
    share: (agentId: string, path: string, ttlSeconds?: number) =>
      this.request<{ id: string; url: string; path: string; createdAt: string; expiresAt: string; downloads: number }>('POST', `/v1/agents/${seg(agentId)}/shares`, {
        path,
        ...(ttlSeconds ? { ttlSeconds } : {}),
      }),
    shares: async (agentId: string) => (await this.request<{ shares: Share[] }>('GET', `/v1/agents/${seg(agentId)}/shares`)).shares,
    unshare: (agentId: string, share: string) => this.request<null>('DELETE', `/v1/agents/${seg(agentId)}/shares/${seg(share)}`),
  };


  /** Harness catalogue with available plan kinds and the minimum memory in MB when listed. */
  harnesses = async (opts?: { retry: boolean }) =>
    (await this.request<{ harnesses: (Record<string, unknown> & { minMemoryMb?: number; plans?: string[] })[] }>('GET', '/v1/harnesses', undefined, opts)).harnesses;
  models = async () => (await this.request<{ models: Record<string, unknown>[] }>('GET', '/v1/models')).models;
  /** The account's model calls per day and per agent over the last days (30 by default). */
  usage = (days?: number) => this.request<Usage>('GET', `/v1/usage${q({ days })}`);
  me = Object.assign(() => this.request<Caller>('GET', '/v1/me'), {
    setStatus: (state: 'active' | 'away', text: string | null) => this.request<MemberStatus>('PUT', '/v1/me/status', { state, text }),
  });

  private workflowLive(id: string, opts: Pick<LiveOptions, 'messageId' | 'send' | 'signal'>): LiveReader {
    return this.live(id, { ...opts, chatPath: `/v1/workflows/${seg(id)}/builder/messages` });
  }

  private live(id: string, opts: Pick<LiveOptions, 'messageId' | 'send' | 'after' | 'snapshot' | 'signal' | 'chatPath' | 'onActive'>): LiveReader {
    return new LiveReader({
      ...opts,
      baseUrl: this.url,
      agentId: id,
      client: this.client,
      fetch: this.doFetch,
      clock: this.clock,
      headers: { Authorization: `Bearer ${this.#key}`, 'User-Agent': `agent-host-typescript/${VERSION}` },
    });
  }

  /** Awake time per agent over the last days. */
  computeUsage = (days = 30, agentId?: string) => this.request<Record<string, unknown>>('GET', `/v1/usage/compute${q({ days, agentId })}`);
  /** Bytes each agent's machines sent in a UTC month (YYYY-MM, this one by default). */
  trafficUsage = (month?: string, agentId?: string) => this.request<Record<string, unknown>>('GET', `/v1/usage/traffic${q({ month, agentId })}`);
}
