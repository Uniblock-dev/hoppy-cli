import { credentialSpansWith, credentialViews, replaceScrubSpans, type ScrubSpan } from '../typescript/src/credentialscrub.ts';
import type { AgentHost, Trigger } from '../typescript/src/index.ts';
import { need, UsageError } from './errors.ts';
import type { Tool } from './mcp.ts';
import { resolveAgent } from './names.ts';

const CREDIT_NOTICE = 'Scheduled runs use credit.';

export function hideWebhookCredentials(text: string): string {
  return replaceScrubSpans(text, webhookSpans(text));
}

/** The spans hideWebhookCredentials replaces. A webhook address brings every credential match with it. */
export function webhookSpans(text: string): ScrubSpan[] {
  const spans: [number, number][] = [];
  const shape = /(?:https?:\/\/[^\s/?#<>"'\x60]+)?\/hooks\/[\w-]+\/[a-f0-9]{48}|(?<![a-f0-9])[a-f0-9]{48}(?![a-f0-9])/gi;
  for (const match of text.matchAll(shape)) spans.push([match.index, match.index + match[0].length]);
  for (const view of credentialViews(text)) {
    for (const match of view.text.matchAll(shape)) {
      spans.push([view.starts[match.index], view.ends[match.index + match[0].length - 1]]);
    }
  }
  return spans.length ? credentialSpansWith(text, spans) : [];
}

export function terminalWebhookUrl(raw: unknown, id: string, key: string, hide: (text: string) => string): string | undefined {
  if (typeof raw !== 'string' || (key && raw.includes(key))) return;
  const match = /^(https?:\/\/[a-z0-9.:[\]-]+)(\/hooks\/([\w-]+))\/[a-f0-9]{48}$/i.exec(raw);
  if (!match || match[0] !== raw || match[3] !== id || hide(match[1] + match[2]) !== match[1] + match[2]) return;
  const url = URL.parse(raw);
  if (!url || url.origin !== match[1]) return;
  if (url.protocol === 'https:' || ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)) return raw;
}

function listReply(rows: Trigger[], schedules = false) {
  const triggers = rows.filter(t => !schedules || t.type === 'cron').map(({ id, type, source, enabled, createdAt, cron, timezone, prompt, nextRunAt }) => ({
    id, type, source, enabled, createdAt,
    ...(type === 'cron' ? { cron, timezone, prompt, nextRunAt } : {}),
  }));
  const lines = triggers.map(t => [t.id, t.type, t.createdAt].filter(Boolean).join('  '));
  return { value: { triggers }, text: lines.join('\n') || (schedules ? 'No schedules.' : 'No triggers.') };
}

type TriggerFlags = { cron?: string; prompt?: string; timezone?: string };
type TriggerIo = {
  emit: (value: unknown, text: string) => void;
  note: (text: string) => void;
  json: boolean;
  showWebhookUrl: (url: unknown, id: string) => void;
};

export async function triggerCommand(host: AgentHost, args: string[], flags: TriggerFlags, io: TriggerIo): Promise<number | undefined> {
  const [command, sub, ...rest] = args;
  const schedule = command === 'schedule';
  if (schedule && sub === 'edit') return;
  const action = sub === 'webhook' ? rest.shift() : sub;
  const [agent, trigger] = rest;
  if (!action || !(sub === 'webhook' ? ['add', 'rotate', 'remove'] : ['add', 'list', 'remove']).includes(action)) {
    throw new UsageError('Use hoppy trigger webhook add, rotate or remove.');
  }
  const needsTrigger = action !== 'list' && action !== 'add';
  if (rest.length !== (needsTrigger ? 2 : 1)) {
    throw new UsageError(needsTrigger ? 'Give the agent and the trigger ID.' : 'Give the agent.');
  }
  const agentId = await resolveAgent(host, agent);
  if (action === 'list') {
    const { value, text } = listReply(await host.schedules.list(agentId), schedule);
    io.emit(value, text);
  } else if (action === 'remove') {
    await host.schedules.delete(agentId, trigger);
    io.emit({ id: trigger, deleted: true }, `Removed trigger ${trigger}.`);
  } else if (schedule) {
    const { id, type } = await host.schedules.create(agentId, {
      type: 'cron', cron: need(flags.cron, '--cron'), prompt: need(flags.prompt, '--prompt'), timezone: flags.timezone,
    });
    io.emit({ id, type }, `Added schedule ${id}. ${CREDIT_NOTICE}`);
    if (io.json) io.note(CREDIT_NOTICE);
  } else {
    const { id, type, url } = action === 'rotate'
      ? await host.schedules.rotate(agentId, trigger)
      : await host.schedules.create(agentId, { type: 'webhook' });
    io.emit({ id, type }, action === 'rotate' ? `Rotated the secret for webhook trigger ${id}.` : `Added webhook trigger ${id}.`);
    if (type === 'webhook') io.showWebhookUrl(url, action === 'rotate' ? trigger : id);
  }
  return 0;
}

export function webhookToolRefusal(name: unknown, args: unknown): string | undefined {
  const call = args as { type?: unknown; operation?: unknown } | null;
  if (name === 'rotate_trigger_secret' || (name === 'call_api' && call?.operation === 'rotateTriggerSecret'))
    return 'Run hoppy trigger webhook rotate <agent> <trigger> in your terminal.';
  if ((name === 'create_trigger' && call?.type === 'webhook') || (name === 'call_api' && call?.operation === 'createTrigger'))
    return 'Run hoppy trigger webhook add <agent> in your terminal to create a webhook trigger.';
}

export function triggerTools(agent: Tool['props'][string]): Tool[] {
  return [
    {
      name: 'list_triggers',
      description: "List an agent's scheduled and webhook triggers, including when each trigger made through the API was added.",
      props: { agent },
      required: ['agent'],
      run: async (host, a) => listReply(await host.schedules.list(a.agent as string)),
    },
    {
      name: 'create_trigger',
      description: "Add a timed schedule to an agent. Scheduled runs use credit. To create a webhook, run hoppy trigger webhook add in your terminal.",
      props: {
        agent,
        type: { type: 'string', enum: ['cron'], description: 'The timed schedule type.' },
        cron: { type: 'string', description: 'A five-field cron expression.' },
        prompt: { type: 'string', description: 'The message each scheduled run sends to the agent.' },
        timezone: { type: 'string', description: 'A named time zone, such as America/Toronto. Defaults to UTC.' },
      },
      required: ['agent', 'type', 'cron', 'prompt'],
      run: async (host, a) => {
        const { id, type } = await host.schedules.create(a.agent as string, {
          type: 'cron', cron: a.cron as string, prompt: a.prompt as string, timezone: a.timezone as string | undefined,
        });
        return { text: `Added schedule ${id}. ${CREDIT_NOTICE}`, value: { id, type } };
      },
    },
    {
      name: 'delete_trigger',
      description: "Remove an agent's timed schedule or webhook trigger by ID. Use list_triggers to find it.",
      props: { agent, trigger: { type: 'string', description: 'The trigger ID.' } },
      required: ['agent', 'trigger'],
      run: async (host, a) => {
        const id = a.trigger as string;
        await host.schedules.delete(a.agent as string, id);
        return { text: `Removed trigger ${id}.`, value: { id, deleted: true } };
      },
    },
  ];
}
