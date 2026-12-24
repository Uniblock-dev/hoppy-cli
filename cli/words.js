import { stripVTControlCharacters } from 'node:util';
import { isBossFileCard, isBossFilesCard } from './boss-file-card.js';
import { cleaner, stripTerminalControls } from './hidden.js';
import { AgentHostError, hideTeamCredentials, selectReadFields,                                                                                                                                                                                                                                                                                                                                                           } from '../typescript/src/index.js';
                                                              
import { cleanExitCredentials } from '../typescript/src/credentialscrub.js';
import { DEFAULT_APP_URL, hoppyAppUrl } from './app.js';
import { UsageError } from './errors.js';

export function boardLine(task           )         {
  return stripTerminalControls(`${task.id}  ${task.status}  ${task.owner.name}  ${task.title}`);
}

export { hideTeamCredentials, teamOutput } from '../typescript/src/index.js';

/** Counts how many pieces can be emitted without splitting a credential across batches. */
export function safePieces(pieces          , all         )         {
  if (all) return pieces.length;
  const space = (c                    ) => c !== undefined && /\s/.test(c);
  let text = '';
  let count = 0;
  for (let i = 0; i < pieces.length; i++) {
    text += pieces[i];
    const next = pieces.slice(i + 1).join('');
    if (space(text.at(-1)) || space(next[0])) count = i + 1;
  }
  return count;
}

export function feedbackText({ messageId, value, reasons }          )         {
  if (value === null) return `no feedback from you on message ${messageId}`;
  const why = reasons.length ? `: ${reasons.join(', ')}` : '';
  return `your thumbs ${value === 1 ? 'up' : 'down'} on message ${messageId}${why}`;
}

export function approvalRulesText({ rules }                           )         {
  return rules.map(({ toolKey, createdAt, setBy }) => [toolKey, createdAt, setBy?.name].filter(Boolean).join('  ')).join('\n') || 'No standing approvals.';
}

export function approvalPolicyText({ mode }                )         {
  return `Approval mode is ${mode}.`;
}

export const APPROVAL_RULE_REMOVED = 'Standing approval removed.';
export const BYPASS_WARNING = 'Bypass allows every tool permission in member chats.';

/** Describes telemetry availability and optionally names the account as the source. */
export function telemetryText(setting                                                         , showSource = false)         {
  if (!setting.allowed) return 'Telemetry is unavailable for this account.';
  const source = showSource && setting.own === null ? ' (follows the account)' : '';
  return `Telemetry is ${setting.on ? 'on' : 'off'}${source}.`;
}

/** Says the saved yes or no for viewers and chat text. */
export const viewerChatsText = ({ viewers_read_chats }                                 )         => `Viewers read chats: ${viewers_read_chats ? 'yes' : 'no'}.`;

export function memberStatusLine({ personId, state, text }                                                          )         {
  return `${personId} ${state}${text ? ` ${text}` : ''}`;
}

export function slackWorkspaceLine({ teamId, name, handle }                                                  )         {
  return `${teamId}  ${name}  @${handle}`;
}

/** Whether an event may leave a reply word unfinished. */
export const keepsWord = (e            ) => (typeof e.kind === 'string' && e.kind.endsWith('.delta')) || e.kind === 'agent.status';

/** Redacts split credentials before releasing whole events. Updates released events in place. */
export function releaseEvents(held              , all         , hide                          )                                              {
  const texts = held.map((h) => (typeof h.delta === 'string' ? h.delta : ''));
  const count = safePieces(texts, all);
  if (!count) return { shown: [], held };
  const shown = held.slice(0, count);
  const shownTexts = texts.slice(0, count);
  const whole = hide(shownTexts.join(''));
  const split = whole !== shownTexts.map(hide).join('');
  let carried = false;
  for (const event of shown) {
    if (split && typeof event.delta === 'string') {
      event.delta = carried ? '' : whole;
      carried = true;
    }
  }
  return { shown, held: held.slice(count) };
}

function hoppyLink(path        , base         )                {
  try {
    // Public answers pass an empty base to avoid trusting HOPPY_APP_URL.
    const appUrl = base ?? hoppyAppUrl();
    return appUrl ? appUrl + path : null;
  } catch (error) {
    // Keep the question visible when the app URL is invalid.
    if (error instanceof UsageError) return null;
    throw error;
  }
}

/** An ID as the run hider and the shared credential screen leave it. */
export const hiddenId = (id        , hide                          ) => cleanExitCredentials(hide(id));

/** A link to a message's question, or null without a usable chat and message ID or app address, or when an ID holds a key. */
export function answerInHoppy(agentId        , messageId        , conversationId                           , hide                          , base         )                {
  // Hoppy drops the chat and the message of a link unless both IDs pass its validConversation.
  if (!conversationId || [conversationId, messageId].some((id) => id.length > 600 || /[\x00-\x1f\x7f]/.test(id))) return null;
  // A link percent-encodes an ID, so no later scrub finds a key in it.
  if ([agentId, messageId, conversationId].some((id) => hiddenId(id, hide) !== id)) return null;
  const query = new URLSearchParams({ c: conversationId, m: messageId });
  return hoppyLink(`/live/hoppies/${encodeURIComponent(agentId)}?${query}`, base);
}

export const answerInHoppyText = (url               ) => url ? `Answer it in Hoppy: ${url}` : 'Open your Hoppy app to answer.';

export const QUESTION_EXPIRED_LINE = 'The question expired, so nothing was done.';
export const askAgainInHoppyText = (url               ) =>
  url ? `Ask again in Hoppy: ${url}` : 'If you sent the message, open the chat in Hoppy to ask again.';
export const isExpiredQuestion = ({ status, reason }                                          ) =>
  status === 'failed' && reason === 'question_expired';

/** Shows an expiry and links to the original chat when the Brain returned a safe conversation ID. */
export function expiredQuestionNotice(agentId        , m               , hide                          ) {
  if (!isExpiredQuestion(m)) return undefined;
  const id = m.conversationId;
  const conversationId = id && hiddenId(id, hide) === id ? id : undefined;
  const url = answerInHoppy(agentId, m.messageId, conversationId, hide);
  return { text: `${QUESTION_EXPIRED_LINE}\n${askAgainInHoppyText(url)}`, conversationId };
}

export const bossPlanLink = () => hoppyLink('/live', DEFAULT_APP_URL) ?? 'Open Boss in your Hoppy app.';

export function usableBossPlanId(id         , hide                          )               {
  return typeof id === 'string' && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(id)
    && hideTeamCredentials(id) === id && hide(id) === id;
}

// Names and prompts on a card are someone's text: a control or direction character in one must not redraw a terminal.
const onOneLine = (text         ) => String(text).replace(/[\u0000-\u001f\u007f-\u009f\u200e\u200f\u202a-\u202e\u2066-\u2069]+/g, ' ');

const PREVIEW_BYTES = 8 * 1024;

export function bossFileLines(card         , hide                          )           {
  const clean = cleaner(hide);
  const plain = (text        ) => clean(stripVTControlCharacters(text));
  const label = (text        ) => plain(text).replace(/\n+/g, ' ');
  if (isBossFilesCard(card)) {
    const lines = [`Files on ${label(card.hoppy.name)}  ${label(card.path)}`];
    for (const entry of card.entries) {
      const size = entry.size === undefined ? '' : `  ${entry.size} bytes`;
      const modified = entry.modified ? `  ${label(entry.modified)}` : '';
      lines.push(`  ${entry.type}  ${label(entry.name)}${size}${modified}`);
    }
    if (card.more) lines.push('More entries are available.');
    return lines;
  }
  if (!isBossFileCard(card)) return [];
  const lines = [`File on ${label(card.hoppy.name)}  ${label(card.path)}  ${card.size} bytes`];
  let truncated = card.truncated;
  if (card.text !== undefined) {
    const { read } = new TextEncoder().encodeInto(card.text, new Uint8Array(PREVIEW_BYTES));
    if (read < card.text.length) truncated = true;
    lines.push(...plain(card.text.slice(0, read)).split('\n').map(line => `> ${line}`));
  }
  if (truncated) lines.push('Preview truncated.');
  return lines;
}

/** A card as lines a person can read. Reading and printing it allows nothing. */
export function bossCardLines(read              )           {
  if (read.state !== 'open') {
    const receipts = 'receipts' in read ? read.receipts ?? [] : [];
    return [`Card ${read.id}: ${read.state}.`, ...receipts.map((r) => onOneLine([r.label, r.outcome, r.message].filter(Boolean).join('  ')))];
  }
  const { card } = read;
  return [`Card ${read.id}: waiting for the member's Allow.`, ...card.steps.flatMap((step, i) => [
    onOneLine(`${card.steps.length > 1 ? `${i + 1}. ` : ''}${step.title} ${step.what}`),
    onOneLine(`   On: ${step.target.displayName} in ${step.target.workspaceName}`),
    ...(step.changes ?? []).map((c) => onOneLine(`   ${c.name}: ${c.before === null ? '' : `${JSON.stringify(c.before)} to `}${JSON.stringify(c.after)}`)),
    ...(step.cost ? [onOneLine(`   Cost: ${step.cost}`)] : []),
    ...(step.textSent ? [onOneLine(`   Text sent: ${JSON.stringify(step.textSent)}`)] : []),
  ]), onOneLine(`Undo: ${card.undo}`), ...(card.typedName?.required ? [onOneLine(`Allowing it asks you to type: ${card.typedName.displayName}`)] : [])];
}

/** The cards an ask reply put up, read where this sign-in may read them. It never allows one: only the member does. */
export async function bossCards(host           , said                                                 , hide                          )                                                      {
  const ids = [...new Set([...(said.proposalIds ?? []), ...(said.proposalId ? [said.proposalId] : [])])].filter((id) => usableBossPlanId(id, hide));
  const reads                 = [];
  const lines           = [];
  for (const id of ids) {
    try {
      const read = await host.boss.proposal(id);
      reads.push(read);
      lines.push(...bossCardLines(read));
    } catch (error) {
      if (!(error instanceof AgentHostError)) throw error;
      lines.push(`Card ${id}: ${error.status === 403 && error.code === 'session_required' ? 'this sign-in may not read it' : `it could not be read (${error.code})`}.`);
    }
  }
  if (ids.length) lines.push(`Only the member allows a card: in Hoppy, or with a keypress in hoppy boss.\n${bossPlanLink()}`);
  return { reads, lines };
}

const appConnectLabels                                 = {
  ready: 'ready',
  link: 'sign in by link',
  coming_soon: 'coming soon',
};

export function appConnectLabel(kind                ) {
  return appConnectLabels[kind];
}

export async function connectApp(host           , slug        , agentId         , agentName = agentId) {
  const connected = await host.apps.connect(slug, agentId).catch((error         ) => {
    if (error instanceof AgentHostError && error.status === 409 && error.code === 'app_coming_soon')
      throw new AgentHostError(409, 'app_coming_soon', `${slug} is coming soon.`, undefined, null, error.traceId);
    throw error;
  });
  if ('account' in connected) {
    const { appAccountId, name, app, healthy, status, createdAt, agents, allowChanges, removalRequested } = connected.account;
    const { slug, name: appName, logo, description } = app;
    const account = { appAccountId, name, app: { slug, name: appName, logo, description }, healthy, status, createdAt, agents, allowChanges, removalRequested };
    const grant = agentName ? ` and granted to ${agentName}` : '';
    return { text: `${appName} is connected${grant}.`, value: { account } };
  }
  const { url, expiresAt, appAccountId } = connected;
  return { text: url, value: { url, expiresAt, appAccountId } };
}

export function appSearchPage(page                                                  ) {
  const lines = page.apps.map(({ slug, name, connect }) => [slug, name, appConnectLabel(connect)].filter(Boolean).join('  '));
  if (lines.length === 0) lines.push('No apps found.');
  lines.push(page.readAt === null ? 'Catalogue read time is unavailable.' : `Catalogue read at ${page.readAt}.`);
  if (page.stale) lines.push('The catalogue may be out of date.');
  if (page.next) lines.push(`Next page: --after ${page.next}`);
  return { text: lines.join('\n'), value: page };
}

export function skillChangeTime(change                     )         {
  if (change?.applied) return ' The agent restarted with the change.';
  if (change?.waitingForIdle) return ' The agent will restart once it is idle.';
  return change?.appliesAtNextStart ? ' The change takes effect at the next start.' : '';
}

export function toolSwitchesPage(value       ) {
  return { value, text: value.tools.map(({ name, on }) => `${name}  ${on ? 'on' : 'off'}`).join('\n') || 'No tools recorded.' };
}

const questionPrompt = ({ prompt, fullPrompt }                                                ) => fullPrompt ?? prompt;

export function waitingQuestionDisplay(agentId        , m               , hide                          ) {
  const { question } = m;
  if (!question) return null;
  return {
    question,
    prompt: questionPrompt(question),
    answerFailed: Boolean(question.answerFailureSeq),
    get answerUrl() {
      return answerInHoppy(agentId, m.messageId, m.conversationId, hide);
    },
  };
}

/** The JSON value and the plain lines of a failed-messages page. */
export function failedMessageLines(page                )                                        {
  const row = (r                                    ) =>
    `${r.agentName ?? r.agentId}  ${r.status}  ${r.count} in 7 days${r.laterSuccess ? ', later message in the chat finished' : ''}  ${r.line}`;
  return [page, page.failures.length ? page.failures.map(row).join('\n') + (page.more ? '\nmore Hoppies have failures' : '') : 'none of your messages failed in the last 7 days'];
}

export function waitingQuestionPage(page                  , hide                          , showAnswerIds = false) {
  const questions = page.questions.map((question) => ({
    ...question,
    answerUrl: answerInHoppy(question.agentId, question.messageId, question.conversationId, hide),
  }));
  const lines = questions.map((question) => {
    const { agentId, agentName, messageId, questionId, choices, answerUrl } = question;
    const ids = showAnswerIds ? [`IDs for hoppy answer: agent ${agentId}, message ${messageId}, question ${questionId}`] : [];
    return [`${agentName}: ${questionPrompt(question)}`, ...(choices ?? []), ...ids, answerInHoppyText(answerUrl)].join('\n');
  });
  if (page.nextCursor) lines.push(`Next cursor: ${page.nextCursor}`);
  return { text: lines.join('\n\n') || 'No waiting questions.', value: { ...page, questions } };
}

export const teamStateError = (code        ) => code === 'crew_off' || code === 'crew_unavailable';

const TEAM_ASLEEP = 'The Hoppy is asleep.';

const teamSessionColumns = ({ id, harness, role, status }             , name         ) =>
  `${name ? `${id} (${name})` : id}  ${harness}  ${role}  ${status}`;

// The public CLI needs its own cleaner because the mirror leaves out the Boss card cleaner.
const teamOneLine = (text         ) => String(text).replace(/[\u0000-\u001f\u007f-\u009f\u061c\u200e\u200f\u2028-\u202e\u2066-\u2069]+/g, ' ');
const teamRow = (...fields                                       ) => teamOneLine(fields.filter(Boolean).join('  '));

const teamSessionDetails = ({ startedAt, statusAt }             ) => [
  startedAt && `Started: ${startedAt}`,
  statusAt && `Status since: ${statusAt}`,
];

export const teamSessionLine = (session             , name         ) =>
  teamRow(teamSessionColumns(session, name), ...teamSessionDetails(session));

export function teamListText(list          )         {
  if (list.asleep) return [TEAM_ASLEEP, ...list.sessions.map(teamSessionText)].join('\n');
  if (!list.enabled) return "The Hoppy's team is turned off.";
  if (list.unavailable) return "The Hoppy's team is unavailable.";
  const lines = list.sessions.length ? list.sessions.map(teamSessionText) : ['No team sessions.'];
  const harnesses = list.harnesses?.filter((h) => h.installed).map(({ name, id, running }) => `${name} (${id}, ${running} running)`);
  if (harnesses?.length) lines.push(`Available harnesses: ${harnesses.join(', ')}`);
  return lines.join('\n');
}

export function teamSessionText(session             )         {
  const { starter, folder, model, lastMessage } = session;
  return teamRow(
    teamSessionColumns(session, session.name),
    starter && `Starter: ${starter}`,
    folder && `Folder: ${folder}`,
    model && `Model: ${model}`,
    lastMessage && `Last message from ${lastMessage.from} at ${lastMessage.at}: ${lastMessage.text}`,
    ...teamSessionDetails(session),
  );
}

const teamMessageLine = ({ at, from, text }             ) => `${at}  ${from}: ${text}`;

export function teamSendText(chatId        , message             )         {
  return `Sent message to team session ${teamOneLine(chatId)}.\n${teamOneLine(teamMessageLine(message))}`;
}

export function teamMessagesText(result              )         {
  if (result.asleep) return TEAM_ASLEEP;
  return result.messages.map(teamMessageLine).join('\n') || 'No team messages.';
}

                                                                                                                  

/** Formats each helper's messages or read error in team list order. */
export function teamAllMessagesText(list          , reads              )         {
  if (list.asleep) return TEAM_ASLEEP;
  if (!list.enabled || list.unavailable) return teamListText(list);
  if (!reads.length) return 'No helpers yet.';
  return reads.map(({ session, messages, asleep, error }) => {
    const body = error !== undefined ? `Could not read messages: ${error}`
      : asleep ? TEAM_ASLEEP
        : teamMessagesText({ messages: messages ?? [] });
    const heading = teamRow(`${session.name ?? session.role} (${session.status})`, ...teamSessionDetails(session));
    return `${heading}\n${body}`;
  }).join('\n\n');
}

export const teamScreenText = (result            ) =>
  'text' in result ? `Screen captured at ${teamOneLine(result.at)}\n${result.text}` : TEAM_ASLEEP;

                                         

const chargeMonth = { from: true, to: true, models: true, agents: true, total: true }         ;
const creditReader = { personId: true, role: true }         ;
const charges = {
  compute: true, texts: true, models: true, total: true,
  kinds: [{ kind: true, unit: true, slices: true, quantity: true, dollars: true, cpuSeconds: true, memoryMbSeconds: true }],
}                                    ;
const buildFields = { id: true, agentId: true, repo: true, ref: true, dir: true, status: true, image: true, startedAt: true, finishedAt: true }         ;
const usageAgent = { agentId: true, name: true, externalUserId: true, deleted: true }         ;
const computeTotals = { awakeSeconds: true, lightSleepSeconds: true, wakes: true }         ;
const workspaceReadFields = {
  listModels: { models: [{ id: true, name: true, author: true, contextTokens: true, inputRateThousandths: true,
    outputRateThousandths: true, endpointFamilies: [true], inputModalities: [true] }] },
  listHarnesses: { harnesses: [{ id: true, name: true, version: true, image: true, description: true, license: true,
    apiFormat: true, defaultModel: true, kind: true, site: { port: true, public: true }, minMemoryMb: true, crew: true,
    capabilities: [true], installed: true, plans: [true] }] },
  getAppsStatus: { available: true },
  listAppAccounts: { accounts: [{ appAccountId: true, name: true, app: { slug: true, name: true }, healthy: true,
    removalRequested: true, createdAt: true, agents: [true], repositories: [true], allowChanges: true }], complete: true },
  readAccountCredit: {
    balance: { currency: true, settledBalance: true, outstandingReservations: true, availableBalance: true,
      lowCreditNotice: { threshold: true, emailsEnabled: true, notified: true } },
    automaticTopUp: { threshold: true, amount: true, enabled: true, stopped: true },
    month: chargeMonth, readAt: true, you: creditReader,
  },
  readAccountCreditByAgent: { month: chargeMonth, agents: [{ agentId: true, name: true, ...charges }],
    removed: charges, unlabelled: charges, readAt: true, you: creditReader },
  listBuilds: { builds: [buildFields] },
  getBuild: buildFields,
  getComputeUsage: { days: true, deletedUsageCoverage: true, agents: [{ ...usageAgent, ...computeTotals }],
    customers: [{ externalUserId: true, ...computeTotals }], total: computeTotals },
  getTrafficUsage: { month: true, deletedUsageCoverage: true, agents: [{ ...usageAgent, outboundBytes: true }],
    customers: [{ externalUserId: true, outboundBytes: true }], total: { outboundBytes: true } },
}                                                    ;

                                                             

function readObject(value         )            {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? value              : {};
}

/** Selects member-facing fields from a workspace read shared by the CLI and MCP. */
                                                                                         
                                                                                              
export function workspaceReadValue(operation        , answer         )                        {
  if (!Object.hasOwn(workspaceReadFields, operation)) return undefined;
  return selectReadFields(workspaceReadFields[operation                 ], answer);
}

/** Keeps the API refusal and tells members where to open a session-only credit read. */
export function creditReadError(operation        , error         )        {
  if (error instanceof AgentHostError && error.status === 403 && error.code === 'session_required') {
    if (operation === 'readAccountCredit') {
      throw new AgentHostError(403, 'session_required', 'Open Hoppy and sign in to see workspace credit.');
    }
    if (operation === 'readAccountCreditByAgent') {
      throw new AgentHostError(403, 'session_required', 'Open Hoppy and sign in to see charges by agent.');
    }
  }
  throw error;
}

function readRows(value         )              {
  return Array.isArray(value) ? value.map(readObject) : [];
}

/** Formats the same values that the CLI and MCP return as JSON. */
export function workspaceReadText(operation               , value           )         {
  switch (operation) {
    case 'listModels':
      return readRows(value.models).map(row => [row.id, row.name].filter(Boolean).join('  ')).join('\n') || 'No models.';
    case 'listHarnesses':
      return readRows(value.harnesses).map(row => [row.id, row.name].filter(Boolean).join('  ')).join('\n') || 'No harnesses.';
    case 'getAppsStatus':
      return value.available === true ? 'App connections are available.' : 'App connections are unavailable.';
    case 'listAppAccounts': {
      const rows = readRows(value.accounts).map(row => [row.appAccountId, row.name ?? readObject(row.app).name,
        row.healthy === true ? 'connected' : 'needs attention'].join('  '));
      if (!rows.length) rows.push('No app accounts returned.');
      if (value.complete === false) rows.push('This list may be incomplete.');
      return rows.join('\n');
    }
    case 'readAccountCredit': {
      const balance = readObject(value.balance);
      const month = readObject(value.month);
      const amount = (label        , figure         ) => typeof figure === 'string'
        ? [label, figure, balance.currency].join(' ').trimEnd()
        : '';
      return [
        amount('Available credit', balance.availableBalance),
        amount('Settled credit', balance.settledBalance),
        amount('Held for calls in progress', balance.outstandingReservations),
        amount('This month', month.total),
      ].filter(Boolean).join('\n') || 'No credit figures returned.';
    }
    case 'readAccountCreditByAgent': {
      const row = (name         , data           ) => [name, data.total].join('  ');
      return [
        ...readRows(value.agents).map(agent => row(agent.name ?? agent.agentId, agent)),
        ...(value.removed ? [row('Removed agents', readObject(value.removed))] : []),
        ...(value.unlabelled ? [row('Unlabelled charges', readObject(value.unlabelled))] : []),
      ].join('\n') || 'No agent charges returned.';
    }
    case 'listBuilds':
      return readRows(value.builds).map(row => workspaceReadText('getBuild', row)).join('\n') || 'No builds.';
    case 'getBuild':
      return [value.id, value.status, value.repo, value.ref].filter(Boolean).join('  ') || 'No build details returned.';
    case 'getComputeUsage':
    case 'getTrafficUsage':
      return JSON.stringify(value, null, 2);
  }
}
