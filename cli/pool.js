import { createHash, randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { join, posix } from 'node:path';
import { AgentHostError,                                  } from '../typescript/src/index.js';
import { errorTraceId, errorWords, withTrace } from '../typescript/src/stream.js';
import { realClock } from '../typescript/src/wire.js';
import { classify } from './errors.js';
import { hiddenValue } from './hidden.js';
import { agentClaimed, assignAgentTask, brainWords, CAP_MIN, CHECK_SECONDS, cloneRepo, hideAll, lockLocal, PreparationUnknown, prepareTask, q, REMOTE, runCheck, TaskFailed, TaskRefused, wholeCount, withUnclaimedAgent,                                                 } from './task.js';

// The agent name limit leaves 12 characters for a pool name in hoppy-pool-<name>-<8 hex>.
export const POOL_NAME = /^[a-z0-9][a-z0-9_-]{0,11}$/;
const OLD_POOL_NAME = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,47}$/;
const CONVERSATIONS = 100;
const GIT = 'git --no-replace-objects -c core.hooksPath=/dev/null -c core.fsmonitor=false';
const HARNESS_MEMORY                           = {
  'claude-code': ['/data/home/.claude/CLAUDE.md', '/data/home/.claude/projects'],
  codex: ['/data/home/.codex/AGENTS.md', '/data/home/.codex/memories'],
  opencode: ['/data/opencode/config/opencode/AGENTS.md'],
  hermes: ['/data/hermes/memories'],
};
const HARNESS_SETTINGS = [
  '/data/workspace/CLAUDE.md', '/data/workspace/AGENTS.md', '/data/workspace/.claude', '/data/workspace/opencode.json', '/data/workspace/opencode.jsonc', '/data/workspace/.opencode',
  '/data/home/.claude/settings.json', '/data/home/.claude/settings.local.json', '/data/home/.claude/agents', '/data/home/.claude/commands', '/data/home/.claude/skills',
  '/data/home/.codex/config.toml',
  '/data/opencode/config/opencode/opencode.json', '/data/opencode/config/opencode/opencode.jsonc',
  '/data/hermes/SOUL.md', '/data/hermes/config.yaml',
];
// Isolate Python from user settings and startup files so the last task cannot supply a module.
const PYTHON = 'python3 -I -S -c';

                                                                                                                                                                                            
                                                                                                                                                                                    
                                                                                                                                                 
class Dirty extends Error {}
class Refilled extends Error {}
class CapUsed extends Error {}
const gone = (e         ) => classify(e).kind === 'gone';
const POOL_CAP_WARN = 250_000;

export function poolCapWarning(template         )                {
  const t = template                                                     ;
  if (!t || t.harness !== 'claude-code' || typeof t.token_cap !== 'number' || t.token_cap >= POOL_CAP_WARN) return null;
  return `warning: token_cap ${t.token_cap} is under ${POOL_CAP_WARN}; one claude-code task uses about 160k tokens, so each pool agent may run out of cap after a task or two. Raise the template's token_cap if that is not what you want.`;
}

/** Builds a fingerprint command that skips symlink targets and never runs git. */
export function fingerprintCommand(workdir        )         {
  return `cd ${q(workdir)} && ${PYTHON} ${q(`# hoppy-pool-fingerprint
import hashlib, os, stat
h = hashlib.sha256()
def add(path):
    if not os.path.lexists(path):
        h.update(path.encode() + b'\\0missing\\0')
        return
    s = os.lstat(path)
    h.update(path.encode() + b'\\0' + str(s.st_mode).encode() + b'\\0')
    if stat.S_ISLNK(s.st_mode): h.update(os.readlink(path).encode())
    elif stat.S_ISREG(s.st_mode):
        with open(path, 'rb') as f:
            for block in iter(lambda: f.read(65536), b''): h.update(block)
    elif stat.S_ISDIR(s.st_mode):
        for name in sorted(os.listdir(path)): add(path + '/' + name)
if os.path.isdir('.git') and not os.path.islink('.git'):
    for name in ['config', 'config.worktree', 'hooks', 'info', 'commondir', 'objects/info']: add('.git/' + name)
else: add('.git')
home = os.path.expanduser('~')
for name in [os.environ.get('GIT_CONFIG_GLOBAL') or home + '/.gitconfig', (os.environ.get('XDG_CONFIG_HOME') or home + '/.config') + '/git/config', os.environ.get('GIT_CONFIG_SYSTEM') or '/etc/gitconfig']: add(name)
for name in ${JSON.stringify(HARNESS_SETTINGS)}: add(name)
print(h.hexdigest())`)}`;
}

export function resetCommand(workdir        , harness        , branch        )         {
  const memory = HARNESS_MEMORY[harness];
  if (!memory) throw new TaskRefused('usage', 'this harness has no pool memory cleanup rule');
  const clear = `import os, pathlib, shutil
for name in ${JSON.stringify(memory)}:
    p = pathlib.Path(name)
    if any(parent.is_symlink() for parent in p.parents): raise ValueError('memory parent is a link')
    if p.is_symlink() or p.is_file(): p.unlink()
    elif p.is_dir(): shutil.rmtree(p)`;
  return `cd ${q(workdir)} && ${GIT} fetch --no-recurse-submodules --prune origin && ${GIT} remote set-head origin --auto && ${GIT} reset --hard refs/remotes/origin/HEAD && ${GIT} clean -fd && ${GIT} checkout -b ${q(branch)} && ${PYTHON} ${q(clear)}`;
}

function nameOf(name         , options             , rule = POOL_NAME)         {
  if (typeof name === 'string' && hideAll(name, options.hide) !== name) throw new TaskRefused('key_refused', 'pool name looks like a key or token; no pool was changed');
  if (typeof name !== 'string' || !rule.test(name)) throw new TaskRefused('usage', "pool name needs 1 to 12 lowercase letters, digits, underscores or hyphens, starting with a letter or digit, so its agents' names fit the 32 characters an agent name may have");
  return name;
}

function templateOf(value         , options             )           {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new TaskRefused('usage', 'pool fill needs a template object');
  const t = value                       ;
  const fields = ['harness', 'image', 'model', 'instructions', 'repo', 'workdir', 'setup', 'check', 'token_cap', 'awake'];
  if (Object.keys(t).some(k => !fields.includes(k))) throw new TaskRefused('usage', 'unknown pool template field; see hoppy pool fill in the CLI guide');
  if (JSON.stringify(hiddenValue(t, s => hideAll(s, options.hide))) !== JSON.stringify(t)) throw new TaskRefused('key_refused', 'a pool field looks like a key or token; give secrets as agent settings');
  for (const k of fields.filter(k => !['token_cap', 'awake'].includes(k))) if (t[k] !== undefined && (typeof t[k] !== 'string' || !t[k].trim())) throw new TaskRefused('usage', `pool ${k} must be text`);
  if (!Object.hasOwn(HARNESS_MEMORY, t.harness)) throw new TaskRefused('usage', 'pool harness must be claude-code, codex, opencode or hermes, with a known memory cleanup rule');
  if (!t.repo || !t.check) throw new TaskRefused('usage', 'pool template needs repo and check; setup is optional');
  if (t.awake !== undefined && typeof t.awake !== 'boolean') throw new TaskRefused('usage', 'awake must be true or false');
  const prepared = prepareTask({ agentId: 'pending', goal: 'prepare pool', repo: t.repo, workdir: t.workdir, tokenCap: t.token_cap }, options);
  const workdir = posix.normalize(prepared.workdir);
  if (!workdir.startsWith('/data/') || workdir === '/data/' || ['/data/home', '/data/hermes', '/data/opencode'].some(p => workdir === p || workdir.startsWith(p + '/'))) throw new TaskRefused('usage', 'pool workdir must be a clone folder under /data, outside the harness home');
  return { ...t, repo: prepared.clone .url, workdir, token_cap: prepared.tokenCap, awake: t.awake === true }            ;
}

export class PoolManager {
           host           ;
           options             ;
  retryWaitsMs = [10_000, 20_000, 30_000];
  constructor(host           , options             ) { this.host = host; this.options = options; }

          retryExecHost()            {
    const host = this.host;
    const waits = this.retryWaitsMs;
    const signal = this.options.signal;
    const retryHost = Object.create(host)             ;
    retryHost.request = (async (method        , path        , body          , opts                          ) => {
      for (let tries = 0; ; tries++) {
        try {
          return await host.request(method, path, body, opts);
        } catch (e) {
          if (!(tries < waits.length && method === 'POST' && path.endsWith('/exec') && e instanceof AgentHostError && e.status === 502 && e.code === 'runtime_error')) throw e;
          await (this.options.clock ?? realClock).sleep(waits[tries], signal);
        }
      }
    })                        ;
    return retryHost;
  }

          async account(write = false) {
    const me = await this.host.me();
    if (!me.accountId || (write && (me.role === 'viewer' || !me.scopes.includes('agents')))) throw new AgentHostError(403, 'missing_scope', 'this member or key cannot change agents');
    return me.accountId;
  }

          prefix(account        ) { return createHash('sha256').update(this.host.url + '\n' + account).digest('hex').slice(0, 20); }
          path(name        , account        ) { return join(this.options.dir, 'pools', `${this.prefix(account)}-${nameOf(name, this.options, OLD_POOL_NAME)}.json`); }
          read(name        , account        )              {
    const path = this.path(name, account);
    if (!existsSync(path)) return null;
    try {
      const p = JSON.parse(readFileSync(path, 'utf8'))        ;
      if (p.v !== 1 || p.name !== name || p.accountId !== account || p.brain !== this.host.url || !Array.isArray(p.agents)) throw new Error();
      return p;
    } catch { throw new TaskRefused('usage', `pool ${name} file cannot be read; no agents were changed`); }
  }
          save(p      ) {
    mkdirSync(join(this.options.dir, 'pools'), { recursive: true, mode: 0o700 });
    const path = this.path(p.name, p.accountId);
    const temp = `${path}.${randomBytes(4).toString('hex')}.tmp`;
    writeFileSync(temp, JSON.stringify(p) + '\n', { mode: 0o600, flag: 'wx' });
    renameSync(temp, path);
  }

          async serial   (name        , f                                 )             {
    nameOf(name, this.options, OLD_POOL_NAME);
    const account = await this.account(true);
    return this.locked(name, account, () => f(account));
  }

          async locked   (name        , account        , f                  )             {
    let unlock                          ;
    while (!unlock) {
      this.options.signal?.throwIfAborted();
      try { unlock = await lockLocal(this.options, `pool-${this.prefix(account)}-${name}`); }
      catch (e) {
        if (!(e instanceof TaskRefused && e.code === 'agent_busy')) throw e;
        await (this.options.clock ?? realClock).sleep(50, this.options.signal);
      }
    }
    try { return await f(); } finally { unlock(); }
  }

          async dirty(row        )                   {
    const list = await this.host.conversations.list(row.agentId, CONVERSATIONS);
    // A full page can hide outside chats because the route has no cursor.
    if (list.length >= CONVERSATIONS) return true;
    for (const c of list) {
      const own = row.conversations.find(x => x.id === c.id);
      if (!own) return true;
      const { messages } = await this.host.conversations.get(row.agentId, c.id, 200);
      if (messages.length >= 200 || messages.some(m => m.role === 'user' && m.messageId !== own.messageId)) return true;
    }
    return false;
  }

          async chatStatus(row        )                                   {
    try { return await this.dirty(row) ? 'dirty' : null; }
    catch (e) { if (gone(e)) return 'gone'; throw e; }
  }

          async command(id        , command        , host = this.host)                  {
    let out                                                      ;
    try {
      // Client cancellation cannot stop remote exec, so keep the claim.
      out = await host.request('POST', `/v1/agents/${encodeURIComponent(id)}/exec`, { command: `timeout --kill-after=5 ${CHECK_SECONDS} sh -c ${q(command)}` }, { timeout: CHECK_SECONDS + 60 });
    } catch (e) {
      const words = e instanceof AgentHostError ? `the brain answered: ${brainWords(e)}` : `no answer came: ${(e         ).message}`;
      throw new PreparationUnknown(hideAll(`A pool command on agent ${id} may still be running there; ${words}`, this.options.hide));
    }
    if (out.exitCode !== 0) throw new TaskFailed('pool_command_failed', `A pool command on agent ${id} ended with exit ${out.exitCode}.\n${REMOTE}\n${hideAll(out.stdout + out.stderr, this.options.hide).slice(-1000) || '(no output)'}`);
    return out.stdout.trim();
  }

          async fingerprint(id        , workdir        , host = this.host)                  {
    const value = await this.command(id, fingerprintCommand(workdir), host);
    if (!/^[0-9a-f]{64}$/.test(value)) throw new TaskFailed('pool_fingerprint_unreadable', `the clone on agent ${id} did not return a fingerprint; no task was sent`);
    return value;
  }

          async make(p      )                  {
    p.createUnknown = true;
    this.save(p);
    const t = p.template;
    let agent;
    try {
      agent = await this.host.agents.create({ name: `hoppy-pool-${p.name}-${randomBytes(4).toString('hex')}`, harness: t.harness, ...(t.image ? { image: t.image } : {}), ...(t.model ? { model: t.model } : {}), ...(t.instructions ? { instructions: t.instructions } : {}), tokenCap: t.token_cap, lightSleepSeconds: t.awake ? 0 : 30, deepSleepSeconds: 60 }               );
    } catch (e) {
      if (e instanceof AgentHostError && e.status >= 400 && e.status < 500 && ![408, 429].includes(e.status)) { p.createUnknown = false; this.save(p); }
      throw e;
    }
    const row         = { agentId: agent.id, fingerprint: null, conversations: [], task: null, wakeMs: null, error: null };
    p.agents.push(row);
    p.createUnknown = false;
    this.save(p);
    const retryHost = this.retryExecHost();
    try {
      if (agent.tokenCap !== t.token_cap) throw new TaskRefused('cap_not_confirmed', 'the brain did not confirm the pool token cap; no setup or task was sent');
      if (agent.harness?.id !== t.harness) throw new TaskRefused('usage', 'the created harness differs from the pool memory cleanup rule');
      const error = await cloneRepo(retryHost, agent.id, t.repo, t.workdir, this.options);
      if (error) throw new TaskFailed('pool_setup_failed', `The pool clone on agent ${agent.id} failed.\n${REMOTE}\n${error}`);
      for (const check of [t.setup, t.check].filter(Boolean)) {
        const result = await runCheck(retryHost, { agentId: agent.id, workdir: t.workdir, check: check , checkSeconds: CHECK_SECONDS }, this.options.hide);
        if (!result) throw new TaskFailed('pool_setup_failed', `The pool setup or check on agent ${agent.id} could not run: the agent could not be reached for it.`);
        if (result.exitCode !== 0) throw new TaskFailed('pool_setup_failed', `The pool setup or check on agent ${agent.id} failed${result.notRun ? ', not run' : `, exit ${result.exitCode}`}.\n${REMOTE}\n${result.output || '(no output)'}`);
      }
      // Starting the connector rewrites workspace instructions.
      await this.host.agents.restart(agent.id);
      row.fingerprint = await this.fingerprint(agent.id, t.workdir, retryHost);
      if (!t.awake) await this.host.agents.sleep(agent.id, 'deep');
      this.save(p);
      return row;
    } catch (e) {
      row.error = hideAll(errorWords(e), this.options.hide);
      row.fingerprint = null;
      this.save(p);
      if (e instanceof TaskRefused) throw new TaskRefused(e.code, row.error);
      if (e instanceof AgentHostError) throw new AgentHostError(e.status, e.code, row.error, undefined, null, e.traceId);
      throw withTrace(new TaskFailed(e instanceof TaskFailed && e.code !== 'preparation_unknown' ? e.code : 'pool_setup_failed', row.error), errorTraceId(e));
    }
  }

  async fill(name        , given         , size = 2)                {
    const template = templateOf(given, this.options);
    if (!Number.isInteger(size) || size < 1 || size > 50) throw new TaskRefused('usage', 'pool size must be a whole number from 1 to 50');
    nameOf(name, this.options);
    return this.serial(name, async accountId => {
      const p = this.read(name, accountId) ?? { v: 1, name, brain: this.host.url, accountId, template, size, agents: [], createUnknown: false };
      if (p.agents.length && JSON.stringify(p.template) !== JSON.stringify(template)) throw new TaskRefused('usage', 'pool template changed; drain this pool or choose a new name');
      if (p.createUnknown) throw new TaskRefused('usage', 'a pool create answer was lost; inspect the account before filling again; hoppy will not guess ids from names');
      if (p.agents.some(a => a.error || !a.fingerprint)) throw new TaskRefused('usage', 'pool has failed agents; drain them before filling again');
      p.template = template;
      p.size = size;
      this.save(p);
      const failed                                        = [];
      while (p.agents.length < size) {
        const before = p.agents.length;
        try { await this.make(p); }
        catch (e) {
          if (p.agents.length === before) throw e;
          failed.push({ agentId: p.agents.at(-1) .agentId, error: e });
        }
      }
      if (failed.length) {
        const first = failed[0].error                             ;
        if (failed.length === size) throw first;
        throw new TaskFailed('pool_setup_failed', `pool ${name}: ${size - failed.length} of ${size} agents ready; ${failed.map(f => f.agentId).join(', ')} failed and ${failed.length === 1 ? 'is' : 'are'} kept for hoppy pool drain. First failure: ${first.message}`);
      }
      return p;
    });
  }

  async list() {
    const account = await this.account();
    const folder = join(this.options.dir, 'pools');
    if (!existsSync(folder)) return [];
    const prefix = this.prefix(account) + '-';
    const pools = readdirSync(folder).filter(f => f.startsWith(prefix) && f.endsWith('.json')).map(f => this.read(f.slice(prefix.length, -5), account) );
    return Promise.all(pools.map(async p => {
      const agents = await Promise.all(p.agents.map(async row => {
        const status = await this.chatStatus(row);
        return { ...row, status: status ?? (agentClaimed(this.options, row.agentId) ? 'busy' : row.error || !row.fingerprint ? 'failed' : 'ready') };
      }));
      const ids = agents.filter(a => a.status === 'gone').map(a => a.agentId);
      if (ids.length) await this.locked(p.name, account, async () => {
        const now = this.read(p.name, account);
        if (!now) return;
        now.agents = now.agents.filter(a => !ids.includes(a.agentId));
        this.save(now);
      });
      return { ...p, agents };
    }));
  }

  assign(input           )                    {
    return this.serial(input.pool , async account => {
      const p = this.read(input.pool , account);
      if (!p) throw new TaskRefused('usage', 'no such pool for this brain and account on this computer');
      const { pool: _pool, ...task } = input;
      const wanted = { ...task, agentId: 'pending', repo: task.repo ?? p.template.repo, workdir: task.workdir ?? p.template.workdir, tokenCap: task.tokenCap ?? p.template.token_cap };
      const prepared = prepareTask(wanted, this.options);
      if (prepared.clone?.url !== p.template.repo || posix.normalize(prepared.workdir) !== p.template.workdir) throw new TaskRefused('usage', 'a pool task must use the pool repository and workdir');
      const candidates = [...p.agents];
      const replacements = new Set        ();
      let capUsed = 0;
      let refused          = null;
      for (const row of candidates) {
        if (!row.fingerprint || row.error) continue;
        try {
          return await assignAgentTask(this.host, { ...wanted, agentId: row.agentId }, this.options, { name: p.name, prepare: async (rec, reset) => {
            if (await this.dirty(row)) throw new Dirty();
            const agent = await this.host.agents.get(row.agentId);
            if (typeof agent.tokenCap === 'number' && wholeCount(agent.tokensUsed) && agent.tokenCap - agent.tokensUsed < CAP_MIN) throw new CapUsed();
            row.task = rec.task;
            this.save(p);
            const clock = this.options.clock ?? realClock;
            const began = clock.now();
            await this.host.agents.wake(row.agentId);
            row.wakeMs = clock.now() - began;
            this.save(p);
            if (await this.fingerprint(row.agentId, p.template.workdir) !== row.fingerprint) {
              if (replacements.has(row.agentId)) {
                row.error = `the replacement clone on agent ${row.agentId} changed before its first task; drain it and check the template before filling again`;
                this.save(p);
                throw new TaskFailed('pool_clone_changed', row.error);
              }
              await this.host.agents.delete(row.agentId);
              p.agents = p.agents.filter(a => a !== row);
              this.save(p);
              throw new Refilled();
            }
            await reset(() => this.command(row.agentId, resetCommand(p.template.workdir, p.template.harness, rec.branch ?? `hoppy/task-${rec.task}`)));
            row.conversations.push({ id: rec.conversationId, messageId: rec.messageId });
            this.save(p);
          } });
        } catch (e) {
          if (e instanceof PreparationUnknown) { row.error = e.message; this.save(p); throw e; }
          if (e instanceof Refilled) {
            const replacement = await this.make(p);
            replacements.add(replacement.agentId);
            candidates.push(replacement);
            continue;
          }
          if (e instanceof CapUsed) { capUsed++; continue; }
          if (e instanceof Dirty || (e instanceof TaskRefused && e.code === 'agent_busy')) continue;
          const kind = classify(e).kind;
          if (!(e instanceof TaskFailed) && kind !== 'retry' && kind !== 'unknown') { refused ??= e; continue; }
          throw e;
        }
      }
      if (refused) throw refused;
      if (capUsed) throw new TaskRefused('token_cap_reached', `token_cap_reached: the free agents in pool ${p.name} have used their token cap (${capUsed} with under ${CAP_MIN} tokens left); no task was sent. Raise the template's token_cap, or drain and refill the pool (hoppy pool drain ${p.name}, then hoppy pool fill).`);
      throw new TaskRefused('agent_busy', `no free agent in pool ${p.name}; busy, dirty or failed agents were left alone`);
    });
  }

  drain(name        )                                                               {
    return this.serial(name, async account => {
      const p = this.read(name, account);
      if (!p) throw new TaskRefused('usage', 'no such pool for this brain and account on this computer');
      const forget = (row        ) => { p.agents = p.agents.filter(a => a !== row); this.save(p); };
      const dirty = new Set        ();
      for (const row of [...p.agents]) {
        const status = await this.chatStatus(row);
        if (status === 'gone') { forget(row); continue; }
        if (status === 'dirty') { dirty.add(row.agentId); continue; }
        await withUnclaimedAgent(this.host, row.agentId, row.task, this.options, async () => {
          const now = await this.chatStatus(row);
          if (now === 'dirty') { dirty.add(row.agentId); return; }
          if (now !== 'gone') {
            try { await this.host.agents.delete(row.agentId); }
            catch (e) { if (!gone(e)) throw e; }
          }
          forget(row);
        });
      }
      if (!p.agents.length && !p.createUnknown) unlinkSync(this.path(name, account));
      return { ...p, kept: p.agents.map(({ agentId, task }) => ({ agentId, why: dirty.has(agentId)
        ? `dirty: it has a chat or message this pool did not send, or too many to check; look at it, run hoppy delete ${agentId} if you no longer need it, then drain again`
        : `claimed: a task still holds it (it is running, or its cost is not settled and its earlier token cap is not back)${task ? `; run hoppy task result ${task}` : ''}, then drain again later` })) };
    });
  }
}
