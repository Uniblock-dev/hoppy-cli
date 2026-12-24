#!/usr/bin/env node

import { FleetManager, unfinishedFleets } from './fleet.js';
import { PoolManager, poolCapWarning } from './pool.js';
import { randomUUID } from 'node:crypto';
import { readFileSync, statSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { AGENT_MESSAGE_WAIT_MAX, AgentHost, AgentHostError, AgentMessages, MAX_TIMER_MS,                     readHoppyTrace, VERSION } from '../typescript/src/index.js';
import { errorTraceId, withTrace } from '../typescript/src/stream.js';
import {             realClock } from '../typescript/src/wire.js';
import { expiredQuestionNotice, waitingQuestionDisplay, bossCards, bossFileLines } from './words.js';
import { HopscotchDown, need, UsageError, whileFollowing } from './errors.js';
import { refuseTextNumber } from './channels.js';
import { hiddenValue } from './hidden.js';
import { resolveAgent } from './names.js';
import { memberCommand } from './member-commands.js';
import { readUploadFile } from './uploadbytes.js';
import { assignTask, CHECK_SECONDS_MAX, pullTask, REMOTE, taskDir, taskTokenCap } from './task.js';
import { invokedDirectly } from './app.js';
import { commandHelp } from './help.js';
import { smokeRun } from './smoke.js';
import { invalidSubcommand, OPTIONS, SUBCOMMANDS } from './options.js';
import { resultCommand, waitFlag, workflowCommand } from './workflow.js';
import { askLine, debugFetch, finish, readStdin, readUnseen, Run, workspaceReads } from './terminal.js';
import { detachOnCtrlC, fail, follow,                 messageShape, never, questionText, runningMessage, sendMessage, session, trackRetryAfter, watchMessage } from './chatsession.js';
import { boss, brainUrl, browserOpener, creditCommand, DEFAULT_URL, keyFor, login, logout, NoKeyError, noRedirects, openBrowser } from './signin.js';

                                               

function numericOption(value                    , what        , max         )                     {
  if (value === undefined) return undefined;
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0 || (max !== undefined && n > max)) {
    throw new UsageError(`${what} must be a number above 0${max === undefined ? `, not ${value}` : ` and at most ${max} seconds`}`);
  }
  return n;
}

async function main(run     , argv          , readKey               , clock       , interrupt            )                  {
  const { emit, hide, hideTeam, note, outJson, showWebhookUrl } = run;
  let parsed;
  argv = waitFlag(argv, new Set(Object.entries(OPTIONS).filter(([, o]) => o.type === 'string').map(([name]) => name)));
  try {
    parsed = parseArgs({ args: argv, options: OPTIONS, allowPositionals: true, strict: true });
  } catch (e) {
    run.json = argv.includes('--json');
    throw new UsageError(hideTeam((e         ).message));
  }
  const { values: o, positionals } = parsed;
  run.json = !!o.json;
  if (positionals[0] === 'ls') positionals[0] = 'list';
  const [command, a1, ...rest] = positionals;
  if (command !== 'mcp' && command !== 'agent' && command !== 'trace') { const reminder = unfinishedFleets(taskDir()); if (reminder) note(reminder); }
  if (o.version) {
    process.stdout.write(`${VERSION}\n`);
    return 0;
  }
  if (command === 'help' || o.help) {
    process.stdout.write(command === 'help' ? commandHelp(DEFAULT_URL, a1, rest[0]) : commandHelp(DEFAULT_URL, command, a1));
    return 0;
  }
  const timeout = (command === 'github' ? undefined : numericOption(o.timeout, '--timeout', MAX_TIMER_MS / 1000)) ?? 900;
  if (command === 'boss' && ['history', 'clear-chat', 'memory', 'save-memory', 'clear-memory'].includes(a1 ?? ''))
    throw new AgentHostError(403, 'session_required', 'Open Boss in Hoppy to use your private chat and note.');
  const commands = ['login', 'logout', 'credit', 'whoami', 'presence', 'telemetry', 'viewer-chats', 'slack', 'github', 'email', 'sms', 'channels', 'list', 'get', 'rename', 'look', 'sleep-settings', 'approval-rules', 'approval-policy', 'list-harnesses', 'list-models', 'create', 'chat', 'attach', 'status', 'cancel', 'resume', 'logs', 'sleep', 'wake', 'restart', 'usage', 'delete', 'files', 'picture', 'env', 'skills', 'tools', 'steps', 'conversations', 'feedback', 'groups', 'team', 'activity', 'search', 'waiting-questions', 'failed-messages', 'team-thread', 'answer', 'boss', 'ask', 'task', 'fleet', 'pool', 'mcp', 'agent', 'trace', 'shares', 'unshare', 'app', 'trigger', 'runs', 'schedule', 'workflow', 'result', 'smoke', 'build', 'upload', 'builds', 'webhook', 'key', 'customers'];
  if (!command) throw new UsageError('a command is missing');
  if (!commands.includes(command)) throw new UsageError(`${command} is not a hoppy command`);
  const subcommands = SUBCOMMANDS[command];
  if (invalidSubcommand(command, a1))
    throw new UsageError(`${command} needs one of ${subcommands.join(', ')}`);
  const action = `${command} ${a1}`;
  run.doing = a1 !== undefined && (subcommands || workspaceReads.has(action)) ? action : command;
  if (command === 'skills' || command === 'tools') run.scrub = true;

  if (command === 'agent') return agentCommand(run, a1, rest, o);
  if (command === 'trace') {
    const grant = process.env.HOPPY_TRACE_GRANT?.trim();
    if (!grant) throw new UsageError('Set HOPPY_TRACE_GRANT to use the dev trace lookup.');
    run.key = grant;
    const data = await readHoppyTrace(need(a1, 'a Hoppy message link'), grant, {}, 'cli');
    process.stdout.write(hide(JSON.stringify(data, null, run.json ? undefined : 2)) + '\n');
    return 0;
  }
  if (command === 'mcp') return mcp(run, o.url, o['key-file'], !!o.debug, readKey, clock);
  if (command === 'sms' && a1 === 'buy') refuseTextNumber(o['app-url']);

  // Check the destination before reading a key for it.
  const url = brainUrl(o.url);
  if (command === 'credit' && a1 !== undefined && a1 !== 'agents') return creditCommand(run, url, a1, rest, o, clock);
  if (command === 'boss') return boss(run, url, a1, o, clock);
  if (command === 'login') return login(run, url, o['key-file'], !!o.force, noRedirects(o.debug ? debugFetch(run) : fetch), !o['no-browser'], { email: o.email, workspace: o.workspace, sendOnly: !!o['send-only'] }, clock);
  if (command === 'logout') return logout(run, url, o['key-file'], noRedirects(o.debug ? debugFetch(run) : fetch), clock);
  const days = numericOption(o.days, '--days');
  const catalogueSearch = command === 'app' && (a1 === 'search' || a1 === 'ls');
  if (o.after !== undefined && command !== 'workflow' && !catalogueSearch && !/^.+@[0-9]+$/.test(o.after)) throw new UsageError(`--after takes the cursor hoppy printed, such as job@12, not ${o.after}`);
  run.key = readKey(o['key-file'], url);
  const fetcher = o.debug ? debugFetch(run) : undefined;
  const makeHost = (sent         ) => new AgentHost({ url, apiKey: run.key, fetch: noRedirects(o.debug ? debugFetch(run, sent) : fetch), clock }, 'cli');
  const agentOf = (given                    , by = makeHost()) => resolveAgent(by, need(given, 'the agent id'));
  if (command === 'env') return envCommand(run, makeHost, a1, await agentOf(rest[0]), rest.slice(1), !!o.secret, !!o.apply);
  const host = new AgentHost({ url, apiKey: run.key, fetch: trackRetryAfter(run, noRedirects(fetcher ?? globalThis.fetch.bind(globalThis))), clock }, 'cli');
  const fleets = new FleetManager(host, { dir: taskDir(), hide, clock });
  const attach = command === 'attach';
  const followQuestions = attach && !o['stop-at-question'];
  const watch = (agentId        , first               , after         , cut              ) =>
    watchMessage({ run, host, clock, interrupt, url, fetcher, agentId, first, timeout, after, thinking: !!o.thinking, cut, attach, followQuestions }).catch(whileFollowing(first.messageId));

  if (command === 'smoke') return smoke(run, host, o, timeout, clock);
  const writeOut = (bytes            ) => new Promise      ((r) => process.stdout.write(bytes, () => r()));
  const opener = browserOpener();
  const handled = await memberCommand(host, positionals, { ...o, days }, {
    emit, json: run.json, readStdin, writeOut, hide, note, hideTeam, showWebhookUrl, clock,
    open: (address) => (opener ? openBrowser(opener, address, clock) : Promise.resolve(false)),
    ask: process.stdin.isTTY ? async (question) => /^y(es)?$/i.test((await askLine(question)).trim()) : undefined,
  });
  if (handled !== undefined) return handled;

  switch (command) {
    case 'chat': {
      if (o['message-id'] === '') throw new UsageError('--message-id is missing');
      const agentId = await agentOf(a1, host);
      if (!rest.length && o['message-id'] === undefined && process.stdin.isTTY && !run.json) return session(run, host, agentId, o.conversation, watch);
      const message = need(rest.join(' ') || undefined, 'the message');
      const messageId = o['message-id'] ?? randomUUID();
      let sent = false;
      run.waiting = { agentId, latest: runningMessage(messageId) };
      detachOnCtrlC(run, () => sent, interrupt);
      let started               ;
      try {
        started = await sendMessage(host, agentId, message, messageId, o.conversation);
      } catch (e) {
        if (run.left) return never();
        throw e;
      }
      if (run.left) return never();
      sent = true;
      note(`message ${messageId} started; Ctrl-C stops watching, then: hoppy attach ${agentId} ${messageId}`);
      return watch(agentId, started);
    }
    case 'attach': {
      const agentId = await agentOf(a1, host);
      const messageId = need(rest[0], 'the message id');
      return watch(agentId, await host.agents.message(agentId, messageId), o.after);
    }
    case 'status': {
      const agentId = await agentOf(a1, host);
      const m = await host.agents.message(agentId, need(rest[0], 'the message id'));
      const expired = expiredQuestionNotice(agentId, m, hide);
      const where = m.status === 'failed' ? `failed: ${m.error ?? m.reason ?? 'no reason given'}` : m.status;
      const display = expired ? null : waitingQuestionDisplay(agentId, m, hide);
      const detail = display ? questionText(display) : (m.status === 'done' ? m.response : null);
      emit(messageShape(hide, agentId, m, false, expired, display), `${m.messageId}  ${expired ? `failed: ${expired.text}` : `${where}${detail ? `\n${detail}` : ''}`}`);
      return 0;
    }
    case 'resume': {
      const agentId = await agentOf(a1, host);
      const started = await host.agents.resume(agentId, need(rest[0], 'the message id'));
      if (started.queued) {
        emit(started, `Queued message ${started.messageId} again.`);
        return 0;
      }
      return watch(agentId, started);
    }
    case 'logs':
      return follow(run, host, await agentOf(a1, host));
    case 'ask': {
      const said = await host.boss.ask(need([a1, ...rest].filter(Boolean).join(' '), 'a question for Boss'), { timezone: o.timezone });
      const asked = await bossCards(host, said, hide);
      const deletion = said.proposal?.operation === 'deleteAgent'
        ? [`Review deletion separately for ${said.proposal.displayNames.agentId} in Hoppy.`] : [];
      const cards = !run.json && Array.isArray(said.cards) ? said.cards : [];
      const rows = cards.flatMap(c => c?.kind === 'hoppies'
        ? c.rows.map(r => `${r.name}  ${r.state}  ${r.doing}`)
        : bossFileLines(c, hide));
      emit(asked.reads.length ? { ...said, proposalCards: asked.reads } : said, [said.say, ...deletion, ...asked.lines, ...rows].join('\n'));
      return 0;
    }
    case 'schedule': {
      if (o.cron === undefined && o.prompt === undefined) {
        throw new UsageError('Use hoppy schedule edit <agent> <trigger> with --cron or --prompt.');
      }
      const trigger = need(rest[1], 'the trigger id');
      const repeat = await host.schedules.update(await agentOf(rest[0]), trigger, { cron: o.cron, prompt: o.prompt });
      emit(repeat, repeat.enabled ? `Next run: ${repeat.nextRunAt ?? 'none'}` : 'Repeat updated. It is paused.');
      return 0;
    }
    case 'runs': {
      const page = await host.runs.list({ limit: o.limit === undefined ? undefined : Number(o.limit), cursor: o.cursor });
      const lines = [
        ...page.schedules.map((s) => `${s.kind === 'hoppy' ? 'Hoppy repeat' : 'Workflow schedule'}  ${s.name}  ${s.enabled ? s.nextRunAt ?? 'No next run' : 'Paused'}  ${s.timezone}  ${s.cron}`),
        ...page.runs.map((r) => `${r.name}  ${r.status}  ${r.resultUrl}${r.usage ? `  ${r.usage.tokens} tokens` : ''}`),
      ];
      if (!lines.length) lines.push('No schedules or recent runs.');
      if (page.shownSources !== undefined && page.totalSources !== undefined) lines.push(`Shown ${page.shownSources} of ${page.totalSources} sources.`);
      if (page.nextCursor) lines.push(`Next page: hoppy runs --cursor ${page.nextCursor}`);
      emit(page, lines.join('\n'));
      return 0;
    }
    case 'result':
    case 'workflow': {
      const flags = { ...o, timeout: o.timeout === undefined ? undefined : timeout };
      const io = {
        json: run.json,
        emit,
        note,
        usage: (message        ) => new UsageError(message),
        writeOut,
        readLocal: async (path        , upload = false) => upload ? readUploadFile(path) : readFileSync(path),
        localSize: (path        ) => statSync(path).size,
        clock,
      };
      return command === 'workflow'
        ? workflowCommand(host, a1, rest, flags, io)
        : resultCommand(host, [a1, ...rest].filter((x) => x !== undefined), flags, io);
    }
    case 'pool': {
      const pools = new PoolManager(host, { dir: taskDir(), hide, clock });
      if (a1 === 'list') {
        const listed = await pools.list();
        emit({ pools: listed }, listed.length ? listed.map(p => `pool ${p.name}: ${p.agents.length}/${p.size} agents${p.createUnknown ? ', create answer lost; inspect account' : ''}\n${p.agents.map(a => `  ${a.agentId}: ${a.status}, wake ${a.wakeMs === null ? 'not measured' : a.wakeMs + ' ms'}`).join('\n')}`).join('\n') : 'no pools');
        return 0;
      }
      const name = need(rest[0], 'the pool name');
      if (a1 === 'drain') {
        const pool = await pools.drain(name);
        emit(pool, `pool ${name}: ${pool.agents.length} busy or dirty agents left${pool.createUnknown ? '; a create answer was lost, inspect the account' : ''}${pool.kept.map(k => `\n  ${k.agentId}: ${k.why}`).join('')}`);
        return pool.agents.length || pool.createUnknown ? 1 : 0;
      }
      let template;
      try { template = JSON.parse(readFileSync(need(o.template, '--template with the pool template JSON file'), 'utf8')); }
      catch { throw new UsageError('pool fill needs --template with a readable JSON file'); }
      const warning = poolCapWarning(template);
      if (warning) note(warning);
      const pool = await pools.fill(name, template, o.size === undefined ? 2 : Number(o.size));
      emit(pool, `pool ${name}: ${pool.agents.length} agents, ${pool.template.awake ? 'kept awake' : 'in deep sleep'}`);
      return 0;
    }
    case 'fleet': {
      if (a1 === 'list') {
        const runs = await fleets.list();
        emit({ fleets: runs }, runs.length ? runs.map(r => `fleet ${r.run}: ${r.ended ? 'ended' : 'unfinished'}, ${r.agents.length} tasks${r.keep ? ', kept' : ''}`).join('\n') : 'no fleets');
        return 0;
      }
      if (a1 === 'clean') {
        const runs = rest[0] ? [{ run: rest[0] }] : (await fleets.list()).filter(r => !r.ended && !r.keep);
        const cleaned = [];
        for (const run of runs) cleaned.push(await fleets.clean(run.run));
        emit({ fleets: cleaned }, cleaned.length ? cleaned.map(r => `fleet ${r.run}: ${r.ended ? 'cleaned' : 'cleanup unfinished; try hoppy fleet clean again'}`).join('\n') : 'no unfinished fleets to clean');
        return cleaned.some(r => !r.ended) ? 1 : 0;
      }
      let spec;
      try { spec = JSON.parse(readFileSync(need(rest[0], 'the fleet spec JSON file'), 'utf8')); }
      catch { throw new UsageError('fleet run needs a readable spec JSON file'); }
      if (o.keep) spec.keep = true;
      if (o.pool !== undefined) spec.pool = o.pool;
      const stop = new AbortController();
      const cancel = () => stop.abort();
      process.once('SIGINT', cancel);
      try {
        const run = await fleets.start(spec, stop.signal);
        note(`fleet ${run.run}: ${run.tasks.length} tasks; hoppy fleet clean ${run.run} can finish cleanup after a crash`);
        const result = run.tasks.length ? await fleets.wait(run.tasks, { timeoutMs: timeout * 1000, signal: stop.signal, progress: note }) : null;
        const saved = (await fleets.list()).find(r => r.run === run.run) ;
        for (const row of saved.agents) {
          const value = row.result?.value ?? result?.value.tasks.find((v     ) => v.task === row.task) ?? { task: row.task, status: 'running' };
          outJson(value);
        }
        outJson({ run: saved.run, ended: saved.ended, keep: saved.keep, done: saved.agents.filter(a => a.result?.value.status === 'done').length, failed: saved.agents.filter(a => a.result?.value.status === 'failed').length, timedOut: result?.value.timedOut ?? false });
        if (stop.signal.aborted) return 130;
        if (result?.value.timedOut) return 3;
        return saved.agents.some(a => a.result?.value.status === 'failed') || !saved.ended ? 1 : 0;
      } finally { process.off('SIGINT', cancel); }
    }
    case 'task': {
      const options = { dir: taskDir(), hide };
      if (a1 === 'result') {
        const r = await fleets.result(need(rest[0], 'the task id'));
        emit(r.value, r.text);
        return r.value.status === 'failed' ? 1 : 0;
      }
      if (a1 === 'pull') {
        const r = await pullTask(host, need(rest[0], 'the task id'), { ...options, cwd: process.cwd() });
        emit(r.value, r.text);
        return 0;
      }
      if (a1 === 'wait') {
        if (!rest.length) throw new UsageError('task wait needs the task ids');
        if (o.until !== undefined && o.until !== 'any' && o.until !== 'all') throw new UsageError(`--until takes any or all, not ${o.until}`);
        const stop = new AbortController();
        const ctrlC = () => stop.abort();
        process.once('SIGINT', ctrlC);
        try {
          const r = await fleets.wait(rest, { until: (o.until                             ) ?? 'all', timeoutMs: timeout * 1000, signal: stop.signal });
          emit(r.value, r.text);
          if (stop.signal.aborted) return 130;
          if (r.value.tasks.some((t                    ) => t.status === 'failed' || t.status === 'unknown')) return 1;
          return r.value.timedOut ? 3 : 0;
        } finally {
          process.off('SIGINT', ctrlC);
        }
      }
      const agentId = o.pool === undefined ? await agentOf(rest[0], host) : undefined;
      const goal = need((o.pool === undefined ? rest.slice(1) : rest).join(' ') || undefined, 'the goal');
      const checkSeconds = numericOption(o['check-seconds'], '--check-seconds');
      if (checkSeconds !== undefined && (!Number.isInteger(checkSeconds) || checkSeconds > CHECK_SECONDS_MAX)) throw new UsageError(`--check-seconds takes a whole number from 1 to ${CHECK_SECONDS_MAX}`);
      const t = await assignTask(
        host,
        { agentId, ...(o.pool !== undefined ? { pool: o.pool } : {}), goal, files: o.file ?? [], ...(o.repo ? { repo: o.repo } : {}), ...(o.workdir ? { workdir: o.workdir } : {}), ...(o.check ? { check: o.check } : {}), ...(o.returns ? { returns: o.returns } : {}), ...(checkSeconds !== undefined ? { checkSeconds } : {}), ...(o.push ? { push: true } : {}), ...(o.branch !== undefined ? { branch: o.branch } : {}), ...(o['token-cap'] !== undefined ? { tokenCap: taskTokenCap(Number(o['token-cap'])) } : {}) },
        options
      );
      if (t.status === 'failed') {
        emit(t, `task ${t.task} failed before it was sent: ${t.failedBecause?.replace(/_/g, ' ')}${t.error ? `\n${t.failedBecause === 'clone_failed' ? `${REMOTE}\n` : ''}${t.error}` : ''}`);
        return 1;
      }
      emit(t, `task ${t.task} sent to ${t.agentId} as message ${t.messageId}${t.branch ? `, to push to ${t.branch}` : ''}; hoppy task result ${t.task} says how it ended`);
      return 0;
    }
  }
  return 2;
}

async function smoke(run     , host           , o                                                      , timeout        , clock       )                  {
  const { emit, hide, note } = run;
  const stop = new AbortController();
  const ctrlC = () => {
    if (!stop.signal.aborted) note('stopping; deleting the agents this run made');
    stop.abort();
  };
  process.on('SIGINT', ctrlC);
  const toolServerFixture = process.env.HOPPY_SMOKE_TOOL_SERVER_URL;
  if (!toolServerFixture) note('tool server smoke skipped: no fixture URL');
  let report                                      ;
  try {
    report = await smokeRun(host, {
      clock,
      harness: o.harness || 'opencode',
      message: o.message || 'say ok',
      timeoutMs: timeout * 1000,
      pollMs: 2000,
      toolServerFixture: toolServerFixture || undefined,
      signal: stop.signal,
      onStep: (s) => note(s.ok ? `${s.name} ok (${s.ms} ms)${s.note ? `: ${s.note}` : ''}` : `${s.name} failed (${s.ms} ms): ${s.reason}`),
      hide,
    });
  } finally {
    process.off('SIGINT', ctrlC);
  }
  const c = report.cleanup;
  note(c.ok ? `cleanup ok: deleted ${c.deleted.length}, none left` : `cleanup failed: ${c.reason}`);
  const scrubbed = hiddenValue(report, hide);
  if (o.out) {
    try {
      writeFileSync(o.out, `${JSON.stringify(scrubbed, null, 2)}\n`, { mode: 0o600 });
    } catch (e) {
      throw new UsageError(`could not write ${o.out} (${(e                         ).code ?? (e         ).message})`);
    }
  }
  emit(scrubbed, `${report.name}: ${report.ok ? 'passed' : report.interrupted ? 'interrupted' : 'failed'} in ${report.ms} ms`);
  return report.interrupted ? 130 : report.ok ? 0 : 1;
}

const ENV_SET_CODES = new Set([
  'bad_json', 'bad_request', 'unknown_model', 'model_not_supported', 'bad_env_name', 'reserved_env_name', 'bad_env_value', 'env_too_big',
  'unauthorized', 'insufficient_credit', 'missing_scope', 'account_suspended', 'agent_not_found', 'internal', 'runtime_error',
  'agent_exited', 'not_isolated', 'worker_unreachable', 'paused', 'boot_timeout', 'not_built_yet', 'not_found',
  'restart_required', 'env_changed', 'secret_too_short',
]);
const ENV_SET_STATUSES = new Set([400, 401, 402, 403, 404, 409, 500, 501, 502, 503, 504]);

// The brain controls the timestamp, so never show one that echoes the env value.
function restartTime(given         , sent        )                {
  if (typeof given !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(given)) return null;
  const at = new Date(given);
  if (Number.isNaN(at.getTime()) || at.toISOString() !== given) return null;
  const ahead = at.getTime() - Date.now();
  if (ahead < -60_000 || ahead > 86_400_000) return null;
  const shown = new Date(Math.ceil(at.getTime() / 60_000) * 60_000).toISOString();
  return given === sent || shown.includes(sent) ? null : shown;
}

// The brain can echo an env value in the status, code, message or even invalid JSON.
function envSetFailure(e         , name        , agentId        , sent        )        {
  const id = errorTraceId(e);
  const traceId = id && sent.toLowerCase().includes(id) ? undefined : id;
  if (e instanceof AgentHostError) {
    const status = ENV_SET_STATUSES.has(e.status) && String(e.status) !== sent ? e.status : 0;
    const known = typeof e.code === 'string' && (ENV_SET_CODES.has(e.code) || (status && e.code === `http_${status}`));
    const code = status && known && e.code !== sent ? e.code : 'refused';
    if (code === 'not_built_yet') return new AgentHostError(status, code, 'not built on this brain yet', undefined, null, traceId);
    if (code === 'restart_required')
      return new AgentHostError(status, code, `${name} was not set on ${agentId}: this brain does not restart an agent on --apply; set it without --apply, then hoppy restart ${agentId}`, undefined, null, traceId);
    if (code === 'secret_too_short')
      return new AgentHostError(status, code, `${name} was not set on ${agentId}: a secret must be at least 8 characters; if it is not a secret, set it without --secret`, undefined, null, traceId);
    return new AgentHostError(status, code, `the brain refused ${name} on ${agentId}; its message is not shown, as it may repeat the value`, undefined, null, traceId);
  }
  if (e instanceof SyntaxError)
    return new AgentHostError(0, 'bad_answer', `the brain's answer to setting ${name} on ${agentId} could not be read, and is not shown, as it may repeat the value; check with hoppy env ls ${agentId}`, undefined, null, traceId);
  const kind = (e         )?.name === 'TimeoutError' ? 'took too long' : 'did not finish';
  return withTrace(new HopscotchDown(`could not reach the brain: setting ${name} on ${agentId} ${kind}; check with hoppy env ls ${agentId}`), traceId);
}

async function envCommand({ emit }     , makeHost                              , sub        , agentId        , args          , secret         , apply         )                  {
  if (sub === 'ls') {
    const { vars } = await makeHost().agents.env.list(agentId);
    emit({ agentId, vars }, vars.length ? vars.map((v) => `${v.key}  ${v.secret ? '(secret)' : v.value}`).join('\n') : 'no settings');
    return 0;
  }
  const name = need(args[0], 'the setting name');
  if (sub === 'rm') {
    await makeHost().agents.env.delete(agentId, name);
    emit({ agentId, key: name, deleted: true }, `removed ${name} from ${agentId}`);
    return 0;
  }
  // A value passed as an argument can leak through shell history and the process list.
  if (args.length > 1) throw new UsageError(`env set reads the value from stdin, never from an argument; pipe it in: printf %s "$VALUE" | hoppy env set ${agentId} ${name}`);
  const value = process.stdin.isTTY
    ? await readUnseen(`value for ${name} (not shown): `)
    : (await readStdin()).toString('utf8').replace(/\r?\n$/, '');
  if (!value) throw new UsageError(`no value for ${name} on stdin`);
  let r                                                                             ;
  try {
    r = (await makeHost(value).agents.env.set(agentId, { [name]: value }, { secret, ...(apply ? { apply } : {}) }))            ;
  } catch (e) {
    throw envSetFailure(e, name, agentId, value);
  }
  const restartBy = restartTime(r?.restartBy, value);
  const done = { agentId, key: name, secret, applied: r?.applied === true, waitingForIdle: r?.waitingForIdle === true, restartBy };
  const when = done.applied ? '; restarted with it' : done.waitingForIdle ? `; restarts with it once idle${done.restartBy ? `, by ${done.restartBy}` : ''}` : apply ? '' : '; it takes effect at the next restart (--apply restarts now)';
  emit(done, `set ${name}${secret ? ' (secret)' : ''} on ${agentId}${when}`);
  return 0;
}

async function mcp(run     , urlGiven                    , keyFile                    , debug         , readKey               , clock       )                  {
  const { hide, hideTeam, note } = run;
  const setup = () => {
    try {
      const url = brainUrl(urlGiven);
      run.key = readKey(keyFile, url);
      const fetcher = noRedirects(debug ? debugFetch(run) : fetch);
      note(`hoppy mcp: serving on stdin and stdout for ${url}`);
      return {
        host: new AgentHost({ url, apiKey: run.key, fetch: fetcher, clock }, 'mcp'),
        live: { baseUrl: url, headers: { Authorization: `Bearer ${run.key}`, 'User-Agent': `hoppy/${VERSION}` }, fetch: fetcher },
        setupError: null,
      };
    } catch (e) {
      if (!(e instanceof UsageError)) throw e;
      const setupError = e instanceof NoKeyError ? `not signed in: run /hoppy:login in Claude Code, or hoppy login in a terminal; or ${e.message.replace(/^not signed in: run hoppy login, or /, '')}` : e.message;
      note(`hoppy mcp: not set up: ${setupError}`);
      return { host: null, live: null, setupError };
    }
  };
  const grant = process.env.HOPPY_TRACE_GRANT?.trim();
  if (grant) run.key = grant;
  const { serve } = await import('./mcp-stdio.js');
  await serve({
    ...(grant ? {
      host: null, live: null, setupError: null,
      traceLookup: (link        , signal             ) => readHoppyTrace(link, grant, { signal }, 'mcp'),
    } : { ...setup(), setup }),
    hide,
    hideTeam,
    input: process.stdin,
    // stdout carries only the protocol, one message per line.
    write: (line) => process.stdout.write(`${line}\n`),
    log: note,
    pollMs: 2000,
    clock,
    version: VERSION,
  });
  return 0;
}

// Use only the hosted agent credential, even if the member CLI is also signed in.
async function agentCommand(run     , sub                    , args          , o                                                                       )                  {
  const { emit, note } = run;
  if (o.url !== undefined || o['key-file'] !== undefined) throw new UsageError("hoppy agent uses the machine's own AGENT_API_URL and AGENT_TOKEN; --url and --key-file do not apply to it");
  const url = process.env.AGENT_API_URL?.trim();
  const token = process.env.AGENT_TOKEN?.trim();
  if (!url || !token) throw new UsageError('hoppy agent runs inside a hosted agent, whose machine sets AGENT_API_URL and AGENT_TOKEN; here they are not both set');
  // Register the hosted agent token for scrubbing before making requests.
  run.key = token;
  let waitSeconds                    ;
  if (o.wait !== undefined) {
    if (!/^\d+$/.test(o.wait) || Number(o.wait) > AGENT_MESSAGE_WAIT_MAX) throw new UsageError(`--wait is a whole number of seconds from 0 to ${AGENT_MESSAGE_WAIT_MAX}, not ${o.wait}`);
    waitSeconds = Number(o.wait);
  }
  const wait = waitSeconds === undefined ? {} : { waitSeconds };
  const peers = new AgentMessages({ url, token, fetch: noRedirects(o.debug ? debugFetch(run) : fetch) }, 'cli');
  if (sub === 'list') {
    const agents = await peers.list();
    emit({ agents }, agents.length ? agents.map((a) => `${a.name.replace(/\s+/g, ' ')} (${a.id}) ${a.state}`).join('\n') : "no other agent is in this agent's workspace");
    return 0;
  }
  const out = sub === 'send'
    ? await peers.send(need(args[0], "the other agent's name or id"), need(args.slice(1).join(' ') || undefined, 'the message'), wait)
    : await peers.check(need(args[0], 'the message id'), wait);
  if (out.status === 'done') {
    emit(out, out.reply ?? '');
    return 0;
  }
  if (out.status === 'running') {
    emit(out, out.messageId);
    note(`still working; read the reply later with hoppy agent check ${out.messageId}`);
    return 0;
  }
  if (run.json) run.outJson(out);
  note(`hoppy: the message failed: ${out.error}`);
  return 1;
}

                          
                                                                                                                       
                
                                                                                                                      
                       
  

/** Runs one Hoppy invocation with an optional in-memory key bound to its API address. Resolves with the exit code. */
export function runHoppy(argv          , supplied           , options             = {})                  {
  const readKey                = supplied ? (_file, url) => {
    if (!supplied.key || supplied.brain !== url) throw new UsageError('The supplied key needs a matching API address.');
    return supplied.key;
  } : keyFor;
  const clock = options.clock ?? realClock;
  const run = new Run();
  const failed = (e         ) => fail(run, e);
  const cleanup = () => run.removeDetachListener?.();
  if (!options.signal) return main(run, argv, readKey, clock).catch(failed).finally(cleanup);
  const interrupted = Promise.withResolvers        ();
  const interrupt = { signal: options.signal, exit: interrupted.resolve };
  return Promise.race([main(run, argv, readKey, clock, interrupt).catch(failed), interrupted.promise]).finally(cleanup);
}

if (invokedDirectly(import.meta.url)) runHoppy(process.argv.slice(2)).then(finish);
