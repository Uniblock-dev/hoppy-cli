import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import type { AgentHost, CreateAgent } from '../typescript/src/index.ts';
import { UsageError } from './errors.ts';
import type { Tool } from './mcp.ts';
import { taskTokenCap } from './task.ts';
import { workspaceReadText, workspaceReadValue } from './words.ts';

const templateFields = {
  name: 'string',
  harness: 'string',
  image: 'string',
  model: 'string',
  instructions: 'string',
  cpus: 'number',
  memoryMb: 'number',
  diskMb: 'number',
  lightSleepSeconds: 'number',
  deepSleepSeconds: 'number',
  tokenCap: 'number',
} as const satisfies Partial<Record<keyof CreateAgent, 'string' | 'number'>>;

type CreateSettings = Partial<Pick<CreateAgent, keyof typeof templateFields>>;

export type CreateFlags = Partial<Record<
  'name' | 'harness' | 'image' | 'model' | 'instructions' | 'cpus' | 'memory-mb' | 'disk-mb' |
  'light-sleep-seconds' | 'deep-sleep-seconds' | 'token-cap' | 'template' | 'size', string
>>;

function createInput(template: unknown, overrides: CreateSettings, missingHarnessMessage: string): CreateAgent {
  const input: Record<string, unknown> = {};
  if (template !== undefined) {
    if (!template || typeof template !== 'object' || Array.isArray(template)) throw new UsageError('template must be an object');
    for (const [name, value] of Object.entries(template)) {
      if (!Object.hasOwn(templateFields, name)) throw new UsageError(`unsupported field in template. Accepted fields are ${Object.keys(templateFields).join(', ')}.`);
      input[name] = value;
    }
  }
  if (overrides.harness && !overrides.image) delete input.image;
  if (overrides.image && !overrides.harness) delete input.harness;
  for (const [name, value] of Object.entries(overrides)) {
    if (value !== undefined) input[name] = value;
  }
  for (const [name, value] of Object.entries(input)) {
    if (name === 'tokenCap' && value === null) continue;
    const type = templateFields[name as keyof CreateSettings];
    if (typeof value !== type || (type === 'number' && !Number.isFinite(value))) throw new UsageError(`${name} must be a ${type}`);
  }
  if (!input.harness && !input.image) throw new UsageError(missingHarnessMessage);
  return { ...input, name: (input.name as string) || `hoppy-${randomBytes(4).toString('hex')}` };
}

const numberFlag = (value?: string) => value === undefined ? undefined : value.trim() ? Number(value) : NaN;

export function createCliAgent(host: AgentHost, flags: CreateFlags) {
  if (flags.size !== undefined) throw new UsageError('For create, pick size with --cpus, --memory-mb or --disk-mb.');
  let template: unknown;
  if (flags.template !== undefined) {
    try { template = JSON.parse(readFileSync(flags.template, 'utf8')); }
    catch { throw new UsageError('create needs --template with a readable JSON file'); }
  }
  return host.agents.create(createInput(template, {
    name: flags.name || undefined,
    harness: flags.harness || undefined,
    image: flags.image || undefined,
    model: flags.model,
    instructions: flags.instructions,
    cpus: numberFlag(flags.cpus),
    memoryMb: numberFlag(flags['memory-mb']),
    diskMb: numberFlag(flags['disk-mb']),
    lightSleepSeconds: numberFlag(flags['light-sleep-seconds']),
    deepSleepSeconds: numberFlag(flags['deep-sleep-seconds']),
    tokenCap: flags['token-cap'] === undefined ? undefined : taskTokenCap(Number(flags['token-cap'])),
  }, 'create needs --harness or --image, directly or in --template'));
}

export async function readCatalogue(host: AgentHost, kind: 'harnesses' | 'models') {
  const operation = kind === 'harnesses' ? 'listHarnesses' : 'listModels';
  const value = workspaceReadValue(operation, { [kind]: await host[kind]() });
  return { text: workspaceReadText(operation, value), value };
}

export const agentText = (a: { id: string; state: string; name: string; harness?: { id: string } | null; image?: string }) =>
  `${a.id}  ${a.state}  ${a.harness?.id ?? a.image ?? ''}  ${a.name}`;

export const agentCreateTools: Tool[] = [
  {
    name: 'list_harnesses',
    description: 'Lists the harnesses the service offers, with their default models, minimum memory and available plans.',
    props: {},
    required: [],
    hideProvider: true,
    annotations: { readOnlyHint: true },
    run: (host) => readCatalogue(host, 'harnesses'),
  },
  {
    name: 'list_models',
    description: 'Lists models available to this workspace, with their supported request formats.',
    props: {},
    required: [],
    hideProvider: true,
    annotations: { readOnlyHint: true },
    run: (host) => readCatalogue(host, 'models'),
  },
  {
    name: 'create_agent',
    description: 'Creates an agent on Hopscotch credit. Explicit arguments override template fields. Keep credentials out of templates and instructions. Returns the new agent.',
    props: {
      harness: { type: 'string', description: 'An id from list_harnesses. Give a harness or image directly or in the template.' },
      image: { type: 'string', description: 'An image to run instead of a harness.' },
      name: { type: 'string', description: 'A name for it (default hoppy-<random>).' },
      model: { type: 'string', description: 'A compatible id from list_models. Defaults to the harness default.' },
      instructions: { type: 'string', description: 'Instructions for the harness. Leave out or blank for the new Hoppy\'s editable default instructions.' },
      cpus: { type: 'number', description: 'CPU count, in quarters.' },
      memory_mb: { type: 'number', description: 'Memory in MB. Check the minimum in list_harnesses.' },
      disk_mb: { type: 'number', description: 'Disk space for /data in MB.' },
      light_sleep_seconds: { type: 'number', description: 'Seconds of idle time before light sleep. Use 0 to keep the agent awake.' },
      deep_sleep_seconds: { type: 'number', description: 'Seconds of idle time before deep sleep. Must be longer than light sleep.' },
      token_cap: { type: 'number', description: 'A whole number of tokens from 1,000 to 1,000,000,000. The brain stops the agent at this cap.' },
      template: { type: 'object', description: `Reusable create defaults. Accepted fields are ${Object.keys(templateFields).join(', ')}.` },
    },
    required: [],
    run: async (host, args) => {
      const input = createInput(args.template, {
        name: (args.name as string) || undefined,
        harness: (args.harness as string) || undefined,
        image: (args.image as string) || undefined,
        model: args.model as string | undefined,
        instructions: args.instructions as string | undefined,
        cpus: args.cpus as number | undefined,
        memoryMb: args.memory_mb as number | undefined,
        diskMb: args.disk_mb as number | undefined,
        lightSleepSeconds: args.light_sleep_seconds as number | undefined,
        deepSleepSeconds: args.deep_sleep_seconds as number | undefined,
        tokenCap: args.token_cap === undefined ? undefined : taskTokenCap(args.token_cap),
      }, 'create_agent needs harness or image, directly or in template');
      const made = await host.agents.create(input);
      return { text: `Created ${agentText(made)}`, value: made };
    },
  },
];
