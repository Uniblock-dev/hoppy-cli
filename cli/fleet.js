import { randomBytes } from 'node:crypto';
import { closeSync, constants, fstatSync, fsyncSync, lstatSync, mkdirSync, openSync, readdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { AgentHostError,                                  } from '../typescript/src/index.js';
import { realClock } from '../typescript/src/wire.js';
import { hiddenValue } from './hidden.js';
import { POOL_NAME } from './pool.js';
import { assignTask, brainWords, lockLocal, DEFAULT_TASK_TOKENS, hideAll, prepareTask, REMOTE, TaskFailed, TaskRefused, taskResult, taskTokenCap, waitTasks,                                                                     } from './task.js';

                                                                                            

const fleetResultText = (text        , kept         ) => (kept ? text.replace(/^(Could not restore the earlier cap: .*)\. Call task_result again\.$/m, '$1. The next assign or pool claim on this agent tries again.') : text).replace(/[;:,]?\s*\.?\s*[Cc]all task_result again[^.\n]*\./g, '.');

const capLeftInPlace = (line        , result            ) => typeof result.value.capRestoreError === 'string' && line === result.value.capRestoreError && !line.startsWith('Could not restore');

const ID = /^[0-9a-f]{12}$/;
const PATH_ID = /^[a-zA-Z0-9_-]+$/;
const taskFields = ['goal', 'repo', 'workdir', 'files', 'check', 'returns', 'check_seconds', 'token_cap', 'push'];
const createFields = ['harness', 'image', 'model', 'instructions'];
                                                                                                                                                                                                                                         
                                                                                                                                                                                                     
class FleetSaveFailed extends TaskFailed {}
class FleetRecordRefused extends TaskRefused {}

function object(value         , fields          , name        )                      {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new TaskRefused('usage', `${name} must be an object`);
  for (const key of Object.keys(value)) if (!fields.includes(key)) throw new TaskRefused('usage', `${name} has an unknown field; see hoppy fleet run in the CLI guide`);
  return value                       ;
}

function inputs(given         , o             ) {
  const s = object(given, ['template', 'tasks', 'keep', 'pool'], 'fleet');
  if (s.pool !== undefined && (typeof s.pool !== 'string' || !POOL_NAME.test(s.pool))) throw new TaskRefused('usage', 'pool must be a local pool name: 1 to 12 lowercase letters, digits, underscores or hyphens');
  const template = object(s.template ?? (s.pool ? {} : undefined), [...(s.pool ? [] : createFields), ...taskFields.filter(f => f !== 'goal')], 'template');
  if (!Array.isArray(s.tasks) || s.tasks.length < 1 || s.tasks.length > 50) throw new TaskRefused('usage', 'a fleet needs 1 to 50 tasks in one batch');
  if (s.keep !== undefined && typeof s.keep !== 'boolean') throw new TaskRefused('usage', 'keep must be true or false');
  if (!s.pool && !template.harness && !template.image) throw new TaskRefused('usage', 'template needs harness or image');
  const create                         = {};
  for (const field of createFields) {
    if (template[field] === undefined) continue;
    if (typeof template[field] !== 'string' || !template[field].trim()) throw new TaskRefused('usage', `template ${field} must be text`);
    create[field] = template[field];
  }
  const text = JSON.stringify(s);
  if (JSON.stringify(hiddenValue(s, value => hideAll(value, o.hide))) !== text) throw new TaskRefused('key_refused', 'a fleet field looks like a key or token; give secrets as agent settings, never in a fleet spec');
  const tasks = s.tasks.map((value         ) => {
    const row = object(value, taskFields, 'task');
    const a = { ...template, ...row };
    for (const field of ['goal', 'repo', 'workdir', 'check', 'returns']) if (a[field] !== undefined && typeof a[field] !== 'string') throw new TaskRefused('usage', `${field} must be text`);
    const task            = { agentId: 'pending', goal: a.goal, repo: a.repo, workdir: a.workdir, files: a.files, check: a.check, returns: a.returns, checkSeconds: a.check_seconds, tokenCap: taskTokenCap(a.token_cap === undefined ? DEFAULT_TASK_TOKENS : a.token_cap), push: a.push };
    prepareTask({ ...task, repo: task.repo ?? (s.pool ? 'pending/repo' : undefined) }, o);
    return task;
  });
  return { create, tasks, keep: s.keep === true, pool: s.pool                       };
}

const pathId = (value         ) => typeof value === 'string' && PATH_ID.test(value);
const date = (value         ) => typeof value === 'string' && Number.isFinite(Date.parse(value));

function validRecord(r          , run        )          {
  if (r?.v !== 1 || r.run !== run || typeof r.brain !== 'string' || !r.brain || typeof r.accountId !== 'string' || !r.accountId ||
      typeof r.keep !== 'boolean' || typeof r.createUnknown !== 'boolean' || !date(r.created) || (r.ended !== null && !date(r.ended)) ||
      (r.pool !== undefined && (typeof r.pool !== 'string' || !POOL_NAME.test(r.pool))) ||
      !Array.isArray(r.agents) || r.agents.length > 50 || !Array.isArray(r.tasks)) return false;
  if (r.createUnknown && (r.pool !== undefined || r.ended !== null || r.agents.length || r.tasks.length)) return false;
  let tasks = 0;
  const seenTasks = new Set        ();
  const ownedAgents = new Set        ();
  for (const [index, a] of r.agents.entries()) {
    if (!a || a.index !== index || (a.agentId !== null && !pathId(a.agentId)) ||
        !Number.isSafeInteger(a.tokenCap) || (a.capEcho !== null && !Number.isFinite(a.capEcho)) ||
        typeof a.deleted !== 'boolean' || (a.deleted && (!a.agentId || r.pool)) ||
        (a.deleting !== undefined && (a.deleting !== true || !a.agentId || a.deleted || r.pool)) ||
        (a.cleanupError !== null && typeof a.cleanupError !== 'string') ||
        (a.result !== null && (typeof a.result?.text !== 'string' || !a.result.value || typeof a.result.value !== 'object' || Array.isArray(a.result.value)))) return false;
    if (a.task === null) {
      if (a.messageId !== null || (r.pool && a.agentId !== null)) return false;
    } else {
      if (typeof a.task !== 'string' || !ID.test(a.task) || !a.agentId || !pathId(a.messageId) ||
          seenTasks.has(a.task) || r.tasks[tasks++] !== a.task) return false;
      if (r.pool ? a.capEcho !== null : a.capEcho !== a.tokenCap) return false;
      seenTasks.add(a.task);
    }
    if (!r.pool && a.agentId !== null) {
      if (ownedAgents.has(a.agentId)) return false;
      ownedAgents.add(a.agentId);
    }
  }
  return tasks === r.tasks.length;
}

function recordRefusal(path        , updating = false) {
  const detail = updating
    ? 'cannot be read or has changed. Cleanup stopped. Check that run in the dashboard before retrying cleanup'
    : 'cannot be read; no agents were deleted. Check that run in the dashboard, then move the file away';
  return new FleetRecordRefused('usage', `fleet file ${path} ${detail}`);
}

function readRecord(folder        , run        )           {
  const file = join(folder, `${run}.json`);
  try {
    const fd = openSync(file, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    try {
      const stat = fstatSync(fd);
      if (!stat.isFile() || stat.nlink !== 1) throw recordRefusal(file);
      const r = JSON.parse(readFileSync(fd, 'utf8'));
      if (!validRecord(r, run)) throw recordRefusal(file);
      return r;
    } finally { closeSync(fd); }
  } catch { throw recordRefusal(file); }
}

function records(dir        )             {
  const folder = join(dir, 'fleets');
  let files          ;
  try {
    const stat = lstatSync(folder, { throwIfNoEntry: false });
    if (!stat) return [];
    if (!stat.isDirectory()) throw recordRefusal(folder);
    files = readdirSync(folder);
  } catch { throw recordRefusal(folder); }
  return files.filter(f => /^[0-9a-f]{12}\.json$/.test(f)).map(f => readRecord(folder, f.slice(0, -5)));
}

/** Reports unfinished runs without reading task output or changing agents. */
export function unfinishedFleets(dir        )                {
  let runs          ;
  try { runs = records(dir).filter(r => !r.ended).map(r => r.run); } catch (e) { return (e         ).message; }
  return runs.length ? `Unfinished fleets: ${runs.join(', ')}. Use hoppy fleet list and hoppy fleet clean <run>.` : null;
}

/** Manages fleet runs for one CLI command or MCP session. Closes only the runs it started. */
export class FleetManager {
  host           ;
  options             ;
  owned = new Set        ();
          snapshots = new WeakMap                  ();
          pending                   = Promise.resolve();
  constructor(host           , options             ) { this.host = host; this.options = options; }

          serial   (run        , f                  )             {
    const locked = async () => {
      const unlock = await lockLocal(this.options, `fleet-${run}`);
      try { return await f(); } finally { unlock(); }
    };
    const next = this.pending.then(locked, locked);
    this.pending = next.catch(() => {});
    return next;
  }

          async account(write = false) {
    const me = await this.host.me();
    if (!me.accountId || (write && (me.role === 'viewer' || !me.scopes.includes('agents')))) throw new AgentHostError(403, 'missing_scope', 'this member or key cannot change agents');
    return me.accountId;
  }

          save(r          , durable = false) {
    const folder = join(this.options.dir, 'fleets');
    const file = join(folder, `${r.run}.json`);
    const temp = `${file}.${randomBytes(4).toString('hex')}.tmp`;
    try {
      const previous = this.snapshots.get(r);
      if (previous === undefined) mkdirSync(folder, { recursive: true, mode: 0o700 });
      if (!lstatSync(folder).isDirectory() || !validRecord(r, r.run)) throw new Error('invalid fleet folder or record');
      if (previous !== undefined && JSON.stringify(readRecord(folder, r.run)) !== previous) throw recordRefusal(file);
      const next = JSON.stringify(r);
      writeFileSync(temp, next + '\n', { mode: 0o600, flag: 'wx', flush: durable });
      renameSync(temp, file);
      if (durable && process.platform !== 'win32') {
        const fd = openSync(folder, constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW);
        try { fsyncSync(fd); } finally { closeSync(fd); }
      }
      this.snapshots.set(r, next);
    } catch (e) {
      this.owned.delete(r.run);
      if (e instanceof FleetRecordRefused) throw recordRefusal(file, true);
      throw new FleetSaveFailed('fleet_save_failed', `Fleet ${r.run} could not save its record. Restore access to the fleet folder, then check the saved run and your Hoppies in the dashboard. If the create status is unknown, verify which Hoppies belong to this run before removing them manually.`);
    }
  }

  async list()                      {
    const saved = records(this.options.dir);
    if (!saved.length) return [];
    const account = await this.account();
    const runs = saved.filter(r => r.brain === this.host.url && r.accountId === account);
    for (const r of runs) this.snapshots.set(r, JSON.stringify(r));
    return runs;
  }

          failure(row     , code        , error         )             {
    const message = hideAll(String((error         )?.message ?? error), this.options.hide);
    return { text: `${REMOTE}\nFleet task ${row.index + 1}: failed, ${code}. ${message}`, value: { task: row.task, agentId: row.agentId, status: 'failed', failedBecause: code, check: null, cost: null, error: { code: (error                  )?.code ?? code, message } } };
  }

  start(given         , signal              )                    {
    const run = randomBytes(6).toString('hex');
    return this.serial(run, async () => {
      const spec = inputs(given, this.options);
      const accountId = await this.account(true);
      signal?.throwIfAborted();
      const r           = { v: 1, run, brain: this.host.url, accountId, keep: spec.keep, ...(spec.pool ? { pool: spec.pool } : {}), created: new Date().toISOString(), ended: null, createUnknown: !spec.pool, agents: [], tasks: [] };
      this.save(r);
      this.owned.add(r.run);
      try {
        // Do not cancel or retry create. Only its response gives safe deletion IDs.
        const made = spec.pool ? [] : await this.host.agents.createMany(spec.tasks.map((t, i) => ({ ...spec.create, name: `hoppy-fleet-${r.run}-${i + 1}`, tokenCap: t.tokenCap }               )));
        r.agents = spec.tasks.map((t, index) => {
          const created = made[index];
          const row      = { index, agentId: created?.ok ? created.agent.id : null, tokenCap: t.tokenCap , capEcho: created?.ok ? created.agent.tokenCap ?? null : null, task: null, messageId: null, result: null, deleted: false, cleanupError: null };
          if (spec.pool) return row;
          if (!created?.ok) row.result = this.failure(row, 'not_created', created?.error ?? new Error('the brain gave no create result'));
          else if (row.capEcho !== row.tokenCap) row.result = this.failure(row, 'cap_not_confirmed', new Error('the brain did not confirm the create token cap; no task was sent'));
          return row;
        });
        r.createUnknown = false;
        this.save(r);
        for (const row of r.agents) {
          if (signal?.aborted) break;
          if ((!row.agentId && !spec.pool) || row.result) continue;
          try {
            await assignTask(this.host, { ...spec.tasks[row.index], agentId: spec.pool ? undefined : row.agentId , ...(spec.pool ? { pool: spec.pool } : {}) }, { ...this.options, signal, taskCreated: task => {
              row.agentId = task.agentId;
              row.task = task.task;
              row.messageId = task.messageId;
              r.tasks.push(task.task);
              this.save(r);
            } });
          } catch (e) {
            if (e instanceof FleetSaveFailed || e instanceof FleetRecordRefused) throw e;
            row.result = this.failure(row, 'not_sent', e);
          }
          this.save(r);
        }
        if (signal?.aborted) await this.cleanup(r, false);
        else if (r.agents.every(a => a.result)) await this.finish(r);
        return r;
      } catch (e) {
        if (e instanceof FleetSaveFailed || e instanceof FleetRecordRefused) throw e;
        if (e instanceof AgentHostError && e.status >= 400 && e.status < 500 && ![408, 429].includes(e.status)) r.createUnknown = false;
        await this.cleanup(r, false);
        throw e;
      }
    });
  }

          async total(agent        )                                                                                                                                                                                        {
    const cost = { modelCalls: 0, promptTokens: 0, completionTokens: 0, scope: 'agent' };
    const cursors = new Set        ();
    let before                = null;
    let calling = false;
    try {
      do {
        calling = true;
        const page                                                                                                      = await this.host.request('GET', `/v1/agents/${encodeURIComponent(agent)}/model-calls?limit=200${before ? `&before=${encodeURIComponent(before)}` : ''}`);
        calling = false;
        if (!Array.isArray(page?.calls)) throw new Error("the brain's model-call page is not a list of calls");
        for (const c of page.calls) { cost.modelCalls++; cost.promptTokens += c.inputTokens ?? 0; cost.completionTokens += c.outputTokens ?? 0; }
        before = page.nextBefore;
        if (before && cursors.has(before)) return { cost: null, error: "the brain's model-call pages came back to one already read", forNow: false };
        if (before) cursors.add(before);
      } while (before);
      return { cost, error: null, forNow: false };
    } catch (e) {
      const forNow = e instanceof AgentHostError ? (e.status >= 500 && e.status !== 501) || [408, 429].includes(e.status) : calling && !(e instanceof SyntaxError);
      return { cost: null, error: hideAll(e instanceof AgentHostError ? brainWords(e) : String((e         )?.message ?? e), this.options.hide).replace(/[\x00-\x1f\x7f]/g, ' '), forNow };
    }
  }

          async collect(task        , result            , waiting          )                      {
    const found = (await this.list()).find(r => r.tasks.includes(task));
    if (!found) return result;
    const saved = found.agents.find(a => a.task === task)?.result;
    if (saved) return saved;
    const ended = result.value.status !== 'running' && result.value.status !== 'unknown';
    const at = typeof result.value.costSettlesAt === 'string' ? Date.parse(result.value.costSettlesAt) : NaN;
    if (ended && result.value.costSettled === false && Number.isFinite(at)) {
      const what = found.pool ? 'releasing' : found.keep ? 'keeping' : 'deleting';
      if (waiting && at <= waiting.untilMs && !waiting.signal?.aborted) {
        waiting.progress?.(`task ${task} ended; waiting until ${new Date(at).toISOString()} for its final cost before ${what} its agent`);
        try {
          let remaining        ;
          const clock = this.options.clock ?? realClock;
          while ((remaining = at - clock.now()) > 0)
            await clock.sleep(remaining, waiting.signal);
        }
        catch { return result; }
        try { result = await taskResult(this.host, task, this.options); }
        catch (e) { if (!(e instanceof TaskRefused && e.code === 'agent_busy')) throw e; }
      }
      if (result.value.costSettled === false) {
        const line = `Fleet ${found.run}: agent ${result.value.agentId} is kept until this task's final cost can be read, from ${new Date(at).toISOString()}; call wait with this task again from then to collect it${what === 'deleting' ? ' and delete the agent' : ''}.`;
        return { text: `${REMOTE}\n${line}\n${result.text.slice(REMOTE.length + 1)}`, value: { ...result.value, fleetHeldUntil: new Date(at).toISOString() } };
      }
    }
    return this.serial(found.run, async () => {
      const r = (await this.list()).find(r => r.run === found.run);
      const row = r?.agents.find(a => a.task === task);
      if (!r || !row) throw recordRefusal(join(this.options.dir, 'fleets', `${found.run}.json`), true);
      if (row.result) return row.result;
      if (result.value.status === 'running' || result.value.status === 'unknown') return result;
      if (r.pool) row.result = { text: fleetResultText(result.text, true), value: result.value };
      else {
        const { cost, error, forNow } = await this.total(row.agentId );
        const text = fleetResultText(result.text.split('\n').filter(l => !l.startsWith('Cost:') && (r.keep || !capLeftInPlace(l, result))).join('\n'), r.keep);
        if (forNow) {
          const line = `Fleet ${r.run}: agent ${row.agentId} is kept: its whole cost could not be read (${error}). Call wait with this task again to collect it${r.keep ? '' : ' and delete the agent'}, or hoppy fleet clean ${r.run} to ${r.keep ? "delete this run's kept agents now" : 'delete it now'}.`;
          return { text: `${REMOTE}\n${line}\n${text.slice(REMOTE.length + 1)}`, value: { ...result.value, cost: null, costError: error } };
        }
        row.result = { text: `${REMOTE}\n${cost ? `Whole fleet agent cost: ${cost.modelCalls} model calls, ${cost.promptTokens} prompt and ${cost.completionTokens} completion tokens.` : `Whole fleet agent cost not read: ${error}.`}\n${text.slice(REMOTE.length + 1)}`, value: { ...result.value, cost, costError: error } };
      }
      this.save(r);
      if (r.agents.every(a => a.result)) await this.finish(r);
      return row.result;
    });
  }

  async result(task        )                      {
    const saved = (await this.list()).flatMap(r => r.agents).find(a => a.task === task)?.result;
    return saved ?? this.collect(task, await taskResult(this.host, task, this.options));
  }

  async wait(tasks          , w             )                      {
    if (!Array.isArray(tasks) || !tasks.length || tasks.some(t => typeof t !== 'string' || !ID.test(t)) || new Set(tasks).size > 50) throw new TaskRefused('usage', 'wait needs 1 to 50 task ids');
    if (w.until !== undefined && !['any', 'all'].includes(w.until)) throw new TaskRefused('usage', 'until must be any or all');
    const untilMs = (this.options.clock ?? realClock).now() + w.timeoutMs;
    const runs = (await this.list()).filter(r => r.tasks.some(t => tasks.includes(t)));
    if (!runs.length) return waitTasks(this.host, tasks, w, this.options);
    let cancellation                              ;
    const cancel = () => {
      cancellation ??= Promise.all(runs.map(r => this.clean(r.run, false)));
      cancellation.catch(() => {});
    };
    w.signal?.addEventListener('abort', cancel, { once: true });
    if (w.signal?.aborted) cancel();
    try {
      const cached = new Map(runs.flatMap(r => r.agents.filter(a => a.task && a.result).map(a => [a.task , a.result ]         )));
      const fresh = tasks.filter(t => !cached.has(t));
      const read = fresh.length ? await waitTasks(this.host, fresh, { ...w, ...(w.until === 'any' && tasks.some(t => cached.has(t)) ? { timeoutMs: 0 } : {}) }, this.options) : null;
      const results               = [];
      for (const task of [...new Set(tasks)]) {
        const value = read?.value.tasks.find((v     ) => v.task === task);
        results.push(cached.get(task) ?? await this.collect(task, value.status === 'running' || value.status === 'unknown' ? { value, text: `${REMOTE}\nTask ${task}: ${value.status}.` } : await taskResult(this.host, task, this.options), { signal: w.signal, untilMs, progress: w.progress }));
      }
      await cancellation;
      const latest = (await this.list()).filter(r => runs.some(wanted => wanted.run === r.run));
      const fleets = latest.map(r => ({ run: r.run, ended: r.ended, keep: r.keep, pool: r.pool, cleanupErrors: r.agents.filter(a => a.cleanupError).map(a => ({ agentId: a.agentId, error: a.cleanupError })) }));
      const held = (run                      ) => results.filter(x => x.value.fleetHeldUntil && run?.tasks.includes(x.value.task)).map(x => x.value.fleetHeldUntil          ).sort().at(-1);
      const unfinished = ({ run, pool }                                ) => {
        const until = held(latest.find(r => r.run === run));
        return until ? `unfinished, waiting for final costs; call wait with its tasks again from ${until}, or hoppy fleet clean ${run} to ${pool ? 'release its pool agents' : 'delete its agents'} now` : `unfinished; hoppy fleet clean ${run}`;
      };
      const lines = [REMOTE, ...results.map(r => `- Task ${r.value.task}: ${r.value.status}.`), ...fleets.map(r => `Fleet ${r.run}: ${r.ended ? r.pool ? 'ended, pool agents retained' : r.keep ? 'ended, agents kept' : 'ended, agents deleted' : unfinished(r)}`)];
      return { text: [...lines, ...results.map(r => r.text.slice(REMOTE.length + 1))].join('\n'), value: { ...(read?.value ?? { until: w.until ?? 'all', timedOut: false, seconds: 0 }), tasks: results.map(r => r.value), fleets } };
    } finally {
      w.signal?.removeEventListener('abort', cancel);
      await cancellation;
    }
  }

          async finish(r          ) {
    if (r.keep || r.pool) { r.ended = new Date().toISOString(); this.save(r); }
    else await this.cleanup(r, false);
  }

          async cleanup(r          , explicit         ) {
    if (r.keep && !explicit) return;
    for (const row of r.agents) {
      if (!row.agentId || row.deleted) continue;
      row.cleanupError = null;
      if (row.messageId && !row.result) {
        try { await this.host.agents.cancel(row.agentId, row.messageId); }
        catch (e) { if (!(e instanceof AgentHostError && [404, 409].includes(e.status))) row.cleanupError = hideAll(String((e         ).message), this.options.hide); }
      }
      if (r.pool) {
        if (!row.result && !row.cleanupError) row.result = this.failure(row, 'cancelled', new Error('the pool fleet was cancelled before its result was collected'));
        this.save(r);
        continue;
      }
      row.deleting = true;
      this.save(r, true);
      try { await this.host.agents.delete(row.agentId); row.deleted = true; row.cleanupError = null; }
      catch (e) {
        if (e instanceof AgentHostError && e.status === 404) row.deleted = true;
        else row.cleanupError = hideAll(String((e         ).message), this.options.hide);
      }
      if (row.deleted) {
        delete row.deleting;
        if (!row.result) row.result = this.failure(row, 'cancelled', new Error('the fleet was cleaned before its result was collected'));
      }
      this.save(r);
    }
    r.ended = !r.createUnknown && r.agents.every(a => !a.agentId || (r.pool ? !a.cleanupError : a.deleted)) ? new Date().toISOString() : null;
    this.save(r);
  }

  clean(run        , explicit = true)                    {
    if (!ID.test(run)) throw new TaskRefused('usage', 'give the run id from hoppy fleet list');
    return this.serial(run, async () => {
      await this.account(true);
      const r = (await this.list()).find(r => r.run === run);
      if (!r) throw new TaskRefused('usage', 'no such fleet for this brain and account on this computer');
      await this.cleanup(r, explicit);
      return r;
    });
  }

  async close()                {
    await this.pending;
    const errors            = [];
    for (const run of this.owned) await this.clean(run, false).catch(e => errors.push(e));
    if (errors.length) throw errors[0];
  }
}
