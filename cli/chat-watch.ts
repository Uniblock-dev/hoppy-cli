import { AgentHostError, type AgentHost, type MessageStatus } from '../typescript/src/index.ts';
import { isActiveSavedStatus } from '../typescript/src/rules.ts';
import { errorWords, EventsNotServed, LiveReader, StreamError, type LiveOptions, type MessageRecord } from '../typescript/src/stream.ts';
import { type Clock, realClock } from '../typescript/src/wire.ts';

type WatchPhase =
  | { phase: 'following' | 'polling' | 'waitingForAnswer' }
  | { phase: 'finished'; refusal?: { error: unknown } }
  | { phase: 'detached'; reason: 'deadline' | 'cancelled' };

export type ChatWatchState = WatchPhase & { latest: MessageStatus; cursor: string | null; deadline: number };

type WatchInput =
  | { kind: 'progress'; cursor: string | null }
  | { kind: 'record'; latest: MessageStatus; via: 'following' | 'polling' }
  | { kind: 'fallback' }
  | { kind: 'retry'; now: number }
  | { kind: 'finish' }
  | { kind: 'refuse'; error: unknown }
  | { kind: 'stop'; reason: 'deadline' | 'cancelled' };

/** Tracks the last record and safe cursor as a watch changes transport or ends. */
export function advanceChatWatch(state: ChatWatchState, input: WatchInput): ChatWatchState {
  if (state.phase === 'finished' || state.phase === 'detached') return state;
  switch (input.kind) {
    case 'progress': return { ...state, cursor: input.cursor };
    case 'fallback': return advanceChatWatch(state, { kind: 'record', latest: state.latest, via: 'polling' });
    case 'record': {
      const { latest, via } = input;
      const phase = latest.status === 'waiting' ? 'waitingForAnswer' : isActiveSavedStatus(latest.status) ? via : 'finished';
      return { ...state, latest, phase };
    }
    case 'retry': return input.now < state.deadline ? state : { ...state, phase: 'detached', reason: 'deadline' };
    case 'finish': return { ...state, phase: 'finished' };
    case 'refuse': return { ...state, phase: 'finished', refusal: { error: input.error } };
    case 'stop': return { ...state, phase: 'detached', reason: input.reason };
  }
}

async function waitUntil(at: number, clock: Clock, signal?: AbortSignal): Promise<void> {
  const delay = at - clock.now();
  if (delay <= 0 || signal?.aborted) return;
  await clock.sleep(delay, signal).catch(() => {});
}

type PollOptions = {
  signal?: AbortSignal;
  pollMs: number;
  finalRead?: boolean;
  onQuestion?: (record: MessageStatus) => void;
  onRecord?: (record: MessageStatus) => void;
  retryDelay?: (error: unknown) => number | undefined;
  clock?: Clock;
};

/** Polls under the watch deadline. Callers can reserve time for one final read or keep waiting for an answer. */
export async function pollChatWatch(host: AgentHost, agentId: string, state: ChatWatchState, options: PollOptions): Promise<ChatWatchState> {
  const { signal, pollMs, finalRead, onQuestion, onRecord, retryDelay, clock = realClock } = options;
  const { deadline } = state;
  const budget = deadline - clock.now();
  const finalReadAt = finalRead ? deadline - Math.min(100, pollMs, budget / 4) : deadline;
  let delay = finalRead && budget <= pollMs ? budget / 2 : pollMs;
  state = advanceChatWatch(state, { kind: 'fallback' });
  while (state.phase === 'polling' || (state.phase === 'waitingForAnswer' && onQuestion)) {
    if (state.phase === 'waitingForAnswer') onQuestion?.(state.latest);
    await waitUntil(Math.min(clock.now() + delay, finalReadAt), clock, signal);
    if (signal?.aborted) return advanceChatWatch(state, { kind: 'stop', reason: 'cancelled' });
    const readAt = clock.now();
    if (readAt >= deadline) return advanceChatWatch(state, { kind: 'stop', reason: 'deadline' });
    const lastRead = finalRead && readAt >= finalReadAt;
    try {
      const latest = await host.agents.message(agentId, state.latest.messageId, { deadline, signal });
      state = advanceChatWatch(state, { kind: 'record', latest, via: 'polling' });
      onRecord?.(latest);
      delay = pollMs;
    } catch (error) {
      if ((!finalRead || lastRead) && !signal?.aborted && error instanceof DOMException && error.name === 'TimeoutError' && !('timedOut' in error)
        && clock.now() >= Math.max(readAt + 1, Math.floor(deadline))) {
        return advanceChatWatch(state, { kind: 'stop', reason: 'deadline' });
      }
      const retry = signal?.aborted ? undefined : retryDelay?.(error);
      if (retry === undefined) {
        state = advanceChatWatch(state, { kind: 'refuse', error });
        break;
      }
      state = advanceChatWatch(state, { kind: 'retry', now: clock.now() });
      delay = retry;
    }
    if (lastRead) return advanceChatWatch(state, { kind: 'finish' });
  }
  if (state.phase === 'finished' && state.refusal) throw state.refusal.error;
  return state;
}

/** Follows an existing chat until the given deadline in Unix milliseconds or caller cancellation. */
export function openChatWatch(options: Omit<LiveOptions, 'signal' | 'send' | 'messageId' | 'onWaiting' | 'replayDeadlineMs'> & { messageId: string; onWaiting?: (record: MessageStatus) => void }, deadline: number, caller?: AbortSignal) {
  const { onWaiting, ...live } = options;
  const stop = new AbortController();
  const abort = () => stop.abort();
  const messageStatus = (record: MessageRecord): MessageStatus => ({
    messageId: live.messageId,
    status: record.status,
    response: record.response ?? null,
    ...(record.layout === undefined ? {} : { layout: record.layout }),
    error: record.error ?? null,
    reason: record.reason ?? null,
    ...(record.failure ? { failure: record.failure } : {}),
    files: (record.files ?? []) as MessageStatus['files'],
    ...(record.question ? { question: record.question } : {}),
    ...(record.declinedQuestion === 'live' || record.declinedQuestion === 'reply' ? { declinedQuestion: record.declinedQuestion } : {}),
    ...(record.conversationId === undefined ? {} : { conversationId: record.conversationId }),
  });
  const clock = live.clock ?? realClock;
  const reader = new LiveReader({ ...live, signal: stop.signal, replayDeadlineMs: deadline, throwOnExpiredHistory: true, onWaiting: onWaiting && ((record) => onWaiting(messageStatus(record))) });
  caller?.addEventListener('abort', abort, { once: true });
  if (caller?.aborted) abort();
  let expired = false;
  const timerStop = new AbortController();
  clock.sleep(Math.max(0, deadline - clock.now()), timerStop.signal).then(() => {
    expired = true;
    stop.abort(new DOMException('The chat watch reached its deadline.', 'TimeoutError'));
  }, () => {});

  return {
    reader,
    signal: stop.signal,
    abort,
    timedOut: () => expired,
    close() {
      timerStop.abort();
      caller?.removeEventListener('abort', abort);
    },
    async final(): Promise<MessageStatus> {
      return messageStatus(await reader.final());
    },
  };
}

/** Keeps the polling decision available to callers and preserves SDK error fields. */
export function chatStreamError(error: unknown): unknown {
  if (error instanceof StreamError && !(error instanceof EventsNotServed)) {
    return new AgentHostError(error.status, error.code, errorWords(error), undefined, error.retryAfter, error.traceId);
  }
  return error;
}
