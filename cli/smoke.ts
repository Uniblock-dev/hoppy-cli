import { randomBytes, randomUUID } from 'node:crypto';
import type { Agent, AgentHost } from '../typescript/src/index.ts';
import { realClock, type Clock } from '../typescript/src/wire.ts';
import { classify } from './errors.ts';
import { TaskFailed } from './task.ts';

type SmokeStep = { name: string; ok: boolean; ms: number; reason?: string; note?: string };
type SmokeReport = {
  ok: boolean;
  name: string;
  agentIds: string[];
  steps: SmokeStep[];
  cleanup: { ok: boolean; ms: number; deleted: string[]; left: string[]; reason?: string };
  interrupted: boolean;
  ms: number;
};

type SmokeOptions = { clock?: Clock; harness: string; message: string; timeoutMs: number; pollMs: number; signal: AbortSignal; onStep: (step: SmokeStep) => void; hide: (text: string) => string; toolServerFixture?: string };

class Interrupted extends Error {}

const reasonOf = (e: unknown, hide: (text: string) => string) => {
  if (e instanceof Interrupted) return 'interrupted';
  const c = classify(e);
  // Scrub before cutting so a partial key cannot escape detection.
  const line = hide(c.message.replace(/\s+/g, ' ').trim()).slice(0, 300);
  return c.status ? `${line} (${c.status} ${c.code})` : line;
};

/** Runs a smoke test against a new agent and deletes only that agent. Callers must scrub the report before writing it. */
export async function smokeRun(host: AgentHost, o: SmokeOptions): Promise<SmokeReport> {
  const clock = o.clock ?? realClock;
  const started = clock.now();
  const name = `smoke-${randomBytes(4).toString('hex')}`;
  const made: string[] = [];
  const steps: SmokeStep[] = [];
  let creating: Promise<unknown> = Promise.resolve();
  let probing: Promise<unknown> = Promise.resolve();
  const fixture = o.toolServerFixture;
  let lost = false;
  let deletedByStep = false;
  const stopped = Promise.withResolvers<never>();
  const interrupt = () => stopped.reject(new Interrupted());
  stopped.promise.catch(() => {});

  const id = () => made[0];
  // The logs endpoint requires the secrets scope.
  const logs = () => host.agents.logs(id()).then(
    () => undefined,
    (e) => {
      const { status, code } = classify(e);
      if (status !== 403 || code !== 'missing_scope') throw e;
      return 'refused as expected: this key has no secrets scope';
    }
  );
  const plan: [string, () => Promise<unknown>][] = [
    ['create', () => (creating = host.agents.create({ name, harness: o.harness }).then(
      (a: Agent) => made.push(a.id),
      (e) => {
        const { status } = classify(e);
        // A non-4xx can leave an agent whose id we never received.
        lost = !(status >= 400 && status < 500);
        throw e;
      }
    ))],
    ['chat', () => chat(host, id(), o, clock)],
    ...(fixture === undefined ? [] : [['tool server', () => (probing = toolServer(host, id(), fixture))] satisfies [string, () => Promise<unknown>]]),
    ['logs', logs],
    ['sleep', () => host.agents.sleep(id())],
    ['wake', () => host.agents.wake(id())],
    ['usage', () => host.agents.usage(id())],
    ['delete', () => host.agents.delete(id()).then(() => (deletedByStep = true))],
  ];
  let cleanup!: SmokeReport['cleanup'];
  o.signal.addEventListener('abort', interrupt, { once: true });
  try {
    for (const [label, fn] of plan) {
      if (o.signal.aborted || (label !== 'create' && !id())) break;
      const t = clock.now();
      const s: SmokeStep = await Promise.race([fn(), stopped.promise]).then(
        (said) => ({ name: label, ok: true, ms: clock.now() - t, ...(label === 'logs' && typeof said === 'string' ? { note: said } : {}) }),
        (e) => ({ name: label, ok: false, ms: clock.now() - t, reason: reasonOf(e, o.hide) })
      );
      steps.push(s);
      o.onStep(s);
    }
  } finally {
    o.signal.removeEventListener('abort', interrupt);
    await creating.catch(() => {});
    await probing.catch(() => {});
    cleanup = await clean(host, o.hide, deletedByStep ? [] : made, lost ? `the create answer was lost, so an agent named ${name} may exist; it was not deleted, since a name alone does not prove this run made it` : '', clock);
  }
  const ok = !o.signal.aborted && steps.length === plan.length && steps.every((s) => s.ok) && cleanup.ok;
  return { ok, name, agentIds: made, steps, cleanup, interrupted: o.signal.aborted, ms: clock.now() - started };
}

async function toolServer(host: AgentHost, agent: string, fixture: string) {
  if (!fixture) throw new TaskFailed('tool_server_fixture_missing', 'tool_server_fixture_missing');
  const name = 'smoke_' + randomBytes(4).toString('hex');
  const header = 'X-Tool-Smoke';
  const value = randomUUID();
  const tool = name + '_probe';
  const fail = () => new TaskFailed('tool_server_smoke_failed', 'tool_server_smoke_failed');
  const inAgent = async (present: boolean) => {
    const script = `
      const rpc = async (method, params) => {
        const response = await fetch(process.env.AGENT_API_URL + "/conversations/mcp", {
          method: "POST",
          headers: { Authorization: "Bearer " + process.env.AGENT_TOKEN, "Content-Type": "application/json" },
          body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
          signal: AbortSignal.timeout(70000),
        });
        if (!response.ok) throw new Error();
        return (await response.json()).result;
      };
      const run = async () => {
        const name = "${tool}";
        const { tools } = await rpc("tools/list", {});
        if (tools.some(tool => tool.name === name) !== ${present}) throw new Error();
        if (${present}) {
          const result = await rpc("tools/call", { name, arguments: {} });
          if (result.isError || result.content?.[0]?.text !== "tool server smoke ok") throw new Error();
        }
      };
      run().catch(() => { process.exitCode = 1; });
    `;
    if ((await host.agents.exec(agent, `node -e '${script}'`)).exitCode !== 0) throw fail();
  };
  try {
    const saved = await host.toolServers.add(agent, { name, url: fixture, headers: { [header]: value } });
    try {
      if (saved.headers.length !== 1 || saved.headers[0] !== header || saved.tools.length !== 1 ||
          saved.tools[0] !== tool || JSON.stringify(saved).includes(value)) throw fail();
      await inAgent(true);
    } finally {
      await host.toolServers.remove(agent, saved.id);
    }
    if ((await host.toolServers.list(agent)).some(s => s.id === saved.id)) throw fail();
    await inAgent(false);
  } catch {
    throw fail();
  }
}

async function chat(host: AgentHost, agentId: string, o: SmokeOptions, clock: Clock) {
  const deadline = clock.now() + o.timeoutMs;
  let m = await host.agents.send(agentId, o.message, { messageId: randomUUID() });
  const late = () => new TaskFailed('smoke_failed', `no reply after ${Math.round(o.timeoutMs / 1000)} s`);
  const floor = Math.min(o.pollMs, 10);
  while (m.status === 'running' || m.status === 'cancelling') {
    let left = deadline - clock.now();
    if (left <= 0 || o.signal.aborted) throw late();
    const delay = Math.min(o.pollMs, Math.max(floor, Math.floor(left / 2)));
    await clock.sleep(delay);
    left = deadline - clock.now();
    if (left <= 0 || left < floor || o.signal.aborted) throw late();
    try {
      m = await host.agents.message(agentId, m.messageId, { deadline });
    } catch (e) {
      if (!(e instanceof DOMException && e.name === 'TimeoutError')) throw e;
    }
    if (clock.now() > deadline) throw late();
  }
  if (m.status === 'waiting') throw new TaskFailed('smoke_failed', 'the agent asked a question instead of replying');
  if (m.status === 'failed') throw new TaskFailed('smoke_failed', `the message failed: ${m.error ?? m.reason ?? 'no reason given'}`);
}

async function clean(host: AgentHost, hide: (text: string) => string, ids: string[], unresolved: string, clock: Clock): Promise<SmokeReport['cleanup']> {
  const t = clock.now();
  const reasons = unresolved ? [unresolved] : [];
  const deleted: string[] = [];
  const left: string[] = [];
  for (const agentId of ids) {
    try {
      await host.agents.delete(agentId);
      deleted.push(agentId);
    } catch (e) {
      if (classify(e).kind === 'gone') continue;
      left.push(agentId);
      reasons.push(`could not delete ${agentId}: ${reasonOf(e, hide)}`);
    }
  }
  return { ok: !reasons.length, ms: clock.now() - t, deleted, left, ...(reasons.length ? { reason: reasons.join('; ') } : {}) };
}
