import { apiBase, errorWords, hideConfiguredCredential, newTraceparent, responseTraceId, sentTraceId, tracedFetch,                 } from './stream.js';
import {             realClock } from './wire.js';

                                                               

                                   
                    
                                        
                       
                       
                                          
  

                                                                                                        

export class AgentMessagesError extends Error {
           why                  ;
           status         ;
           code                  ;
           traceId         ;
  constructor(why                  , message        , detail                                                                = {}) {
    super(message);
    this.name = 'AgentMessagesError';
    this.why = why;
    if (detail.status !== undefined) this.status = detail.status;
    if (detail.code !== undefined) this.code = detail.code;
    this.traceId = detail.traceId;
  }
}

                                    
              
                
                       
                   
                                                                   
                
  

export const AGENT_MESSAGE_WAIT_MAX = 50;
export const AGENT_MESSAGE_WAIT_DEFAULT = 30;
const DEFAULT_TIMEOUT = 120;
const HIDDEN = '[agent token hidden]';
const STATUSES = new Set(['running', 'done', 'failed']);

const isObject = (v         )                               => !!v && typeof v === 'object' && !Array.isArray(v);
const isPeer = (v         )            => isObject(v) && typeof v.id === 'string' && typeof v.name === 'string' && typeof v.state === 'string';

function configuredAgentListener(address        )          {
  const runtime = globalThis                                                      ;
  const configured = runtime.process?.env?.AGENT_API_URL;
  if (address !== configured?.replace(/\/+$/, '')) return false;
  const listener = /^http:\/\/([a-z0-9.]+):[0-9]+(\/agent\/v1)$/i.exec(address);
  if (!listener || listener[2] !== '/agent/v1') return false;
  const host = listener[1].toLowerCase();
  if (host === 'host.docker.internal') return true;
  if (!/^(?:0|[1-9]\d{0,2})(?:\.(?:0|[1-9]\d{0,2})){3}$/.test(host)) return false;
  const [first, second] = host.split('.').map(Number);
  return first === 10 || (first === 172 && second >= 16 && second <= 31) || (first === 192 && second === 168);
}

function waitArgument(waitSeconds         )                            {
  if (waitSeconds === undefined) return {};
  if (typeof waitSeconds !== 'number' || !Number.isInteger(waitSeconds) || waitSeconds < 0 || waitSeconds > AGENT_MESSAGE_WAIT_MAX)
    throw new AgentMessagesError('input', `waitSeconds is a whole number from 0 to ${AGENT_MESSAGE_WAIT_MAX}`);
  return { wait_seconds: waitSeconds };
}

function outcomeOf(text        , hide                       )                      {
  let value         ;
  try {
    value = JSON.parse(text);
  } catch {
    throw new AgentMessagesError('response', 'the agents server answered text that is not a JSON outcome');
  }
  if (!isObject(value) || typeof value.message_id !== 'string' || !value.message_id || typeof value.status !== 'string' || !STATUSES.has(value.status))
    throw new AgentMessagesError('response', hide('the agents server answered an outcome without a message_id and a status of running, done or failed'));
  const status = value.status                                 ;
  if (status === 'done' && typeof value.reply !== 'string') throw new AgentMessagesError('response', 'the agents server answered done without a reply');
  if (status === 'failed' && typeof value.error !== 'string') throw new AgentMessagesError('response', 'the agents server answered failed without an error');
  const to = isObject(value.to) && typeof value.to.id === 'string' && typeof value.to.name === 'string' ? { id: value.to.id, name: value.to.name } : null;
  return { messageId: value.message_id, status, reply: status === 'done' ? (value.reply          ) : null, error: status === 'failed' ? hide(value.error          ) : null, to };
}

/** Uses the agent's own credential from its machine. Errors keep the credential hidden. */
export class AgentMessages {
           url        ;
           #token        ;
                   doFetch              ;
                   timeout        ;
                   clock       ;
                   client            ;
          nextId = 1;

  constructor(options                      , client             = 'sdk-ts') {
    if (!options?.url || typeof options.url !== 'string') throw new Error('AgentMessages needs url: the agent API address the machine has in AGENT_API_URL');
    if (!options.token || typeof options.token !== 'string') throw new Error('AgentMessages needs token: the agent token the machine has in AGENT_TOKEN');
    this.url = options.url.replace(/\/+$/, '');
    this.#token = options.token;
    this.doFetch = options.fetch ?? globalThis.fetch.bind(globalThis);
    this.timeout = options.timeout ?? DEFAULT_TIMEOUT;
    this.clock = options.clock ?? realClock;
    this.client = client;
  }

  /** Other agents in the workspace, while this agent works on a task from that workspace. */
  async list()                  {
    const result = await this.call('list_agents', {});
    const structured = result.structuredContent;
    if (!isObject(structured) || !Array.isArray(structured.agents))
      throw new AgentMessagesError('response', 'the agents server answered no structured list of agents; this brain is older than this client');
    if (!structured.agents.every(isPeer)) throw new AgentMessagesError('response', 'the agents server answered a structured list whose rows are not id, name and state');
    return structured.agents.map((a) => ({ id: a.id, name: a.name, state: a.state }));
  }

  /** Sends once and waits up to waitSeconds (0 to 50). Use check(messageId) after a lost reply. */
  async send(to        , message        , options                           = {})                               {
    if (typeof to !== 'string' || !to.trim()) throw new AgentMessagesError('input', "to is required: the other agent's name or id");
    if (typeof message !== 'string' || !message.trim()) throw new AgentMessagesError('input', 'message is required');
    const wait = waitArgument(options.waitSeconds);
    return outcomeOf(await this.text(await this.call('message_agent', { to, message, ...wait })), this.hide);
  }

  /** Reads a sent message. Waits 0 to 50 seconds, with a server default of 30. */
  async check(messageId        , options                           = {})                               {
    if (typeof messageId !== 'string' || !messageId.trim()) throw new AgentMessagesError('input', 'messageId is required');
    const wait = waitArgument(options.waitSeconds);
    return outcomeOf(await this.text(await this.call('check_agent_message', { message_id: messageId, ...wait })), this.hide);
  }

                   hide = (text        ) => hideConfiguredCredential(text, this.#token, HIDDEN, true);

          async text(result                         )                  {
    const content = Array.isArray(result.content) ? result.content : null;
    const texts = content?.filter((c)                                      => isObject(c) && c.type === 'text' && typeof c.text === 'string').map((c) => c.text) ?? [];
    if (!content || !texts.length) throw new AgentMessagesError('response', 'the agents server answered a result with no text');
    return texts.join('\n');
  }

          async call(name        , args                         )                                   {
    const base = apiBase(this.url, configuredAgentListener);
    const id = this.nextId++;
    const parent = newTraceparent();
    const controller = new AbortController();
    const timer = new AbortController();
    this.clock.sleep(this.timeout * 1000, timer.signal, { unref: true }).then(() => controller.abort(), () => {});
    let res                      ;
    let body         ;
    try {
      res = await tracedFetch(this.doFetch, this.client, `${base}/agents/mcp`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${this.#token}`, 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id, method: 'tools/call', params: { name, arguments: args } }),
        // A redirect would carry the token and the message to whatever address the answer names.
        redirect: 'error',
        signal: controller.signal,
      }, parent);
      try {
        body = await res.json();
      } catch (e) {
        if (controller.signal.aborted) throw e;
        body = undefined;
      }
    } catch (e) {
      const detail = { traceId: responseTraceId(res) ?? sentTraceId(parent) };
      if (controller.signal.aborted) throw new AgentMessagesError('timeout', `${name} took longer than ${this.timeout} s`, detail);
      const cause = (e                                    )?.cause?.message ?? '';
      const text = `${errorWords(e)}${cause ? `: ${cause}` : ''}`;
      if (/redirect/i.test(text)) throw new AgentMessagesError('transport', 'the agents server answered a redirect, which this client never follows', detail);
      throw new AgentMessagesError('transport', this.hide(`could not reach the agents server: ${text}`), detail);
    } finally {
      timer.abort();
    }
    if (!res.ok) {
      const err = isObject(body) && isObject(body.error) ? body.error : {};
      const code = typeof err.code === 'string' ? this.hide(err.code) : `http_${res.status}`;
      const message = typeof err.message === 'string' ? this.hide(err.message) : `the agents server answered ${res.status}`;
      throw new AgentMessagesError('http', message, { status: res.status, code, traceId: responseTraceId(res) });
    }
    if (!isObject(body) || body.id !== id) throw new AgentMessagesError('response', 'the agents server answered something that is not the JSON-RPC answer to this call');
    if (isObject(body.error)) {
      const code = typeof body.error.code === 'number' || typeof body.error.code === 'string' ? body.error.code : undefined;
      throw new AgentMessagesError('rpc', this.hide(typeof body.error.message === 'string' ? body.error.message : 'the agents server answered a JSON-RPC error'), { ...(code !== undefined ? { code: typeof code === 'string' ? this.hide(code) : code } : {}) });
    }
    if (!isObject(body.result)) throw new AgentMessagesError('response', 'the agents server answered neither a result nor an error');
    if (body.result.isError === true) throw new AgentMessagesError('tool', this.hide(await this.text(body.result).catch(() => 'the agents server refused without saying why')), { status: res.status });
    return body.result;
  }
}
