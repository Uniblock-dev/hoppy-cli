import { randomUUID } from 'node:crypto';
                                                                                              
import { EventsNotServed, fold, hideTickets, isRestarted, newTurn, StreamError,                                } from '../typescript/src/stream.js';
import { advanceChatWatch, chatStreamError, openChatWatch, pollChatWatch,                     } from './chat-watch.js';
import { classify, whileFollowing } from './errors.js';
import { hiddenValue, layoutAfterScrub, mcpResult as result } from './hidden.js';
                                                     
import { REMOTE } from './task.js';
import { answerInHoppyText, expiredQuestionNotice, hiddenId, keepsWord, QUESTION_EXPIRED_LINE, releaseEvents, waitingQuestionDisplay } from './words.js';

                                  
                                           
                                                                                                                

const CHAT_WAIT = 10;
const READ_MS = 1000;
const QUIET_MS = 300;
export const REPLY_MAX = 2500;
const STEPS_MAX = 10;
const SHORT_RESULT_BYTES = 8000;
const TITLE_MAX = 80;
const EVENTS       = { type: 'boolean', description: 'Also give the available agent events, full tool steps, whole reply, full file list and saved reply layout. Leave it out unless the short answer is not enough.' };

                                                                                                                                     

                                                                                                                                                                                                                                        

const messageShape = (agentId        , m               , l      ) => ({
  agentId,
  messageId: m.messageId,
  status: m.status,
  response: m.response ?? null,
  error: m.error ?? null,
  reason: m.reason ?? null,
  ...(m.failure ? { failure: m.failure } : {}),
  files: m.files ?? [],
  ...l,
});

                                                                                                                                          

function clipBytes(text        , maxBytes        )         {
  if (Buffer.byteLength(text) <= maxBytes) return text;
  let bytes = 3;
  let end = 0;
  for (const character of text) {
    bytes += Buffer.byteLength(character);
    if (bytes > maxBytes) break;
    end += character.length;
  }
  return `${text.slice(0, end)}...`;
}

function stepLabel(name               , detail               , hide                          , full         )         {
  const tool = name ?? 'tool';
  const title = detail && detail !== name ? hide(detail).replace(/\s+/g, ' ') : '';
  const label = full ? tool : clipBytes(hide(tool), TITLE_MAX + 3);
  const shown = full ? (title.length > TITLE_MAX ? `${title.slice(0, TITLE_MAX)}...` : title) : clipBytes(title, TITLE_MAX + 3);
  return shown ? `${label}: ${shown}` : label;
}

function view(m               , l      , hide                          , full         )       {
  // Scrub first so truncation cannot leave part of a key visible.
  const reply = hide(m.status === 'done' ? (m.response ?? l.text) : l.text);
  const steps = l.steps.map((x) => `${stepLabel(x.name, x.title, hide, full)}: ${x.done ? (x.status ?? 'done') : 'running'}${x.seconds !== null ? ` (${x.seconds} s)` : ''}`);
  const stepsCut = full ? 0 : Math.max(0, steps.length - STEPS_MAX);
  const savedRoom = Math.max(0, STEPS_MAX - steps.length);
  const savedToolCallsCut = full ? 0 : Math.max(0, (l.savedToolCalls?.length ?? 0) - savedRoom);
  const saved = l.savedToolCalls?.slice(savedToolCallsCut);
  return {
    reply, replyCut: 0, steps: steps.slice(stepsCut), stepsCut,
    ...(saved?.length ? { savedToolCalls: saved.map(({ tool, detail }) => stepLabel(tool, detail, hide, full)) } : {}),
    ...(savedToolCallsCut ? { savedToolCallsCut } : {}),
  };
}

function messageText(agentId        , m               , l      , v      , expiry                    , filesCut = 0)         {
  const steps = v.steps.length
    ? [v.stepsCut ? `Steps (the last ${v.steps.length}; ${v.stepsCut} earlier steps left out, agent_steps with message_id ${m.messageId} lists them all):` : 'Steps:', ...v.steps.map((x) => `  ${x}`)]
    : [];
  const cut = v.replyCut ? ` (its last ${v.reply.length} characters; ${v.replyCut} earlier characters left out, check_message with events: true gives all of it)` : '';
  const lines = [REMOTE];
  if (m.status === 'done') lines.push(`Message ${m.messageId} on agent ${agentId} is done.`, ...steps, `Reply${cut}:\n${v.reply}`);
  else if (expiry) lines.push(expiry, ...steps);
  else if (m.status === 'failed' && (m.reason ?? m.error) === 'cancelled') lines.push(`Message ${m.messageId} on agent ${agentId} was cancelled.`, ...steps);
  else if (m.status === 'failed') lines.push(`Message ${m.messageId} on agent ${agentId} failed: ${m.error ?? m.reason ?? 'no reason given'}`, ...steps);
  else {
    lines.push(`Message ${m.messageId} on agent ${agentId} is still running${l.state ? ` (${l.state})` : ''}.`);
    if (l.live) lines.push(...(l.events.length ? [] : ['Nothing new since the last check.']), ...steps, ...(v.reply ? [`Reply text so far${cut}:\n${v.reply}`] : []));
    if (l.eventsTooLarge) lines.push('Call cancel_message to stop it.');
    else lines.push(
      `Call check_message with agent ${agentId} and message_id ${m.messageId}${l.cursor ? ` and after ${l.cursor}` : ''} to see what comes next, or cancel_message to stop it.`
    );
  }
  if (l.eventsPartial) lines.push('The events are partial.');
  if (v.savedToolCalls) lines.push('Saved tool calls (execution state unknown)', ...v.savedToolCalls.map((call) => `  ${call}`));
  if (v.savedToolCallsCut) lines.push(`${v.savedToolCallsCut} saved tool ${v.savedToolCallsCut === 1 ? 'call' : 'calls'} left out. Call check_message with events: true to see them all.`);
  if (filesCut) lines.push(`${filesCut} ${filesCut === 1 ? 'file' : 'files'} left out. Call check_message with events: true to see the full file list.`);
  return lines.join('\n');
}

function answer(agentId        , m               , l      , a          , { hide, sent }                                    , conversationId         ) {
  const expiry = expiredQuestionNotice(agentId, m, hide);
  if (expiry) m = { ...m, error: QUESTION_EXPIRED_LINE, question: undefined };
  const full = a.events === true;
  const preview = !expiry && conversationId && (full ? conversationId : clipBytes(hide(conversationId), 128));
  const longId = Boolean(preview) && preview !== conversationId;
  const files = full ? m.files ?? [] : (m.files ?? []).map((file) => ({ ...file, path: clipBytes(hide(file.path), 512) }));
  const render = (text        , value                         , keepId = true) => {
    if (l.eventsTooLarge) {
      const saved = m.status === 'done' && m.response != null ? 'saved reply' : 'message status';
      text += '\nThe next part of the event history is too large to read.';
      text += l.events.length
        ? ` You can try check_message with after ${l.cursor}. If it is still too large, use the ${saved}.`
        : ` Use the ${saved}.`;
    }
    if (!preview) return result(text, keepId && expiry?.conversationId ? { ...value, conversationId: expiry.conversationId } : value, false, hide);
    let followUp = `send follow-ups with conversation ${preview}`;
    if (!keepId) followUp = 'use list_conversations for the full conversation ID';
    else if (preview !== conversationId) followUp = 'send follow-ups with the conversationId in the JSON';
    return result(`In conversation ${preview}: ${followUp}.\n${text}`, keepId ? { ...value, conversationId } : value, false, hide);
  };
  const small = (value         ) => Buffer.byteLength(JSON.stringify(value)) <= SHORT_RESULT_BYTES;
  // The stdio server scrubs the result once more, which can grow it, so measure that form too.
  const fits = (reply                           ) => small(reply) && small(hiddenValue(reply, sent));
  const display = waitingQuestionDisplay(agentId, m, hide);
  const fallback = (replyCut        ) => {
    const read = `The reply was too large for the short form. Call check_message with agent ${agentId} and message_id ${m.messageId} and events: true to read it in full.`;
    const link = display?.answerUrl;
    const rawChat = expiry?.conversationId ?? conversationId ?? (display ? m.conversationId ?? undefined : undefined);
    const chat = rawChat && hiddenId(rawChat, hide);
    const notice = (url                           , field                           , id                    , json         , cursor               ) => {
      let open = '';
      if (url) open = `\n[Answer it in Hoppy](${url})`;
      else if (display) open = `\n${answerInHoppyText(null)}${id ? `\nConversation ID: ${id}` : ''}`;
      return result(`${read}${open}`, {
        agentId, messageId: m.messageId, status: m.status, cursor, ...(field ? { answerUrl: field } : {}), conversationId: json ? id : undefined,
        replyCut, stepsCut: l.steps.length, savedToolCallsCut: l.savedToolCalls?.length ?? 0, filesCut: m.files?.length ?? 0,
      }, false, hide);
    };
    // Copies of an ID go before the link does.
    const tries = [
      ...(link ? [[link, link, true], [link, null, true], [link, null, false]]          : []),
      [null, null, true], [null, null, false],
    ]         ;
    for (const [url, field, json] of tries) {
      for (const cursor of [l.cursor, null]) {
        const reply = notice(url, field, chat, json, cursor);
        if (fits(reply)) return reply;
      }
    }
    return notice(null, null, undefined, false, null);
  };
  if (display) {
    const { question, prompt, answerFailed, answerUrl } = display;
    const answer = answerUrl ? `[Answer it in Hoppy](${answerUrl})` : answerInHoppyText(answerUrl);
    const text = `Message ${m.messageId} is waiting. ${answerFailed ? 'Answer not delivered. ' : ''}${hide(prompt)}\n${answer}`;
    const value = { ...messageShape(agentId, m, l), files, question, answerUrl };
    const candidate = render(text, value);
    if (full || fits(candidate)) return candidate;
    if (longId) {
      const withoutId = render(text, value, false);
      if (fits(withoutId)) return withoutId;
    }
    return fallback(hide(m.response ?? l.text).length);
  }
  const v = view(m, l, hide, full);
  if (full) return render(messageText(agentId, m, l, v, expiry?.text), { ...messageShape(agentId, m, l), layout: layoutAfterScrub(m, hide) });

  const shape = {
    agentId,
    messageId: m.messageId,
    status: m.status,
    error: m.error ?? null,
    reason: m.reason ?? null,
    ...(m.failure ? { failure: m.failure } : {}),
    state: l.state,
    cursor: l.cursor,
    ...(l.eventsPartial ? { eventsPartial: true } : {}),
  };
  const cut = (reply        , filesKept        , keepId         ) => {
    const short = { ...v, reply, replyCut: v.reply.length - reply.length };
    const filesCut = files.length - filesKept;
    return render(messageText(agentId, m, l, short, expiry?.text, filesCut), {
      ...shape, ...short, files: files.slice(0, filesKept), ...(filesCut ? { filesCut } : {}),
    }, keepId);
  };
  const tail = v.reply.length > REPLY_MAX ? v.reply.slice(-REPLY_MAX).replace(/^[\uDC00-\uDFFF]/u, '') : v.reply;
  const search = (keepId         ) => {
    let filesKept = files.length;
    let best;
    for (;;) {
      const candidate = cut(tail, filesKept, keepId);
      if (fits(candidate)) return candidate;
      if (tail && (filesKept === files.length || filesKept <= 1)) {
        best = cut('', filesKept, keepId);
        if (fits(best)) break;
      }
      if (filesKept === 0) return;
      filesKept--;
    }

    const characters = Array.from(tail);
    let start = 1;
    let end = characters.length;
    while (start < end) {
      const mid = Math.floor((start + end) / 2);
      const candidate = cut(characters.slice(mid).join(''), filesKept, keepId);
      if (fits(candidate)) {
        best = candidate;
        end = mid;
      } else start = mid + 1;
    }
    return best;
  };
  return search(true) ?? (longId ? search(false) : undefined) ?? fallback(v.reply.length);
}

const stepOf = (x          )       => ({ id: x.id, name: x.name ?? null, title: x.title ?? null, status: x.status ?? null, done: x.done, seconds: x.seconds ?? null });

function progressLine(e            , steps            )                {
  const item = (e.item ?? {})                           ;
  const step = steps.find((x) => x.id === item.id);
  const label = step?.title || step?.name || 'tool';
  if (isRestarted(e)) return `the agent restarted the reply${typeof e.attempt === 'number' ? ` (attempt ${e.attempt})` : ''}`;
  if (e.kind === 'agent.status' && typeof e.state === 'string') return e.state;
  if (e.kind === 'agent.answered' && e.deliveryFailure) return 'Answer not delivered.';
  if (e.kind === 'response.output_item.added') return `> ${label}`;
  if (e.kind === 'response.output_item.done') return `${label}: ${step?.status ?? 'done'}${typeof step?.seconds === 'number' ? ` (${step.seconds} s)` : ''}`;
  return null;
}

async function follow(host           , agentId        , first               , f                                                                                           ) {
  const { ctx } = f;
  const after = f.after ?? null;
  const startedAt = ctx.clock.now();
  let state                 = { phase: 'following', latest: first, cursor: after, deadline: startedAt + f.seconds * 1000 };
  const viaChecks = async () => {
    const result = await pollChatWatch(host, agentId, state, { signal: ctx.signal, pollMs: f.pollMs, finalRead: true, clock: ctx.clock });
    const live       = { live: false, state: null, text: '', steps: [], events: [], cursor: after };
    return { m: result.latest, l: live, eventsComplete: false };
  };
  if (first.question || !ctx.live) return viaChecks();
  const watch = openChatWatch({
    baseUrl: ctx.live.baseUrl,
    agentId,
    client: 'mcp',
    messageId: first.messageId,
    headers: ctx.live.headers,
    fetch: ctx.live.fetch,
    resumeAfterCleanClose: true,
    clock: ctx.clock,
    ...(after ? { after } : {}),
  }, Math.max(state.deadline, startedAt + READ_MS), ctx.signal);
  const { reader } = watch;
  let held               = [];
  const shown               = [];
  const take = (all         ) => {
    const r = releaseEvents(held, all, ctx.hide);
    held = r.held;
    shown.push(...r.shown);
    const last = r.shown.findLast((e) => e.id);
    if (last) state = advanceChatWatch(state, { kind: 'progress', cursor: last.id });
  };
  let quiet                             ;
  let ended = false;
  let stoppedAtRestart = false;
  let pending                           ;
  let refusal                             ;
  try {
    for await (const e of reader) {
      if (e.v !== 1 || typeof e.kind !== 'string') continue;
      if (isRestarted(e)) {
        if (after && !f.untilNews && state.cursor !== after) {
          stoppedAtRestart = true;
          break;
        }
        held = [];
        shown.length = 0;
      }
      held.push(e);
      take(!keepsWord(e));
      if (e.kind === 'agent.question' || (e.kind === 'agent.answered' && e.deliveryFailure === 'retryable')) {
        const current = await host.agents.message(agentId, first.messageId, { signal: watch.signal });
        if (current.question?.questionId === e.questionId) {
          pending = current;
          break;
        }
      }
      const line = progressLine(e, reader.turn.items.filter((i)                => i.type === 'tool_call'));
      if (line) ctx.progress(ctx.hide(line));
      quiet?.abort();
      if (f.untilNews) {
        const stop = (quiet = new AbortController());
        ctx.clock.sleep(QUIET_MS, stop.signal).then(() => { if (shown.length) watch.abort(); }, () => {});
      }
    }
    ended = !pending && !stoppedAtRestart;
  } catch (e) {
    if (e instanceof EventsNotServed) refusal = e;
    else if (e instanceof StreamError || !watch.signal.aborted) throw chatStreamError(e);
  } finally {
    watch.close();
    quiet?.abort();
  }
  let m               ;
  if (refusal) {
    const checked = await viaChecks();
    if (refusal.status !== 413) return checked;
    if (state.cursor === after) return { ...checked, l: { ...checked.l, eventsPartial: true, eventsTooLarge: true } };
    m = checked.m;
  } else if (ended) {
    take(true);
    m = await watch.final();
  } else m = pending ?? (ctx.signal.aborted ? first : await host.agents.message(agentId, first.messageId));
  const turn = newTurn(first.messageId);
  for (const e of shown) fold(turn, e);
  const steps = turn.items.filter((i)                => i.type === 'tool_call').map(stepOf);
  state = advanceChatWatch(state, { kind: 'record', latest: m, via: 'following' });
  const latest = state.latest;
  const last = shown.at(-1);
  if (ended && !after && !turn.text && latest.status === 'done' && latest.response && last && typeof last.job === 'string' && typeof last.seq === 'number') {
    const seq = last.seq + 1;
    shown.push({ v: 1, kind: 'agent.saved_reply', job: last.job, seq, id: `${last.job}@${seq}`, text: ctx.hide(latest.response) });
  }
  const l       = {
    live: true, state: stoppedAtRestart || refusal ? turn.state : reader.turn.state, text: turn.text, steps, events: shown, cursor: state.cursor,
    ...(refusal ? { eventsPartial: true, eventsTooLarge: true } : {}),
  };
  return { m: latest, l, eventsComplete: !refusal && !reader.historyExpired && (turn.status === 'done' || turn.status === 'failed') };
}

export function chatOutputHide(name        , options                              )                         {
  return name === 'chat' || name === 'check_message' ? (text) => options.hide(hideTickets(text)) : options.hide;
}

export function chatTools(pollMs        , schema   
              
                  
                                  
                  
 )         {
  return [
    {
      name: 'chat',
      description: `Sends a message to an agent as the member and returns a short answer: its message id, status, cursor, the reply (or the text so far while it runs; at most its last ${REPLY_MAX} characters), its last tool steps as one line each, and its files. The short answer is at most 8,000 bytes. Waits up to wait_seconds (default ${CHAT_WAIT}) for the reply, sending progress lines meanwhile. A message still running keeps running: go on with check_message and the cursor this returns. An unanswered question that expires and ends the message gives status failed and reason question_expired. The sender can ask again in Hoppy. events: true adds every agent event. With neither conversation nor new_conversation it goes in the agent's main conversation, which may hold earlier work; new_conversation: true starts a fresh one and returns its conversationId. To have one agent ask another, send that request to the first agent here: it has its own tools for messaging the other agents of the account, and its reply tells what the other agent said. This tool never sends as an agent and gives no receipt from the other agent.`,
      props: {
        agent: schema.agent,
        message: { type: 'string', description: 'What to say to the agent.' },
        message_id: { ...schema.messageId, pattern: '\\S', description: 'After a model conflict, reuse the returned messageId and conversationId if retryUnavailable is absent.' },
        conversation: { type: 'string', description: 'A conversation id to continue, such as the conversationId an earlier chat returned.' },
        new_conversation: { type: 'boolean', description: 'Start a new conversation for this message, with none of the earlier ones in its context; its id comes back as conversationId.' },
        wait_seconds: schema.wait(CHAT_WAIT),
        events: EVENTS,
      },
      required: ['agent', 'message'],
      run: async (host, a, ctx) => {
        const agentId = a.agent          ;
        const messageId = (a.message_id                      ) ?? randomUUID();
        const conversationId = a.new_conversation === true ? randomUUID() : (a.conversation                      ) || undefined;
        let started               ;
        try {
          started = await host.agents.send(agentId, a.message          , { messageId, ...(conversationId ? { conversationId } : {}) });
        } catch (e) {
          if (classify(e).kind !== 'in_progress') throw e;
          started = { messageId, status: 'running', response: null, error: null, reason: null, files: [] };
        }
        const seconds = (a.wait_seconds                      ) ?? CHAT_WAIT;
        const { m, l } = await follow(host, agentId, started, { seconds, untilNews: seconds * 1000 < READ_MS, pollMs, ctx }).catch(whileFollowing(messageId));
        return answer(agentId, m, l, a, ctx, conversationId);
      },
    },
    {
      name: 'check_message',
      description: `Where a message the member sent stands (running, waiting, done or failed), as short as chat answers: the reply or the text so far, and its last tool steps as one line each; events: true adds the available agent events and the whole reply. With after (the cursor chat or check_message returned) it gives events since that cursor. wait_seconds is at most ${schema.maxWait} and defaults to 0 for a running message and ${CHAT_WAIT} to replay a finished message. A finished reply with incomplete events says the events are partial. A waiting question links to Hoppy. When the message ends with reason question_expired, the sender can ask again in Hoppy. The original conversationId is included when the Brain supplies it. It reads the member's own message to that agent, never a message one agent sent another: the agent's reply is where that exchange is told.`,
      props: {
        agent: schema.agent,
        message_id: schema.messageId,
        after: { type: 'string', description: 'The cursor the last chat or check_message returned, such as j1:1@4: only events after it are given.' },
        wait_seconds: { type: 'number', description: `Seconds to wait, 0 to ${schema.maxWait}. Defaults to 0 for a running message and ${CHAT_WAIT} to replay a finished message.` },
        events: EVENTS,
      },
      required: ['agent', 'message_id'],
      run: async (host, a, ctx) => {
        const agentId = a.agent          ;
        const first = await host.agents.message(agentId, a.message_id          );
        const after = a.after                      ;
        const finished = first.status === 'done' || first.status === 'failed';
        const seconds = (a.wait_seconds                      ) ?? (finished ? CHAT_WAIT : 0);
        const untilNews = !finished && (after !== undefined || seconds * 1000 < READ_MS);
        const { m, l, eventsComplete } = await follow(host, agentId, first, { after, seconds, untilNews, pollMs, ctx }).catch(whileFollowing(first.messageId));
        if (m.status === 'done' || m.status === 'failed') {
          const confirmed = l.steps.filter(step => step.done && step.status !== 'pending' && step.status !== 'in_progress');
          const suffix = after && Number(after.slice(after.lastIndexOf('@') + 1)) > 0
            && !isRestarted(l.events[0]) && l.events.at(-1)?.kind !== 'agent.snapshot';
          if (!eventsComplete || suffix || confirmed.length !== l.steps.length || confirmed.some((step) => !step.name)) {
            l.eventsPartial = true;
            const calls = await host.agents.steps(agentId, m.messageId, { timeout: READ_MS / 1000, signal: ctx.signal }).catch(() => null);
            if (calls?.length) l.savedToolCalls = calls.map(({ tool, detail }) => ({ tool, detail }));
          }
          l.steps = confirmed;
        }
        return answer(agentId, m, l, a, ctx);
      },
    },
    {
      name: 'cancel_message',
      description: 'Stops a running message. It then ends failed with the reason cancelled.',
      props: { agent: schema.agent, message_id: schema.messageId },
      required: ['agent', 'message_id'],
      run: async (host, a) => {
        const agentId = a.agent          ;
        const messageId = a.message_id          ;
        await host.agents.cancel(agentId, messageId);
        return { text: `Cancelling message ${messageId} on agent ${agentId}.`, value: { agentId, messageId, status: 'cancelling' } };
      },
    },
    {
      name: 'resume_message',
      description: 'Finish the newest stopped reply, or queue the original input of a retryable inbox failure.',
      props: { agent: schema.agent, message_id: schema.messageId },
      required: ['agent', 'message_id'],
      run: async (host, a) => {
        const agentId = a.agent          ;
        const result = await host.agents.resume(agentId, a.message_id          );
        if (result.queued) return { text: `Queued message ${result.messageId} again.`, value: { agentId, ...result } };
        return { text: `Message ${result.messageId} on agent ${agentId}: ${result.status}.`, value: { agentId, messageId: result.messageId, status: result.status } };
      },
    },
  ];
}
