import { randomUUID } from 'node:crypto';
import { AgentHost,                                        VERSION } from '../typescript/src/index.js';
                                                       
import {                  EventsNotServed, scrubChatConflict } from '../typescript/src/stream.js';
import { advanceChatWatch, chatStreamError,                      openChatWatch, pollChatWatch } from './chat-watch.js';
import { answerInHoppyText, expiredQuestionNotice, QUESTION_EXPIRED_LINE, teamOutput, teamStateError, waitingQuestionDisplay } from './words.js';
import { classify, exitCode, fullWords } from './errors.js';
import { layoutAfterScrub, stripTerminalControls } from './hidden.js';
import { finish, HOPPING, LiveJsonPrinter, LiveTextPrinter,           WAKING } from './terminal.js';
import { keyPath } from './signin.js';

export const messageShape = (
  hide                          , agentId        , m               , detached         ,
  expiry = expiredQuestionNotice(agentId, m, hide), display = expiry ? null : waitingQuestionDisplay(agentId, m, hide),
) => ({
  agentId,
  messageId: m.messageId,
  status: m.status,
  response: m.response ?? null,
  layout: layoutAfterScrub(m, hide),
  error: expiry ? QUESTION_EXPIRED_LINE : m.error ?? null,
  reason: m.reason ?? null,
  ...(m.failure ? { failure: m.failure } : {}),
  files: m.files ?? [],
  ...(expiry?.conversationId ? { conversationId: expiry.conversationId } : {}),
  ...(display && !expiry ? { question: display.question, answerUrl: display.answerUrl } : {}),
  detached,
});

function leave(run     , why        , code        )         {
  run.left = true;
  const { agentId, latest, cursor, settle } = run.waiting ;
  settle?.();
  if (run.json) run.outJson(messageShape(run.hide, agentId, latest, true));
  run.note(`${why}. Pick it back up with: hoppy attach ${agentId} ${latest.messageId}${cursor ? ` --after ${cursor}` : ''}`);
  return code;
}

/** Where Ctrl-C comes from and how a run ends on it. Without one, the process gets SIGINT and exits. */
                                                                              

/** Detaches from the message on Ctrl-C: on the given interrupt's signal, else on the process's SIGINT. */
export function detachOnCtrlC(run     , sent               , interrupt            ) {
  const detach = () => run.left || (interrupt ?? { exit: finish }).exit(leave(run, sent() ? 'detached; the message keeps running' : 'detached before the brain answered; if the message reached it, it keeps running', 130));
  if (!interrupt) {
    process.once('SIGINT', detach);
    run.removeDetachListener = () => process.off('SIGINT', detach);
  } else if (interrupt.signal.aborted) detach();
  else {
    interrupt.signal.addEventListener('abort', detach, { once: true });
    run.removeDetachListener = () => interrupt.signal.removeEventListener('abort', detach);
  }
}

export const never = () => new Promise        (() => {});

export function trackRetryAfter(run     , f              )               {
  return async (input, init) => {
    const res = await f(input, init);
    const s = Number(res.headers.get('retry-after'));
    run.retryAfter = Number.isFinite(s) && s > 0 ? Math.min(s, 60) : 0;
    return res;
  };
}

export const questionText = ({ answerFailed, prompt, answerUrl }                                                        ) =>
  `${answerFailed ? 'Answer not delivered.\n' : ''}${prompt}\n${answerInHoppyText(answerUrl)}`;

function report(run     , agentId        , latest               )         {
  const { hide, note } = run;
  const expiry = expiredQuestionNotice(agentId, latest, hide);
  if (run.json) run.outJson(messageShape(hide, agentId, latest, false, expiry));
  else if (!expiry) {
    const display = waitingQuestionDisplay(agentId, latest, hide);
    if (display) note(questionText(display));
  }
  if (latest.status === 'failed') {
    note(expiry?.text ?? `the message failed: ${latest.error ?? latest.reason ?? 'no reason given'}`);
    return 1;
  }
  return 0;
}

function tokensOf(usage                                )                {
  if (!usage) return null;
  const n = (...names          ) => names.map((k) => usage[k]).find((v)              => typeof v === 'number' && Number.isFinite(v) && v >= 0);
  const total = n('total_tokens', 'totalTokens');
  if (total !== undefined) return total;
  const input = n('input_tokens', 'inputTokens', 'prompt_tokens');
  const output = n('output_tokens', 'outputTokens', 'completion_tokens');
  return input === undefined && output === undefined ? null : (input ?? 0) + (output ?? 0);
}

                                                                                                                                                                                                                                                                                  

export async function watchMessage(w           )                  {
  const { agentId, first, run } = w;
  const { hide, outJson } = run;
  const spinnerSince = Date.now();
  let state                 = { phase: 'following', latest: first, cursor: w.after ?? null, deadline: w.clock.now() + w.timeout * 1000 };
  if (first.question) {
    state = advanceChatWatch(state, { kind: 'record', latest: first, via: 'following' });
    if (!w.followQuestions) return report(run, agentId, state.latest);
  }
  if (!run.waiting) detachOnCtrlC(run, () => true, w.interrupt);
  const stop = new AbortController();
  const signal = w.cut ?? stop.signal;
  const gone = () => run.left || signal.aborted;
  const detach = (result                ) => {
    run.waiting .latest = result.latest;
    run.waiting .cursor = result.cursor;
    return leave(run, `still running after ${w.timeout} s; the message keeps running`, 3);
  };
  const accept = (latest               ) => {
    state = advanceChatWatch(state, { kind: 'record', latest, via: 'following' });
    run.waiting .latest = state.latest;
  };
  const printer = new LiveTextPrinter(run, w.thinking, w.after, spinnerSince);
  const events = new LiveJsonPrinter(run, w.after);
  let streamedText = false;
  let shownQuestion                    ;
  let stoppedAtQuestion                           ;
  const finishReply = (latest               ) => {
    accept(latest);
    if (run.json) {
      events.end();
      if (!w.after && !streamedText && latest.status === 'done' && latest.response) events.savedReply(hide(latest.response));
    }
    else printer.finish(latest.status === 'done' ? (latest.response ?? '') : null);
    return report(run, agentId, latest);
  };
  const showQuestion = (latest               , event             ) => {
    const display = waitingQuestionDisplay(agentId, latest, hide);
    if (!display) return;
    const key = `${display.question.questionId}:${display.question.answerFailureSeq ?? 0}`;
    if (key === shownQuestion) return;
    shownQuestion = key;
    if (run.json) {
      if (event) return { ...event, answerUrl: display.answerUrl };
      outJson(messageShape(hide, agentId, latest, false, undefined, display));
    } else printer.line(questionText(display));
  };
  const watch = openChatWatch({
    baseUrl: w.url,
    agentId,
    client: 'cli',
    messageId: first.messageId,
    headers: { Authorization: `Bearer ${run.key}`, 'User-Agent': `hoppy/${VERSION}` },
    fetch: w.fetcher,
    clock: w.clock,
    ...(w.after ? { after: w.after } : {}),
    waitForSavedOutcome: w.attach,
    resumeAfterCleanClose: w.attach,
    onWaiting: w.attach ? (latest) => {
      if (gone() || !latest.question) return;
      accept(latest);
      if (w.followQuestions) showQuestion(latest);
      else {
        stoppedAtQuestion = latest;
        watch.abort();
      }
    } : undefined,
  }, state.deadline, signal);
  const { reader } = watch;
  run.waiting = { agentId, latest: state.latest, cursor: state.cursor, settle: () => {
    stop.abort();
    if (!run.json) printer.settle();
  } };
  if (!run.json) run.startWorking(spinnerSince);
  try {
    if (w.followQuestions) showQuestion(first);
    for await (const e of reader) {
      if (gone()) return never();
      if (e.kind === 'response.output_text.delta' || e.kind === 'response.output_text.done') streamedText ||= typeof e.delta === 'string' && e.delta !== '';
      else if (e.kind === 'agent.snapshot') streamedText ||= typeof e.final === 'string' && e.final !== '';
      const checkQuestion = e.kind === 'agent.question' || (e.kind === 'agent.answered' && e.deliveryFailure === 'retryable');
      const latest = checkQuestion ? await w.host.agents.message(agentId, first.messageId, { signal: watch.signal }) : undefined;
      if (gone()) return never();
      watch.signal.throwIfAborted();
      const question = latest?.question && latest.question.questionId === e.questionId ? latest : undefined;
      if (run.json) events.event((question && w.followQuestions ? showQuestion(question, e) : undefined) ?? e);
      else printer.event(e, reader.turn, reader.cursor);
      state = advanceChatWatch(state, { kind: 'progress', cursor: run.json ? events.cursor : printer.cursor });
      run.waiting .cursor = state.cursor;
      if (question) {
        if (!w.followQuestions) return finishReply(question);
        accept(question);
        if (!run.json) showQuestion(question);
      } else if (e.kind === 'agent.answered' && run.waiting .latest.question?.questionId === e.questionId) {
        accept({ ...state.latest, status: 'running', question: undefined });
      }
    }
    run.lastUsage = reader.turn.usage;
    const latest = await watch.final();
    if (gone()) return never();
    return finishReply(latest);
  } catch (e) {
    if (gone()) return never();
    if (stoppedAtQuestion) return finishReply(stoppedAtQuestion);
    if (e instanceof EventsNotServed) {
      const quiet = !printer.shownAny;
      printer.close();
      if (quiet && !run.json) run.startWorking(spinnerSince);
      if (run.json) {
        events.end();
        state = advanceChatWatch(state, { kind: 'progress', cursor: events.cursor });
        run.waiting .cursor = state.cursor;
      }
      const pollMs = 2000;
      return pollChatWatch(w.host, agentId, state, {
        signal, pollMs, clock: w.clock,
        onQuestion: w.followQuestions ? showQuestion : undefined,
        onRecord: (latest) => { if (!gone()) run.waiting .latest = latest; },
        retryDelay: (error) => e.wentDown && classify(error).kind === 'retry' ? Math.max(pollMs, run.retryAfter * 1000) : undefined,
      }).then((result) => {
        if (gone()) return never();
        if (result.phase === 'detached') return detach(result);
        if (!run.json) printer.finish(result.latest.status === 'done' ? (result.latest.response ?? '') : null, true);
        return report(run, agentId, result.latest);
      }, (error) => gone() ? never() : Promise.reject(error));
    }
    if (watch.timedOut()) {
      const { status, text, error } = reader.turn;
      if (w.attach && (status === 'done' || status === 'failed')) {
        return finishReply({ ...runningMessage(first.messageId), status, response: status === 'done' ? text : null,
          error: error?.message || null, reason: error?.code ?? null });
      }
      return detach(advanceChatWatch(state, { kind: 'stop', reason: 'deadline' }));
    }
    throw chatStreamError(e);
  } finally {
    watch.close();
    printer.close();
  }
}

export const runningMessage = (messageId        )                => ({ messageId, status: 'running', response: null, error: null, reason: null, files: [] });

export async function sendMessage(host           , agentId        , message        , messageId        , conversationId                    )                         {
  try {
    return await host.agents.send(agentId, message, { messageId, ...(conversationId ? { conversationId } : {}) });
  } catch (e) {
    if (classify(e).kind !== 'in_progress') throw e;
    return runningMessage(messageId);
  }
}

const RESUME_LIMIT = 10;

function resumeLine(hide                          , c              , i        , width        , current        )         {
  const at = new Date(c.lastAt);
  const when = Number.isNaN(at.getTime()) ? 'unknown time' : `${at.toISOString().slice(0, 16).replace('T', ' ')} UTC`;
  // Hide credentials before clipping the title, since a partial key can escape filtering.
  const words = hide(stripTerminalControls(String(c.title ?? ''))).replace(/\s+/g, ' ').trim();
  const title = words.length > 60 ? `${words.slice(0, 59)}…` : words || '(no words)';
  const n          = c.messages;
  const count = Number.isSafeInteger(n) && (n          ) >= 0 ? (n          ) : '?';
  return `${String(i + 1).padStart(width)}  ${when}  ${count} message${count === 1 ? '' : 's'}  ${title}${c.id === current ? ' (this one)' : ''}`;
}

const SESSION_HELP = 'type a message and press Enter; /new starts a new conversation, /resume picks an earlier one, /status says where things stand, /cancel stops the running reply, /exit (or Ctrl-D) leaves; Ctrl-C stops watching a reply and leaves it running';

export async function session(run     , host           , agentId        , given                    , watch                                                                                               )                  {
  const agent = await host.agents.get(agentId);
  let conversationId = given || randomUUID();
                                                                                                             
  let current              = null;
  let lastTurn              = null;
  const lines                    = [];
  let wake                      = null;
  const { createInterface } = await import('node:readline');
  const pretty = !!process.stdout.isTTY;
  const { hide, note, paint, redrawWorking } = run;
  run.scrub = true;
  // The NO_COLOR convention treats an empty value as unset.
  run.look = pretty ? { color: !process.env.NO_COLOR && process.env.TERM !== 'dumb' } : null;
  let asleep = agent.state !== 'running';
  const stdout = process.stdout;
  const output = new Proxy(stdout, {
    get(target, name) {
      if (name === 'write') return (chunk        , ...rest           ) => (current ? true : (target.write                                           )(chunk, ...rest));
      const v = Reflect.get(target, name, target);
      return typeof v === 'function' ? v.bind(target) : v;
    },
  });
  const youPrompt = pretty ? `${paint('1;36', 'you ›')} ` : 'you> ';
  const rl = createInterface({ input: process.stdin, output, prompt: youPrompt, terminal: true, historySize: 200 });
  let picking = false;
  const dropPick = () => {
    rl.write(null, { ctrl: true, name: 'e' });
    rl.write(null, { ctrl: true, name: 'u' });
    process.stdout.write('\n');
    take('');
  };
  const take = (line               ) => {
    lines.push(line);
    wake?.();
  };
  const cancelTurn = (t      ) => {
    if (t.sent) return cancel(t.messageId);
    t.cancel = true;
    note(`cancelling ${t.messageId} once the brain has it`);
  };
  const cancel = async (messageId        ) => {
    try {
      await host.agents.cancel(agentId, messageId);
      note(`cancelling ${messageId}`);
    } catch (e) {
      fail(run, e);
    }
  };
  rl.on('line', (line) => {
    if (!current) return take(line);
    if (line.trim() === '/cancel') return void cancelTurn(current);
    Object.assign(rl, { line, cursor: line.length });
    redrawWorking();
  });
  rl.on('close', () => take(null));
  const ctrlC = () => {
    if (picking && !current) return dropPick();
    if (current) {
      const { messageId, sent, cut, ended } = current;
      current = null;
      run.waiting?.settle?.();
      const cursor = run.waiting?.latest.messageId === messageId ? run.waiting.cursor : null;
      cut.abort();
      note(`${sent ? '' : 'stopped before the brain answered; if the message reached it, it is '}still running: hoppy attach ${agentId} ${messageId}${cursor ? ` --after ${cursor}` : ''}`);
      ended();
      return;
    }
    if (rl.line) {
      rl.write(null, { ctrl: true, name: 'e' });
      rl.write(null, { ctrl: true, name: 'u' });
    } else {
      process.stdout.write('\n');
      note('to leave, type /exit or press Ctrl-D');
    }
    rl.prompt();
  };
  rl.on('SIGINT', ctrlC);
  const typing = (_s                    , key                               ) => {
    if (picking && key?.name === 'escape') return dropPick();
    if (current) redrawWorking();
  };
  process.stdin.on('keypress', typing);
  const typedRowWidth = () => Math.max(10, (process.stderr.columns || 80) - 3);
  run.pendingInput = () => (current && rl.line ? `${paint('1;36', '›')} ${rl.line.slice(-typedRowWidth())}` : '');
  process.on('SIGINT', ctrlC);

  const turn = async (message        ) => {
    const messageId = randomUUID();
    const cut = new AbortController();
    let ended             ;
    const stopped = new Promise      ((r) => (ended = r));
    current = { messageId, sent: false, cancel: false, cut, ended };
    const mine = current;
    lastTurn = mine;
    run.left = false;
    run.waiting = { agentId, latest: runningMessage(messageId) };
    run.lastUsage = null;
    run.workingLabel = asleep ? WAKING : HOPPING;
    const startedAt = Date.now();
    if (pretty) process.stdout.write(hide(`\n${paint('2', stripTerminalControls(agent.name || agent.id))}\n`));
    let code                    ;
    const sending = (async () => {
      const started = await sendMessage(host, agentId, message, messageId, conversationId);
      mine.sent = true;
      if (mine.cancel) await cancel(messageId);
      if (cut.signal.aborted) return;
      code = await watch(agentId, started, undefined, cut.signal);
    })().catch((e) => {
      if (!cut.signal.aborted) fail(run, e);
    });
    await Promise.race([sending, stopped]);
    if (current === mine) current = null;
    if (code === 0) asleep = false;
    if (!pretty) return;
    if (code === 0 && !cut.signal.aborted) {
      const tokens = tokensOf(run.lastUsage);
      process.stdout.write(hide(`${paint('2', `done in ${Math.round((Date.now() - startedAt) / 1000)} s${tokens === null ? '' : ` · ${tokens.toLocaleString('en-US')} tokens`}`)}\n`));
    }
    process.stdout.write('\n');
  };

  const nextLine = async () => {
    if (!lines.length) {
      rl.prompt(true);
      await new Promise      ((r) => (wake = r));
      wake = null;
    }
    return lines.shift() ;
  };
  const resume = async () => {
    let got         ;
    try {
      got = await host.conversations.list(agentId, RESUME_LIMIT);
    } catch (e) {
      fail(run, e);
      return;
    }
    const stay = `still in conversation ${conversationId}`;
    const unreadable = () => note(`the brain sent a list hoppy cannot read; ${stay}`);
    if (!Array.isArray(got) || got.some((c) => typeof c !== 'object' || c === null)) return unreadable();
    const list = (got                  ).slice(0, RESUME_LIMIT);
    if (!list.length) return void note(`no earlier conversations; ${stay}`);
    const width = String(list.length).length;
    let rows        ;
    try {
      rows = list.map((c, i) => resumeLine(run.hide, c, i, width, conversationId)).join('\n');
    } catch {
      return unreadable();
    }
    note(rows);
    picking = true;
    rl.setPrompt(pretty ? `${paint('1;36', 'pick ›')} ` : 'pick> ');
    const line = await nextLine();
    rl.setPrompt(youPrompt);
    picking = false;
    if (line === null) return void lines.unshift(null);
    const pick = line.trim();
    if (!pick) return void note(stay);
    const chosen = /^\d{1,3}$/.test(pick) ? list[Number(pick) - 1] : undefined;
    if (!chosen) return void note(`${pick.slice(0, 20)} is not on the list; ${stay}`);
    // Reject separators and controls in ids because the CLI prints them on status lines.
    if (typeof chosen.id !== 'string' || !/^[^\p{Cc}\p{Cf}\p{Zs}\p{Zl}\p{Zp}]+$/u.test(chosen.id)) return void note(`that conversation has an id hoppy cannot use; ${stay}`);
    conversationId = chosen.id;
    note(`now in conversation ${conversationId}`);
  };

  try {
    note(`talking to ${agent.id} (${agent.state}) in conversation ${conversationId}; ${SESSION_HELP}`);
    for (;;) {
      const line = await nextLine();
      if (line === null) {
        process.stdout.write('\n');
        break;
      }
      const text = line.trim();
      if (!text) continue;
      if (text === '/exit') break;
      if (text === '/help') note(SESSION_HELP);
      else if (text === '/new') {
        conversationId = randomUUID();
        note(`new conversation ${conversationId}`);
      } else if (text === '/resume') await resume();
      else if (text === '/status') {
        try {
          const a = await host.agents.get(agentId);
          asleep = a.state !== 'running';
          const m = lastTurn ? await host.agents.message(agentId, lastTurn.messageId) : null;
          note(`agent ${a.id}: ${a.state}\nconversation ${conversationId}\nlast message: ${m ? `${m.messageId} ${m.status === 'failed' ? `failed: ${m.error ?? m.reason ?? 'no reason given'}` : m.status}` : 'none yet'}`);
        } catch (e) {
          fail(run, e);
        }
      } else if (text === '/cancel') {
        if (lastTurn) await cancelTurn(lastTurn);
        else note('nothing to cancel: no message sent yet');
      } else if (text.startsWith('/')) note(`${text.split(/\s/)[0]} is not a session command; ${SESSION_HELP}`);
      else await turn(text);
    }
  } finally {
    rl.off('SIGINT', ctrlC);
    process.off('SIGINT', ctrlC);
    process.stdin.off('keypress', typing);
    rl.close();
    run.look = null;
    run.scrub = false;
    run.pendingInput = null;
    run.workingLabel = HOPPING;
  }
  return 0;
}

export async function follow(run     , host           , agentId        )                  {
  const { note, out } = run;
  const stop = new AbortController();
  const ctrlC = () => {
    stop.abort();
    finish(130);
  };
  process.once('SIGINT', ctrlC);
  try {
    note(`following ${agentId}'s output; Ctrl-C stops`);
    for await (const l of await host.agents.followLogs(agentId, { signal: stop.signal })) {
      if (run.json) run.outJson(l);
      else (l.stream === 'stderr' ? note : out)(`${l.at} ${l.line}`);
    }
  } catch (e) {
    if (stop.signal.aborted) return never();
    throw e;
  } finally {
    process.off('SIGINT', ctrlC);
  }
  return stop.signal.aborted ? never() : 0;
}

export function fail(run     , e         )         {
  const { doing, hide, note, waiting } = run;
  const c = classify(e);
  const { code, status } = c;
  const message = doing.startsWith('team ') ? teamOutput(hide(c.message)) : c.message;
  const exit = exitCode(c);
  const chatConflict = scrubChatConflict(c.chatConflict, hide);
  if (run.json) run.outJson({ ...chatConflict, error: { status, code, message, ...(c.kind === 'full' ? { retryAfter: c.retryAfter ?? null } : {}) } });
  if (doing.startsWith('team ') && teamStateError(code)) note(`hoppy: ${message}`);
  else if (code === 'missing_input' || doing === 'boss') note(doing === 'boss' ? `hoppy: ${message}` : message);
  else if (code === 'not_built_yet' && doing === 'logout') note(`hoppy: ${message} (${status} ${code})`);
  else if (code === 'not_built_yet') note(`hoppy: this brain does not serve ${doing} yet (${status} ${code})`);
  else note(`hoppy: ${message}${code === 'usage' || code === 'unreachable' ? '' : status ? ` (${status} ${code})` : ` (${code})`}`);
  // A bare 'not found' is the brain's response to a missing route.
  if (code === 'not_found' && message === 'not found') note(`this brain has no route for ${doing}; it may not serve it yet`);
  else if (doing === 'app show' && message === 'no such app') note('hoppy app search <words> lists the apps this workspace can connect');
  if (c.kind === 'full') note(`hoppy: ${fullWords(c)}${c.taken && waiting ? ` with hoppy status ${waiting.agentId} ${c.taken}` : ''}`);
  if (chatConflict && !chatConflict.retryUnavailable) {
    note(`Run hoppy chat again with the same message. Use --message-id for the message ID${chatConflict.conversationId ? ' and use --conversation for the conversation ID' : ''}.`);
    note(JSON.stringify(chatConflict).replace(/[\x7f-\x9f]/g, (char) => `\\u00${char.charCodeAt(0).toString(16)}`));
  }
  if (doing === 'login' && (code === 'not_built_yet' || code === 'not_found' || /does not serve hoppy login yet/.test(message))) note(`until then, ask an owner or admin of the workspace for a key from the Keys page and put it in ${keyPath(undefined)} (chmod 600)`);
  if (exit === 2) note('run hoppy help for the commands');
  if (c.traceId) note(`trace: ${c.traceId}`);
  return exit;
}
