import { cleanExitCredentials, credentialSpansWith, exitCredentialSpans, rangeSpans, regexStage, replaceScrubSpans, screenText, MEMBER_KEY_SHAPES_SOURCE,                                         } from './credentialscrub.js';
import { BUILDER_MILESTONE_LABELS,                       } from './workflows.js';
                                                  
import { EVENTS_NEVER_SERVED, isActiveSavedStatus, STARTING } from './rules.js';
import {             lasting, realClock } from './wire.js';

export const VERSION = '0.1.0';

export class MemberAddressError extends TypeError {}

const rootedApiPath = /^\/(?!\/)[^\\\u0000-\u001f\u007f]*$/;
const loopbackHttp = /^http:\/\/(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?(?:[/?#]|$)/i;

export function requireMemberBase(base        )         {
  if (typeof base !== 'string' || /[\x00-\x1f\x7f\\]/.test(base) || !URL.canParse(base) ||
      !(/^https:\/\/[^/]/i.test(base) || loopbackHttp.test(base)))
    throw new MemberAddressError('Use HTTPS or a loopback HTTP address for Hoppy.');
  return base;
}

export function memberFetch                       (
  send                                             , base        , path        , init   ,
)                    {
  if (typeof path !== 'string' || !rootedApiPath.test(path)) throw new MemberAddressError('Use a rooted API path for Hoppy.');
  if (typeof base === 'string' && (base === '' || rootedApiPath.test(base))) base = ((globalThis                                     ).location?.origin ?? '') + base;
  if (loopbackHttp.test(requireMemberBase(base))) {
    const node = (globalThis                 
                                                        
                                                                                                                  
       ).process;
    const proxy = node?.getBuiltinModule?.('node:http')?.globalAgent?.options?.proxyEnv;
    if (node?.env?.NODE_USE_ENV_PROXY === '1' || node?.execArgv?.includes('--use-env-proxy') ||
        node?.env?.NODE_OPTIONS?.includes('--use-env-proxy') || proxy?.http_proxy || proxy?.HTTP_PROXY) {
      throw new MemberAddressError('Turn off Node environment proxy mode or use HTTPS for Hoppy.');
    }
  }
  return send(base + path, { ...init, redirect: 'manual' });
}

const clients = ['sdk-ts', 'cli', 'mcp', 'ink', 'adk']         ;
                                                

const validId = (value         )                  =>
  typeof value === 'string' && /^[0-9a-f]{32}$/i.test(value) && value !== '0'.repeat(32);

function randomId(bytes        )         {
  const id = crypto.getRandomValues(new Uint8Array(bytes));
  if (id.every((byte) => byte === 0)) return randomId(bytes);
  return Array.from(id, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

export const newTraceparent = () => `00-${randomId(16)}-${randomId(8)}-01`;
export const sentTraceId = (parent        ) => parent.slice(3, 35);
export const traceSuffix = (id         ) => id ? ` (trace ${id})` : '';

export class RequestTrace {
  #parent = newTraceparent();

  static parentOf(trace               )         {
    return trace && typeof trace === 'object' && #parent in trace ? trace.#parent : newTraceparent();
  }
}

export function traceHeaders(headers                                    , client            , traceparent        ) {
  const rest = Object.entries(headers ?? {}).filter(([name]) => !['traceparent', 'x-hoppy-client'].includes(name.toLowerCase()));
  return { ...Object.fromEntries(rest), 'X-Hoppy-Client': `${clients.includes(client) ? client : 'sdk-ts'}/${VERSION}`, traceparent };
}

const replies = new WeakMap                  ();

export function rememberTrace(response          , parent        , credential         )           {
  const value = response.headers.get('X-Trace-Id');
  const id = validId(value) ? value.toLowerCase() : undefined;
  replies.set(response, id && (!credential || !credential.toLowerCase().includes(id)) ? id : sentTraceId(parent));
  return response;
}

export const responseTraceId = (response                      ) => response && replies.get(response);

export function errorTraceId(error         )                     {
  const id = error == null ? undefined : Object.getOwnPropertyDescriptor(error, 'traceId')?.value;
  return validId(id) ? id : undefined;
}

export const errorWords = (error         )         => (error                )?.message ?? String(error);

                                                                       
                                                                           
export function withTrace(error         , id                    )          {
  if (!id || errorTraceId(error) === id) return error;
  const trace = error == null ? undefined : Object.getOwnPropertyDescriptor(error, 'traceId');
  if (error instanceof Error && Object.isExtensible(error) && (!trace || trace.configurable)) {
    Object.defineProperty(error, 'traceId', { value: id, configurable: true });
    return error;
  }
  const message = typeof error === 'string' ? error : error == null ? undefined : Object.getOwnPropertyDescriptor(error, 'message')?.value;
  return Object.assign(new Error(typeof message === 'string' ? message : 'The transport failed.', { cause: error }), { traceId: id });
}

export async function tracedFetch(
  fetcher              , client            , url        , init                                                    , parent = newTraceparent(),
)                    {
  const key = bearerOf(init.headers);
  try {
    const response = await fetcher(url, { ...init, headers: traceHeaders(init.headers, client, parent) });
    return rememberTrace(response, parent, key);
  } catch (error) {
    throw init.signal?.aborted && init.signal.reason === error && (error                )?.name !== 'TimeoutError'
      ? error : withTrace(error, sentTraceId(parent));
  }
}

function bearerOf(headers                         )         {
  const auth = Object.entries(headers ?? {}).find(([name]) => name.toLowerCase() === 'authorization')?.[1];
  return auth?.replace(/^Bearer /i, '') ?? '';
}

export const HEARTBEAT_DEAD_MS = 45_000;
export const REDIAL_MS = [500, 1000, 2000, 5000];
export const CALL_TRIES = 6;
export const DIALS_BEFORE_READ = 5;
const OUTAGE_DIALS = 3;
export const MAX_LINE = 1024 * 1024;
const MAX_BLOCK = 2 * 1024 * 1024;

                                                                                                                                                           
                                                                                                                                                                   

                                                                                                

const RESTART_MARK                = Symbol.for('agent-host.stream.restarted');

/** A reader-confirmed restart. structuredClone and postMessage discard the mark. */
export const isRestarted = (e            )                      => (e                                      )?.[RESTART_MARK] === true;

                                                                                               
                        
                    
             
                
                
                 
                  
                 
                  
                   
                 
                   
                
  
                                           

                    
                    
                                                    
                       
                      
                         
               
                    
                                                  
                                                            
                                                                                   
                                                                               
                                        
                                                           
                                                                  
                         
                        
                 
  

                                                                                                          
/** A text-free receipt for the last settled permission question in a turn with only permission questions. */
                                                                                                                                                                                                                                                                                                                                                                        
/** A saved outcome can have reason question_expired and the sender's conversationId. */
                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 

export function isConnectorRequest(path        )          {
  return /^\/v1\/(?:connectors|channels|github|slack|webhooks|agents\/[^/?]+\/(?:channels|connectors))(?=[/?]|$)/.test(path);
}

/** A request path suitable for SDK errors and CLI logs. */
export function requestLabel(path        )                                                               {
  const approvalRules = /^(\/v1\/agents\/[^/?]+\/approval-rules)\//.exec(path)?.[1];
  if (approvalRules) return { path: approvalRules + '/[tool-key]', smsSender: false };
  const [mailbox] = /^\/v1\/agents\/[^/?]+\/channels\/email(?:\/senders\/[^/?]+)?(?=\?)/.exec(path) ?? [];
  if (mailbox) return { path: mailbox, smsSender: false, privateQuery: true };
  if (path.startsWith('/v1/account/credit/purchase/')) return { path: '/v1/account/credit/purchase/[session]', smsSender: false };
  const prefix = /^(\/v1\/agents\/[^/?]+\/channels\/sms\/senders)(?=\/|\?|$)/.exec(path)?.[1];
  if (!prefix) return { path, smsSender: false };
  const route = path.slice(prefix.length).split('?', 1)[0];
  const suffix = route.startsWith('/') ? '/[number]' + (route.endsWith('/verify') ? '/verify' : '') : '';
  return { path: prefix + suffix, smsSender: true };
}

const TICKET_VALUE = /([Tt]icket(?:=|%3[Dd]))[^&#"'<> \t\r\n]+/g;
const BASE64URL_RUN = /[A-Za-z0-9_-]+/g;

function* signedTicketSpans(text        )                              {
  const runs = Array.from(text.matchAll(BASE64URL_RUN), (m) => [m.index, m.index + m[0].length]);
  for (let i = 0; i + 1 < runs.length; i++) {
    const [start, end] = runs[i];
    const [next, last] = runs[i + 1];
    const gap = next === end + 1 ? text[end] : '';
    // %2E splits the runs at % only, so the 2E opens the signature's run.
    const skip = gap === '.' ? 0 : gap === '%' && (text.startsWith('2E', next) || text.startsWith('2e', next)) ? 2 : -1;
    if (skip < 0 || end - start < 16 || last - next - skip < 43) continue;
    yield [start, last];
    i++;
  }
}

/** Ticket value ranges in the original text for use with other credential matches. */
export function* ticketSpans(text        )                              {
  for (const match of text.matchAll(TICKET_VALUE)) yield [match.index + match[1].length, match.index + match[0].length];
  yield* signedTicketSpans(text);
}

const ticketValueStage        = (text) =>
  rangeSpans(Array.from(text.matchAll(TICKET_VALUE), (m) => [m.index + m[1].length, m.index + m[0].length]         ));
const signedTicketStage        = (text) => rangeSpans(signedTicketSpans(text));

/** Replaces stream tickets with [hidden]. */
export function hideTickets(text         )         {
  const s = String(text).replace(TICKET_VALUE, '$1[hidden]');
  let out = '';
  let kept = 0;
  for (const [start, end] of signedTicketSpans(s)) {
    out += `${s.slice(kept, start)}[hidden]`;
    kept = end;
  }
  return out + s.slice(kept);
}

const MEMBER_KEY_SHAPES = new RegExp(MEMBER_KEY_SHAPES_SOURCE, 'g');

/** The shape of a customer token (eu_), which only hoppy customers token prints. */
export const CUSTOMER_TOKEN_SHAPE = String.raw`eu_[A-Za-z0-9_.-]{8,}`;
// Only the first eu_ of a word reads ahead for a digit: a later one cannot match if it did not, and each would scan the word again.
export const CUSTOMER_TOKENS = new RegExp(String.raw`(?:(?<![A-Za-z0-9])|(?<=\x1b\[[0-9;?]*[A-Za-z]))${CUSTOMER_TOKEN_SHAPE}|(?<=(?<![A-Za-z0-9_.-])(?:(?!eu_)[A-Za-z0-9_.-])*)eu_(?=[A-Za-z0-9_.-]*\d)[A-Za-z0-9_.-]{24,}`, 'g');
export const hideCustomerTokens = (text        ) => text.replace(CUSTOMER_TOKENS, '[hidden]');

export function apiBase(url        , agentListener                               )         {
  const address = url.replace(/\/+$/, '');
  if (!/[\x00-\x1f\x7f\\]/.test(url)) {
    if (!agentListener && /^\/(?!\/)/.test(url)) {
      const location = (globalThis                                     ).location;
      return location ? apiBase(location.origin + url) : address;
    }
    if (/^https?:\/\/[^/]/i.test(url) && URL.canParse(url) && (
      /^https:/i.test(url) || /^http:\/\/(?:localhost|127\.0\.0\.1|\[::1\])(?::[0-9]+)?(?:\/|$)/i.test(url) || agentListener?.(address)
    )) return address;
  }
  if (agentListener) throw new TypeError('Use HTTPS for a remote agent API address. HTTP is allowed on loopback or the configured private agent listener.');
  throw new TypeError('Use HTTPS for a remote API address. HTTP is allowed only on loopback (localhost, 127.0.0.1 or ::1). A same-origin path may start with a single slash.');
}

const escapePattern = (value        ) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function configuredCredentialPattern(key        )                     {
  const characters = Array.from(key);
  if (characters.length < 8) return undefined;
  const encoder = new TextEncoder();
  const bytes = encoder.encode(key);
  const base64 = btoa(Array.from(bytes, byte => String.fromCharCode(byte)).join(''));
  const urlSafe = base64.replace(/\+/g, '-').replace(/\//g, '_');
  const hex = (text        ) => text.replace(/[a-f]/g, c => `[${c}${c.toUpperCase()}]`);
  const charPatterns = characters.map(char => {
    const cases = new Set([char, char.toLowerCase(), char.toUpperCase()]);
    const forms = [...cases].flatMap(c => [
      escapePattern(c),
      Array.from(encoder.encode(c), byte => '%' + hex(byte.toString(16).padStart(2, '0'))).join(''),
      c.split('').map(unit => '\\\\u' + hex(unit.charCodeAt(0).toString(16).padStart(4, '0'))).join(''),
    ]);
    return `(?:${forms.join('|')})`;
  });
  const gap = String.raw`(?:[\s\u200b-\u200d\ufeff-]|\\[nrt])*`;
  const forms = new Set([base64, urlSafe, base64.replace(/=+$/, ''), urlSafe.replace(/=+$/, '')]);
  const patterns = [...Array.from(forms, form => Array.from(form, escapePattern).join(gap)), charPatterns.join(gap)];
  if (characters.length > 8) {
    const tail = charPatterns.slice(8, -1).reduceRight((rest, part) => `(?:${gap}${part}${rest})?`, '');
    patterns.push(charPatterns.slice(0, 8).join(gap) + tail + String.raw`(?![\p{L}\p{N}_%\\])`);
  }
  return new RegExp(patterns.join('|'), 'gu');
}

export function hideConfiguredCredential(text        , key        , marker = '[hidden]', literalShort = false)         {
  const pattern = configuredCredentialPattern(key);
  return pattern ? text.replace(pattern, () => marker) : literalShort && key ? text.split(key).join(marker) : text;
}

export function* configuredCredentialSpans(text        , key        , literalShort = false)                              {
  const pattern = configuredCredentialPattern(key) ?? (literalShort && key ? new RegExp(escapePattern(key), 'g') : undefined);
  if (!pattern) return;
  for (const match of text.matchAll(pattern)) {
    yield [match.index, match.index + match[0].length];
  }
}

const GITHUB_INSTALL_URL = /^https:\/\/github\.com\/apps\/[A-Za-z0-9-]+\/installations\/new\?state=([A-Za-z0-9_-]{16,}\.[A-Za-z0-9_-]{43})$/;

function teamCredentialRanges(text        , key        , literalShort = false, githubInstallUrl         )                     {
  const install = githubInstallUrl?.match(GITHUB_INSTALL_URL);
  const prefixLength = install && install[0] === githubInstallUrl ? install[0].length - install[1].length : 0;
  const ranges = [...ticketSpans(text)].filter(([start, end]) =>
    !prefixLength || start < prefixLength || text.slice(start - prefixLength, end) !== githubInstallUrl);
  for (const match of text.matchAll(MEMBER_KEY_SHAPES)) {
    ranges.push([match.index, match.index + match[0].length]);
  }
  for (const span of configuredCredentialSpans(text, key, literalShort)) ranges.push(span);
  return ranges;
}

export function logCredentialRanges(text        , key        )                     {
  const ranges = teamCredentialRanges(text, key);
  for (const { start, end } of exitCredentialSpans(text)) ranges.push([start, end]);
  return ranges;
}

/** Screens the original parts and their join together so a lost word boundary cannot reveal a key. */
export function hideLogParts(parts          , key        )         {
  const text = parts.join('');
  const ranges = teamCredentialRanges(text, key);
  let offset = 0;
  for (const part of parts) {
    for (const [start, end] of logCredentialRanges(part, key)) ranges.push([offset + start, offset + end]);
    offset += part.length;
  }
  return cleanExitCredentials(text, ranges);
}

/** Hides tickets, member keys and the configured key in text. Keeps the state of the given GitHub install link. A key under 8 characters is hidden only with literalShort. */
export function hideTeamCredentials(text        , key = '', githubInstallUrl         , literalShort = true)         {
  return replaceScrubSpans(text, teamCredentialSpans(text, key, githubInstallUrl, literalShort));
}

/** The spans hideTeamCredentials replaces. */
export function teamCredentialSpans(text        , key = '', githubInstallUrl         , literalShort = true)              {
  return credentialSpansWith(text, teamCredentialRanges(text, key, literalShort, githubInstallUrl));
}

/** Hides what hideTeamCredentials hides (stream tickets only, with no key) and the member screen. The text of a refusal and its code use it. */
export function hideRefusalText(text         , key = '')         {
  const memberKeys = regexStage(MEMBER_KEY_SHAPES);
  const joined         = key
    ? { stages: [(shown) => rangeSpans(configuredCredentialSpans(shown, key)), memberKeys], extra: [] }
    : { stages: [memberKeys], extra: [] };
  const own         = key
    ? { stages: [(shown) => teamCredentialSpans(shown, key, undefined, false).map((span) =>
        span.replacement === '[token hidden]' ? { ...span, replacement: '[hidden]' } : span)], extra: [] }
    : { stages: [ticketValueStage, signedTicketStage], extra: [] };
  return screenText(String(text), own, joined);
}

const domName = Object.getOwnPropertyDescriptor(DOMException.prototype, 'name')?.get;
const domMessage = Object.getOwnPropertyDescriptor(DOMException.prototype, 'message')?.get;
const nativeErrors = new Set([Error, EvalError, RangeError, ReferenceError, SyntaxError, TypeError, URIError, AggregateError].map(type => type.prototype));

/** Keeps safe transport diagnostics without returning a credential-bearing error or cause. */
export function hideErrorCredentials(error         , key        , errorType                       )          {
  if (!key) return error;
  const hide = (text        ) => hideTeamCredentials(text, key);
  if (typeof error === 'string') return hide(error);
  if (!error || typeof error !== 'object') return error;
  const fields = Object.getOwnPropertyDescriptors(error);
  const valueOf = (field        ) => fields[field]?.value           ;
  const words = (value         , fallback        ) => typeof value === 'string' ? hide(value) : fallback;
  const original = Object.getPrototypeOf(error);
  const proto = nativeErrors.has(original) || original === StreamError.prototype || original === errorType?.prototype ? original : Error.prototype;
  const name = words(valueOf('name') ?? Object.getOwnPropertyDescriptor(proto, 'name')?.value,
    proto === MemberAddressError.prototype ? 'TypeError' : 'Error');
  const message = words(valueOf('message'), 'The transport failed.');
  const safe = error instanceof DOMException
    ? new DOMException(words(domMessage?.call(error), message), words(domName?.call(error), name))
    : Object.setPrototypeOf(Object.assign(new Error(message), { name }), proto);
  const stack = valueOf('stack');
  if (typeof stack === 'string') safe.stack = hide(stack);
  const cause = valueOf('cause');
  if (cause != null) {
    const causeFields = Object.getOwnPropertyDescriptors(cause);
    const code = causeFields.code?.value;
    safe.cause = {
      message: words(typeof cause === 'string' ? cause : causeFields.message?.value, 'The transport failed.'),
      ...(typeof code === 'string' ? { code: hide(code) } : {}),
    };
  }
  for (const field of ['code', 'status', 'errno', 'syscall', 'mtime', 'retryAfter', 'timedOut', 'traceId']         ) {
    const value = valueOf(field);
    if (field === 'code' && safe instanceof DOMException) continue;
    if (typeof value === 'string') Object.assign(safe, { [field]: hide(value) });
    else if (typeof value === 'number' || typeof value === 'boolean' || value === null) Object.assign(safe, { [field]: value });
  }
  if (ongoing.has(error)) ongoing.add(safe);
  return safe;
}

export function safeJsonError(error         , key        )          {
  return error instanceof SyntaxError ? new SyntaxError('The API returned invalid JSON.') : hideErrorCredentials(error, key);
}

function hideFailureFields(value        , key        , ...fields          )       {
  const data = value                           ;
  for (const field of fields) {
    const text = data[field];
    if (typeof text === 'string') data[field] = cleanExitCredentials(text, teamCredentialRanges(text, key), '[hidden]');
  }
}

export function hideEventFailure                  (event   , key        )    {
  const data = event                           ;
  if (data.error && typeof data.error === 'object') hideFailureFields(data.error, key, 'code', 'message', 'status');
  else hideFailureFields(data, key, 'error');
  if (data.kind === 'response.failed' || data.name === 'failed') hideFailureFields(data, key, 'response');
  if (data.name === 'failed') hideFailureFields(data, key, 'reason');
  if (data.kind === 'agent.snapshot' && data.status === 'failed') {
    hideFailureFields(data, key, 'reason', 'final', 'text');
    if (Array.isArray(data.items)) {
      for (const item of data.items) if (item && typeof item === 'object') hideFailureFields(item, key, 'text');
    }
  }
  return event;
}

export function hideRecordFailure   (value   , key        )    {
  const record = value                        ;
  if (record?.status === 'failed') {
    hideFailureFields(record, key, 'error', 'reason', 'response');
    if (record.failure && typeof record.failure === 'object') hideFailureFields(record.failure, key, 'code', 'message', 'status');
  }
  return value;
}

/** A refusal from the brain, with its status, its own error code and how long it asked to wait (seconds, or null). */
export class StreamError extends Error {
                                           
           status        ;
           code        ;
           retryAfter               ;
           traceId         ;
  constructor(status        , code        , message        , retryAfter                = null, traceId         , key = '') {
    const hide = (text        ) => hideRefusalText(text, key);
    super(hide(message));
    this.name = 'StreamError';
    this.status = status;
    this.code = hide(code);
    rememberInProgress(this, status, code);
    this.retryAfter = retryAfter;
    this.traceId = traceId;
  }
}

                                                                                                        

/** Scrubs the IDs and marks them as unavailable for retry if either ID changes. */
export function scrubChatConflict(ids                               , hide                        )                                {
  if (!ids) return;
  const messageId = hide(ids.messageId);
  const conversationId = ids.conversationId === undefined ? undefined : hide(ids.conversationId);
  const retryUnavailable = ids.retryUnavailable || messageId !== ids.messageId || conversationId !== ids.conversationId;
  return { messageId, ...(conversationId === undefined ? {} : { conversationId }), ...(retryUnavailable ? { retryUnavailable: true } : {}) };
}

export function withChatModelConflict                                                                              (error   , messageId        , conversationId         , key        )    {
  if (error.status === 409 && error.code === 'chat_model_conflict') {
    const ids = { messageId, ...(typeof conversationId === 'string' && conversationId ? { conversationId } : {}) };
    error.chatConflict = scrubChatConflict(ids, (id) => hideCustomerTokens(hideTeamCredentials(id, key)));
  }
  return error;
}

export const MAX_RETRY_AFTER = 3600;
/** Positive retry seconds from the body or header, capped at an hour. Null when omitted. Header dates are ignored. */
export function retryAfterOf(fromBody         , header               )                {
  const fromHeader = header !== null && /^\s*\d+\s*$/.test(header) ? Number(header) : NaN;
  for (const s of [fromBody, fromHeader]) {
    if (typeof s === 'number' && Number.isFinite(s) && s > 0) return Math.min(Math.ceil(s), MAX_RETRY_AFTER);
  }
  return null;
}

                                                                       
export const noCapacity = (e         ) => (e           )?.status === 503 && (e           )?.code === 'no_capacity';
const ongoing = new WeakSet        ();

export function rememberInProgress(error        , status        , code        )       {
  if (status === 409 && code === 'message_in_progress') ongoing.add(error);
}

export const inProgress = (e         ) =>
  (e           )?.status === 409 && (ongoing.has(e          ) || (e           )?.code === 'message_in_progress');
export const starting = (e         ) => (e           )?.status === 409 && STARTING.includes((e           )?.code          );

/** Signals an unavailable event stream. wentDown distinguishes failed dials from a refusal. */
export class EventsNotServed extends StreamError {
           wentDown         ;

  constructor(status        , code        , message        , wentDown = false, traceId         ) {
    super(status, code, message, null, traceId);
    this.name = 'EventsNotServed';
    this.wentDown = wentDown;
  }
}

export { EVENTS_NEVER_SERVED, STARTING };

export function newTurn(messageId        )       {
  return { messageId, status: 'running', state: null, note: null, attempt: null, text: '', items: [], plan: null, files: [], usage: null, notices: [], error: null, seconds: null, unknown: [], final: false };
}

const ENVELOPE = new Set(['v', 'kind', 'job', 'seq', 'at', 'id']);
const str = (v         ) => (typeof v === 'string' ? v : '');
const has = (o                         , k        ) => o[k] !== undefined && o[k] !== null;

function part(turn      , type                  , id        )           {
  let p = turn.items.find((i)                => i.type === type && i.id === id);
  if (!p) turn.items.push((p = { type, id, text: '', done: false }));
  return p;
}

function step(turn      , id        )           {
  let s = turn.items.find((i)                => i.type === 'tool_call' && i.id === id);
  if (!s) turn.items.push((s = { type: 'tool_call', id, output: '', done: false }));
  return s;
}

function addText(turn      , type                  , id        , delta        , done         ) {
  const p = part(turn, type, id);
  p.text += delta;
  if (done) p.done = true;
  if (type === 'text') turn.text += delta;
}

function restart(turn      , attempt         ) {
  delete turn.question;
  Object.assign(turn, { ...newTurn(turn.messageId), unknown: turn.unknown, attempt: typeof attempt === 'number' ? attempt : turn.attempt });
}

                                              

function reportedFailure(event            )                       {
  const error = event.error                                       ;
  const snapshot = event.kind === 'agent.snapshot';
  return {
    status: Number(error?.status ?? event.status) || undefined,
    code: str(error?.code) || (snapshot ? str(event.reason) : ''),
    message: str(error?.message) || (snapshot ? str(event.final) : ''),
  };
}

function turnFailure(reported                       , record                )              {
  return {
    status: reported?.status ?? record?.failure?.status ?? 502,
    code: reported?.code || record?.failure?.code || record?.reason || 'agent_error',
    message: reported?.message || record?.error || '',
  };
}

/** Folds one event into the turn, in place, and returns it. Any kind it does not know is kept in unknown. */
export function fold(turn      , e                        )       {
  if (!('kind' in e)) {
    if (e.name !== 'done' && e.name !== 'failed') return turn;
    const status = e.error?.status ?? e.status;
    const done = e.name === 'done' && (status === undefined || (status >= 200 && status < 300));
    e = { ...e, v: 0, kind: done ? 'response.completed' : 'response.failed', error: e.error ?? { status } };
  }
  const item = (e.item ?? {})                           ;
  switch (e.kind) {
    case 'response.created':
      turn.status = 'running';
      if (typeof e.attempt === 'number') turn.attempt = e.attempt;
      break;
    case 'agent.status':
      turn.state = str(e.state) || turn.state;
      turn.note = typeof e.note === 'string' ? e.note : null;
      break;
    case 'response.output_text.delta':
    case 'response.output_text.done':
      addText(turn, 'text', str(e.item_id), str(e.delta), e.kind.endsWith('.done'));
      break;
    case 'response.reasoning_text.delta':
    case 'response.reasoning_text.done':
      addText(turn, 'reasoning', str(e.item_id), str(e.delta), e.kind.endsWith('.done'));
      break;
    case 'response.output_item.added': {
      const s = step(turn, str(item.id));
      for (const k of ['name', 'kind', 'title', 'input']         ) if (has(item, k)) (s                           )[k] = item[k];
      break;
    }
    case 'agent.tool_output.delta':
      step(turn, str(e.item_id)).output += str(e.delta);
      break;
    case 'response.output_item.done': {
      const s = step(turn, str(item.id));
      s.output += str(e.delta);
      if (has(item, 'status')) s.status = str(item.status);
      if (has(item, 'output')) s.preview = str(item.output);
      if (has(item, 'diff')) s.diff = item.diff;
      if (typeof item.seconds === 'number') s.seconds = item.seconds;
      s.done = true;
      break;
    }
    case 'agent.plan':
      turn.plan = Array.isArray(e.items) ? (e.items                ) : [];
      break;
    case 'agent.file':
      turn.files.push({ fileId: str(e.fileId), name: str(e.name), size: Number(e.size) || 0, contentType: str(e.contentType) });
      break;
    case 'agent.usage':
      turn.usage = Object.fromEntries(Object.entries(e).filter(([k]) => !ENVELOPE.has(k)));
      break;
    case 'agent.question':
      turn.question = { questionId: str(e.questionId), prompt: str(e.prompt), questionType: str(e.questionType) };
      if (typeof e.fullPrompt === 'string') turn.question.fullPrompt = e.fullPrompt;
      if (Array.isArray(e.choices)) turn.question.choices = e.choices.filter((label)                  => typeof label === 'string');
      if (Array.isArray(e.choiceKinds) && e.choiceKinds.length === turn.question.choices?.length
        && e.choiceKinds.every((kind) => kind === 'allow_once' || kind === 'allow_always' || kind === 'reject_once' || kind === 'reject_always'))
        turn.question.choiceKinds = e.choiceKinds;
      if (typeof e.approvalScope === 'string') turn.question.approvalScope = e.approvalScope;
      turn.status = 'waiting';
      break;
    case 'agent.answered':
      if (turn.question && turn.question.questionId === e.questionId && e.deliveryFailure === 'retryable') {
        turn.question.answerFailureSeq = e.seq;
      } else if (turn.question && turn.question.questionId === e.questionId) {
        delete turn.question;
        turn.status = 'running';
      }
      if (e.deliveryFailure === 'final') turn.notices.push({ level: 'warning', code: 'answer_not_delivered', text: 'Answer not delivered.' });
      break;
    case 'agent.notice':
      turn.notices.push({ level: str(e.level), code: str(e.code), text: str(e.text) });
      break;
    case 'agent.snapshot': {
      turn.items = Array.isArray(e.items) ? (JSON.parse(JSON.stringify(e.items))              ).map((i) => (i.type === 'tool_call' ? { ...i, output: str(i.output) } : i)) : [];
      if (Array.isArray(e.plan)) turn.plan = e.plan                ;
      if (e.status === 'failed') {
        turn.status = 'failed';
        turn.text = str(e.text);
        turn.error = turnFailure(reportedFailure(e));
      } else if (e.status === 'done') {
        turn.status = 'done';
        turn.text = e.final_omitted === true ? '' : typeof e.final === 'string' ? e.final : str(e.text);
      } else {
        turn.text = str(e.text);
        if (typeof e.status === 'string') turn.state = e.status;
      }
      break;
    }
    case 'response.completed':
      turn.status = 'done';
      if (typeof e.seconds === 'number') turn.seconds = e.seconds;
      break;
    case 'response.failed':
      turn.status = 'failed';
      turn.error = turnFailure(reportedFailure(e));
      break;
    default:
      turn.unknown.push(e);
  }
  if (turn.status === 'done' || turn.status === 'failed') delete turn.question;
  return turn;
}

                                                                            

class SseParser {
  #rest               = [];
  #restBytes = 0;
  #decoder = new TextDecoder();
  #id = '';
  #event = '';
  #hasId = false;
  #data           = [];
  #size = 0;
  push(chunk            )                                             {
    const events             = [];
    let heartbeat = false;
    let start = 0;
    for (let nl = chunk.indexOf(10); nl >= 0; nl = chunk.indexOf(10, start)) {
      const piece = chunk.subarray(start, nl);
      const bytes = this.#restBytes + piece.length;
      if (bytes > MAX_LINE) throw new Error(`an event line passed ${MAX_LINE} bytes`);
      const line = this.#rest.length ? join([...this.#rest, piece], bytes) : piece;
      [this.#rest, this.#restBytes] = [[], 0];
      const text = this.#decoder.decode(line);
      if (text.startsWith(':')) heartbeat = true;
      else this.#line(text, bytes, events);
      start = nl + 1;
    }
    if (start < chunk.length) {
      // A copy: the stream may reuse its chunk's memory once this returns.
      this.#rest.push(chunk.slice(start));
      this.#restBytes += chunk.length - start;
      if (this.#restBytes > MAX_LINE) throw new Error(`an event line passed ${MAX_LINE} bytes`);
    }
    return { events, heartbeat };
  }
  #line(raw        , bytes        , out            ) {
    const l = raw.endsWith('\r') ? raw.slice(0, -1) : raw;
    if (l === '') {
      if (this.#data.length) out.push({ id: this.#id, hasId: this.#hasId, event: this.#event, data: this.#data.join('\n') });
      this.#data = [];
      this.#size = 0;
      this.#event = '';
      this.#hasId = false;
    } else if (l === 'id' || l.startsWith('id:')) {
      // SSE strips exactly one space after the colon and treats a bare id as empty.
      this.#id = l.slice(3).replace(/^ /, '');
      this.#hasId = true;
    } else if (l.startsWith('event:')) this.#event = l.slice(6).replace(/^ /, '');
    else if (l.startsWith('data:')) {
      this.#size += bytes + 1;
      if (this.#size > MAX_BLOCK) throw new Error(`an event passed ${MAX_BLOCK} bytes`);
      this.#data.push(l.slice(5).replace(/^ /, ''));
    }
  }
  get pending()          {
    return this.#restBytes > 0 || this.#data.length > 0;
  }
}

function join(parts              , bytes        )             {
  const out = new Uint8Array(bytes);
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

const JOB_ID = /^[A-Za-z0-9_-]{1,64}:[1-9][0-9]{0,5}$/;

function jobParts(job         )                                             {
  if (typeof job !== 'string' || !JOB_ID.test(job)) return null;
  const at = job.indexOf(':');
  return { prefix: job.slice(0, at), attempt: Number(job.slice(at + 1)) };
}

// The brain accepts at most 15 digits. That also keeps the sequence exact in JavaScript.
const SEQ_MAX = 999_999_999_999_999;
const SEQ_TEXT = /^(0|[1-9][0-9]{0,14})$/;

const seqOf = (v         )                => (typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= SEQ_MAX ? v : null);

const isTerminal = (e            ) => e.kind === 'response.completed' || e.kind === 'response.failed' ||
  (e.kind === 'agent.snapshot' && (e.status === 'done' || e.status === 'failed'));

                           
                                                                                                
                  
                  
                      
                    
                     
                                 
                                   
                     
                       
                 
                     
                       
                       
                      
                                             
                                              
                                
                                  
                                                                                                
                            
                                  
                 
                                                                                                                          
                
  

/** Builds a send that returns immediately and uses the caller's message ID for safe retries. */
export function sendBody(send                         , messageId        )                          {
  return { ...send, messageId, wait: 0 };
}

/** Whether an answer is a 503 no_capacity, read from a clone so its body is still there for the refusal. */
export async function isNoCapacity(res          )                   {
  if (res.status !== 503) return false;
  const body = (await res.clone().json().catch(() => null))                                         ;
  return noCapacity({ status: res.status, code: body?.error?.code });
}

async function refusal(res          , what        , key        )                       {
  const body = (await res.json().catch(() => null))                                                                                  ;
  const { code, message } = body?.error ?? {};
  return new StreamError(
    res.status,
    typeof code === 'string' ? code : `http_${res.status}`,
    typeof message === 'string' ? message : `${what} answered ${res.status}`,
    retryAfterOf(body?.error?.retryAfter, res.headers.get('retry-after')),
    responseTraceId(res),
    key,
  );
}

/** Reads live events or the saved result via final(). Reconnects resume by cursor and drop duplicates. */
export class LiveReader                                      {
           messageId        ;
           turn      ;
  #opts             ;
  #fetch              ;
  #clock       ;
  #job                = null;
  #seq = -1;
  #cursor                = null;
  #begun = false;
  #outages = 0;
  #sent = false;
  #running = false;
  #record                       = null;
  #historyExpired = false;
  #reportedFailure                       ;
  #end                                = null;
  #bad = 0;
  #builderStage = -1;
  #eventsTrace                                    ;

  constructor(opts             ) {
    this.#opts = opts;
    this.messageId = opts.messageId || crypto.randomUUID();
    this.turn = newTurn(this.messageId);
    this.#fetch = opts.fetch ?? globalThis.fetch.bind(globalThis);
    this.#clock = opts.clock ?? realClock;
    if (opts.after) {
      const at = opts.after.lastIndexOf('@');
      const [job, seq] = [opts.after.slice(0, at), opts.after.slice(at + 1)];
      if (!JOB_ID.test(job) || !SEQ_TEXT.test(seq)) throw new TypeError(`after is an event id, <job>@<seq> with a job id and a seq of 0 to ${SEQ_MAX}`);
      [this.#job, this.#seq, this.#cursor] = [job, Number(seq), opts.after];
    }
  }

  /** Counts invalid JSON blocks across reconnects. Discards their text, which can contain secrets. */
  get badEvents()         {
    return this.#bad;
  }

  /** The last event shown, as <job>@<seq>, to resume after; null before the first. */
  get cursor()                {
    return this.#cursor;
  }

  /** Whether the Brain marked the event history as expired. */
  get historyExpired()          {
    return this.#historyExpired;
  }

  [Symbol.asyncIterator]()                            {
    return this.events();
  }

  /** The record, once the stream has ended: reads the rest of the stream first when nobody is. */
  final()                         {
    if (this.#record) return Promise.resolve(this.#record);
    if (!this.#end) {
      const it = this.events();
      this.#end = (async () => {
        while (!(await it.next()).done);
        return this.#record                            ;
      })();
      this.#end.catch(() => {});
    }
    return this.#end;
  }

  async *events()                             {
    if (this.#record) return;
    if (this.#running) throw new Error('this reader is already being read');
    this.#running = true;
    const { signal, waitForSavedOutcome, resumeAfterCleanClose, replayDeadlineMs = 0 } = this.#opts;
    let savedOutcome                           ;
    try {
      if (this.#opts.send && !this.#sent) await this.#send();
      let failures = 0;
      let replaying = false;
      let retriedEmpty = false;
      for (;;) {
        const startCursor = this.cursor;
        let shown = false;
        let ended = false;
        try {
          for await (const e of this.#dial(replaying)) {
            shown = true;
            if (isRestarted(e)) savedOutcome = undefined;
            yield e;
          }
          ended = true;
        } catch (err) {
          if (err instanceof StreamError || err instanceof MemberAddressError || signal?.aborted) throw err;
        }
        const advanced = this.cursor !== startCursor;
        if (advanced) retriedEmpty = false;
        if (shown) failures = 0;
        if (ended || failures + 1 >= DIALS_BEFORE_READ) {
          const terminal = ended && (this.turn.status === 'done' || this.turn.status === 'failed');
          for (let attempt = 0; ; attempt++) {
            const record = await this.#read();
            signal?.throwIfAborted();
            if (!isActiveSavedStatus(record.status)) {
              const withinReplayDeadline = Number.isFinite(replayDeadlineMs) && this.#clock.now() < replayDeadlineMs;
              if (resumeAfterCleanClose && ended && !terminal && !this.historyExpired &&
                  !this.#reachedTerminalCursor(record.terminalCursor) && (withinReplayDeadline || advanced || !retriedEmpty)) {
                retriedEmpty = !advanced;
                replaying = true;
                savedOutcome = record;
                break;
              }
              this.#settle(record);
              return;
            }
            savedOutcome = undefined;
            this.#opts.onActive?.(record);
            if (terminal && waitForSavedOutcome && signal) {
              await this.#pause(attempt);
              continue;
            }
            if (record.status === 'waiting') this.#opts.onWaiting?.(record);
            const stage = this.#isBuilder() ? this.#builderMilestone(record.milestone) : null;
            if (stage) yield stage;
            break;
          }
        }
        await this.#pause(failures++);
      }
    } catch (err) {
      const reason = signal?.reason;
      if (!savedOutcome || !(reason instanceof DOMException) || reason.name !== 'TimeoutError' || err instanceof StreamError) throw err;
      this.#settle(savedOutcome);
    } finally {
      this.#running = false;
      if (!this.#record) this.#end = null;
    }
  }

  #request(path        , init                                                   , parent        ) {
    const { baseUrl, chatPath, agentId, client } = this.#opts;
    const chat = chatPath ?? `/v1/agents/${encodeURIComponent(agentId)}/chat`;
    return memberFetch((url, request) => tracedFetch(this.#fetch, client ?? 'sdk-ts', url, request, parent),
      baseUrl === '/' ? '' : baseUrl.replace(/([^/])\/+$/, '$1'), chat === '/' && path ? path : chat + path,
      init);
  }

  #pause(n        )                {
    const waits = this.#opts.redialMs ?? REDIAL_MS;
    const ms = waits[Math.min(n, waits.length - 1)] ?? 0;
    return this.#clock.sleep(ms, this.#opts.signal);
  }

  async #call(method        , path        , body          )                                          {
    const tries = Math.max(1, this.#opts.tries ?? CALL_TRIES);
    const parent = newTraceparent();
    for (let n = 1; ; n++) {
      let res                  = null;
      const headers = { Accept: 'application/json', ...(body === undefined ? {} : { 'Content-Type': 'application/json' }), ...this.#opts.headers };
      const key = bearerOf(headers);
      try {
        res = await this.#request(path, {
          ...this.#opts.init,
          method,
          headers,
          ...(body === undefined ? {} : { body: JSON.stringify(body) }),
          ...(this.#opts.signal ? { signal: this.#opts.signal } : {}),
        }, parent);
      } catch (err) {
        const caller = this.#opts.signal;
        if (caller?.aborted && Object.is(err, caller.reason)) throw err;
        if (err instanceof MemberAddressError) throw hideErrorCredentials(err, key, MemberAddressError);
        if (caller?.aborted) throw hideErrorCredentials(err, key);
        if (n >= tries) throw withTrace(hideErrorCredentials(err, key), sentTraceId(parent));
      }
      if (res && (res.status < 500 || await lasting(res))) return { res, key };
      if (res && n >= tries) throw await refusal(res, `${method} chat`, key);
      await res?.body?.cancel().catch(() => {});
      await this.#pause(n - 1);
    }
  }

  async #send() {
    const messageId = this.messageId;
    const body = sendBody(this.#opts.send ?? {}, messageId);
    const { res, key } = await this.#call('POST', '', body);
    if (!res.ok) {
      const err = await refusal(res, 'POST chat', key);
      if (!inProgress(err)) throw withChatModelConflict(err, messageId, body.conversationId, key);
    } else await res.body?.cancel().catch(() => {});
    this.#sent = true;
  }

  #isBuilder()          {
    return this.#opts.chatPath?.startsWith('/v1/workflows/') === true;
  }

  async #read()                         {
    const { res, key } = await this.#call('GET', `/${encodeURIComponent(this.messageId)}`);
    if (!res.ok) throw await refusal(res, 'GET chat', key);
    try {
      return hideRecordFailure(await res.json()                 , key);
    } catch (error) {
      throw withTrace(safeJsonError(error, key), responseTraceId(res));
    }
  }

  #reachedTerminalCursor(cursor         )          {
    if (typeof cursor !== 'string' || !this.#job) return false;
    const at = cursor.lastIndexOf('@');
    const seq = cursor.slice(at + 1);
    return cursor.slice(0, at) === this.#job && SEQ_TEXT.test(seq) && this.#seq >= Number(seq);
  }

  #settle(record               ) {
    if (record.status === 'cancelling') return;
    this.#record = record;
    this.turn.status = record.status;
    delete this.turn.question;
    if (record.status === 'done' && typeof record.response === 'string') this.turn.text = record.response;
    if (record.status === 'failed') this.turn.error = turnFailure(this.#reportedFailure, record);
    this.#reportedFailure = undefined;
    this.turn.final = true;
  }

  #countOutage(status        , code        , message        , traceId         )       {
    if (++this.#outages >= OUTAGE_DIALS) throw new EventsNotServed(status, code, message, true, traceId);
  }

  async #openEvents(query        , signal             )                                          {
    const caller = this.#opts.signal;
    caller?.throwIfAborted();
    if (this.#eventsTrace?.query !== query) this.#eventsTrace = { query, parent: newTraceparent() };
    const { parent } = this.#eventsTrace;
    const headers = { Accept: 'text/event-stream', ...this.#opts.headers };
    const key = bearerOf(headers);
    let res          ;
    try {
      res = await this.#request(`/${encodeURIComponent(this.messageId)}/events${query}`, {
        ...this.#opts.init,
        method: 'GET',
        headers,
        signal,
      }, parent);
    } catch (err) {
      caller?.throwIfAborted();
      if (err instanceof MemberAddressError) throw hideErrorCredentials(err, key, MemberAddressError);
      this.#countOutage(0, 'network_error', 'could not connect to the events route', sentTraceId(parent));
      throw withTrace(hideErrorCredentials(err, key), sentTraceId(parent));
    }
    if (caller?.aborted) {
      void res.body?.cancel().catch(() => {});
      caller.throwIfAborted();
    }
    if (!res.ok) {
      const err = await refusal(res, 'GET events', key);
      caller?.throwIfAborted();
      if (res.status === 401 || res.status === 403) throw err;
      if (res.status === 501 || EVENTS_NEVER_SERVED.has(err.code) || (res.status < 500 && res.status !== 429)) {
        throw new EventsNotServed(err.status, err.code, errorWords(err), false, err.traceId);
      }
      this.#countOutage(err.status, err.code, errorWords(err), err.traceId);
      throw new Error(err.message);
    }
    this.#outages = 0;
    this.#historyExpired = res.headers.get('X-Hoppy-Chat-History') === 'expired';
    return { res, key };
  }

  async *#dial(keepExpiredPrefix         )                             {
    const cursor = this.cursor;
    const conn = new AbortController();
    const signal = this.#opts.signal ? AbortSignal.any([this.#opts.signal, conn.signal]) : conn.signal;
    const deadMs = this.#opts.heartbeatMs ?? HEARTBEAT_DEAD_MS;
    let timer                             ;
    const beat = () => {
      timer?.abort();
      timer = new AbortController();
      this.#clock.sleep(deadMs, timer.signal).then(() => conn.abort(new Error(`no heartbeat in ${deadMs} ms`)), () => {});
    };
    const at = cursor ? cursor.lastIndexOf('@') : -1;
    const query = cursor
      ? `?job=${encodeURIComponent(cursor.slice(0, at))}&after=${encodeURIComponent(cursor.slice(at + 1))}`
      : this.#opts.snapshot ? '?from=snapshot' : '';
    beat();
    try {
      const { res, key } = await this.#openEvents(query, signal);
      if (res.status === 204 && this.historyExpired) {
        if (this.#opts.throwOnExpiredHistory && !keepExpiredPrefix) throw new EventsNotServed(204, 'chat_history_expired', 'The event history has expired.');
        return;
      }
      if (!res.body) throw new Error(`GET events answered ${res.status} with no body`);
      const reader = res.body.getReader();
      // Some fetch implementations leave a quiet body open after their signal aborts.
      const cancel = () => { void reader.cancel().catch(() => {}); };
      signal.addEventListener('abort', cancel, { once: true });
      if (signal.aborted) cancel();
      const sse = new SseParser();
      this.#begun = false;
      try {
        for (;;) {
          const { value, done } = await reader.read().catch(error => {
            const caller = this.#opts.signal;
            throw caller?.aborted && Object.is(error, caller.reason) ? error : hideErrorCredentials(error, key);
          });
          signal.throwIfAborted();
          if (done && sse.pending) throw new Error('the stream ended inside an event');
          if (done) return;
          const { events, heartbeat } = sse.push(value);
          if (heartbeat) beat();
          for (const raw of events) {
            const e = this.#take(raw, key);
            if (!e) continue;
            beat();
            yield e;
            if (isTerminal(e)) return;
          }
        }
      } finally {
        signal.removeEventListener('abort', cancel);
        await reader.cancel().catch(() => {});
      }
    } finally {
      timer?.abort();
      conn.abort();
    }
  }

  #builderMilestone(milestone         )                    {
    if (typeof milestone !== 'string') return null;
    const stage = Object.keys(BUILDER_MILESTONE_LABELS).indexOf(milestone);
    if (stage <= this.#builderStage) return null;
    this.#builderStage = stage;
    return { v: 1, kind: 'builder.milestone', job: '', seq: 0, id: '', milestone };
  }

  #take(raw          , key        )                    {
    const first = !this.#begun;
    this.#begun = true;
    let e            ;
    try {
      e = JSON.parse(raw.data);
    } catch {
      this.#bad++;
      return null;
    }
    if (this.#opts.chatPath && raw.event === 'builder.milestone' && !raw.hasId && e?.kind === 'builder.milestone') {
      return this.#builderMilestone(e.milestone);
    }
    if (!e || typeof e !== 'object' || typeof e.job !== 'string' || !e.job) return null;
    if (raw.event === 'restarted') {
      // Check the message prefix so another message cannot reset this reader or expose its reply.
      const named = jobParts(e.job);
      if (raw.hasId || !first || !named || named.attempt !== e.attempt) return null;
      const attempt = named.attempt;
      const followed = jobParts(this.#job);
      if (!followed || followed.prefix !== named.prefix || attempt <= followed.attempt) return null;
      restart(this.turn, attempt);
      this.#reportedFailure = undefined;
      [this.#job, this.#seq] = [e.job, -1];
      return { v: 1, kind: 'restarted', job: e.job, seq: 0, attempt, id: this.#cursor ?? '', [RESTART_MARK]: true }                  ;
    }
    const seq = seqOf(e.seq);
    if (seq === null || raw.id !== `${e.job}@${seq}`) return null;
    e.seq = seq;
    if (this.#job === null ? jobParts(e.job) === null : e.job !== this.#job) return null;
    if (e.seq <= this.#seq) return null;
    if (e.kind === 'agent.snapshot' && seqOf(e.upto_seq) !== e.seq) return null;
    e.id = raw.id;
    hideEventFailure(e, key);
    const earlierError = this.turn.error;
    fold(this.turn, e);
    if (this.turn.error !== earlierError) this.#reportedFailure = reportedFailure(e);
    [this.#job, this.#seq] = [e.job, e.seq];
    this.#cursor = `${this.#job}@${this.#seq}`;
    return e;
  }
}
