import { secretsRefusalWords } from './secretsrefusal.js';
import { untilAbort } from './abort.js';
                                                                                           
                                                                                                                  
import {                                  EventsNotServed,                   LiveReader, MemberAddressError,                     RequestTrace, StreamError, VERSION, errorWords, hideErrorCredentials, hideRecordFailure, inProgress, isConnectorRequest, memberFetch, rememberTrace, requestLabel, responseTraceId, retryAfterOf, sentTraceId, traceHeaders, withChatModelConflict, withTrace } from './stream.js';
import { TEAM_REFUSAL_CODES, isActiveSavedStatus } from './rules.js';
                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             
import {             realClock, AgentHostError, CHECK_MS, FILE_UPLOAD_PATH, FILE_UPLOAD_TOO_BIG, FileKindError,             MESSAGE_RECORD_PATH,                  backoff, changed, chatBody, checkFileUploadSize, feedbackBody, followBody, guardBossFeedback, hideTeamCredentials, isListing, joinLogPage, lasting, logRows, parseApiJson, plainRefusal, q, readPicture, seg, selectReadFields, serverEvents, teamOutput } from './wire.js';
import { workApi } from './workapi.js';
import { accountApi } from './accountapi.js';
export { creditPurchaseAmount, creditPurchaseId } from './creditpurchase.js';
                                                                                                                                                           
                                                                                                                            
export * from './workflows.js';
export { LASTING_503 } from './rules.js';
export { CALL_TRIES, DIALS_BEFORE_READ, EVENTS_NEVER_SERVED, EventsNotServed, fold, HEARTBEAT_DEAD_MS, isRestarted, LiveReader, MAX_RETRY_AFTER, newTurn, noCapacity, REDIAL_MS, sendBody, StreamError } from './stream.js';
                                                                                                                                                                                           
export { AGENT_MESSAGE_WAIT_DEFAULT, AGENT_MESSAGE_WAIT_MAX, AgentMessages, AgentMessagesError } from './messages.js';
                                                                                                       

export * from './types.js';
export { AgentHostError, FEEDBACK_REASONS, FILE_UPLOAD_MAX_BYTES, FileKindError, checkFileUploadSize, connectorResponseValue, feedbackProblem, hideMemberKeys, hideTeamCredentials, selectReadFields, teamOutput, verifyWebhook } from './wire.js';
                                           
export { newChatRunId, readHoppyTrace } from './wire.js';
export { VERSION };
export { notServed, ifServed } from './notserved.js';
export { Hoppy as AgentHost };

const boardFields = {
  id: true, title: true, status: true, owner: { agentId: true, name: true, helper: true },
  resultUrl: true, conversationId: true, conversationNumber: true, createdBy: { kind: true, agentId: true },
  createdAt: true, updatedAt: true, version: true,
}         ;

                                       

/**
 * Options for AgentHost. clock replaces the SDK's own reading of the time and its waits (retry
 * backoff, polling, the request timeout, stream redials, the heartbeat deadline); it defaults to
 * Date.now and setTimeout. Tests hand in a clock they advance by hand.
 */
                                
               
                  
                       
                   
                      
                
  

                                            

export const DEFAULT_API_URL = 'https://agents-brain-dev.hopscotchlabs.ai';

export const DEFAULT_TIMEOUT = 120;
export const DEFAULT_MAX_RETRIES = 3;
export const MAX_TIMER_MS = 2_147_483_647;

export class Hoppy {
           url        ;
           #key        ;
                   doFetch              ;
                   timeout        ;
                   maxRetries        ;
                   clock       ;
                   client            ;
           #inner        = {
    key: () => this.#key,
    timeout: () => this.timeout,
    clock: () => this.clock,
    connectorReply: (fields, response) => this.filteredReply(fields, response),
    workflowLive: (id, opts) => this.workflowLive(id, opts),
  };
           #work = workApi.call(this, this.#inner);
           #account = accountApi.call(this, this.#inner);

  constructor(options               = {}, client             = 'sdk-ts') {
    const key = options.apiKey ?? (globalThis     
                                                             
     ).process?.env?.HOPPY_API_KEY;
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

          teamCredentials(text         )         {
    return hideTeamCredentials(String(text), this.#key);
  }

          async filteredReply   (fields            , response            )             {
    const value = await response;
    return value === null ? value : selectReadFields(fields, value, text => this.teamCredentials(text))     ;
  }

          cleanTeamText =                             (value   )    =>
    ({ ...value, text: teamOutput(this.teamCredentials(value.text)) });

          cleanTeamSession = (session             )              => {
    const clean = { ...session };
    if (clean.lastMessage) clean.lastMessage = this.cleanTeamText(clean.lastMessage);
    return clean;
  };

  /**
   * Returns JSON or a raw response. One timeout or absolute deadline covers all attempts.
   * GET, HEAD and requests with an idempotency key retry by default. A timeout during
   * backoff marks the last error as timedOut.
   */
  async request             (
    method        ,
    path        ,
    body          ,
    opts                                                                                                                                                                                      = {},
    trace               ,
  )             {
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
                                                                                                                                    
    // Bound a failed attempt’s body read even when the caller set no timeout.
    const RETRIED_BODY_MS = 3000;
    const bodyWithin = async (res          , ms        )                       => {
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
        return JSON.parse(text + decoder.decode())               ;
      } catch {
        return null;
      }
    };
    const refused = async (res          , retried = false) => {
      const err = (retried ? await bodyWithin(res, RETRIED_BODY_MS) : await res.json().catch(() => null))               ;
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
    let last         ;
    const stop = (e         , traceId = sentTraceId(parent))        => {
      if (!sent || opts.signal?.aborted) throw e;
      if (!deadline?.signal.aborted || !last || typeof last !== 'object') throw withTrace(e, traceId);
      (last                          ).timedOut = true;
      throw last;
    };
                                                                     
                        
                                                           
                                                 
                                                
                                             
    const transition = async ({ attempt }                     , result               )                         => {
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
      const request              = {
        method,
        headers: traceHeaders({
          Authorization: `Bearer ${this.#key}`,
          'User-Agent': `agent-host-typescript/${VERSION}`,
          ...(body === undefined ? {} : { 'Content-Type': opts.contentType ?? (isBytes ? 'application/octet-stream' : 'application/json') }),
          ...headers,
        }, this.client, parent),
        body: body === undefined ? undefined : isBytes ? (body            ) : JSON.stringify(body),
        ...(signal ? { signal } : {}),
      };
      if (timeoutAt !== undefined && clock.now() >= timeoutAt) expire();
      if (signal?.aborted) stop(signal.reason);
      let result               ;
      let jsonBody                    ;
      let response                      ;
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
      let value         ;
      try {
        value = jsonBody !== undefined ? parseApiJson(jsonBody, this.#key) : opts.raw ? next.response : null;
      } catch (error) {
        throw withTrace(error, responseTraceId(next.response));
      }
      if (timeoutAt !== undefined && clock.now() >= timeoutAt) expire();
      if (signal?.aborted) stop(signal.reason, responseTraceId(next.response));
      return (!opts.raw && MESSAGE_RECORD_PATH.test(path) ? hideRecordFailure(value, this.#key) : value)     ;
    }
  }

                                                                         
                                                                               
          async wakeAgent(id        , opts              ) {
    if (arguments.length === 1) return this.request('POST', `/v1/agents/${seg(id)}/wake`);
    if (opts?.wait !== 0) throw new AgentHostError(400, 'bad_request', 'Set wait to 0, or leave it out.');
    const reply = await this.request                                               ('POST', `/v1/agents/${seg(id)}/wake`, { wait: 0 }, { retry: false });
    const stage = reply?.stage;
    if (stage === 'awake' && reply?.resumed === false) return reply;
    if ((stage === 'joined' || stage === 'resuming' || stage === 'starting') && reply?.resumed === null) return reply;
    throw new AgentHostError(502, 'immediate_wake_unsupported',
      'The server does not support an immediate wake. A normal wake may already have run and been billed.');
  }

          async changeConversation(agentId        , conversationId        , edit                                                      ) {
    const response = await this.request          ('PATCH', `/v1/agents/${seg(agentId)}/conversations/${seg(conversationId)}`, edit, { raw: true });
    if (response.status === 204) return null;
    const detail = await response.json().catch(() => null)                                                       ;
    return changed(detail, conversationId, edit.pinned, edit.done);
  }

           agents = {
    list: async (opts                            ) =>
      (await this.request                     ('GET', '/v1/agents', undefined, { teamRefusal: opts?.teamRefusal })).agents,
    get: (id        ) => this.request       ('GET', `/v1/agents/${seg(id)}`),
    telemetry: (id        , hours         ) => this.request                       ('GET', `/v1/agents/${seg(id)}/telemetry${q({ hours })}`),
    setTelemetry: (id        , on                ) => this.request                ('PUT', `/v1/agents/${seg(id)}/telemetry`, { on }),
    listApprovalRules: (id        ) => this.request                           ('GET', `/v1/agents/${seg(id)}/approval-rules`),
    /** Removes the rule from a signed-in member session. Returns null even if the rule was already absent. */
    deleteApprovalRule: async (id        , toolKey        ) => {
      if (typeof toolKey !== 'string' || !/^[A-Za-z][A-Za-z0-9_.-]{0,63}$/.test(toolKey))
        throw new AgentHostError(400, 'bad_request', 'Give a valid tool key.');
      return this.request      ('DELETE', `/v1/agents/${seg(id)}/approval-rules/${seg(toolKey)}`);
    },
    getApprovalPolicy: (id        ) => this.request                ('GET', `/v1/agents/${seg(id)}/approval-policy`),
    /** Changes the mode from a signed-in member session. Set confirmBypass only after the member reads the bypass warning. */
    setApprovalPolicy: (id        , input                                                 ) =>
      this.request                ('PUT', `/v1/agents/${seg(id)}/approval-policy`, input),
    /**
     * Creates one agent. Retries reuse the call's idempotency key: idempotencyKey when given, else a new one.
     * Within a day the same key and input return the first agent, and a different input is refused.
     */
    create: (input             , opts                              = {}) =>
      this.request       ('POST', '/v1/agents', input, { headers: { 'Idempotency-Key': opts.idempotencyKey ?? crypto.randomUUID() } }),
    /** Creates up to 50 agents in one call; one that is refused does not stop the others. */
    createMany: async (inputs               ) => (await this.request                            ('POST', '/v1/agents/batch', { agents: inputs })).results,
    /** Updates agent settings. Writing tokenCap resets usage. A model change restarts an awake, idle agent. */
    update: (id        , input                                                                                                                                                              ) => this.request       ('PATCH', `/v1/agents/${seg(id)}`, input),
    rename: (id        , name        ) => this.request       ('PATCH', `/v1/agents/${seg(id)}`, { name }),
    /**
     * Sets the look of a Hoppy, or clears it with null. The look replaces the whole stored look. Throws look_not_saved
     * when the answer does not carry the look that was sent, as an older Brain answers 200 and ignores it.
     */
    look: async (id        , look                  ) => {
      const agent = await this.request       ('PATCH', `/v1/agents/${seg(id)}`, { look });
      const sent = look && Object.keys(look).length ? look : null;
      const kept = agent.look ?? null;
      const same = sent === null ? kept === null : kept !== null && Object.keys(sent).length === Object.keys(kept).length &&
        (Object.keys(sent)                       ).every((key) => kept[key] === sent[key]);
      if (!('look' in agent) || !same) throw new AgentHostError(502, 'look_not_saved', 'The service did not save the look. It may be an older version.');
      return agent;
    },
    delete: (id        ) => this.request      ('DELETE', `/v1/agents/${seg(id)}`),
    /**
     * Wakes an agent. With { wait: 0 } the Brain answers at once: stage awake when the agent runs, else the stage of
     * the wake under way. Any other second argument is refused with bad_request before a request.
     * Use `wait: 0` only with a Brain that supports it because an older Brain runs a normal billed wake.
     */
    wake: this.wakeAgent.bind(this),
    sleep: (id        , stage                   = 'light') => this.request                                     ('POST', `/v1/agents/${seg(id)}/sleep`, { stage }),
    restart: (id        ) => this.request       ('POST', `/v1/agents/${seg(id)}/restart`),
    /** Renews a 30-second screen hold for a signed-in member. Returns 409 when the agent has no machine. */
    screenHold: (id        , on         , confirm = false) => this.request            ('POST', `/v1/agents/${seg(id)}/screen/hold`, { on, ...(on && confirm ? { confirm } : {}) }, { timeout: 10 }),
    /** Reads a signed-in member's browser control URL and refreshes its idle timer. Keep the URL in memory. */
    browserLive: (id        , tracked = false) => this.request         ('GET', `/v1/agents/${seg(id)}/browser/live`, undefined, { timeout: 10, retry: false, headers: tracked ? { Accept: 'application/json; view=tracked' } : undefined }),
    /** Changes machine size while preserving /data. Applies once idle or on the next wake. */
    resize: (id        , size                                                       ) => this.request         ('POST', `/v1/agents/${seg(id)}/resize`, size),
    redeploy: (id        , image         , ifIdle          ) => this.request       ('POST', `/v1/agents/${seg(id)}/redeploy`, { ...(image ? { image } : {}), ...(ifIdle === undefined ? {} : { ifIdle }) }),
    exec: (id        , command        ) => this.request            ('POST', `/v1/agents/${seg(id)}/exec`, { command }),
    computer: (id        , enabled         ) => this.request                      ('PUT', `/v1/agents/${seg(id)}/computer`, { enabled }),
    computerState: (id        ) => this.request             ('GET', `/v1/agents/${seg(id)}/computer`),
    /** Opens a desktop viewer as a signed-in member for 1 to 240 minutes (60 by default). Control is opt-in and the member waits for wake if needed. API keys receive 403 key_viewer_not_allowed. Keep the URL in memory. */
    screen: (id        , opts                                          = {}) =>
      this.request                                                    ('POST', `/v1/agents/${seg(id)}/screen`, opts, { timeout: 180 }),
    /**
     * Gives a signed-in member a link that lets anyone holding it watch and control the desktop until expiry.
     * API keys receive 403 key_viewer_not_allowed. Keep the URL in memory.
     */
    takeover: (id        , opts                       = {}) => this.request                                  ('POST', `/v1/agents/${seg(id)}/takeover`, opts),
    browser: {
      status: (id        ) => this.request               ('GET', `/v1/agents/${seg(id)}/browser/status`),
      /** Refresh the idle timer and read the live view address as a signed-in member. API keys get 403 session_required. */
      live: (id        ) => this.request                 ('GET', `/v1/agents/${seg(id)}/browser/live`),
      /** Wake if needed, then start or reuse a paid browser session as a signed-in member. Keep the view URL in memory. */
      start: (id        , signal              , tracked = false) =>
        this.request                                  ('POST', `/v1/agents/${seg(id)}/browser/live`, undefined, {
          timeout: 210, retry: false, signal, headers: tracked ? { Accept: 'application/json; view=tracked' } : undefined,
        }),
      close: (id        , viewId        ) =>
        this.request      ('DELETE', `/v1/agents/${seg(id)}/browser/live?viewId=${seg(viewId)}`),
    },
    team: {
      /** Passive roster read with read scope. Preview fields depend on access. */
      list: async (id        )                    => {
        const result = await this.request          ('GET', `/v1/agents/${seg(id)}/crew`);
        return { ...result, sessions: result.sessions.map(this.cleanTeamSession) };
      },
      /** Requires agents scope and secrets scope if the Hoppy holds secret settings. */
      start: (id        , body           ) =>
        this.request             ('POST', `/v1/agents/${seg(id)}/crew`, body).then(this.cleanTeamSession),
      /** Passive read with agents scope and secrets scope if the Hoppy holds secret settings. */
      messages: async (id        , chatId        , opts                                                               = {})                        => {
        const result = await this.request              ('GET', `/v1/agents/${seg(id)}/crew/${seg(chatId)}/messages`, undefined, opts);
        return { ...result, messages: result.messages.map(this.cleanTeamText) };
      },
      /** Requires agents scope and secrets scope if the Hoppy holds secret settings. */
      send: (id        , chatId        , text        ) =>
        this.request                   ('POST', `/v1/agents/${seg(id)}/crew/${seg(chatId)}/messages`, { text }).then(this.cleanTeamText),
      /** Passive read with agents scope and secrets scope if the Hoppy holds secret settings. */
      screen: async (id        , chatId        )                      => {
        const result = await this.request            ('GET', `/v1/agents/${seg(id)}/crew/${seg(chatId)}/screen`);
        return 'text' in result ? this.cleanTeamText(result) : result;
      },
      /** Requires agents scope. Preview fields depend on access. */
      stop: (id        , chatId        ) =>
        this.request             ('POST', `/v1/agents/${seg(id)}/crew/${seg(chatId)}/stop`).then(this.cleanTeamSession),
    },
    /**
     * Sends a message and waits for a reply. Reuse messageId for safe retries.
     * Aborting leaves the message running. A failed reply throws message_failed.
     */
    chat: async (
      id        ,
      message        ,
      opts                                                                                                                                       = {}
    )                     => {
      const messageId = opts.messageId || crypto.randomUUID();
      const body = chatBody(message, opts);
      let r               ;
      try {
        r = await this.request               ('POST', `/v1/agents/${seg(id)}/chat`, { ...body, wait: 30, messageId }, { retry: true, signal: opts.signal });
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
            r = await this.request               ('GET', `/v1/agents/${seg(id)}/chat/${seg(messageId)}`, undefined, { retry: true, signal: opts.signal });
            if (!isActiveSavedStatus(r.status)) break;
            await this.clock.sleep(CHECK_MS, opts.signal);
          }
        }
      }
      if (r.status === 'failed') throw new AgentHostError(200, 'message_failed', r.error ?? r.response ?? 'the agent failed to answer', undefined, null, undefined, this.#key);
      return { messageId: r.messageId, response: r.response ?? '', ...(r.layout === undefined ? {} : { layout: r.layout }), files: (r.files ?? [])                  , ...(r.filesUnavailable === true ? { filesUnavailable: true } : {}), ...(opts.conversationId ? { conversationId: opts.conversationId } : {}) };
    },
    /** Uploads one picture, at most 8,000,000 bytes, for a chat message. Name the returned id in the pictures option of send. Only a 201 answer counts. */
    uploadPicture: async (agentId        , bytes            , opts                           = {}) => {
      const response = await this.request          ('POST', `/v1/agents/${seg(agentId)}/pictures`, bytes, { contentType: 'application/octet-stream', raw: true, signal: opts.signal });
      if (response.status !== 201) {
        void response.body?.cancel().catch(() => {});
        throw new AgentHostError(502, 'bad_answer', 'the answer was not a saved picture', undefined, null, responseTraceId(response), this.#key);
      }
      return parseApiJson             (await response.text(), this.#key);
    },
    /** The saved JPEG of a picture on a message the caller can read. At most 262,144 bytes, read as they stream. Only a 200 answer with JPEG bytes counts. */
    picture: async (agentId        , pictureId        , opts                           = {}) =>
      readPicture(await this.request          ('GET', `/v1/agents/${seg(agentId)}/pictures/${seg(pictureId)}`, undefined, { raw: true, signal: opts.signal }), opts.signal),
    replyFileTicket: (agentId        , messageId        , fileId        ) =>
      this.request              ('POST', `/v1/agents/${seg(agentId)}/chat/${seg(messageId)}/files/ticket`, { fileId }, { timeout: 120 }),

    /** Returns a lazy live reader. Iterate updates or call final() for the saved reply. */
    stream: (
      id        ,
      message        ,
      opts                                                                                                                                       = {}
    )             => this.live(id, { messageId: opts.messageId, signal: opts.signal, send: chatBody(message, opts) }),
    /** Follows an existing message from the start, after a <job>@<seq> cursor, or from a snapshot. */
    attach: (id        , messageId        , opts                                                                  = {})             =>
      this.live(id, { messageId, after: opts.after, snapshot: opts.snapshot, signal: opts.signal, onActive: opts.onActive }),
    /**
     * Waits up to wait seconds (0 by default). With expectedChatInstance (the instance of a direct chat detail, as the exact string)
     * it sends the guarded picture form, which needs conversationId and refuses retryOf. A key with the value undefined throws TypeError.
     * Pictures without the key are the old unguarded form. Hoppy always passes the instance. A changed chat answers 409 chat_changed.
     * On Brain, retryOf requires the latest failed reply and uses messageId as the idempotency key. */
    send: async (
      id        ,
      message        ,
      opts                                                                                                                                                                                                                                         = {}
    )                         => {
      const messageId = opts.messageId || crypto.randomUUID();
      const body = chatBody(message, opts);
      try {
        return await this.request               (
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
    message: (id        , messageId        , opts                                                                = {}) =>
      this.request               ('GET', `/v1/agents/${seg(id)}/chat/${seg(messageId)}`, undefined, opts),
    /** Follows message events until the outcome or an abort. Resume with lastEventId. There is no client timeout. */
    chatEvents: async (id        , messageId        , opts                                                 = {})                                    =>
      serverEvents(
        await this.request          ('GET', `/v1/agents/${seg(id)}/chat/${seg(messageId)}/events`, undefined, {
          raw: true,
          signal: opts.signal,
          timeout: null,
          headers: { Accept: 'text/event-stream', ...(opts.lastEventId ? { 'Last-Event-ID': opts.lastEventId } : {}) },
        }),
        this.#key, opts.signal,
      ),
    /** window: 'today' counts from the local midnight of the workspace's usage zone, which the brain picks; it cannot go with since. */
    usage: (id        , opts                                                      = {}) =>
      this.request            ('GET', `/v1/agents/${seg(id)}/usage${q({ days: opts.days, since: opts.since, window: opts.window })}`),
    activity: async (id        , limit         ) => (await this.request                          ('GET', `/v1/agents/${seg(id)}/activity${q({ limit })}`)).activity,
    activityPage: (id        , opts                                      = {}) =>
      this.request                                                     ('GET', `/v1/agents/${seg(id)}/activity${q({ limit: opts.limit, before: opts.before })}`),
    steps: async (id        , messageId         , opts                                             = {}) =>
      (await this.request                   ('GET', `/v1/agents/${seg(id)}/steps${q({ message: messageId })}`, undefined, opts)).steps,
    /** The last lines of output. A line that the worker cut is joined, and credentials in it are hidden. */
    logs: async (id        ) => joinLogPage(await this.request                                    ('GET', `/v1/agents/${seg(id)}/logs`), this.#key),
    /**
     * Follows output until the host ends the stream or signal aborts. There is no client timeout.
     * A line that the worker cut comes as one row, with credentials in it hidden.
     */
    followLogs: async (id        , opts                           = {})                                  =>
      followBody         (await this.request          ('GET', `/v1/agents/${seg(id)}/logs${q({ follow: '1' })}`, undefined, { raw: true, signal: opts.signal, timeout: null }), logRows, this.#key, { includeTail: true, signal: opts.signal }),
    stats: (id        ) => this.request            ('GET', `/v1/agents/${seg(id)}/stats`),
    /**
     * Answers a live question with a member session. An expired question returns 409 question_not_pending.
     * Send choice for an Always allow option, using allow without input.
     */
    answer: async (id        , messageId        , questionId        , decision                     , input         , choice         ) => {
      if (decision !== 'allow' && decision !== 'decline') throw new TypeError('decision must be allow or decline');
      if (input !== undefined && decision !== 'allow') throw new TypeError('input requires allow');
      if (input !== undefined) {
        if (choice !== undefined) throw new TypeError('A typed answer cannot include a choice.');
        return this.agents.answerInput(id, messageId, questionId, input);
      }
      return this.request                                           ('POST', `/v1/agents/${seg(id)}/chat/${seg(messageId)}/answer`, { questionId, decision, choice });
    },
    /** Sends text to a waiting input question. Returns only the IDs and hides server text on failure. */
    answerInput: async (id        , messageId        , questionId        , input        ) => {
      if (typeof input !== 'string' || !input || input.length > 1024)
        throw new TypeError('Give a typed answer of 1 to 1024 characters.');
      try {
        const response = await this.request          ('POST', `/v1/agents/${seg(id)}/chat/${seg(messageId)}/answer`, { questionId, decision: 'allow', input }, { raw: true });
        const receipt = await response.json()                                                        ;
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
    cancel: (id        , messageId        , runId         ) =>
      this.request('POST', `/v1/agents/${seg(id)}/chat/${seg(messageId)}/cancel`, runId === undefined ? undefined : { runId }),
    /** Read, give or clear your own thumbs on a Hoppy reply. put refuses invalid feedback before sending it. */
    feedback: {
      get: (id        , messageId        ) => this.request          ('GET', `/v1/agents/${seg(id)}/chat/${seg(messageId)}/feedback`),
      put: async (id        , messageId        , input               ) =>
        this.request          ('PUT', `/v1/agents/${seg(id)}/chat/${seg(messageId)}/feedback`, feedbackBody(input)),
      delete: (id        , messageId        ) => this.request      ('DELETE', `/v1/agents/${seg(id)}/chat/${seg(messageId)}/feedback`),
    },
    resume: (id        , messageId        , opts                    = {}) => this.request                                   ('POST', `/v1/agents/${seg(id)}/chat/${seg(messageId)}/resume${q({ wait: opts.wait ?? 0 })}`, undefined, { retry: true, ...(opts.wait ? { timeout: Math.max(this.timeout, opts.wait + 30) } : {}) }),
    env: {
      list: (id        ) => this.request                                                                                                                     ('GET', `/v1/agents/${seg(id)}/env`),
      /** Sets variables; apply restarts the agent so they take effect, once it is answering no message or at the latest at the answer's restartBy (its waitingForIdle says it waits). */
      set: (id        , vars                        , { instructionsVersion, ...opts }                                                                      = {}) =>
        this.request('PUT', `/v1/agents/${seg(id)}/env${q({ instructionsVersion })}`, { vars, ...opts }),
      delete: (id        , key        , opts                                   = {}) =>
        this.request('DELETE', `/v1/agents/${seg(id)}/env/${seg(key)}${q({ instructionsVersion: opts.instructionsVersion })}`),
    },
  };

           boss = {
    ask: (question        , opts                                                                                                                                                                                                                             = {}, trace               ) => {
      const { history, requestId, generation, plan, timezone, workflowsLocked, workflowReviewId, kind, continuesRequestId, language } = opts;
      const headers = language ? { 'Accept-Language': language } : undefined;
      const send = () => this.request           ('POST', '/v1/guide', { messages: [...(history ?? []), { from: 'you', text: question }], requestId, generation, plan, timezone, workflowsLocked, workflowReviewId, kind, continuesRequestId }, { headers }, trace);
      return requestId !== undefined && (generation !== undefined || plan || workflowReviewId !== undefined || kind !== undefined || continuesRequestId !== undefined)
        ? this.bossPersonal(send) : send();
    },
    /** Reads a card without running it. Needs a signed-in member, or a terminal key that member allowed in the browser; other keys receive 403 session_required. */
    proposal: (id        ) => this.request              ('GET', `/v1/guide/proposals/${encodeURIComponent(id)}`),
    /**
     * This is the member's Allow: it runs the card as it was read (its revision and hash, and the typed name when the card asks for one).
     * For a member's own app: call it only for a choice that member made on this card, never for an agent's own request.
     * The brain takes it from a signed-in member's Hoppy pass, or a terminal key that member allowed in the browser; others receive 403 session_required.
     */
    allowProposal: (id        , { revision, hash, typedName }                                                        ) =>
      this.request                                             ('POST', `/v1/guide/proposals/${encodeURIComponent(id)}/run`, { revision, hash, typedName }),
    /** The member's Deny: the card is cancelled and nothing on it runs. */
    cancelProposal: (id        ) => this.request      ('POST', `/v1/guide/proposals/${encodeURIComponent(id)}/cancel`),
    /** Personal history and notes require a verified member bearer in the client. */
    history: (opts                                            = {}) =>
      this.bossPersonal(() => this.request             ('GET', `/v1/guide/thread${q({ cursor: opts.cursor })}`, undefined, { signal: opts.signal })),
    /** Starts a new topic when the signed-in member chooses to leave a Billing topic. Keeps their saved chat. */
    switchTopic: (generation        , topicVersion        , opts                           = {}) =>
      this.bossPersonal(() => this.request                                          ('POST', '/v1/guide/thread/switch-topic', { generation, topicVersion }, { signal: opts.signal })),
    /** Reads a turn's status and tool steps with the asking credential. Older Brains may return a history page. */
    progress: (requestId        , opts                           = {}) =>
      this.request                            ('GET', `/v1/guide/thread${q({ progress: requestId })}`, undefined, { signal: opts.signal }),
    /** Read, give or clear your own thumbs on a finished Boss answer. Requires a member session. */
    feedback: {
      get: (generation        , requestId        ) =>
        this.bossPersonal(() => this.request              ('GET', `/v1/guide/turns/${seg(String(generation))}/${seg(requestId)}/feedback`)),
      put: (generation        , requestId        , input               ) =>
        this.bossPersonal(() => this.request              ('PUT', `/v1/guide/turns/${seg(String(generation))}/${seg(requestId)}/feedback`, feedbackBody(input))),
      delete: (generation        , requestId        ) =>
        this.bossPersonal(() => this.request      ('DELETE', `/v1/guide/turns/${seg(String(generation))}/${seg(requestId)}/feedback`)),
    },
    clearChat: () => this.bossPersonal(() => this.request             ('DELETE', '/v1/guide/thread')),
    memory: () => this.bossPersonal(() => this.request            ('GET', '/v1/guide/memory')),
    saveMemory: (note        , revision        , source                                            ) =>
      this.bossPersonal(() => this.request            ('PUT', '/v1/guide/memory', { note, revision, ...source })),
    clearMemory: (revision        ) => this.bossPersonal(() => this.request            ('DELETE', '/v1/guide/memory', { revision })),
  };

          async bossPersonal   (request                  )             {
    if (!this.#key.startsWith('ses_') && !/^[\w-]+\.[\w-]+\.[\w-]*$/.test(this.#key))
      throw new AgentHostError(403, 'session_required', 'Open Boss with a verified member session.');
    return request();
  }

           tickets = this.#work.tickets;
           runs = this.#work.runs;
           workflows = this.#work.workflows;
           results = this.#work.results;
           builds = this.#work.builds;
           schedules = this.#work.schedules;
           webhooks = this.#work.webhooks;
           groups = this.#account.groups;
           activity = this.#account.activity;
           skills = this.#account.skills;
           toolServers = this.#account.toolServers;
           tools = this.#account.tools;
           channels = this.#account.channels;
           apps = this.#account.apps;
           github = this.#account.github;
           slack = this.#account.slack;
           keys = this.#account.keys;
           customers = this.#account.customers;
           frontDoor = this.#account.frontDoor;
           account = this.#account.account;

           board = {
    list: (filters                                             = {}) =>
      this.filteredReply({ tasks: [boardFields] }, this.request                        ('GET', `/v1/board/tasks${q(filters)}`)),
    create: (input                 ) =>
      this.filteredReply({ task: boardFields }, this.request                     ('POST', '/v1/board/tasks', input)),
    update: (id        , changes                 ) =>
      this.filteredReply({ task: boardFields }, this.request                     ('PATCH', `/v1/board/tasks/${seg(id)}`, changes)),
    delete: (id        ) => this.request      ('DELETE', `/v1/board/tasks/${seg(id)}`),
  };

           conversations = {
    /** The optional deadline uses Unix milliseconds and includes retries. */
    waitingQuestions: (opts                                                                                                      = {}, deadline         , signal              ) =>
      untilAbort(this.request                  ('GET', `/v1/waiting-questions${q(opts)}`, undefined, { deadline, signal }), signal),
    /** The Hoppies where your own messages of the last 7 days failed or were stopped, newest first. */
    failedMessages: (opts                     = {}) => this.request                ('GET', `/v1/failed-messages${q(opts)}`),
    /** One page of what Hoppies said to each other, newest first; agentId keeps one Hoppy's messages. */
    teamThread: (opts                                                        = {}) =>
      this.request            ('GET', `/v1/team-thread${q(opts)}`),
    /** Sends task to the lead Hoppy as the signed-in member's chat message, to work on with the other Hoppy. Needs a member session. */
    startTeamThread: (input                                                            ) =>
      this.request                   ('POST', '/v1/team-thread', input),
    search: async (query        , opts                     = {}) =>
      (await this.request                       ('GET', `/v1/search${q({ q: query, limit: opts.limit })}`)).hits,
    list: async (agentId        , limit         , order           ) =>
      (await this.request                                   ('GET', `/v1/agents/${seg(agentId)}/conversations${q({ limit, order })}`)).conversations,
    get: (agentId        , conversationId        , limit         ) =>
      this.request                                                                                                  (
        'GET',
        `/v1/agents/${seg(agentId)}/conversations/${seg(conversationId)}${q({ limit })}`
      ),
    /** Sets a single-line name of 1 to 80 characters. Returns detail or null when only the edit is confirmed. */
    rename: (agentId        , conversationId        , title        ) =>
      this.changeConversation(agentId, conversationId, { title }),
    pin: (agentId        , conversationId        , pinned = true) =>
      this.changeConversation(agentId, conversationId, { pinned }),
    done: (agentId        , conversationId        , done = true) =>
      this.changeConversation(agentId, conversationId, { done }),
    markRead: async (agentId        , conversationId        )                => {
      await this.request      ('POST', `/v1/agents/${seg(agentId)}/conversations/${seg(conversationId)}/read`);
    },
    /**
     * Deletes the stored conversation and messages. Harness sessions and files remain on disk.
     * A running message causes a 409 conversation_busy refusal.
     */
    delete: (agentId        , conversationId        ) =>
      this.request      ('DELETE', `/v1/agents/${seg(agentId)}/conversations/${seg(conversationId)}`),
  };

           files = {
    all: (opts                     = {}) => this.request                          ('GET', `/v1/account/files${q(opts)}`),
    /** Opens one file or folder response. Use preview for bytes shown on the page. */
    open: async (agentId        , path        , { fileRef, preview }                                          = {}) => {
      const at = fileRef === undefined ? { path } : { fileRef };
      const res = await this.request          ('GET', `/v1/agents/${seg(agentId)}/files${q({ ...at, preview: preview ? 1 : undefined })}`, undefined, { raw: true });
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
    list: async (agentId        , path = '/data') => {
      const res = await this.files.open(agentId, path);
      if (isListing(res)) return ((await res.json())                            ).entries;
      await res.body?.cancel().catch(() => {});
      throw new FileKindError('is_a_file', path);
    },
    /** A file's bytes; throws FileKindError (is_a_folder) for a folder. */
    read: async (agentId        , path        , opts                                          = {}) => {
      const res = await this.files.open(agentId, path, opts);
      if (!isListing(res)) return new Uint8Array(await res.arrayBuffer());
      await res.body?.cancel().catch(() => {});
      throw new FileKindError('is_a_folder', path);
    },
    get: async (agentId        , path        , opts                                          = {})                    => {
      const res = await this.files.open(agentId, path, opts);
      if (isListing(res)) return { kind: 'folder', path, entries: ((await res.json())                            ).entries };
      const contentType = res.headers.get('content-type') ?? 'application/octet-stream';
      return { kind: 'file', path, bytes: new Uint8Array(await res.arrayBuffer()), contentType };
    },
    /** Writes up to 100 MB (104,857,600 bytes). A size refusal leaves the existing file unchanged. Use ifMtime for a conditional write, or 0 to create only. A stale revision returns 409 file_changed. */
    write: (agentId        , path        , data                     , opts                                                            = {}) =>
      this.request                                                                   (
        'PUT',
        `/v1/agents/${seg(agentId)}/files${q({ path, ifMtime: opts.ifMtime, editor: opts.editor ? 1 : undefined, revision: opts.revision })}`,
        typeof data === 'string' ? new TextEncoder().encode(data) : data
      ),
    delete: (agentId        , path        ) => this.request      ('DELETE', `/v1/agents/${seg(agentId)}/files${q({ path })}`),
    mkdir: (agentId        , path        ) => this.request                  ('POST', `/v1/agents/${seg(agentId)}/files/mkdir`, { path }),
    move: (agentId        , from        , to        ) => this.request                              ('POST', `/v1/agents/${seg(agentId)}/files/move`, { from, to }),
    /** Makes a public link for the current version of an existing file. */
    share: (agentId        , path        , ttlSeconds         ) =>
      this.request                                                                                                    ('POST', `/v1/agents/${seg(agentId)}/shares`, {
        path,
        ...(ttlSeconds ? { ttlSeconds } : {}),
      }),
    shares: async (agentId        ) => (await this.request                     ('GET', `/v1/agents/${seg(agentId)}/shares`)).shares,
    unshare: (agentId        , share        ) => this.request      ('DELETE', `/v1/agents/${seg(agentId)}/shares/${seg(share)}`),
  };


  /** Harness catalogue with available plan kinds and the minimum memory in MB when listed. */
  harnesses = async (opts                     ) =>
    (await this.request                                                                                         ('GET', '/v1/harnesses', undefined, opts)).harnesses;
  models = async () => (await this.request                                       ('GET', '/v1/models')).models;
  /** The account's model calls per day and per agent over the last days (30 by default). */
  usage = (days         ) => this.request       ('GET', `/v1/usage${q({ days })}`);
  me = Object.assign(() => this.request        ('GET', '/v1/me'), {
    setStatus: (state                   , text               ) => this.request              ('PUT', '/v1/me/status', { state, text }),
  });

          workflowLive(id        , opts                                                    )             {
    return this.live(id, { ...opts, chatPath: `/v1/workflows/${seg(id)}/builder/messages` });
  }

          live(id        , opts                                                                                                     )             {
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
  computeUsage = (days = 30, agentId         ) => this.request                         ('GET', `/v1/usage/compute${q({ days, agentId })}`);
  /** Bytes each agent's machines sent in a UTC month (YYYY-MM, this one by default). */
  trafficUsage = (month         , agentId         ) => this.request                         ('GET', `/v1/usage/traffic${q({ month, agentId })}`);
}
