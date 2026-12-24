import { AgentHostError, AgentMessagesError, LASTING_503,                                      } from '../typescript/src/index.js';
import {                         errorTraceId, errorWords, inProgress, noCapacity, starting, StreamError } from '../typescript/src/stream.js';
import { TaskFailed, TaskRefused } from './task.js';

export class UsageError extends Error {}
export class ArgError extends UsageError {}
export class HopscotchDown extends Error {}

/** Reads a required command argument. */
export function need(value                    , what        )         {
  if (!value) throw new UsageError(`${what} is missing`);
  return value;
}

export const TEAM_HARNESSES = new Map                         ([
  ['Claude Code', 'Claude Code'], ['Codex', 'Codex'], ['OpenCode', 'OpenCode'],
  ['claude-code', 'Claude Code'], ['codex', 'Codex'], ['opencode', 'OpenCode'],
]);

export function teamStartInput(name         , role         , folder         , starter         )            {
  const harness = name === undefined ? undefined : TEAM_HARNESSES.get(name);
  if (name !== undefined && !harness) throw new UsageError('Choose Claude Code, Codex or OpenCode.');
  if (role !== undefined) return { harness, role, folder, starter };
  if (folder !== undefined) throw new UsageError('Choose a role to set a folder.');
  if (starter !== undefined) throw new UsageError('Choose a role to set a starter chat.');
  if (!harness) throw new UsageError('Choose a harness or a role.');
  return { harness };
}

                                                                                                     
                                                                                                                                                                                

/** Reports a follow error together with the id of the message already accepted. */
export class WhileFollowing extends Error {
           messageId        ;
           refusal         ;
  constructor(messageId        , refusal         ) {
    super((refusal         )?.message ?? String(refusal));
    this.name = 'WhileFollowing';
    this.messageId = messageId;
    this.refusal = refusal;
  }
}

/** Wraps a capacity refusal with the accepted message id. Rethrows other errors. */
export const whileFollowing = (messageId        ) => (e         )        => {
  throw classify(e).kind === 'full' ? new WhileFollowing(messageId, e) : e;
};

const STILL_GOING = ['result_timeout', 'run_timeout', 'message_timeout'];

function answered(status        , code        , message        )             {
  const kind       =
    code === 'stream_cut' ? 'retry'
    : noCapacity({ status, code }) ? 'full'
    : inProgress({ status, code }) || (status === 202 && STILL_GOING.includes(code)) ? 'in_progress'
    : starting({ status, code }) ? 'starting'
    : status === 404 && code === 'agent_not_found' ? 'gone'
    : status === 501 || (status === 503 && LASTING_503.includes(code)) ? 'refused'
    : status >= 500 || status === 429 ? 'retry'
    : 'refused';
  return { kind, status, code, message };
}

/** Maps refusals and transport failures to the outcomes used by the CLI and MCP. */
export function classify(e         )             {
  if (e instanceof WhileFollowing) return { ...classify(e.refusal), taken: e.messageId };
  const classified = classifyError(e);
  const traceId = errorTraceId(e);
  if (!traceId) return classified;
  return { ...classified, traceId };
}

function classifyError(e         )             {
  if (e instanceof UsageError) return { kind: 'usage', status: 0, code: 'usage', message: e.message };
  if (e instanceof HopscotchDown) return { kind: 'retry', status: 0, code: 'unreachable', message: e.message };
  if (e instanceof AgentHostError || e instanceof StreamError) {
    const c = answered(e.status, e.code, e.message);
    if (e.chatConflict) c.chatConflict = e.chatConflict;
    return c.kind === 'full' ? { ...c, retryAfter: e.retryAfter } : c;
  }
  if (e instanceof AgentMessagesError) {
    switch (e.why) {
      case 'input': return { kind: 'usage', status: 0, code: 'usage', message: e.message };
      case 'transport': return { kind: 'retry', status: 0, code: 'unreachable', message: e.message };
      case 'timeout': return { kind: 'retry', status: 0, code: 'timeout', message: e.message };
      case 'tool': return { kind: 'refused', status: 0, code: 'tool_error', message: e.message };
      case 'response': return { kind: 'unknown', status: 0, code: 'bad_response', message: e.message };
      case 'rpc': return { kind: 'refused', status: e.status ?? 0, code: String(e.code ?? e.why), message: e.message };
      default: return answered(e.status ?? 0, String(e.code ?? e.why), e.message);
    }
  }
  if (e instanceof TaskRefused) {
    const kind       = e.code === 'agent_busy' ? 'in_progress' : e.code === 'pull_refused' ? 'refused' : 'usage';
    return { kind, status: 0, code: e.code, message: e.message };
  }
  if (e instanceof TaskFailed) return { kind: 'refused', status: 0, code: e.code, message: e.message };
  const words = (e         )?.message ?? e;
  return isTransportError(e)
    ? { kind: 'retry', status: 0, code: 'unreachable', message: `could not reach the brain: ${words}` }
    : { kind: 'unknown', status: 0, code: 'internal_error', message: `error inside hoppy: ${words}` };
}

const NETWORK_CODE = /^(ECONN|ENOTFOUND|EAI_|ETIMEDOUT|EHOSTUNREACH|ENETUNREACH|ENETDOWN|EPIPE|UND_ERR_)/;

// Node's fetch uses TypeError for both lost connections and invalid calls.
function isTransportError(e         )          {
  const error = e                                                                        ;
  const words = errorWords(e);
  return error?.name === 'TimeoutError' || error?.name === 'AbortError' ||
    (e instanceof TypeError && (words === 'fetch failed' || words === 'terminated')) ||
    NETWORK_CODE.test(String(error?.code ?? error?.cause?.code ?? ''));
}

export const exitCode = (c            ) => (c.kind === 'usage' ? 2 : c.kind === 'retry' && c.status === 0 ? 3 : c.kind === 'full' ? 4 : 1);

export function fullWords(c            )         {
  return c.taken
    ? `message ${c.taken} was taken, but our servers are full, so following it stopped; check on it again in ${waitWords(c.retryAfter)}`
    : `our servers are full, so nothing was started; try again in ${waitWords(c.retryAfter)}`;
}

export function waitWords(seconds                           )         {
  if (!seconds) return 'a few minutes';
  if (seconds < 60) return `about ${seconds} second${seconds === 1 ? '' : 's'}`;
  const minutes = Math.ceil(seconds / 60);
  return `about ${minutes} minute${minutes === 1 ? '' : 's'}`;
}

/** An expired wait is still a successful MCP call while the task runs. */
export const isError = (c            ) => !(c.kind === 'in_progress' && c.status === 202);
