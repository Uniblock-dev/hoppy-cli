import { AgentHostError,                                   } from '../typescript/src/index.js';
import { hoppyAppUrl } from './app.js';
import { need, UsageError } from './errors.js';
                                     
import { resolveAgent } from './names.js';

const KIND = /^[a-z0-9-]+$/;

async function channelRead   (request            )             {
  try {
    return await request;
  } catch (error) {
    if (error instanceof AgentHostError && error.status === 404 && error.code === 'agent_not_found')
      throw new AgentHostError(404, 'agent_not_found', 'Hoppy not found.');
    throw error;
  }
}

function kindsView(rows                           ) {
  const channels = rows.map(({ kind, name }) => ({ kind, name }));
  return { value: { channels }, text: channels.map(({ kind, name }) => `${kind}  ${name}`).join('\n') || 'No channel kinds' };
}

function channelLine(state              ) {
  return [state.kind, state.connected ? 'connected' : 'not connected', state.address, state.lastError].filter(Boolean).join('  ');
}

export function channelFields({ kind, name, connected, address, allowed, lastError }              ) {
  return { kind, name, connected, address, allowed, lastError };
}

async function listChannels(host           , agent        ) {
  const channels = (await channelRead(host.channels.list(agent))).map(channelFields);
  return { value: { channels }, text: channels.map(channelLine).join('\n') || 'No channels' };
}

async function getChannel(host           , agent        , kind        ) {
  const value = channelFields(await channelRead(host.channels.get(agent, kind)));
  return { value, text: channelLine(value) };
}

/** Lists channel kinds or reads an agent's channel connections for the CLI. */
export async function channelCommand(host           , target                    , rest          , emit                                        ) {
  if (target === 'kinds' && !rest.length) {
    const { value, text } = kindsView(await host.channels.kinds());
    emit(value, text);
    return 0;
  }
  const [kind, view, ...extra] = rest;
  if (extra.length || (view !== undefined && view !== 'senders'))
    throw new UsageError('Use channels kinds or channels <agent> [<kind> [senders]].');
  if (kind !== undefined && !KIND.test(kind))
    throw new UsageError('Use lowercase letters, digits or hyphens for the channel kind.');
  const agent = await resolveAgent(host, need(target, 'the agent id'));
  if (kind === undefined) {
    const { value, text } = await listChannels(host, agent);
    emit(value, text);
  } else {
    const reply = await getChannel(host, agent, kind);
    const { allowed } = reply.value;
    if (view === 'senders') emit({ allowed }, allowed.join('\n') || 'No allowed senders');
    else emit(reply.value, reply.text);
  }
  return 0;
}

/** The dedicated channel reads offered by MCP. */
export function channelTools(agent                       )         {
  const read = { annotations: { readOnlyHint: true }, hideProvider: true };
  return [
    {
      ...read,
      name: 'list_channel_kinds',
      description: 'List supported channel kinds and their names.',
      props: {}, required: [],
      run: async (host) => kindsView(await host.channels.kinds()),
    },
    {
      ...read,
      name: 'list_agent_channels',
      description: 'List channel connections for a Hoppy.',
      props: { agent }, required: ['agent'],
      run: (host, args) => listChannels(host, args.agent          ),
    },
    {
      ...read,
      name: 'get_agent_channel',
      description: "Read one of a Hoppy's channel connections.",
      props: { agent, kind: { type: 'string', pattern: KIND.source, description: 'A channel kind such as email or slack.' } },
      required: ['agent', 'kind'],
      run: (host, args) => getChannel(host, args.agent          , args.kind          ),
    },
  ];
}

/** Directs purchases to the signed-in Hoppy browser. */
export function refuseTextNumber(appUrl         )        {
  const url = hoppyAppUrl(appUrl);
  throw new AgentHostError(403, 'session_required',
    `Buy a text number in the agent's Channels panel in Hoppy${url ? ` at ${url}` : ''}.`);
}
