import { AgentHostError,                             } from '../typescript/src/index.js';

                                                                                                  

const counted = (c        ) => `${c.calls} model ${c.calls === 1 ? 'call' : 'calls'}, ${c.failed} failed, ${c.prompt_tokens} prompt and ${c.completion_tokens} completion tokens`;
const oldBrain = () => new AgentHostError(0, 'today_unavailable', 'this brain cannot read Today yet');

/** Reads the account Today text. Throws exit-1 error when the answer has no today block, so an older brain never shows as Today. */
export function accountTodayText(u       )         {
  const t = u.today;
  if (!t) throw oldBrain();
  const head = `Today in ${t.zone}, since ${t.since}: ${counted(t.total)} (${u.tokensAre})`;
  return `${head}\nBoss, part of the total above: ${counted(t.boss)}`;
}

/** Reads one agent's Today text. Throws exit-1 error when the answer has no window, so an older brain never shows as Today. */
export function agentTodayText(agentId        , u            )         {
  if (u.window !== 'today') throw oldBrain();
  const totals = (u.totals ?? {})                   ;
  const calls = totals.calls ?? 0;
  const models = u.models.map((m) => Object.entries(m).map(([k, v]) => `${k} ${v}`).join(', '));
  const refused = (u.refused ?? []).map((r) => `${r.reason}: ${r.calls}`);
  const lines = calls === 0 ? ['no model calls'] : [`${calls} model ${calls === 1 ? 'call' : 'calls'}, ${totals.failed ?? 0} failed`, ...models, ...refused];
  return [`${agentId}, Today in ${u.zone}, since ${u.since} (${u.tokensAre}):`, ...lines].join('\n');
}
