                                                                
import {                  isConnectorRequest, isRestarted, requestLabel, teamCredentialSpans,           } from '../typescript/src/stream.js';
import { regexStage, screened, screenText,                         } from '../typescript/src/wire.js';
import { keepsWord, releaseEvents, safePieces } from './words.js';
import { UsageError } from './errors.js';
import { hiddenValue, memberScreen, stripTerminalControls } from './hidden.js';
import { Markdown } from './markdown.js';
import { readUploadBytes } from './uploadbytes.js';
import { assignmentStage, otherKeyStage } from './task.js';
import { terminalWebhookUrl, webhookSpans } from './triggers.js';

const hostNames = regexStage(/(?<![A-Za-z])\x68erdr(?:-core)?|(?<![A-Za-z])(?:\x68c|hoppy-session)(?![A-Za-z])/gi);

export const workspaceReads = new Set(['list-models', 'list-harnesses', 'credit', 'credit agents',
  'usage compute', 'usage traffic', 'builds', 'builds show']);
const connectorCommands = new Set(['app', 'channels', 'email', 'github', 'slack', 'sms', 'webhook']);
const SPIN = ['⠋', '⠙', '⠹', '⠸', '⠼', '⠴', '⠦', '⠧', '⠇', '⠏'];
export const HOPPING = 'hoppy hopping';
export const WAKING = 'waking the agent';
const workingText = (label        , s        ) => (label === WAKING ? `${label} (${s} s)` : `${label}… ${s} s`);

/** What one hoppy run shares: its key, the secrets it hides, its command words and its output settings. runHoppy builds one per run. */
export class Run {
  key = '';
           secrets           = [];
  json = false;
  doing = '';
  scrub = false;
  look                            = null;
  workingLabel = HOPPING;
  pendingInput                        = null;
  working                                                                                                                  = null;
  waiting                                                                                                 = null;
  removeDetachListener             ;
  left = false;
  retryAfter = 0;
  lastUsage                                 = null;

  // The order of the stages is part of the screen: each reads what the one before it left.
  #rules(before                  , after                  )         {
    const { stages, extra } = memberScreen(this.key, this.secrets);
    return { stages: [...before, ...stages, ...after, otherKeyStage, webhookSpans], extra: [...extra, assignmentStage] };
  }

  #teamRules(githubInstallUrl         )         {
    const { key } = this;
    return this.#rules([(text) => teamCredentialSpans(text, key, githubInstallUrl)], []);
  }

  hideTeam = (text        , githubInstallUrl         ) => screenText(text, this.#teamRules(githubInstallUrl));

  hide = screened(() => {
    const { doing } = this;
    return doing === 'attach' || doing.startsWith('team ') || doing.startsWith('key ')
      || connectorCommands.has(doing.split(' ', 1)[0]) || workspaceReads.has(doing)
      || ['conversations rename', 'conversations pin', 'conversations unpin'].includes(doing)
      ? this.#teamRules()
      : this.#rules([], doing === 'conversations show' ? [hostNames] : []);
  });

  paint = (code        , text        ) => (this.look?.color ? `\x1b[${code}m${text}\x1b[0m` : text);

  clearWorkingRows = () => {
    if (!this.working?.rows) return;
    process.stderr.write(this.working.rows === 2 ? '\r\x1b[2K\x1b[1A\r\x1b[2K' : '\r\x1b[2K');
    this.working.rows = 0;
  };

  redrawWorking = () => {
    if (this.working?.rows) this.working.draw();
  };

  startWorking = (since        , label         ) => {
    if (this.json || !process.stderr.isTTY) return;
    if (this.working) {
      if (label) Object.assign(this.working, { label, known: true });
      return;
    }
    let frame = 0;
    const look = this.look;
    const w = {
      rows: 0,
      label: label ?? this.workingLabel,
      known: label !== undefined,
      draw: () => {
        const s = Math.floor((Date.now() - since) / 1000);
        const clear = w.rows === 2 ? '\r\x1b[2K\x1b[1A\r\x1b[2K' : '\r\x1b[2K';
        const typedRow = this.pendingInput?.() ?? '';
        if (!this.look) process.stderr.write(`${clear}\x1b[2m${workingText(w.label, s)}\x1b[0m`);
        else process.stderr.write(`${clear}${this.paint('2', `${SPIN[frame % SPIN.length]} ${workingText(w.label, s)}`)}${typedRow ? `\n${typedRow}` : ''}`);
        w.rows = this.look && typedRow ? 2 : 1;
      },
      timer: setInterval(() => {
        if (this.look && Date.now() - since < 1000 && !w.known) return;
        frame++;
        w.draw();
      }, look ? 100 : 1000),
    };
    w.timer.unref();
    this.working = w;
  };

  stopWorking = () => {
    if (!this.working) return;
    clearInterval(this.working.timer);
    this.clearWorkingRows();
    this.working = null;
  };

  // Strip controls on screen to protect the clipboard, links and title. Scrub keys first because controls can mark key boundaries. Piped output keeps its bytes.
  screen = (stream                    , text        , hideOutput                           = this.hide) => (this.scrub || stream.isTTY || this.doing === 'conversations show' || this.doing === 'feedback' ? stripTerminalControls(hideOutput(text)) : text);

  out = (text        , hideOutput                           = this.hide) => {
    this.stopWorking();
    return process.stdout.write(hideOutput(this.screen(process.stdout, text.endsWith('\n') ? text : `${text}\n`, hideOutput)));
  };

  // Scrub keys and values before serializing because JSON escaping can hide credential boundaries.
  outJson = (value         , hideOutput                           = this.hide) => process.stdout.write(`${JSON.stringify(hiddenValue(value, hideOutput))}\n`);

  say = (text        ) => {
    this.clearWorkingRows();
    return process.stderr.write(this.hide(`${text}\n`));
  };

  note = (text        ) => this.say(this.screen(process.stderr, text));

  emit = (value         , text        , githubInstallUrl         ) => {
    const hideOutput = githubInstallUrl ? (line        ) => this.hideTeam(line, githubInstallUrl) : this.hide;
    return this.json ? this.outJson(value, hideOutput) : this.out(text, hideOutput);
  };

  showWebhookUrl = (raw         , id        )       => {
    if (this.json) return;
    if (!process.stdout.isTTY) {
      this.out('Run this command in a terminal to see the new webhook URL.');
      return;
    }
    const url = terminalWebhookUrl(raw, id, this.key, this.hide);
    if (!url) return;
    // The new webhook URL is a credential and may only go to terminal stdout.
    process.stdout.write(`Webhook URL: ${url}\n`);
    this.out('This URL will not be shown again.');
  };
}

const API_STATUSES = new Set([200, 201, 202, 204, 302, 400, 401, 402, 403, 404, 409, 410, 411, 413, 428, 429, 499, 500, 501, 502, 503, 504, 507]);

export function debugFetch(run     , sent         )               {
  const { note, hideTeam } = run;
  return async (input, init) => {
    const u = new URL(typeof input === 'string' || input instanceof URL ? input : input.url);
    const { path } = requestLabel(u.pathname + u.search);
    const answer = run.doing === 'answer';
    const buildWrite = init?.method === 'POST' && (u.pathname === '/v1/uploads' || u.pathname === '/v1/builds');
    const disconnect = init?.method === 'DELETE' && u.pathname.startsWith('/v1/connectors/accounts/');
    const writePath = buildWrite ? u.pathname : disconnect ? '/v1/connectors/accounts' : null;
    const target = answer ? (path === '/v1/agents' ? 'agent list' : 'chat detail') : writePath ?? path;
    const log = isConnectorRequest(u.pathname) ? (text        ) => note(hideTeam(text)) : note;
    const started = Date.now();
    try {
      const res = await fetch(input, init);
      const status = String(res.status) === sent ? 'status withheld' : API_STATUSES.has(res.status) ? res.status : 'an unexpected status';
      log(`hoppy: ${init?.method ?? 'GET'} ${target} ${status} (${Date.now() - started} ms)`);
      return res;
    } catch (e) {
      log(`hoppy: ${init?.method ?? 'GET'} ${target} failed`);
      throw e;
    }
  };
}

export async function readStdin(kind         )                  {
  if (kind === 'file') return readUploadBytes(process.stdin);
  const chunks           = [];
  for await (const c of process.stdin) chunks.push(c          );
  return Buffer.concat(chunks);
}

export function readUnseen(prompt        , interrupt = finish, signal              )                  {
  return new Promise((resolve, reject) => {
    signal?.throwIfAborted();
    const stdin = process.stdin;
    const restore = () => {
      if (stdin.isRaw) stdin.setRawMode(false);
      if (process.stderr.isTTY) process.stderr.write('\x1b[?2004l');
    };
    process.once('exit', restore);
    const done = () => {
      restore();
      process.off('exit', restore);
      signal?.removeEventListener('abort', onAbort);
      stdin.off('data', onData);
      stdin.off('error', onError);
      stdin.pause();
      process.stderr.write('\n');
    };
    const PASTE_START = '\x1b[200~';
    const PASTE_END = '\x1b[201~';
    let pasting = false;
    let afterCR = false;
    let partialMarker = '';
    const onData = (chunk        ) => {
      chunk = partialMarker + chunk;
      partialMarker = '';
      for (let i = 0; i < chunk.length; ) {
        if (chunk.startsWith(PASTE_START, i) || chunk.startsWith(PASTE_END, i)) {
          pasting = chunk.startsWith(PASTE_START, i);
          i += PASTE_START.length;
          continue;
        }
        if (chunk[i] === '\x1b') {
          const tail = chunk.slice(i);
          if (PASTE_START.startsWith(tail) || PASTE_END.startsWith(tail)) {
            partialMarker = tail;
            return;
          }
        }
        const ch = String.fromCodePoint(chunk.codePointAt(i) );
        i += ch.length;
        if (ch === '\u0003') {
          done();
          return interrupt(130);
        }
        if (pasting && (ch === '\r' || ch === '\n')) {
          // Terminals may send a pasted line break as CR, LF or CRLF.
          if (!(ch === '\n' && afterCR)) value += '\n';
          afterCR = ch === '\r';
          continue;
        }
        afterCR = false;
        if (ch === '\r' || ch === '\n') {
          done();
          if (chunk.slice(i).replace(/^\n/, '') !== '') return reject(new UsageError('more was typed after Enter, so nothing was sent; to set a value of several lines, paste it in one go, or pipe it on stdin'));
          return resolve(value);
        }
        value = ch === '\u007f' || ch === '\b' ? value.slice(0, -1) : value + ch;
      }
    };
    const onError = (e       ) => {
      done();
      reject(e);
    };
    const onAbort = () => {
      done();
      reject(signal?.reason);
    };
    let value = '';
    try {
      // Disable echo before the prompt so early typing stays hidden.
      stdin.setRawMode(true);
      stdin.setEncoding('utf8');
      stdin.on('data', onData);
      stdin.on('error', onError);
      signal?.addEventListener('abort', onAbort, { once: true });
      stdin.resume();
      process.stderr.write(`${process.stderr.isTTY ? '\x1b[?2004h' : ''}${prompt}`);
    } catch (e) {
      onError(e         );
    }
  });
}

const dim = (text        ) => `\x1b[2m${text}\x1b[0m`;
const SPINNER = ['|', '/', '-', '\\'];

// Hold incomplete words so credential filtering receives a split key in one piece.
export class LiveTextPrinter {
  #shown = '';
  #held                                            = [];
  #cursor               ;
  #printed = false;
  #stdoutMid = false;
  #screenMid = false;
  #tty = !!process.stderr.isTTY;
  #sameScreen = !!process.stderr.isTTY && !!process.stdout.isTTY;
  #state                = null;
  #spin                                            ;
  #spinLine = '';
  #lastTool                = null;
           #thinking         ;
           #resumed         ;
           #run     ;
           #md                 ;
           #since        ;
  #label                    ;
  #ended = false;

  constructor(run     , thinking         , after                    , since        ) {
    this.#run = run;
    this.#md = run.look?.color ? new Markdown(process.stdout.columns || 80, run.hide) : null;
    this.#thinking = thinking;
    this.#resumed = after !== undefined;
    this.#cursor = after ?? null;
    this.#since = since;
  }

  get cursor()                {
    return this.#cursor;
  }

  get shownAny()          {
    return this.#printed || this.#state !== null || this.#lastTool !== null;
  }

  #clearSpin() {
    this.#run.stopWorking();
    if (this.#spin) clearInterval(this.#spin);
    if (this.#spinLine) process.stderr.write('\r\x1b[2K');
    this.#spin = undefined;
    this.#spinLine = '';
  }

  #text(chunk        ) {
    if (!chunk) return;
    // Scrub before rendering so the renderer cannot hold or join key fragments.
    const shown = this.#run.hide(this.#run.screen(process.stdout, chunk));
    this.#write(this.#md ? this.#md.push(shown) : shown);
  }

  #write(s        ) {
    if (!s) return;
    this.#clearSpin();
    process.stdout.write(this.#run.hide(s));
    this.#printed = true;
    this.#stdoutMid = !s.endsWith('\n');
    this.#screenMid = this.#sameScreen && this.#stdoutMid;
    this.#lastTool = null;
    this.#resume();
  }

  #flushMd() {
    if (this.#md) this.#write(this.#md.end());
  }

  #resume() {
    if (this.#run.look && !this.#ended && !this.#screenMid) this.#run.startWorking(this.#since, this.#label);
  }

  line(text        , colour = '2') {
    this.#clearSpin();
    if (this.#screenMid) process.stderr.write('\n');
    this.#md?.newLine();
    this.#screenMid = false;
    this.#lastTool = null;
    const t = this.#run.screen(process.stderr, text);
    this.#run.say(this.#run.look ? this.#run.paint(colour, t) : this.#tty ? dim(t) : t);
    this.#resume();
  }

  #release(all         , cursor                ) {
    const n = safePieces(this.#held.map((h) => h.text), all);
    if (n) {
      this.#text(this.#held.slice(0, n).map((h) => h.text).join(''));
      this.#cursor = this.#held[n - 1].cursor;
      this.#held = this.#held.slice(n);
    }
    if (all && this.#md) this.#write(this.#md.flush());
    if (!this.#held.length && cursor !== undefined) this.#cursor = cursor;
  }

  settle() {
    this.#ended = true;
    this.#clearSpin();
    if (this.#screenMid) process.stderr.write('\n');
    this.#md?.newLine();
    this.#screenMid = false;
  }

  #status(state        ) {
    if (state === this.#state) return;
    this.#state = state;
    if (!this.#tty) return this.line(`  [${state}]`);
    if (this.#run.look) {
      this.#label = HOPPING;
      return this.#resume();
    }
    if (this.#screenMid) return;
    this.#clearSpin();
    const label = this.#run.hide(state);
    let frame = 0;
    const draw = () => process.stderr.write(`\r\x1b[2K${dim(`${SPINNER[frame++ % SPINNER.length]} ${label}`)}`);
    this.#spinLine = label;
    draw();
    this.#spin = setInterval(draw, 120);
    this.#spin.unref();
  }

  event(e            , turn      , cursor               ) {
    const item = (e.item ?? {})                           ;
    if (e.v === 1 && typeof e.kind === 'string' && this.#run.workingLabel !== HOPPING) {
      this.#run.workingLabel = HOPPING;
      if (this.#run.working && !this.#run.working.known) this.#run.working.label = HOPPING;
    }
    if (isRestarted(e)) {
      // Held text from the interrupted reply can contain a partial key.
      this.#held = [];
      this.#shown = '';
      this.#cursor = cursor;
      this.#state = null;
      this.#flushMd();
      if (this.#stdoutMid) this.#text('\n');
      this.line(`  the agent restarted the reply${typeof e.attempt === 'number' ? ` (attempt ${e.attempt})` : ''}`);
      return;
    }
    const text = turn.text;
    let added = '';
    if (text !== this.#shown) {
      if (text.startsWith(this.#shown)) added = text.slice(this.#shown.length);
      else {
        this.#release(true);
        this.#flushMd();
        if (this.#stdoutMid) this.#text('\n');
        this.line('  the reply so far:');
        added = text;
      }
      this.#shown = text;
    }
    this.#held.push({ text: added, cursor });
    this.#release(!keepsWord(e), cursor);
    const tool = (id         ) => turn.items.find((i) => i.type === 'tool_call' && i.id === id)                                                                                    ;
    switch (e.kind) {
      case 'agent.status':
        if (typeof e.state === 'string') this.#status(e.state);
        break;
      case 'response.reasoning_text.done': {
        if (!this.#thinking) break;
        const part = turn.items.find((i) => i.type === 'reasoning' && i.id === e.item_id)                                ;
        if (part?.text) this.line(`  thinking: ${part.text}`);
        break;
      }
      case 'response.output_item.added': {
        const t = tool(item.id);
        if (this.#run.look) this.#label = this.#run.hide(`running ${t?.title || t?.name || 'a tool'}`);
        this.line(this.#run.look ? `⏺ ${t?.title || t?.name || 'tool'}` : `  > ${t?.title || t?.name || 'tool'}`);
        this.#lastTool = String(item.id);
        break;
      }
      case 'response.output_item.done': {
        const t = tool(item.id);
        if (this.#run.look) {
          this.#label = undefined;
          this.#clearSpin();
          if (this.#tty && this.#lastTool === String(item.id)) process.stderr.write('\x1b[1A\r\x1b[2K');
          const failed = /fail|error/i.test(t?.status ?? '');
          const how = t?.status && !['completed', 'done'].includes(t.status) ? `: ${t.status}` : '';
          const verb = VERBS[(t                                 )?.kind ?? ''];
          this.line(`⏺ ${verb ? `${verb}: ` : ''}${t?.title || t?.name || 'tool'}${how}${typeof t?.seconds === 'number' ? ` (${t.seconds} s)` : ''}`, failed ? '31' : '2');
          break;
        }
        const label = `  ${t?.title || t?.name || 'tool'}: ${t?.status ?? 'done'}${typeof t?.seconds === 'number' ? ` (${t.seconds} s)` : ''}`;
        if (this.#tty && this.#lastTool === String(item.id)) process.stderr.write('\x1b[1A\r\x1b[2K');
        this.line(label);
        break;
      }
      case 'agent.notice':
        this.line(`  note: ${e.text ?? e.code}`);
        break;
      case 'agent.answered':
        if (e.deliveryFailure === 'final') this.line('  Answer not delivered.');
        break;
      case 'agent.file':
        this.line(`  file: ${e.name} (${e.size} bytes)`);
        break;
      case 'agent.plan':
        if (turn.plan) this.line(`  plan: ${turn.plan.filter((p) => p.status === 'completed').length} of ${turn.plan.length} done`);
        break;
    }
  }

  finish(response               , checked = false) {
    this.#ended = true;
    const held = this.#held.map((h) => h.text).join('');
    const printed = this.#shown.slice(0, this.#shown.length - held.length);
    this.#held = [];
    this.#clearSpin();
    if (response === null) this.#text(held);
    else {
      let from = -1;
      if (!this.#resumed) from = response.startsWith(this.#shown) ? printed.length : -1;
      else if (!checked && response.endsWith(this.#shown)) from = response.length - held.length;
      else {
        const at = this.#shown ? response.indexOf(this.#shown) : -1;
        if (at >= 0 && at === response.lastIndexOf(this.#shown)) from = at + printed.length;
      }
      if (from >= 0) {
        // Scrub held and stored text together to catch a key split across them.
        this.#text(response.slice(from));
      } else {
        this.#flushMd();
        if (this.#stdoutMid) this.#text('\n');
        this.line(this.#shown ? '  the stored reply differs from the live text; here it is in full:' : '  the live text did not come; here is the whole reply:');
        this.#text(response);
      }
    }
    this.#flushMd();
    if (this.#stdoutMid || (!this.#printed && response !== null)) process.stdout.write('\n');
    this.#stdoutMid = this.#screenMid = false;
  }

  close() {
    this.#ended = true;
    this.#clearSpin();
  }
}

const VERBS                         = { execute: 'ran', read: 'read', edit: 'edited', delete: 'deleted', move: 'moved', search: 'searched', fetch: 'fetched' };

// Buffer events until a split key can be scrubbed as one word.
export class LiveJsonPrinter {
  #held               = [];
  #last                    = null;
  cursor               ;

           #run     ;

  constructor(run     , after                    ) {
    this.#run = run;
    this.cursor = after ?? null;
  }

  event(e            ) {
    if (e.v !== 1 || typeof e.kind !== 'string') return;
    if (isRestarted(e)) this.#held = [];
    else this.#last = e;
    this.#held.push(e);
    this.#release(!keepsWord(e));
  }

  end() {
    this.#release(true);
  }

  savedReply(text        ) {
    const last = this.#last;
    if (!last) return;
    const seq = typeof last.seq === 'number' ? last.seq + 1 : 0;
    this.#run.outJson({ v: 1, kind: 'agent.saved_reply', job: last.job, seq, id: `${last.job}@${seq}`, text });
  }

  #release(all         ) {
    const { shown, held } = releaseEvents(this.#held, all, this.#run.hide);
    this.#held = held;
    for (const g of shown) {
      this.#run.outJson(g);
      if (g.id) this.cursor = g.id;
    }
  }
}

export async function askLine(prompt        , interrupt = finish, signal              )                  {
  const { createInterface } = await import('node:readline/promises');
  const rl = createInterface({ input: process.stdin, output: process.stderr });
  rl.on('SIGINT', () => {
    rl.close();
    interrupt(130);
  });
  try {
    return await rl.question(prompt, { signal });
  } finally {
    rl.close();
  }
}

export function finish(code        ) {
  let left = 2;
  const done = () => --left === 0 && process.exit(code);
  process.stdout.write('', done);
  process.stderr.write('', done);
}
