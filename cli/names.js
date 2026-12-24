import { AgentHostError, notServed,                } from '../typescript/src/index.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Resolves an exact id or name. Throws on ambiguity and returns the input if listing is unavailable or finds no match. */
export async function resolveAgent(host           , given        , hideTeam                           )                  {
  if (UUID.test(given)) return given;
  let agents                                ;
  try {
    agents = await host.agents.list(hideTeam ? { teamRefusal: true } : undefined);
  } catch (e) {
    if (notServed(e) || (e instanceof AgentHostError && e.status === 403)) return given;
    throw e;
  }
  if (agents.some((a) => a.id === given)) return given;
  const matches = agents.filter((a) => a.name === given);
  if (matches.length > 1) {
    const message = `${matches.length} agents are named ${given}: ${matches.map((a) => a.id).join(', ')}; give the id instead`;
    throw new AgentHostError(409, 'agent_name_ambiguous', hideTeam ? hideTeam(message) : message);
  }
  return matches[0]?.id ?? given;
}
